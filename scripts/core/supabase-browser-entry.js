import { createJurisCraftClient, getAnonymousLibraryId, SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-client.js";

const anonymousId = getAnonymousLibraryId();
window.jcSupabase = createJurisCraftClient(anonymousId);
window.jcSupabaseAnonKey = SUPABASE_ANON_KEY;
window.jcSupabaseFunctionsUrl = `${SUPABASE_URL}/functions/v1`;
