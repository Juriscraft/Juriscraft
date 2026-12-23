#!/usr/bin/env node
// =====================================================================
// pcl-auto-batch.mjs — calls the EXISTING pcl-search Edge Function
// (same one case-law-archive.html/pcl-case-law.js already uses) to
// auto-generate ingest-ready batch files, without a chat turn per run.
//
// Honest-sourcing note: this calls the same licensed, on-demand
// Pakistan Case Law MCP lookup the rest of the app already uses — no
// scraping. The connector's own daily bulk-download limit still
// applies here exactly as it would to a manual lookup; this script
// does not get around that limit, it just removes the need to wait on
// a chat reply for each run.
//
// USAGE:
//   SUPABASE_URL=https://uvldpkeomlzzhivfvkef.supabase.co \
//   SUPABASE_ANON_KEY=... \
//   node scripts/pcl-auto-batch.mjs --topic "bail cancellation" --count 10 [--court "Lahore High Court"] [--year 2026] [--out data/pcl-auto-custom.json]
//
// Output defaults to data/pcl-auto-<timestamp>.json (gitignored — see
// .gitignore). Then stage as usual:
//   node scripts/case-law-ingest.mjs file data/pcl-auto-<timestamp>.json "PCL auto batch" --stage
//
// REQUIRES: the ANTHROPIC_API_KEY secret must already be set on the
// pcl-search Edge Function (same requirement the in-app PCL lookup has
// — if that already works, this will too).
// =====================================================================

import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_ANON_KEY env vars first.");
  process.exit(1);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { topic: "recent reported judgments", count: 8, outFile: null, court: null, year: 2026 };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--topic") out.topic = args[++i];
    else if (args[i] === "--count") out.count = parseInt(args[++i], 10);
    else if (args[i] === "--out") out.outFile = args[++i];
    else if (args[i] === "--court") out.court = args[++i];
    else if (args[i] === "--year") out.year = parseInt(args[++i], 10);
  }
  if (!out.outFile) out.outFile = `data/pcl-auto-${Date.now()}.json`;
  return out;
}

function buildPrompt({ topic, count, court, year }) {
  return `You have the Pakistan Case Law MCP server attached. Use caselaw_search and/or
caselaw_search_questions and caselaw_get_case(section='summary') to find ${count} REAL,
DISTINCT Pakistani judgments from ${year} on the topic: "${topic}"${court ? ` from the ${court}` : ""}.

Only use cases that actually exist in the Pakistan Case Law corpus via the MCP tools — never invent
or guess a case. Skip any case where section='summary' returns no headnote; move to the next search
result instead.

For each case, output ONE JSON object with exactly these fields (use null where genuinely unavailable):
{
  "case_title": string,
  "citation": string,
  "case_number": string,
  "court": string (e.g. "Supreme Court of Pakistan", "Lahore High Court", "Sindh High Court",
           "Peshawar High Court", "Islamabad High Court", "Balochistan High Court"),
  "decision_date": "YYYY-MM-DD",
  "bench": string (comma-separated judge names),
  "source_url": string (the https://pakistancaselaw.com/case/<id> URL — REQUIRED, must be real),
  "pdf_url": null,
  "headnotes": string (comma-separated keywords),
  "summary_short": string (1-2 sentences),
  "summary_detailed": string (the full headnote summary, in your own words, not verbatim),
  "holding": string,
  "ratio": string,
  "raw_text": null,
  "verification_status": "not_yet_verified"
}

Respond with ONLY a JSON array of ${count} such objects. No prose, no markdown fences, no commentary.`;
}

async function callPclSearch(prompt) {
  const resp = await fetch(`${SUPABASE_URL}/functions/v1/pcl-search`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
      "apikey": SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ prompt }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data?.error || `pcl-search HTTP ${resp.status}`);

  const textBlocks = (data?.content || []).filter(b => b.type === "text").map(b => b.text);
  const combined = textBlocks.join("\n").trim();
  const jsonMatch = combined.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error("No JSON array found in response:\n" + combined.slice(0, 500));
  return JSON.parse(jsonMatch[0]);
}

function sanitize(cases) {
  const isValidUrl = (u) => typeof u === "string" && /^https?:\/\//.test(u);
  const hasIdentifier = (c) =>
    (typeof c.citation === "string" && c.citation.trim()) ||
    (typeof c.case_number === "string" && c.case_number.trim());

  const kept = [];
  let droppedNoUrl = 0;
  let droppedNoId = 0;

  for (const c of cases) {
    if (!isValidUrl(c.source_url)) { droppedNoUrl++; continue; }
    if (!hasIdentifier(c)) { droppedNoId++; continue; }
    kept.push({
      ...c,
      is_published: false,
      verification_status: "not_yet_verified",
    });
  }

  return { kept, droppedNoUrl, droppedNoId };
}

async function main() {
  const opts = parseArgs();
  console.log(`Requesting ${opts.count} cases on "${opts.topic}"${opts.court ? ` (${opts.court})` : ""}, year ${opts.year}...`);

  const prompt = buildPrompt(opts);
  const rawCases = await callPclSearch(prompt);

  if (!Array.isArray(rawCases) || rawCases.length === 0) {
    console.error("No cases returned — raw response did not parse as expected.");
    process.exit(1);
  }

  const { kept, droppedNoUrl, droppedNoId } = sanitize(rawCases);
  if (droppedNoUrl) console.warn(`Dropped ${droppedNoUrl} entries without a valid http(s) source_url.`);
  if (droppedNoId) console.warn(`Dropped ${droppedNoId} entries missing both citation and case_number.`);

  if (kept.length === 0) {
    console.error("Nothing left to write after filtering — try a different topic/court.");
    process.exit(1);
  }

  await mkdir(path.dirname(opts.outFile), { recursive: true });
  await writeFile(opts.outFile, JSON.stringify(kept, null, 2));
  console.log(`Wrote ${kept.length} cases to ${opts.outFile}`);
  console.log(`Next: node scripts/case-law-ingest.mjs file ${opts.outFile} "PCL auto batch" --stage`);
}

main().catch(err => {
  console.error("Failed:", err.message);
  process.exit(1);
});
