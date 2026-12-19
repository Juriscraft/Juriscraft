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
});

test("briefingToText always includes an Unreadable or Unprocessed Items section", () => {
  const withIssues = briefingToText(normalizeBriefing({}, [{ name: "a.pdf", reason: "unsupported" }]), "Title");
  assert.match(withIssues, /UNREADABLE OR UNPROCESSED ITEMS/);
  assert.match(withIssues, /a\.pdf/);

  const clean = briefingToText(normalizeBriefing({ matter_summary: "ok", timeline: [], parties: [], next_steps: [] }, []), "Title");
  assert.match(clean, /None — every input was read successfully\./);
});

test("auth gating blocks compiling/saving when signed out", () => {
  assert.equal(isAuthGated(null), true);
  assert.equal(isAuthGated(undefined), true);
  assert.equal(isAuthGated({ id: "user-1" }), false);
});

test("the homepage AI Analyze placeholder is no longer stuck on Coming Soon", () => {
  const html = read("index.html");
  assert.doesNotMatch(html, /AI Legal Research <span class="hp-badge" data-hp-ai-badge>Coming Soon<\/span>/);
  assert.match(html, /ai-briefing-compiler\.html/);
});

test("the Briefing Compiler page exists and links to Desk and the edge function action", () => {
  const html = read("ai-briefing-compiler.html");
  assert.match(html, /Compile Briefing/);
  assert.match(html, /Save to Desk/);
  assert.match(html, /compile-briefing/);
  assert.match(html, /Continue with Google/);
});
