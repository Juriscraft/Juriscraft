// ai_fallback.ts
// Shared by ai-services and legal-tools edge functions (duplicated in each deployment —
// Supabase Edge Functions don't share files across functions at runtime).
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
