import { createJurisCraftClient, getAnonymousLibraryId } from "./supabase-client.js";

const anonymousId = getAnonymousLibraryId();
window.jcSupabase = createJurisCraftClient(anonymousId);
