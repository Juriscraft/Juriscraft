#!/usr/bin/env node
// =====================================================================
// JurisCraft — Case Law ingestion / import pipeline
// -----------------------------------------------------------------------
// HONEST SOURCING BOUNDARY
// This script does NOT scrape Pakistani case-law sites (PLD, PLJ, PLS,
// courts.gov.pk, SC/HC e-portals, Pakistan Case Law MCP's own underlying
// sources, etc.) live and automatically. Those sites are blocked for that
// use in one or more of these ways, and this project is clear about it
// rather than silently faking a "live" feed:
//   - Supreme Court / High Court e-portals: no public bulk API; most pages
//     are session/captcha-gated or rate-limited at the network layer.
//   - PLD/PLJ/PLS and most commercial law-report sites: subscription/
//     paywalled, and their Terms of Service expressly prohibit automated
//     bulk extraction.
//   - robots.txt on the major portals disallows crawlers on judgment
//     listing/detail paths.
// What this script DOES support, as three independent, pluggable
// "adapters" feeding one shared normalizer/validator:
//   1. file   — JSON or CSV export the lawyer/admin has themselves
//               downloaded/compiled (e.g. from a subscription they hold,
//               or a bare citation list they typed up).
//   2. html   — a single, already-saved HTML judgment page (File > Save
//               Page As..., or a PDF-to-HTML export) pasted in manually —
//               never fetched by this script over the network.
//   3. api    — an OPTIONAL adapter for a feed the firm has itself
//               licensed/authorized (e.g. a paid case-law API with a
//               real contract and an API key) — disabled unless
//               CASE_LAW_API_BASE + CASE_LAW_API_KEY are set.
// Every row from every adapter goes through the same normalize() +
// validate() + dedupe() pipeline, then is staged into
// case_law_import_batches (status='dry_run'|'staged') before an admin
// explicitly publishes it (flips rows' is_published + batch status).
// =====================================================================

import { createClient } from '@supabase/supabase-js';
import { parse as parseCsv } from 'csv-parse/sync';
import crypto from 'node:crypto';
import fs from 'node:fs';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY; // admin-only, never shipped to the browser
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

// ---------------------------------------------------------------------
// 1. Court / province categorization
// ---------------------------------------------------------------------
let _courtsCache = null;
async function loadCourts() {
  if (_courtsCache) return _courtsCache;
  const { data, error } = await supabase.from('courts').select('id,name,level,province');
  if (error) throw new Error(`loadCourts: ${error.message}`);
  _courtsCache = data;
  return data;
}

// Accepts whatever free-text the source gives ("Lahore High Court",
// "LHC", "Supreme Court of Pakistan", "Peshawar High Court, Peshawar"...)
// and resolves it to a courts.id + normalized level/province, falling
// back to heuristic keyword matching when there's no exact name hit.
const COURT_ALIASES = [
  [/supreme\s*court/i, 'Supreme Court of Pakistan', 'Supreme Court', 'Federal'],
  [/sindh\s*high\s*court|\bshc\b/i, 'Sindh High Court', 'High Court', 'Sindh'],
  [/lahore\s*high\s*court|\blhc\b/i, 'Lahore High Court', 'High Court', 'Punjab'],
  [/islamabad\s*high\s*court|\bihc\b/i, 'Islamabad High Court', 'High Court', 'Islamabad'],
  [/peshawar\s*high\s*court|\bphc\b/i, 'Peshawar High Court', 'High Court', 'Khyber Pakhtunkhwa'],
  [/balochistan\s*high\s*court|\bbhc\b/i, 'Balochistan High Court', 'High Court', 'Balochistan'],
  [/federal\s*shariat\s*court|\bfsc\b/i, 'Federal Shariat Court', 'Federal Shariat Court', 'Federal'],
];

async function resolveCourt(rawCourtText) {
  const courts = await loadCourts();
  if (!rawCourtText) return { court_id: null, court_label: null, province: null };
  const exact = courts.find(c => c.name.toLowerCase() === rawCourtText.trim().toLowerCase());
  if (exact) return { court_id: exact.id, court_label: exact.name, province: exact.province };
  for (const [re, canonicalName, level, province] of COURT_ALIASES) {
    if (re.test(rawCourtText)) {
      const match = courts.find(c => c.name === canonicalName);
      return {
        court_id: match?.id || null,
        court_label: canonicalName,
        province,
      };
    }
  }
  // Unresolved — keep the raw text as the label so nothing is silently
  // dropped; province stays null and is flagged in the batch report so a
  // reviewer fixes it before publish, rather than guessing.
  return { court_id: null, court_label: rawCourtText.trim(), province: null };
}

// ---------------------------------------------------------------------
// 2. Judge-wise normalization
// ---------------------------------------------------------------------
// Input bench can be a single string ("J. Qazi Faez Isa, J. Munib Akhtar")
// or an array. Splits on commas/semicolons/" and ", strips honorifics
// consistently so "Mr. Justice X" / "Justice X" / "J. X" all collapse to
// the same judges row.
function splitBench(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(/,|;| and /i);
  return list
    .map(s => s.replace(/\b(mr\.?|mrs\.?|justice|j\.?)\b/gi, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

async function upsertJudges(names, court_id) {
  const ids = [];
  for (const name of names) {
    const normalized = name.toLowerCase();
    const { data: existing } = await supabase
      .from('judges').select('id').eq('name_normalized', normalized).maybeSingle();
    if (existing) { ids.push(existing.id); continue; }
    const { data: created, error } = await supabase
      .from('judges').insert({ name, primary_court_id: court_id }).select('id').single();
    if (error) throw new Error(`upsertJudges(${name}): ${error.message}`);
    ids.push(created.id);
  }
  return ids;
}

// ---------------------------------------------------------------------
// 3. Normalize one raw record (from any adapter) into the
//    case_law_judgments shape, with per-row validation errors collected
//    rather than thrown, so one bad row doesn't abort a whole batch.
// ---------------------------------------------------------------------
async function normalizeRow(raw) {
  const errors = [];
  const case_title = raw.case_title?.trim() || raw.title?.trim();
  if (!case_title) errors.push('missing case_title');

  const citation_text = raw.citation || raw.citation_text || null;
  const case_number = raw.case_number || null;
  if (!citation_text && !case_number) errors.push('missing both citation and case_number');

  // case_law_judgments.source_url is NOT NULL with CHECK (source_url ~ '^https?://') —
  // validate here, before stage, so a bad/missing URL surfaces as a batch error
  // instead of a raw DB constraint failure mid-insert.
  const source_url = raw.pdf_url || raw.source_url || null;
  if (!source_url) errors.push('missing source_url (required — pdf_url or source_url must be set, e.g. the saved page/PDF location for a manual or html import)');
  else if (!/^https?:\/\//.test(source_url)) errors.push(`source_url must start with http:// or https:// (got "${source_url}")`);

  let decision_date = raw.decision_date || raw.date || null;
  if (decision_date && isNaN(Date.parse(decision_date))) {
    errors.push(`unparseable decision_date "${decision_date}"`);
    decision_date = null;
  }

  const year = decision_date ? new Date(decision_date).getFullYear() : (raw.year ? Number(raw.year) : null);

  const { court_id, court_label, province } = await resolveCourt(raw.court || raw.court_label);
  const judgeNames = splitBench(raw.bench || raw.judges);
  const judgeIds = judgeNames.length ? await upsertJudges(judgeNames, court_id) : [];

  const source_key = crypto
    .createHash('sha256')
    .update(`${case_title}|${citation_text || ''}|${case_number || ''}|${decision_date || ''}`)
    .digest('hex');

  return {
    row: {
      source_key,
      citation_text,
      case_title,
      court_id,
      court_label,
      province,
      jurisdiction: 'Pakistan',
      case_number,
      decision_date,
      bench: judgeNames,
      case_type: raw.case_type || null,
      subject_tags: raw.headnotes ? String(raw.headnotes).split(/,|;/).map(s => s.trim()).filter(Boolean) : [],
      summary_short: raw.summary_short || null,
      summary: raw.summary_detailed || raw.summary || null,
      holding: raw.holding || null,
      ratio: raw.ratio || null,
      raw_text: raw.raw_text || null,
      source_url,
      pdf_url: raw.pdf_url || null,
      // DB enum is 'verified' | 'not_yet_verified' | 'flagged'. Only 'not_yet_verified'
      // and 'flagged' may come from import — 'verified' is never set here; that only
      // happens through the separate, explicit publishBatch() admin step below.
      verification_status: raw.verification_status === 'flagged' ? 'flagged' : 'not_yet_verified',
      is_published: false, // publish is a deliberate, separate admin step — never on import
      _year: year,
      _judgeIds: judgeIds,
    },
    errors,
  };
}

// ---------------------------------------------------------------------
// 4. Adapters — each returns an array of raw loosely-shaped objects
// ---------------------------------------------------------------------
const adapters = {
  file(path) {
    const text = fs.readFileSync(path, 'utf8');
    if (path.endsWith('.csv')) return parseCsv(text, { columns: true, skip_empty_lines: true });
    return JSON.parse(text);
  },
  html(path) {
    // Deliberately minimal: pulls <title> and the largest <p>/<div> text
    // block as raw_text. This is for a single manually-saved judgment
    // page, reviewed by a human before publish — not a general scraper.
    const html = fs.readFileSync(path, 'utf8');
    const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1]?.trim() || null;
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return [{ case_title: title, raw_text: text, summary_detailed: null, verification_status: 'not_yet_verified' }];
  },
  async api() {
    if (!process.env.CASE_LAW_API_BASE || !process.env.CASE_LAW_API_KEY) {
      throw new Error('api adapter disabled: set CASE_LAW_API_BASE + CASE_LAW_API_KEY for an authorized feed');
    }
    const resp = await fetch(`${process.env.CASE_LAW_API_BASE}/judgments?year=2026`, {
      headers: { Authorization: `Bearer ${process.env.CASE_LAW_API_KEY}` },
    });
    if (!resp.ok) throw new Error(`api adapter: HTTP ${resp.status}`);
    return resp.json();
  },
};

// ---------------------------------------------------------------------
// 5. Batch runner: dry-run (validate only) → stage (insert, unpublished)
//    → publish is a SEPARATE admin action (see publishBatch below), so a
//    batch can be reviewed in the admin UI before anything goes public.
// ---------------------------------------------------------------------
export async function runImport({ source_type, path, label, mode = 'dry_run' }) {
  const rawRows = typeof adapters[source_type] === 'function'
    ? await adapters[source_type](path)
    : (() => { throw new Error(`unknown source_type: ${source_type}`); })();

  const normalized = [];
  const errorReport = [];
  for (const raw of rawRows) {
    const { row, errors } = await normalizeRow(raw);
    if (errors.length) errorReport.push({ case_title: raw.case_title || raw.title, errors });
    else normalized.push(row);
  }

  // Dedupe against existing source_key before counting as "new"
  const keys = normalized.map(r => r.source_key);
  const { data: existing } = await supabase
    .from('case_law_judgments').select('source_key').in('source_key', keys.length ? keys : ['__none__']);
  const existingKeys = new Set((existing || []).map(r => r.source_key));
  const toInsert = normalized.filter(r => !existingKeys.has(r.source_key));
  const skippedDupes = normalized.length - toInsert.length;

  const { data: batch, error: batchErr } = await supabase
    .from('case_law_import_batches')
    .insert({
      label,
      source_type,
      status: mode === 'stage' ? 'staged' : 'dry_run',
      row_count: toInsert.length,
      error_count: errorReport.length,
      report: { errors: errorReport, skipped_duplicates: skippedDupes, total_rows_seen: rawRows.length },
    })
    .select().single();
  if (batchErr) throw batchErr;

  if (mode === 'dry_run') {
    console.log(`DRY RUN "${label}": ${toInsert.length} valid new rows, ${skippedDupes} duplicates skipped, ${errorReport.length} rows with errors. Nothing written to case_law_judgments.`);
    return { batch, toInsert, errorReport };
  }

  // mode === 'stage': actually insert, but is_published stays false
  for (const row of toInsert) {
    const { _year, _judgeIds, ...insertRow } = row;
    const { data: inserted, error } = await supabase
      .from('case_law_judgments')
      .insert({ ...insertRow, import_batch_id: batch.id })
      .select('id').single();
    if (error) { errorReport.push({ case_title: row.case_title, errors: [error.message] }); continue; }
    if (_judgeIds.length) {
      await supabase.from('case_law_judgment_judges').insert(
        _judgeIds.map((judge_id, position) => ({ judgment_id: inserted.id, judge_id, position }))
      );
    }
  }
  console.log(`STAGED "${label}": ${toInsert.length} rows inserted as unpublished. Batch id ${batch.id} — review in Admin > Case Law > Pending batches, then publish.`);
  return { batch, toInsert, errorReport };
}

// Separate, explicit publish step — an admin reviews a staged batch (e.g.
// spot-checks a sample, confirms citations) then calls this; it flips
// verification_status + is_published for just that batch's rows.
export async function publishBatch(batchId, verifiedBy) {
  // case_law_judgments has CHECK (verification_status <> 'verified' OR
  // (verified_by IS NOT NULL AND verified_at IS NOT NULL)) — fail fast with a
  // clear message instead of letting every row's UPDATE hit that DB constraint.
  if (!batchId) throw new Error('publishBatch: batchId is required');
  if (!verifiedBy) throw new Error('publishBatch: verifiedBy (the admin profiles.id doing the review) is required — refusing to publish without a named reviewer');
  const { error } = await supabase
    .from('case_law_judgments')
    .update({ verification_status: 'verified', is_published: true, verified_by: verifiedBy, verified_at: new Date().toISOString() })
    .eq('import_batch_id', batchId);
  if (error) throw error;
  await supabase.from('case_law_import_batches').update({ status: 'published', published_at: new Date().toISOString() }).eq('id', batchId);
}

// Rollback: unpublish + delete every row from one batch (e.g. a bad
// import) — backup note: Supabase point-in-time recovery / daily backups
// are the safety net for anything this misses; this function only
// reverses what THIS batch wrote.
export async function rollbackBatch(batchId) {
  await supabase.from('case_law_judgment_judges').delete().in(
    'judgment_id',
    (await supabase.from('case_law_judgments').select('id').eq('import_batch_id', batchId)).data.map(r => r.id)
  );
  await supabase.from('case_law_judgments').delete().eq('import_batch_id', batchId);
  await supabase.from('case_law_import_batches').update({ status: 'rolled_back', rolled_back_at: new Date().toISOString() }).eq('id', batchId);
}

// CLI: node case-law-ingest.mjs <file|html|api> <path> "<label>" [--stage]
if (import.meta.url === `file://${process.argv[1]}`) {
  const [source_type, path, label] = process.argv.slice(2);
  const mode = process.argv.includes('--stage') ? 'stage' : 'dry_run';
  runImport({ source_type, path, label, mode }).catch(e => { console.error(e); process.exit(1); });
}
