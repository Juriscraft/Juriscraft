#!/usr/bin/env node
// =====================================================================
// JurisCraft — scripts/bulk-case-normalize.mjs
// -----------------------------------------------------------------------
// A high-volume PREPROCESSING layer that sits IN FRONT OF
// scripts/case-law-ingest.mjs. It does not touch Supabase by default,
// does not import anything itself, and does not replace case-law-ingest.mjs's
// own normalize()/validate()/dedupe()/stage()/publish() pipeline — it only
// gets large, messy source material (a CSV export, a plain JSON array, or a
// folder of extracted judgment text files) into the exact loose "raw" shape
// case-law-ingest.mjs's `file` adapter already expects, with its own
// lightweight, offline field-mapping + de-dupe pass so a 100+ row CSV from
// an external team doesn't need hand-editing first.
//
// HONEST SOURCING BOUNDARY (same as case-law-ingest.mjs; see that file's
// own header for the full explanation): this script reads material the
// person running it has ALREADY obtained — a CSV they compiled, a JSON
// export, or judgment text files they already have on disk (e.g. from
// pcl-auto-batch.mjs, a licensed export, or manual saves). It never
// fetches or scrapes anything over the network itself.
//
// PIPELINE:
//   (CSV export) ─┐
//   (JSON array) ─┼─► bulk-case-normalize.mjs ─► single ingest-ready JSON ─► case-law-ingest.mjs file <out> --stage ─► admin review ─► publishBatch()
//   (text folder)─┘        (this script)              (case-law-ingest.mjs, untouched)
//
// USAGE:
//   node scripts/bulk-case-normalize.mjs --input data/case-law/submitted.csv --out data/pcl-bulk-1.json
//   node scripts/bulk-case-normalize.mjs --input data/pcl-auto-1.json,data/pcl-auto-2.json --out data/pcl-merged.json
//   node scripts/bulk-case-normalize.mjs --input data/case-law/raw-judgments/ --manifest data/case-law/raw-judgments/manifest.json --out data/pcl-bulk-2.json
//
//   --input     one or more paths (comma-separated or repeated --input),
//               each a .csv file, a .json file (array of raw objects — this
//               is exactly pcl-auto-batch.mjs's own output shape, so its
//               files can be passed straight in, including several at once
//               to merge+dedupe them), or a directory of judgment text
//               files (.txt/.html) — see --manifest below.
//   --manifest  (text-folder mode only) a JSON or CSV file mapping each
//               text file's name to its metadata (citation, case_number,
//               court, decision_date, bench, source_url, etc.) — required
//               for a text folder, since judgment text alone carries no
//               reliable citation/URL/date.
//   --out       output path for the single merged, deduplicated,
//               ingest-ready JSON batch (default: data/pcl-bulk-<ts>.json)
//   --check-db  OPTIONAL: also query Supabase for citations/case_numbers
//               that already exist in case_law_judgments, and drop+report
//               those too (needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
//               env vars — the same ones case-law-ingest.mjs itself uses).
//               Without this flag the script runs fully offline; note
//               that case-law-ingest.mjs ALWAYS re-checks for duplicates
//               itself at stage time (by source_key), so --check-db is a
//               convenience for early feedback on a big CSV, not a
//               requirement for correctness.
//
// OUTPUT SHAPE: a JSON array of objects in exactly the same "raw" shape
// case-law-ingest.mjs's normalizeRow() already consumes — case_title,
// citation, case_number, court, decision_date, bench, headnotes,
// summary_short, summary_detailed, holding, ratio, raw_text, source_url,
// pdf_url, verification_status. This script does NOT resolve court_id,
// upsert judges, or compute source_key — that stays exactly where it
// already lives, inside case-law-ingest.mjs's normalizeRow(), so there is
// only one place court/judge resolution logic can drift.
//
// Also writes "<out>.report.json" alongside the batch: counts of rows
// read, kept, dropped (missing required fields), and dropped (duplicate
// citation/case_number — within this run, and, with --check-db, already
// in the database).
// =====================================================================

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { parse as parseCsv } from "csv-parse/sync";

// ---------------------------------------------------------------------
// 0. CLI args
// ---------------------------------------------------------------------
function parseArgs() {
  const args = process.argv.slice(2);
  const out = { inputs: [], manifest: null, outFile: null, checkDb: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--input") out.inputs.push(...args[++i].split(",").map(s => s.trim()).filter(Boolean));
    else if (args[i] === "--manifest") out.manifest = args[++i];
    else if (args[i] === "--out") out.outFile = args[++i];
    else if (args[i] === "--check-db") out.checkDb = true;
  }
  if (!out.inputs.length) {
    console.error("Usage: node scripts/bulk-case-normalize.mjs --input <csv|json|folder>[,<more>...] [--manifest <file>] [--out <path>] [--check-db]");
    process.exit(1);
  }
  if (!out.outFile) out.outFile = `data/pcl-bulk-${Date.now()}.json`;
  return out;
}

// ---------------------------------------------------------------------
// 1. Flexible field mapping — accepts the common header/key variants a
//    CSV export, a JSON dump, or a manifest might realistically use, and
//    maps them onto the one set of field names case-law-ingest.mjs's
//    normalizeRow() reads. Unknown extra columns are ignored, not errored.
// ---------------------------------------------------------------------
const FIELD_ALIASES = {
  case_title: ["case_title", "title", "case_name", "name"],
  citation: ["citation", "citation_text", "reported_citation"],
  case_number: ["case_number", "case_no", "caseno", "docket_number"],
  court: ["court", "court_label", "court_name"],
  decision_date: ["decision_date", "date", "judgment_date", "decided_on"],
  bench: ["bench", "judges", "judge", "bench_judges"],
  headnotes: ["headnotes", "keywords", "subject_tags", "tags"],
  summary_short: ["summary_short", "short_summary", "headnote_short"],
  summary_detailed: ["summary_detailed", "summary", "headnote", "headnote_summary"],
  holding: ["holding", "disposition", "result"],
  ratio: ["ratio", "ratio_decidendi"],
  raw_text: ["raw_text", "full_text", "text", "judgment_text", "body"],
  source_url: ["source_url", "url", "link"],
  pdf_url: ["pdf_url", "pdf", "pdf_link"],
  verification_status: ["verification_status", "status"],
};

function mapRow(rawObj) {
  const mapped = {};
  for (const [canonical, aliases] of Object.entries(FIELD_ALIASES)) {
    for (const alias of aliases) {
      if (rawObj[alias] !== undefined && rawObj[alias] !== null && String(rawObj[alias]).trim() !== "") {
        mapped[canonical] = typeof rawObj[alias] === "string" ? rawObj[alias].trim() : rawObj[alias];
        break;
      }
    }
  }
  return mapped;
}

// ---------------------------------------------------------------------
// 2. Loaders per input kind
// ---------------------------------------------------------------------
function loadCsv(filePath) {
  const text = readFileSync(filePath, "utf8");
  const records = parseCsv(text, { columns: true, skip_empty_lines: true, trim: true });
  return records.map(mapRow);
}

function loadJson(filePath) {
  const text = readFileSync(filePath, "utf8");
  const data = JSON.parse(text);
  const arr = Array.isArray(data) ? data : (Array.isArray(data?.judgments) ? data.judgments : [data]);
  return arr.map(mapRow);
}

function loadManifest(manifestPath) {
  if (manifestPath.endsWith(".csv")) {
    const rows = loadCsv(manifestPath);
    // manifest CSV must have a "file" or "filename" column to key by.
    const byFile = {};
    const raw = parseCsv(readFileSync(manifestPath, "utf8"), { columns: true, skip_empty_lines: true, trim: true });
    raw.forEach((r, i) => { byFile[r.file || r.filename] = rows[i]; });
    return byFile;
  }
  const data = JSON.parse(readFileSync(manifestPath, "utf8"));
  const byFile = {};
  for (const [file, meta] of Object.entries(data)) byFile[file] = mapRow(meta);
  return byFile;
}

function loadTextFolder(dirPath, manifestPath) {
  if (!manifestPath) {
    throw new Error(`Text-folder input "${dirPath}" requires --manifest (judgment text alone carries no reliable citation/URL/date — see script header).`);
  }
  const manifest = loadManifest(manifestPath);
  const files = readdirSync(dirPath).filter(f => {
    const full = path.join(dirPath, f);
    return statSync(full).isFile() && /\.(txt|html?)$/i.test(f) && f !== path.basename(manifestPath);
  });
  return files.map(file => {
    const raw = readFileSync(path.join(dirPath, file), "utf8");
    const text = file.toLowerCase().endsWith(".txt")
      ? raw.trim()
      : raw.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const meta = manifest[file] || {};
    return { ...meta, raw_text: meta.raw_text || text, _source_file: file };
  });
}

function loadOneInput(inputPath, manifestPath) {
  const st = statSync(inputPath);
  if (st.isDirectory()) return loadTextFolder(inputPath, manifestPath);
  if (inputPath.endsWith(".csv")) return loadCsv(inputPath);
  if (inputPath.endsWith(".json")) return loadJson(inputPath);
  throw new Error(`Unrecognized input type for "${inputPath}" — expected .csv, .json, or a directory.`);
}

// ---------------------------------------------------------------------
// 3. Validation (mirrors case-law-ingest.mjs's own normalizeRow() checks,
//    so a bad row is caught here — before a 100-row CSV even reaches
//    staging — rather than failing silently later) + forced safe defaults.
// ---------------------------------------------------------------------
function validateAndClamp(row) {
  const errors = [];
  if (!row.case_title) errors.push("missing case_title");

  const hasCitation = !!row.citation;
  const hasCaseNumber = !!row.case_number;
  if (!hasCitation && !hasCaseNumber) errors.push("missing both citation and case_number");

  const sourceUrl = row.pdf_url || row.source_url || null;
  if (!sourceUrl) errors.push("missing source_url (pdf_url or source_url must be set)");
  else if (!/^https?:\/\//.test(sourceUrl)) errors.push(`source_url/pdf_url must start with http:// or https:// (got "${sourceUrl}")`);

  if (row.decision_date && isNaN(Date.parse(row.decision_date))) {
    errors.push(`unparseable decision_date "${row.decision_date}"`);
  }

  // Force the same safe staging defaults case-law-ingest.mjs itself
  // enforces — never trust an input file to self-report "verified" or
  // "published", whatever column it happened to carry.
  row.verification_status = row.verification_status === "flagged" ? "flagged" : "not_yet_verified";
  row.is_published = false;

  return errors;
}

// ---------------------------------------------------------------------
// 4. De-duplicate WITHIN this run by citation (case/space-insensitive)
//    or case_number — case-law-ingest.mjs separately and always re-checks
//    against the live DB by source_key at stage time, so this pass only
//    needs to catch duplicates introduced by merging multiple input
//    files/sources in the same run (e.g. two pcl-auto-batch.mjs outputs
//    that both picked up the same case).
// ---------------------------------------------------------------------
function dedupeWithinRun(rows) {
  const seen = new Map(); // key -> kept row index
  const kept = [];
  let dropped = 0;
  const norm = (s) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();

  for (const row of rows) {
    const key = norm(row.citation) || `caseno:${norm(row.case_number)}`;
    if (key && key !== "" && key !== "caseno:" && seen.has(key)) {
      dropped++;
      continue;
    }
    if (key && key !== "" && key !== "caseno:") seen.set(key, true);
    kept.push(row);
  }
  return { kept, dropped };
}

// ---------------------------------------------------------------------
// 5. OPTIONAL: check against the live DB (only if --check-db passed).
//    Uses the exact same env vars as case-law-ingest.mjs — never a
//    separate/weaker credential path.
// ---------------------------------------------------------------------
async function dropExistingInDb(rows) {
  const { createClient } = await import("@supabase/supabase-js");
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.warn("--check-db passed but SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY not set — skipping DB check (case-law-ingest.mjs will still catch true duplicates at stage time via source_key).");
    return { kept: rows, droppedExisting: 0 };
  }
  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const citations = rows.map(r => r.citation).filter(Boolean);
  const caseNumbers = rows.map(r => r.case_number).filter(Boolean);
  const { data: existingByCitation } = citations.length
    ? await supabase.from("case_law_judgments").select("citation_text").in("citation_text", citations)
    : { data: [] };
  const { data: existingByCaseNo } = caseNumbers.length
    ? await supabase.from("case_law_judgments").select("case_number").in("case_number", caseNumbers)
    : { data: [] };
  const existingCitations = new Set((existingByCitation || []).map(r => r.citation_text));
  const existingCaseNos = new Set((existingByCaseNo || []).map(r => r.case_number));

  const kept = [];
  let droppedExisting = 0;
  for (const row of rows) {
    if ((row.citation && existingCitations.has(row.citation)) || (row.case_number && existingCaseNos.has(row.case_number))) {
      droppedExisting++;
      continue;
    }
    kept.push(row);
  }
  return { kept, droppedExisting };
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------
async function main() {
  const opts = parseArgs();

  let allRaw = [];
  for (const input of opts.inputs) {
    const rows = loadOneInput(input, opts.manifest);
    console.log(`Loaded ${rows.length} rows from ${input}`);
    allRaw = allRaw.concat(rows);
  }

  const kept = [];
  const errorReport = [];
  for (const raw of allRaw) {
    const errors = validateAndClamp(raw);
    if (errors.length) errorReport.push({ case_title: raw.case_title || raw._source_file || "(untitled)", errors });
    else kept.push(raw);
  }

  const { kept: deduped, dropped: droppedInRun } = dedupeWithinRun(kept);

  let final = deduped;
  let droppedExisting = 0;
  if (opts.checkDb) {
    const result = await dropExistingInDb(deduped);
    final = result.kept;
    droppedExisting = result.droppedExisting;
  }

  writeFileSync(opts.outFile, JSON.stringify(final, null, 2));
  const report = {
    total_rows_seen: allRaw.length,
    kept: final.length,
    dropped_validation_errors: errorReport.length,
    dropped_duplicate_within_run: droppedInRun,
    dropped_already_in_db: droppedExisting,
    errors: errorReport,
  };
  writeFileSync(`${opts.outFile}.report.json`, JSON.stringify(report, null, 2));

  console.log(`\nWrote ${final.length} ingest-ready rows to ${opts.outFile}`);
  console.log(`(${errorReport.length} rows failed validation, ${droppedInRun} duplicates dropped within this run${opts.checkDb ? `, ${droppedExisting} already in database` : ""} — see ${opts.outFile}.report.json)`);
  console.log(`Next: node scripts/case-law-ingest.mjs file ${opts.outFile} "Bulk normalized batch" --stage`);
}

main().catch(err => {
  console.error("Failed:", err.message);
  process.exit(1);
});
