import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  hasAnyInput, validateCompileRequest, classifyUpload, buildCompileSources,
  normalizeBriefing, briefingToText, isAuthGated,
} from "../scripts/features/ai-briefing-compiler.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("at least one input is required", () => {
  assert.equal(hasAnyInput({}), false);
  assert.equal(hasAnyInput({ pastedText: "   " }), false);
  assert.equal(hasAnyInput({ pastedText: "Facts of the case" }), true);
  assert.equal(hasAnyInput({ documentFiles: [{ name: "a.txt" }] }), true);
  assert.equal(hasAnyInput({ imageFiles: [{ name: "a.png" }] }), true);
  assert.equal(hasAnyInput({ audioFiles: [{ name: "a.ogg" }] }), true);

  const empty = validateCompileRequest({});
  assert.equal(empty.ok, false);
  assert.match(empty.error, /at least one input/i);

  const ok = validateCompileRequest({ pastedText: "Something" });
  assert.equal(ok.ok, true);
});

test("validateCompileRequest caps the number of files per kind", () => {
  const tooMany = Array.from({ length: 7 }, (_, i) => ({ name: `f${i}.png` }));
  const result = validateCompileRequest({ imageFiles: tooMany });
  assert.equal(result.ok, false);
  assert.match(result.error, /no more than/i);
});

test("unsupported and unextractable uploads are classified as unreadable, not dropped silently", () => {
  const badExt = classifyUpload({ name: "memo.exe" }, "document");
  assert.equal(badExt.ok, false);
  assert.match(badExt.reason, /not a supported document format/i);

  const pdf = classifyUpload({ name: "order.pdf" }, "document");
  assert.equal(pdf.ok, false);
  assert.match(pdf.reason, /could not be extracted/i);

  const txt = classifyUpload({ name: "notes.txt" }, "document");
  assert.equal(txt.ok, true);

  const png = classifyUpload({ name: "screenshot.png" }, "image");
  assert.equal(png.ok, true);

  const ogg = classifyUpload({ name: "note.ogg" }, "audio");
  assert.equal(ogg.ok, true);

  const badAudio = classifyUpload({ name: "note.aac" }, "audio");
  assert.equal(badAudio.ok, false);
});

test("buildCompileSources merges pasted text and read files, keeping a combined length cap", () => {
  const { combinedText, sourceCount, truncated } = buildCompileSources({
    pastedText: "Plaintiff filed suit on 2026-01-01.",
    readSources: [{ label: "Document: notes.txt", text: "Defendant responded on 2026-01-15." }],
  });
  assert.equal(sourceCount, 2);
  assert.match(combinedText, /Plaintiff filed suit/);
  assert.match(combinedText, /Defendant responded/);
  assert.equal(truncated, false);
});

test("normalizeBriefing always carries forward unreadable_items instead of crashing on a partial failure", () => {
  const b = normalizeBriefing(
    { matter_summary: "A dispute over a lease.", timeline: [], parties: [], next_steps: [] },
    [{ name: "order.pdf", reason: "PDF text could not be extracted in this build." }]
  );
  assert.equal(b.matter_summary, "A dispute over a lease.");
  assert.equal(b.unreadable_items.length, 1);
  assert.equal(b.unreadable_items[0].item, "order.pdf");

  const bServerSide = normalizeBriefing(
    { matter_summary: "", timeline: [], parties: [], next_steps: [], unreadable_items: [{ item: "voice.ogg", note: "transcription failed" }] },
    []
  );
  assert.equal(bServerSide.unreadable_items.length, 1);
  assert.equal(bServerSide.unreadable_items[0].item, "voice.ogg");

  const echoed = normalizeBriefing(
    { unreadable_items: [{ item: "order.pdf", note: "unsupported" }] },
    [{ name: "order.pdf", reason: "unsupported" }]
  );
  assert.equal(echoed.unreadable_items.length, 1);
});

test("normalizeBriefing returns a stable Case Briefing shape and filters malformed fields", () => {
  const b = normalizeBriefing({
    case_briefing: {
      factual_background: "Lease was signed in 2022.",
      issues: ["Whether notice was served", null, { unsafe: true }, "  Whether rent is due  "],
      procedural_posture: "Written statement filed.",
      evidence_notes: ["Original notice not supplied", 42],
    },
    timeline: [null, { date: 5, event: "Order passed" }],
    parties: [null, { name: "Tenant", role: "Defendant" }],
    next_steps: ["Check the original notice", null],
  }, [{ name: "order.pdf", reason: "PDF extraction is unavailable." }]);

  assert.deepEqual(b.case_briefing, {
    factual_background: "Lease was signed in 2022.",
    issues: ["Whether notice was served", "Whether rent is due"],
    procedural_posture: "Written statement filed.",
    evidence_notes: ["Original notice not supplied"],
  });
  assert.deepEqual(b.timeline, [{ date: "", event: "Order passed" }]);
  assert.deepEqual(b.parties, [{ name: "Tenant", role: "Defendant", relief: "" }]);
  assert.deepEqual(b.next_steps, ["Check the original notice"]);
  assert.equal(b.unreadable_items[0].item, "order.pdf");

  const empty = normalizeBriefing(null);
  assert.deepEqual(empty.case_briefing, { factual_background: "", issues: [], procedural_posture: "", evidence_notes: [] });
});

test("briefingToText always includes an Unreadable or Unprocessed Items section", () => {
  const withIssues = briefingToText(normalizeBriefing({}, [{ name: "a.pdf", reason: "unsupported" }]), "Title");
  assert.match(withIssues, /UNREADABLE OR UNPROCESSED ITEMS/);
  assert.match(withIssues, /a\.pdf/);

  const clean = briefingToText(normalizeBriefing({ matter_summary: "ok", timeline: [], parties: [], next_steps: [] }, []), "Title");
  assert.match(clean, /None — every input was read successfully\./);
});

test("briefingToText includes every structured Case Briefing field for copy, download, and Desk saves", () => {
  const text = briefingToText({
    case_briefing: {
      factual_background: "Factual background text.",
      issues: ["Issue one"],
      procedural_posture: "Matter pending before the trial court.",
      evidence_notes: ["Exhibit A requires verification."],
    },
  });
  for (const expected of ["CASE BRIEFING", "Factual background text.", "Issue one", "Matter pending before the trial court.", "Exhibit A requires verification."]) {
    assert.ok(text.includes(expected), `missing ${expected}`);
  }
});

test("auth gating blocks compiling/saving when signed out", () => {
  assert.equal(isAuthGated(null), true);
  assert.equal(isAuthGated(undefined), true);
  assert.equal(isAuthGated({ id: "user-1" }), false);
});

test("Case Briefing is represented in the compiler and Edge Function contract", () => {
  const html = read("ai-briefing-compiler.html");
  const edge = read("supabase/functions/ai-services/index.ts");
  const fallback = read("supabase/functions/ai-services/ai_fallback.ts");
  for (const field of ["factual_background", "issues", "procedural_posture", "evidence_notes"]) {
    assert.ok(html.includes(field) || html.includes(`out-case-${field}`), `missing UI field ${field}`);
    assert.ok(edge.includes(field), `missing Edge Function field ${field}`);
  }
  assert.match(edge, /normalizeBriefingMedia\(payload\.images/);
  assert.match(edge, /case_briefing: emptyCaseBriefing\(\)/);
  assert.match(fallback, /function validateInlineMedia/);
  assert.match(fallback, /MAX_INLINE_MEDIA_BASE64_CHARS/);
});

test("compiler and Desk render stored briefing content through textContent and keep owner scoping", () => {
  const compiler = read("ai-briefing-compiler.html");
  const desk = read("desk.html");
  assert.match(compiler, /out-case-facts.*textContent/);
  assert.match(compiler, /appendList\("out-case-issues"/);
  assert.match(compiler, /unreadable_items/);
  assert.match(desk, /summary_markdown,unreadable_items/);
  assert.match(desk, /pre\.textContent=/);
  assert.match(desk, /\.eq\('user_id',user\.id\)/);
  assert.doesNotMatch(desk, /summary_markdown\s*\|\|.*innerHTML/);
});

test("the Briefing Compiler page exists and links to Desk and the edge function action", () => {
  const html = read("ai-briefing-compiler.html");
  assert.match(html, /Compile Briefing/);
  assert.match(html, /Save to Desk/);
  assert.match(html, /compile-briefing/);
  assert.match(html, /Continue with Google/);
});
