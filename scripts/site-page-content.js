export const SITE_PAGE_HOOKS = Object.freeze({
  "my-teams": Object.freeze(["hero", "directory-heading"]),
  "law-students-councils": Object.freeze(["hero"]),
});

export function cleanPageCopy(value, maxLength) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .slice(0, maxLength);
}

export function applyPageSectionRows(doc, pageKey, rows) {
  const allowedSections = SITE_PAGE_HOOKS[pageKey];
  if (!allowedSections || !doc?.querySelectorAll) return;
  const byKey = new Map((Array.isArray(rows) ? rows : []).map((row) => [row.section_key, row]));

  doc.querySelectorAll("[data-site-section]").forEach((section) => {
    const sectionKey = section.getAttribute("data-site-section");
    if (!allowedSections.includes(sectionKey)) return;
    const config = byKey.get(sectionKey);
    // Public RLS returns only visible sections. A missing row therefore means
    // hidden, but only after a successful load; a failed request leaves defaults.
    section.hidden = !config || config.is_visible !== true;
    if (!config) return;

    for (const field of ["eyebrow", "heading", "body"]) {
      const target = section.querySelector(`[data-site-field="${field}"]`);
      const value = cleanPageCopy(config[field], field === "body" ? 2000 : field === "heading" ? 180 : 120);
      if (target && value.trim()) target.textContent = value;
    }
  });
}

export async function loadPublicSitePageContent({ doc = globalThis.document, client = globalThis.window?.jcSupabase } = {}) {
  const pageKey = doc?.body?.dataset?.sitePage;
  if (!SITE_PAGE_HOOKS[pageKey] || !client) return;
  const { data, error } = await client
    .from("site_page_sections")
    .select("page_key,section_key,is_visible,eyebrow,heading,body")
    .eq("page_key", pageKey)
    .eq("is_visible", true)
    .order("section_key", { ascending: true });
  if (error || !Array.isArray(data)) return;
  applyPageSectionRows(doc, pageKey, data);
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  loadPublicSitePageContent();
}
