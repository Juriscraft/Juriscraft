// Shared renderer for the standalone publication-type pages (blog.html, articles.html,
// events.html, notices.html). Each page calls window.renderPublicationsListing(config)
// with its own content_type(s), grid element id and empty-state text — same Supabase
// query/RLS contract as the homepage sections in app-main.js (news_articles_select_
// published_or_owner already restricts anonymous SELECT to published_at IS NOT NULL),
// just given a full page and its own card design instead of a cramped homepage strip.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";

const SUPABASE_URL = "https://uvldpkeomlzzhivfvkef.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV2bGRwa2VvbWx6emhpdmZ2a2VmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NTc2MDEsImV4cCI6MjExMDMzMzYwMX0.917JdhC6TDdYaHcKH5GBSkPhDu7Txe6F3sfiV233Qno";
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

export async function renderPublicationsListing({ types, gridId, emptyText, isEvents }) {
  const grid = document.getElementById(gridId);
  if (!grid) return;
  grid.innerHTML = `<div class="pl-state">Loading…</div>`;
  const { data, error } = await supabase.from("news_articles")
    .select("id,title,slug,excerpt,cover_image,published_at,event_date,event_location")
    .in("content_type", types)
    .order(isEvents ? "event_date" : "published_at", { ascending: !!isEvents })
    .limit(60);
  if (error) { grid.innerHTML = `<div class="pl-empty">${esc(emptyText)}</div>`; return; }
  if (!data || !data.length) { grid.innerHTML = `<div class="pl-empty">${esc(emptyText)}</div>`; return; }
  grid.innerHTML = data.map(a => {
    const href = "/publications/" + esc(a.slug || "");
    const dateLine = isEvents && a.event_date
      ? `${new Date(a.event_date).toLocaleString()}${a.event_location ? " · " + esc(a.event_location) : ""}`
      : (a.published_at ? new Date(a.published_at).toLocaleDateString() : "");
    return `
    <a class="pl-card" href="${href}">
      ${a.cover_image ? `<div class="pl-card-img" style="background-image:url('${esc(a.cover_image)}')"></div>` : `<div class="pl-card-img pl-card-img-blank"></div>`}
      <div class="pl-card-body">
        <div class="pl-card-date">${dateLine}</div>
        <div class="pl-card-title">${esc(a.title)}</div>
        <div class="pl-card-excerpt">${esc(a.excerpt || "")}</div>
        <span class="pl-card-link">Read more &rarr;</span>
      </div>
    </a>`;
  }).join("");
}
window.renderPublicationsListing = renderPublicationsListing;
