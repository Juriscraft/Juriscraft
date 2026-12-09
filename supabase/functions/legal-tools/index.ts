import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, convertInchesToTwip,
} from "npm:docx@9.0.0";
import { generateAIJSON } from "./ai_fallback.ts";

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

// ================= correct-grammar =================
// Previously called Gemini directly (callGeminiJSON) with no fallback. Now routed through
// generateAIJSON (ai_fallback.ts): Gemini is still tried first with the full time budget, but
// if every Gemini model fails it falls through to xAI / Hugging Face / OpenAI / Ollama, exactly
// like the ai-services function and the old Vercel api/_lib/ai.js.
async function handleCorrectGrammar(body: any) {
  const text = typeof body.text === "string" ? body.text : "";
  if (!text.trim()) return jsonResponse({ error: "text (non-empty string) is required" }, 400);
  if (text.length > 20000) return jsonResponse({ error: "text is too long" }, 400);

  const prompt =
    "Correct the grammar, spelling, punctuation, and sentence structure of the following text. The text may be " +
    "in Urdu, English, or a mix of both (including Roman Urdu). Rules: preserve meaning, tone, and original " +
    "language/script exactly (do not translate unless explicitly asked). Fix only what is actually wrong — small, " +
    "precise corrections, never a stylistic rewrite. Never add new information. If already correct, return it " +
    "unchanged.\n\nTEXT:\n" + text;
  const schema = {
    type: "object",
    properties: { correctedText: { type: "string" }, detectedLanguage: { type: "string", enum: ["urdu", "english", "roman-urdu", "mixed"] } },
    required: ["correctedText"],
  };
  try {
    const { result: out, provider, model, attempts } = await generateAIJSON(prompt, schema, { temperature: 0.1 });
    return jsonResponse({
      correctedText: typeof out.correctedText === "string" ? out.correctedText : text,
      detectedLanguage: out.detectedLanguage || "mixed",
      _meta: { provider, model, attempts },
    });
  } catch (e: any) {
    return jsonResponse({ error: e.message, detail: e.detail, attempts: e.attempts }, e.status || 500);
  }
}

// ================= translate-labels =================
// Same fallback treatment as correct-grammar. On total failure this still falls back to
// returning each label unchanged (fallback: true) rather than breaking the UI, same as before.
async function handleTranslateLabels(body: any) {
  const LANG_NAMES: Record<string, string> = {
    ur: "Urdu (Nastaliq/Perso-Arabic script)",
    "ur-rm": "Roman Urdu (Urdu language written in Latin letters)",
    hi: "Hindi (Devanagari script)",
  };
  const langName = LANG_NAMES[body.language];
  if (!langName) return jsonResponse({ error: "language must be one of: ur, ur-rm, hi" }, 400);
  const labels = Array.isArray(body.labels) ? body.labels : [];
  const clean = [...new Set(labels.map((s: any) => String(s || "").trim()).filter(Boolean))].slice(0, 60) as string[];
  if (!clean.length) return jsonResponse({ translations: {} });

  const prompt =
    "Translate each of the following short legal/administrative UI labels into " + langName + ". These are " +
    "category names used in a Pakistani legal-drafting application. Use the standard term a Pakistani lawyer " +
    "would recognize, not a literal word-for-word translation. Keep each translation short — a label, not a " +
    "sentence. Transliterate proper names of specific courts rather than translating them, but still translate " +
    "generic surrounding words.\n\nLABELS:\n" + clean.map((l) => "- " + l).join("\n");
  const schema = { type: "object", properties: { translations: { type: "object" } }, required: ["translations"] };
  try {
    const { result: out, provider, model, attempts } = await generateAIJSON(prompt, schema, { temperature: 0 });
    const translations: Record<string, string> = {};
    const got = out.translations && typeof out.translations === "object" ? out.translations : {};
    for (const l of clean) translations[l] = typeof got[l] === "string" && got[l].trim() ? got[l].trim() : l;
    return jsonResponse({ translations, _meta: { provider, model, attempts } });
  } catch (e: any) {
    const translations: Record<string, string> = {};
    for (const l of clean) translations[l] = l;
    return jsonResponse({ translations, fallback: true, error: e.message, attempts: e.attempts });
  }
}

// ================= ocr-image =================
// Deliberately left on Gemini only, same as the old Vercel api/_lib/ai.js's transcribeImage():
// this needs multimodal (image) input, and generateAIJSON's xAI/HF/OpenAI/Ollama branches here
// are text-only chat-completions calls, so they cannot take over this job. Porting the fallback
// chain here would silently drop the image on failover, which is worse than a clear error.
async function handleOcrImage(body: any) {
  const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
  const mimeType = typeof body.mimeType === "string" ? body.mimeType : "image/jpeg";
  if (!imageBase64) return jsonResponse({ error: "imageBase64 is required" }, 400);
  if (!GEMINI_API_KEY) return jsonResponse({ error: "AI service is not configured (GEMINI_API_KEY missing)." }, 503);

  const prompt =
    "You are transcribing a photographed or scanned legal document for a lawyer in Pakistan — it may be an FIR, " +
    "plaint, notice, or judgment, printed, typed, or HANDWRITTEN, in Urdu, English, or a mix. Transcribe EXACTLY " +
    "what is written, preserving line breaks and paragraph structure. If a word is genuinely illegible, write " +
    "[illegible]. Reply with ONLY the transcribed text — no preamble, no commentary, no translation, no markdown.";

  try {
    const r = await fetch(`${GEMINI_BASE}/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: imageBase64 } }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
      }),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      return jsonResponse({ error: "Could not read that picture.", detail: detail.slice(0, 300) }, 502);
    }
    const data = await r.json();
    const text = ((data?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text).filter(Boolean).join("\n") || "").trim();
    if (!text) return jsonResponse({ error: "Could not read anything from that picture." }, 502);
    return jsonResponse({ text });
  } catch (e: any) {
    return jsonResponse({ error: e.message || String(e) }, 500);
  }
}

// ================= export-docx (unchanged — no AI involved) =================
const URDU_RE = /[\u0600-\u06FF\u0750-\u077F]/;
function looksUrdu(s: string) { return URDU_RE.test(String(s || "")); }
const URDU_FONT = { name: "Jameel Noori Nastaliq", hint: "default" as const };
const LATIN_FONT = { name: "Calibri", hint: "default" as const };

function splitRuns(line: string) {
  const chars = Array.from(line);
  const runs: { text: string; urdu: boolean }[] = [];
  let cur = "", curUrdu: boolean | null = null;
  for (const ch of chars) {
    const isUrduChar = URDU_RE.test(ch);
    const isNeutral = !/[A-Za-z\u0600-\u06FF\u0750-\u077F]/.test(ch);
    const belongsUrdu = isNeutral ? curUrdu : isUrduChar;
    if (curUrdu === null || belongsUrdu === curUrdu || isNeutral) {
      cur += ch;
      if (curUrdu === null && !isNeutral) curUrdu = isUrduChar;
    } else {
      if (cur) runs.push({ text: cur, urdu: !!curUrdu });
      cur = ch; curUrdu = isUrduChar;
    }
  }
  if (cur) runs.push({ text: cur, urdu: curUrdu === null ? looksUrdu(line) : !!curUrdu });
  return runs.length ? runs : [{ text: line, urdu: looksUrdu(line) }];
}

const NUMBERED_HEADINGS = /^(FACTS?( OF THE CASE)?|GROUNDS?|STATEMENT OF FACTS|واقعات|حقائق|وجوہات|اسباب)\s*:?$/i;
const PRAYER_HEADINGS = /^(PRAYER|PRAYER CLAUSE|RELIEF SOUGHT|دعا|التجا|استدعا)\s*:?$/i;
const COURT_BLOCK = /^(IN THE |BEFORE THE |عدالت|محترم)/i;
const VERSUS_LINE = /^(versus|v\/?s\.?|بمقابلہ)$/i;
const SIGNATURE_LINE = /^(applicant|petitioner|respondent|appellant|through counsel|advocate|درخواست\s*گزار|مدعی|مدعا\s*علیہ|وکیل)s?\.?$/i;

function headingKind(line: string) {
  const t = line.trim();
  if (COURT_BLOCK.test(t)) return "court";
  if (VERSUS_LINE.test(t)) return "versus";
  if (PRAYER_HEADINGS.test(t)) return "prayer-heading";
  if (NUMBERED_HEADINGS.test(t)) return "numbered-heading";
  if (SIGNATURE_LINE.test(t)) return "signature";
  return null;
}

function toParagraphs(text: string) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const paras: any[] = [];
  let blankRun = 0;
  let numberMode: "num" | "letter" | null = null;
  let counter = 0;
  const letters = "abcdefghijklmnopqrstuvwxyz";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) { blankRun++; continue; }
    const prevBlank = blankRun > 0 || i === 0;
    blankRun = 0;
    const nextBlank = i + 1 >= lines.length || !lines[i + 1].trim();
    const kind = headingKind(line);
    const genericHeadingLike =
      !kind && line.length <= 70 && !/[.,؛،؟?!:]$/.test(line) &&
      (line === line.toUpperCase() || prevBlank) && nextBlank;
    const isHeadingLike = !!kind || genericHeadingLike;

    if (kind === "numbered-heading") { numberMode = "num"; counter = 0; }
    else if (kind === "prayer-heading") { numberMode = "letter"; counter = 0; }
    else if (isHeadingLike) { numberMode = null; counter = 0; }

    const lineIsUrdu = looksUrdu(line);
    const isBody = !isHeadingLike && numberMode;
    let prefix = "";
    if (isBody) {
      counter++;
      prefix = numberMode === "letter" ? `(${letters[(counter - 1) % 26]}) ` : `${counter}. `;
    }

    const bold = kind === "court" || kind === "prayer-heading" || kind === "numbered-heading" || (isHeadingLike && !kind);
    const size = kind === "court" ? 30 : isHeadingLike ? 28 : 24;

    const runs = splitRuns(line).map((seg, idx) => new TextRun({
      text: (idx === 0 ? prefix : "") + seg.text,
      bold,
      underline: (kind === "prayer-heading" || kind === "numbered-heading") ? {} : undefined,
      size,
      font: seg.urdu ? URDU_FONT : LATIN_FONT,
      rightToLeft: seg.urdu,
    }));

    const alignment =
      kind === "court" || kind === "versus" || isHeadingLike ? AlignmentType.CENTER :
      kind === "signature" ? (lineIsUrdu ? AlignmentType.LEFT : AlignmentType.RIGHT) :
      lineIsUrdu ? AlignmentType.RIGHT : AlignmentType.JUSTIFIED;

    paras.push(new Paragraph({
      heading: isHeadingLike && !kind ? HeadingLevel.HEADING_2 : undefined,
      alignment,
      bidirectional: lineIsUrdu,
      indent: isBody ? { left: 360, hanging: 360 } : undefined,
      spacing: {
        after: kind === "court" ? 260 : kind === "signature" ? 120 : 200,
        before: kind === "court" ? 160 : (kind === "numbered-heading" || kind === "prayer-heading") ? 240 : 0,
        line: 360,
      },
      children: runs,
    }));
  }
  return paras.length ? paras : [new Paragraph({ children: [new TextRun({ text: " " })] })];
}

async function handleExportDocx(body: any) {
  const { title, body: text, language } = body || {};
  if (typeof text !== "string" || !text.trim()) return jsonResponse({ error: "body (non-empty string) is required" }, 400);
  if (text.length > 100000) return jsonResponse({ error: "body is too long" }, 400);

  const urduLineCount = String(text).split("\n").filter(looksUrdu).length;
  const totalLines = String(text).split("\n").filter((l) => l.trim()).length || 1;
  const docIsMostlyUrdu = language === "urdu" ? true : language === "english" ? false : urduLineCount / totalLines > 0.5;
  const docTitle = typeof title === "string" && title.trim() ? title.trim() : "Draft";
  const titleIsUrdu = looksUrdu(docTitle) || docIsMostlyUrdu;

  const doc = new Document({
    sections: [{
      properties: {
        page: { margin: { top: convertInchesToTwip(1), bottom: convertInchesToTwip(1), left: convertInchesToTwip(1), right: convertInchesToTwip(1) } },
      },
      children: [
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: AlignmentType.CENTER,
          bidirectional: titleIsUrdu,
          spacing: { after: 300 },
          children: [new TextRun({ text: docTitle, bold: true, size: 32, font: titleIsUrdu ? URDU_FONT : LATIN_FONT, rightToLeft: titleIsUrdu })],
        }),
        ...toParagraphs(text),
      ],
    }],
    styles: { default: { document: { run: { font: docIsMostlyUrdu ? "Jameel Noori Nastaliq" : "Calibri" } } } },
  } as any);

  try {
    const buffer = await Packer.toBuffer(doc);
    const trimmedTitle = docTitle.replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 80) || "draft";
    const asciiOnlySafe = docTitle.replace(/[^\w\- ]+/g, "").trim().slice(0, 60);
    const fallbackName = asciiOnlySafe || "draft";
    const encodedUtf8Name = encodeURIComponent(trimmedTitle + ".docx");
    return new Response(buffer, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${fallbackName}.docx"; filename*=UTF-8''${encodedUtf8Name}`,
      },
    });
  } catch (e: any) {
    return jsonResponse({ error: "docx_generation_failed", detail: String(e?.message || e) }, 500);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "POST only" }, 405);

  let body: any;
  try { body = await req.json(); } catch { return jsonResponse({ error: "Invalid JSON body" }, 400); }

  switch (body?.action) {
    case "correct-grammar": return handleCorrectGrammar(body);
    case "translate-labels": return handleTranslateLabels(body);
    case "ocr-image": return handleOcrImage(body);
    case "export-docx": return handleExportDocx(body);
    default: return jsonResponse({ error: `Unknown or not-yet-implemented action: ${String(body?.action)}` }, 400);
  }
});
