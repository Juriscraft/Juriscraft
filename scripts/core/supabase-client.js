import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = "https://uvldpkeomlzzhivfvkef.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV2bGRwa2VvbWx6emhpdmZ2a2VmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NTc2MDEsImV4cCI6MjExMDMzMzYwMX0.917JdhC6TDdYaHcKH5GBSkPhDu7Txe6F3sfiV233Qno";

export function getAnonymousLibraryId() {
  try {
    let id = localStorage.getItem("jc_lib_anon_id");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("jc_lib_anon_id", id);
    }
    return id;
  } catch {
    return null;
  }
}

// Singleton guard — fixes "Multiple GoTrueClient instances detected" (console warning
// for sb-uvldpkeomlzzhivfvkef-auth-token). Several modules (jls-councils.js,
// jlsc-cabinet-admin.js, jlsc-cabinet-elections.js, jlsc-office-detail.js,
// jlsc-registration-admin.js, jlsc-registration.js, publications-listing.js, plus
// app-main.js itself) each called createJurisCraftClient() independently at module
// load time. Every call targets the same SUPABASE_URL/project ref, so each one spun
// up its own GoTrueClient against the SAME localStorage key — multiple auth clients
// racing to read/write/refresh one session, which is what produced the stuck/frozen
// behavior in screens (like Admin → Site Settings) that gate on auth state. Caching
// the instance here means every caller, in every module that imports this file,
// gets the one shared client. This file is the single shared helper already used
// everywhere; app-bundle.js itself is left untouched — it will pick up this fix the
// next time it's rebuilt from these sources.
let _client = null;

// "Remember Me" off keeps the session in sessionStorage (ends with the tab).
const forget = () => (globalThis.sessionStorage?.getItem("jc-remember") ?? globalThis.localStorage?.getItem("jc-remember")) === "0";
const rememberStorage = {
  getItem: (k) => globalThis.sessionStorage?.getItem(k) ?? (forget() ? null : globalThis.localStorage?.getItem(k)) ?? null,
  setItem: (k, v) => {
    (forget() ? globalThis.localStorage : globalThis.sessionStorage)?.removeItem(k);
    (forget() ? globalThis.sessionStorage : globalThis.localStorage)?.setItem(k, v);
  },
  removeItem: (k) => { globalThis.sessionStorage?.removeItem(k); globalThis.localStorage?.removeItem(k); },
};

export function createJurisCraftClient(anonymousId = null) {
  if (_client) return _client;
  _client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storage: rememberStorage },
    global: {
      headers: anonymousId ? { "x-anon-id": anonymousId } : {},
    },
  });
  return _client;
}
