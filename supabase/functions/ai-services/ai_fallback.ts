// ai_fallback.ts
// Shared by ai-services and legal-tools edge functions (duplicated in each deployment —
// Supabase Edge Functions don't share files across functions at runtime).
//
// This copy (ai-services) additionally exports verifyClaimWithSearch() and
// transcribeImage() — ported from the old Vercel api/_lib/ai.js, which only
// ai-services' verify-citation and extract-facts/ocr paths need. The legal-tools
// copy of this file already has its own handleOcrImage() using the same Gemini
// vision pattern directly in index.ts, so these two exports are NOT duplicated
// there to avoid two divergent OCR implementations in one function.
//
// generateAIJSON(prompt, schema, opts) tries, in order, stopping at the first success:
//   1. Every model in GEMINI_MODELS (comma-separated). Tried FIRST and given the full
//      OVERALL_BUDGET_MS, so an unconfigured/slow later provider never eats into Gemini's time.
//   2. Every model in XAI_MODELS, only if XAI_API_KEY is set (xAI's Grok, api.x.ai — OpenAI-
//      compatible chat-completions endpoint).
//   3. Every model in HUGGINGFACE_MODELS, only if HUGGINGFACE_API_KEY is set (Hugging Face's
//      OpenAI-compatible chat-completions router — router.huggingface.co).
//   4. Every model in OPENAI_MODELS, only if OPENAI_API_KEY is set.
//   5. An Ollama server, only if OLLAMA_BASE_URL is set (every model in OLLAMA_MODELS) — needs
//      OLLAMA_BASE_URL, not an API key; "localhost" will never work since this runs on Supabase's
//      servers, not your own machine.
// Every attempt is recorded so the caller can report exactly what was tried if everything fails.
//
// ENV VARS (set in the Supabase project's Edge Function secrets — add as many fallback models
// as you like, comma-separated, no spaces needed):
//   GEMINI_API_KEY      (required to use Gemini at all — already set, this is unchanged)
//   GEMINI_MODEL / GEMINI_MODELS   comma-separated, e.g. "gemini-flash-latest,gemini-flash-lite-latest"
//                        (default: "gemini-flash-latest,gemini-flash-lite-latest"; GEMINI_MODEL
//                        singular is still honoured first for backward compatibility)
//   XAI_API_KEY         (optional — enables xAI/Grok fallback)
//   XAI_MODELS           e.g. "grok-3-mini,grok-3"  (default: "grok-3-mini")
//   HUGGINGFACE_API_KEY (optional — "Read"-scope token from huggingface.co/settings/tokens)
//   HUGGINGFACE_MODELS   e.g. "Qwen/Qwen2.5-72B-Instruct"  (default: "Qwen/Qwen2.5-72B-Instruct")
//   OPENAI_API_KEY      (optional — enables OpenAI fallback)
//   OPENAI_MODELS        e.g. "gpt-4o-mini,gpt-4o"  (default: "gpt-4o-mini")
//   OLLAMA_BASE_URL     (optional — a publicly reachable URL, never "localhost")
//   OLLAMA_MODELS        e.g. "llama3.1,mistral"  (default: "llama3.1")
//   AI_RETRY_COUNT / AI_RETRY_DELAY_MS / AI_OVERALL_BUDGET_MS / AI_CALL_TIMEOUT_MS — same tuning
//   knobs as the old Vercel api/_lib/ai.js, with edge-appropriate defaults below (edge functions
//   have a much longer wall-clock limit than Vercel Hobby's 10s, so the budget defaults are higher).

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_INLINE_MEDIA_BASE64_CHARS = 16 * 1024 * 1024;

function validateInlineMedia(base64Data: string, mimeType: string | undefined, kind: "image" | "audio") {
  const data = typeof base64Data === "string" ? base64Data : "";
  if (!data || data.length > MAX_INLINE_MEDIA_BASE64_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    const err: any = new Error("invalid_media_payload");
    err.status = 400;
    throw err;
  }
  let type = typeof mimeType === "string" && mimeType.trim() ? mimeType.toLowerCase().trim() : (kind === "image" ? "image/jpeg" : "audio/ogg");
  if (type === "image/jpg") type = "image/jpeg";
  if (type === "audio/mp3") type = "audio/mpeg";
  if (type === "audio/x-m4a") type = "audio/mp4";
  if (type === "audio/wave" || type === "audio/x-wav") type = "audio/wav";
  const supported = kind === "image"
    ? ["image/png", "image/jpeg", "image/webp"]
    : ["audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav"];
  if (!supported.includes(type)) {
    const err: any = new Error("unsupported_media_type");
    err.status = 415;
    throw err;
  }
  return { base64Data: data, mimeType: type };
}

function csv(name: string, fallback: string): string[] {
  const raw = Deno.env.get(name);
  const list = (raw && raw.trim() ? raw : fallback).split(",").map((s) => s.trim()).filter(Boolean);
  return [...new Set(list)];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRY_COUNT = Math.max(1, parseInt(Deno.env.get("AI_RETRY_COUNT") || "2", 10) || 2);
const RETRY_DELAY_MS = Math.max(0, parseInt(Deno.env.get("AI_RETRY_DELAY_MS") || "400", 10) || 400);
const OVERALL_BUDGET_MS = Math.max(3000, parseInt(Deno.env.get("AI_OVERALL_BUDGET_MS") || "25000", 10) || 25000);
const CALL_TIMEOUT_MS = Math.max(1000, parseInt(Deno.env.get("AI_CALL_TIMEOUT_MS") || "9000", 10) || 9000);
const MIN_VIABLE_MS = 1200;

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = CALL_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (e: any) {
    if (e.name === "AbortError") {
      const err: any = new Error("request_timed_out");
      err.status = 504;
      err.detail = `no response within ${timeoutMs}ms`;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function shortDetail(detail?: string) {
  return detail ? " " + String(detail).replace(/\s+/g, " ").slice(0, 160) : "";
}

function extractJsonFromText(raw: string, schemaHint: any) {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  return JSON.parse(cleaned);
}

async function callGemini(model: string, apiKey: string, prompt: string, schema: any, temperature: number, maxOutputTokens: number, timeoutMs: number) {
  const r = await fetchWithTimeout(
    `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature, maxOutputTokens },
      }),
    },
    timeoutMs
  );
  if (!r.ok) {
    const detail = await r.text();
    const err: any = new Error("gemini_failed");
    err.status = r.status;
    err.detail = detail.slice(0, 500);
    throw err;
  }
  const data = await r.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) { const err: any = new Error("gemini_empty_response"); err.status = 502; throw err; }
  return JSON.parse(raw);
}

async function callOpenAICompatible(baseUrl: string, model: string, apiKey: string, prompt: string, schema: any, timeoutMs: number) {
  const r = await fetchWithTimeout(
    baseUrl,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [{
          role: "user",
          content: prompt + "\n\nRespond with ONLY valid JSON (no markdown fences, no commentary) matching this JSON schema:\n" + JSON.stringify(schema),
        }],
      }),
    },
    timeoutMs
  );
  if (!r.ok) {
    const detail = await r.text();
    const err: any = new Error("provider_failed");
    err.status = r.status;
    err.detail = detail.slice(0, 500);
    throw err;
  }
  const data = await r.json();
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw) { const err: any = new Error("provider_empty_response"); err.status = 502; throw err; }
  return extractJsonFromText(raw, schema);
}

async function callOllama(baseUrl: string, model: string, prompt: string, schema: any, timeoutMs: number) {
  const r = await fetchWithTimeout(
    baseUrl.replace(/\/+$/, "") + "/api/generate",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        prompt: prompt + "\n\nRespond with ONLY valid JSON (no markdown fences, no commentary) matching this JSON schema:\n" + JSON.stringify(schema),
        stream: false,
      }),
    },
    timeoutMs
  );
  if (!r.ok) {
    const detail = await r.text();
    const err: any = new Error("ollama_failed");
    err.status = r.status;
    err.detail = detail.slice(0, 500);
    throw err;
  }
  const data = await r.json();
  const raw = data?.response;
  if (!raw) { const err: any = new Error("ollama_empty_response"); err.status = 502; throw err; }
  return extractJsonFromText(raw, schema);
}

async function withRetries(label: string, fn: (timeoutMs: number) => Promise<any>, attempts: string[], deadline: number) {
  for (let attempt = 1; attempt <= RETRY_COUNT; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < MIN_VIABLE_MS) {
      attempts.push(`${label}: skipped (only ${Math.max(0, remaining)}ms left in overall budget)`);
      const err: any = new Error("overall_budget_exhausted");
      err.status = 503;
      throw err;
    }
    const callTimeoutMs = Math.min(CALL_TIMEOUT_MS, remaining - 300);
    try {
      return await fn(callTimeoutMs);
    } catch (e: any) {
      attempts.push(`${label} try ${attempt} -> HTTP ${e.status || "?"} ${e.message}${shortDetail(e.detail)}`);
      const retryable = e.message !== "request_timed_out" && (e.status === 429 || (e.status >= 500 && e.status < 600));
      if (!retryable) throw e;
      const remainingAfter = deadline - Date.now();
      const delay = Math.min(attempt * RETRY_DELAY_MS, Math.max(0, remainingAfter - MIN_VIABLE_MS));
      if (attempt < RETRY_COUNT && delay > 0) await sleep(delay);
    }
  }
  const err: any = new Error(`${label}: exhausted ${RETRY_COUNT} retries`);
  err.status = 503;
  throw err;
}

export async function generateAIJSON(
  prompt: string,
  schema: any,
  opts: { temperature?: number; maxOutputTokens?: number } = {}
): Promise<{ result: any; provider: string; model: string; attempts: string[] }> {
  const attempts: string[] = [];
  const deadline = Date.now() + OVERALL_BUDGET_MS;
  const budgetLeft = () => deadline - Date.now();
  const temperature = opts.temperature ?? 0.2;
  const maxOutputTokens = opts.maxOutputTokens ?? 4096;

  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (geminiKey) {
    const single = Deno.env.get("GEMINI_MODEL");
    const models = single ? [single, ...csv("GEMINI_MODELS", "gemini-flash-latest,gemini-flash-lite-latest")] : csv("GEMINI_MODELS", "gemini-flash-latest,gemini-flash-lite-latest");
    for (const m of [...new Set(models)]) {
      if (budgetLeft() < MIN_VIABLE_MS) { attempts.push(`gemini:${m}: skipped (budget exhausted)`); break; }
      try {
        const result = await withRetries(`gemini:${m}`, (t) => callGemini(m, geminiKey, prompt, schema, temperature, maxOutputTokens, t), attempts, deadline);
        return { result, provider: "gemini", model: m, attempts };
      } catch { /* try next gemini model */ }
    }
  } else {
    attempts.push("gemini: GEMINI_API_KEY not configured");
  }

  const xaiKey = Deno.env.get("XAI_API_KEY");
  if (xaiKey) {
    for (const m of csv("XAI_MODELS", "grok-3-mini")) {
      if (budgetLeft() < MIN_VIABLE_MS) { attempts.push(`xai:${m}: skipped (budget exhausted)`); break; }
      try {
        const result = await withRetries(`xai:${m}`, (t) => callOpenAICompatible("https://api.x.ai/v1/chat/completions", m, xaiKey, prompt, schema, t), attempts, deadline);
        return { result, provider: "xai", model: m, attempts };
      } catch { /* try next xai model */ }
    }
  }

  const hfKey = Deno.env.get("HUGGINGFACE_API_KEY");
  if (hfKey) {
    for (const m of csv("HUGGINGFACE_MODELS", "Qwen/Qwen2.5-72B-Instruct")) {
      if (budgetLeft() < MIN_VIABLE_MS) { attempts.push(`huggingface:${m}: skipped (budget exhausted)`); break; }
      try {
        const result = await withRetries(`huggingface:${m}`, (t) => callOpenAICompatible("https://router.huggingface.co/v1/chat/completions", m, hfKey, prompt, schema, t), attempts, deadline);
        return { result, provider: "huggingface", model: m, attempts };
      } catch { /* try next hf model */ }
    }
  } else {
    attempts.push("huggingface: HUGGINGFACE_API_KEY not configured");
  }

  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  if (openaiKey) {
    for (const m of csv("OPENAI_MODELS", "gpt-4o-mini")) {
      if (budgetLeft() < MIN_VIABLE_MS) { attempts.push(`openai:${m}: skipped (budget exhausted)`); break; }
      try {
        const result = await withRetries(`openai:${m}`, (t) => callOpenAICompatible("https://api.openai.com/v1/chat/completions", m, openaiKey, prompt, schema, t), attempts, deadline);
        return { result, provider: "openai", model: m, attempts };
      } catch { /* try next openai model */ }
    }
  }

  const ollamaBase = Deno.env.get("OLLAMA_BASE_URL");
  if (ollamaBase) {
    for (const m of csv("OLLAMA_MODELS", "llama3.1")) {
      if (budgetLeft() < MIN_VIABLE_MS) { attempts.push(`ollama:${m}: skipped (budget exhausted)`); break; }
      try {
        const result = await withRetries(`ollama:${m}`, (t) => callOllama(ollamaBase, m, prompt, schema, t), attempts, deadline);
        return { result, provider: "ollama", model: m, attempts };
      } catch { /* try next ollama model */ }
    }
  }

  const err: any = new Error(
    "All configured AI providers failed, were unconfigured, or ran out of the request's time budget. " +
    "Gemini is tried first and gets the full budget; add XAI_API_KEY/HUGGINGFACE_API_KEY/OPENAI_API_KEY/" +
    "OLLAMA_BASE_URL as fallbacks if Gemini alone is unreliable."
  );
  err.status = 503;
  err.attempts = attempts;
  throw err;
}

// =============================================================================
// Live-internet citation/claim check using Gemini's Google Search grounding tool.
// Ported 1:1 from the old Vercel api/_lib/ai.js (verifyClaimWithSearch). Unlike
// generateAIJSON(), this is NOT closed-book and NOT JSON-schema constrained
// (Gemini does not support responseSchema + tools together), so it is used ONLY
// as a secondary check on something the closed-book verified-library pipeline
// could not find (a "[NEEDS RESEARCH]" placeholder) — never as a replacement
// for the verified-library citation path in the generate-draft action. The
// model is instructed to reply in a fixed line-based format which the caller
// (the verify-citation action) parses with simple regexes.
//
// Requires GEMINI_API_KEY. Throws (status 503) if not configured, same shape
// as the other provider errors in this file, so callers can handle it uniformly.
// =============================================================================
export async function verifyClaimWithSearch(claimText: string, timeoutMs?: number): Promise<{ raw: string; sources: string[] }> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    const err: any = new Error("gemini_not_configured_for_search");
    err.status = 503;
    throw err;
  }
  const model = Deno.env.get("GEMINI_SEARCH_MODEL") || "gemini-flash-latest";
  const prompt =
    "You are fact-checking ONE legal citation or statement for a lawyer in Pakistan, using live web search. " +
    "Search for the current, correct status of the exact law/section/rule/case named below — statutes get " +
    "amended, renamed, or repealed, and section numbers shift, so confirm against the most current source you " +
    "can find (official gazette, government/regulator site, or a reputable legal database), not your own " +
    "training knowledge alone.\n\n" +
    "Reply in EXACTLY this format, three lines, nothing before or after:\n" +
    "VERDICT: VERIFIED or UNCERTAIN or INCORRECT\n" +
    "CORRECTED: <the correct, currently-accurate citation or statement, in a form ready to drop into a legal " +
    "draft; if the original was already correct, repeat it as-is; if you could not find enough to judge it, " +
    "repeat the original>\n" +
    "NOTE: <one short sentence, addressed to the lawyer, explaining what you found and why>\n\n" +
    "Use INCORRECT only when you found clear evidence the original is wrong (repealed, renamed, wrong number). " +
    "Use UNCERTAIN when search did not turn up enough to confirm either way — never guess.\n\n" +
    'CLAIM TO CHECK: "' + String(claimText).slice(0, 2000) + '"';

  const r = await fetchWithTimeout(
    `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        tools: [{ googleSearch: {} }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 1024 },
      }),
    },
    timeoutMs || Math.max(CALL_TIMEOUT_MS, 9000)
  );
  if (!r.ok) {
    const detail = await r.text();
    const err: any = new Error("gemini_search_failed");
    err.status = r.status;
    err.detail = detail.slice(0, 500);
    throw err;
  }
  const data = await r.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const raw = parts.map((p: any) => p.text).filter(Boolean).join("\n");
  if (!raw) {
    const err: any = new Error("gemini_search_empty_response");
    err.status = 502;
    throw err;
  }
  const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const sources = chunks.map((c: any) => c?.web?.uri).filter(Boolean).slice(0, 4);
  return { raw, sources };
}

// =============================================================================
// OCR for a photographed/scanned legal document (FIR, plaint, notice, judgment…),
// including HANDWRITTEN Urdu. Ported 1:1 from the old Vercel api/_lib/ai.js
// (transcribeImage). Kept here for completeness / parity with the old ai.js
// surface, though the live app currently calls legal-tools' handleOcrImage()
// for the "AI Ingestion Hub" OCR flow (same Gemini vision approach, defined
// directly in legal-tools/index.ts) — this export is available if an
// ai-services action ever needs OCR directly without a round trip through
// legal-tools.
//
// Returns the transcribed text as a plain string — NOT JSON-schema constrained
// (same reasoning as verifyClaimWithSearch above). Nothing here is cited into
// a draft or treated as verified.
//
// Requires GEMINI_API_KEY. Throws (status 503) if not configured.
// =============================================================================
export async function transcribeImage(base64Data: string, mimeType?: string, timeoutMs?: number): Promise<string> {
  const media = validateInlineMedia(base64Data, mimeType, "image");
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    const err: any = new Error("gemini_not_configured_for_ocr");
    err.status = 503;
    throw err;
  }
  const model = Deno.env.get("GEMINI_OCR_MODEL") || Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";
  const prompt =
    "You are transcribing a photographed or scanned legal document for a lawyer in Pakistan — it may be an " +
    "FIR, plaint (دعویٰ), written reply, notice, judgment, or similar, and it may be printed, typed, or " +
    "HANDWRITTEN, in Urdu, English, or a mix of both on the same page.\n\n" +
    "Transcribe EXACTLY what is written — every word, in its original language and script (do not translate " +
    "Urdu into English or vice versa). Preserve the original line breaks and paragraph structure as closely as " +
    "you reasonably can. Keep form fields, numbers, dates, and section/field labels as they appear. If a word " +
    "or short phrase is genuinely illegible, write [illegible] in its place rather than guessing — but make a " +
    "real best-effort reading first; most handwriting is readable with care even when messy.\n\n" +
    "Reply with ONLY the transcribed text itself — no preamble, no commentary, no translation, no summary, " +
    "and no markdown formatting or code fences.";

  const r = await fetchWithTimeout(
    `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            { inline_data: { mime_type: media.mimeType, data: media.base64Data } },
          ],
        }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
      }),
    },
    timeoutMs || Math.max(CALL_TIMEOUT_MS, 9000)
  );
  if (!r.ok) {
    const detail = await r.text();
    const err: any = new Error("gemini_ocr_failed");
    err.status = r.status;
    err.detail = detail.slice(0, 500);
    throw err;
  }
  const data = await r.json();
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text).filter(Boolean).join("\n").trim();
  if (!text) {
    const err: any = new Error("gemini_ocr_empty_response");
    err.status = 502;
    throw err;
  }
  return text;
}

// =============================================================================
// Transcription for a short voice note (e.g. a WhatsApp voice message) used by
// the AI Briefing Compiler (compile-briefing action). Same Gemini multimodal
// generateContent call as transcribeImage above, with inline_data carrying
// audio bytes instead of an image. Returns plain transcribed text — NOT
// JSON-schema constrained, and NOT treated as verified; the caller is
// responsible for listing it under unreadable_items if this throws.
//
// Requires GEMINI_API_KEY. Throws (status 503) if not configured.
// =============================================================================
export async function transcribeAudio(base64Data: string, mimeType?: string, timeoutMs?: number): Promise<string> {
  const media = validateInlineMedia(base64Data, mimeType, "audio");
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    const err: any = new Error("gemini_not_configured_for_audio");
    err.status = 503;
    throw err;
  }
  const model = Deno.env.get("GEMINI_AUDIO_MODEL") || Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";
  const prompt =
    "You are transcribing a short voice note (often forwarded from WhatsApp) for a lawyer in Pakistan. The " +
    "speaker may talk in Urdu, English, Punjabi, or a mix, and audio quality may be poor.\n\n" +
    "Transcribe what is actually said as closely as you can. If a short stretch is genuinely inaudible, write " +
    "[inaudible] in its place rather than guessing — but make a real best-effort transcription first.\n\n" +
    "Reply with ONLY the transcribed text itself — no preamble, no commentary, no translation unless the " +
    "speaker already spoke in English, and no markdown formatting or code fences.";

  const r = await fetchWithTimeout(
    `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            { inline_data: { mime_type: media.mimeType, data: media.base64Data } },
          ],
        }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
      }),
    },
    timeoutMs || Math.max(CALL_TIMEOUT_MS, 12000)
  );
  if (!r.ok) {
    const detail = await r.text();
    const err: any = new Error("gemini_audio_failed");
    err.status = r.status;
    err.detail = detail.slice(0, 500);
    throw err;
  }
  const data = await r.json();
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text).filter(Boolean).join("\n").trim();
  if (!text) {
    const err: any = new Error("gemini_audio_empty_response");
    err.status = 502;
    throw err;
  }
  return text;
}
