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

export function createJurisCraftClient(anonymousId = null) {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
    global: {
      headers: anonymousId ? { "x-anon-id": anonymousId } : {},
    },
  });
}
