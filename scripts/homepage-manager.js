// Homepage & Visual Manager
// ---------------------------------------------------------------------------
// Public side : reads `homepage_sections` (public read, RLS) and applies section
//               visibility + order, hero copy/CTAs/SEO, the AI Legal Research
//               status badge, and the Unified Updates Hub (tabbed Blog / Articles /
//               Events / Notices) with the AUTO-HIDE EMPTY CONTENT rule.
// Admin side  : renders the "Homepage & Visual Manager" tab inside Site Settings and
//               saves to `homepage_sections` (writes need private.is_admin() via RLS).
//
// Dependency-free on purpose (plain fetch for public reads; the admin tab borrows the
// app's own Supabase client from window.jcSupabaseClient), so it works even if the
// large app bundle is rebuilt or fails to load. If the table has not been migrated
// yet, DEFAULT_SECTIONS below reproduces the blueprint order, so the page still works.

export const SUPABASE_URL = "https://uvldpkeomlzzhivfvkef.supabase.co";
// Public anon key — the same one already shipped in scripts/core/supabase-client.js.
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV2bGRwa2VvbWx6emhpdmZ2a2VmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NTc2MDEsImV4cCI6MjExMDMzMzYwMX0.917JdhC6TDdYaHcKH5GBSkPhDu7Txe6F3sfiV233Qno";

export const DEFAULT_SECTIONS = [
  { key: "hero",           label: "Hero",                                           is_visible: true,  sort_order: 10, config: {} },
  { key: "audiences",      label: "Audience cards",                                 is_visible: true,  sort_order: 20, config: {} },
  { key: "workspace",      label: "What the Workspace Holds",                       is_visible: true,  sort_order: 30, config: {} },
  { key: "ai_spotlight",   label: "AI Legal Research Spotlight",                    is_visible: true,  sort_order: 40, config: { status_badge: "Live" } },
  { key: "library_search", label: "Pakistan Legal Library Quick Search",            is_visible: true,  sort_order: 50, config: {} },
  { key: "updates",        label: "Updates Hub (Blog, Articles, Events, Notices)",  is_visible: true,  sort_order: 60, config: {} },
  { key: "cta",            label: "Bottom CTA banner",                              is_visible: true,  sort_order: 70, config: {} },
  { key: "gallery",        label: "Photo gallery (optional)",                       is_visible: false, sort_order: 80, config: {} },
];

export const HUB_TABS = ["blog", "articles", "events", "notices"];
export const BADGE_PRESETS = ["Coming Soon", "Beta", "Live"];

// Fix #2 — Home page color tokens & typography sizes. Stored inside the existing
// hero.config JSONB (no new columns). Each bound is [min, max] in px; a blank value
// means "fall back to the 01-base-tokens.css default", so admins can always get back
// to the stock look with one click (Reset).
export const THEME_FONT_BOUNDS = {
  fs_hero:    [28, 72],
  fs_heading: [16, 32],
  fs_body:    [13, 20],
};
export const THEME_COLOR_KEYS = ["accent", "surface", "ink_head", "ink_body"];
export const THEME_FONT_KEYS = Object.keys(THEME_FONT_BOUNDS);

// "Institutional Legal" preset — deep-navy authority + warm parchment/slate surface +
// crisp, high-contrast legibility, paired with the existing Source Serif 4 / Manrope
// typefaces (Fix #3; untouched here, this only sets sizes). One click fills the form;
// nothing is written to homepage_sections until the admin presses the existing Save
// button, so this is exactly as reversible as typing the values in by hand.
export const INSTITUTIONAL_PRESET = {
  accent: "#1E3A8A",
  surface: "#F8FAFC",
  ink_head: "#0F172A",
  ink_body: "#334155",
  fs_hero: "52",
  fs_heading: "28",
  fs_body: "16",
};

// Per-section heading/eyebrow/subtitle overrides. Only sections with a single,
// stable heading in index.html carry a hook (data-hp-heading / data-hp-eyebrow /
// data-hp-sub) — "audiences" (3 independent cards) and "hero" (its own full set of
// fields above) are intentionally excluded. "cta" is the only section with a
// subtitle hook today; the others simply ignore an unsupported "sub" value.
export const SECTION_TEXT_KEYS = ["workspace", "ai_spotlight", "library_search", "updates", "cta", "gallery"];
export const SECTION_TEXT_HAS_SUB = { cta: true };

// ---------- pure helpers (unit-tested) ----------

// Strict #rgb / #rrggbb only — anything else is rejected so it can never reach
// a CSS custom property as unsanitized text (no url(), no javascript:, no calc()).
export function isHexColor(value) {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(value ?? "").trim());
}

// Clamp a typography size to its field's safe bounds; blank/invalid -> "" (use default).
export function clampFontSize(value, key) {
  const bounds = THEME_FONT_BOUNDS[key];
  const raw = String(value ?? "").trim();
  if (!raw || !bounds) return "";
  const n = Number(raw);
  if (!Number.isFinite(n)) return "";
  return String(Math.min(bounds[1], Math.max(bounds[0], Math.round(n))));
}

// Builds the hero.config theme sub-object, dropping anything invalid rather than
// guessing a value — callers apply CSS fallbacks for whatever comes back empty.
export function sanitizeTheme(input) {
  const src = input && typeof input === "object" ? input : {};
  const out = {};
  for (const k of THEME_COLOR_KEYS) { const v = String(src[k] ?? "").trim(); out[k] = isHexColor(v) ? v : ""; }
  for (const k of THEME_FONT_KEYS) out[k] = clampFontSize(src[k], k);
  return out;
}

// Sanitizes one section's {eyebrow, heading, sub} override triple. Blank stays blank
// (safe default = the shipped copy in index.html, never overwritten); cleanText's own
// control-char stripping keeps this as safe as every other admin-entered field.
export function sanitizeSectionText(input) {
  const src = input && typeof input === "object" ? input : {};
  return {
    eyebrow: cleanText(src.eyebrow, 80),
    heading: cleanText(src.heading, 160),
    sub: cleanText(src.sub, 300),
  };
}

// Only relative paths, anchors and http(s)/mailto/tel links are allowed for admin-entered
// CTA links, so a pasted `javascript:` URL can never reach an <a href>.
export function safeHref(value) {
  const v = String(value ?? "").trim();
  if (!v) return "";
  if (/^(\/(?!\/)|#|\?)/.test(v)) return v;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(v)) return v;
  return "";
}

export function cleanText(value, max) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

// Merge DB rows over the defaults. Unknown keys are ignored; a missing row keeps its default.
export function mergeSections(rows) {
  const byKey = new Map((Array.isArray(rows) ? rows : []).map(r => [r?.section_key, r]));
  return DEFAULT_SECTIONS.map(d => {
    const r = byKey.get(d.key);
    if (!r) return { ...d, config: { ...d.config } };
    const cfg = r.config && typeof r.config === "object" && !Array.isArray(r.config) ? r.config : {};
    return {
      key: d.key,
      label: d.label,
      is_visible: typeof r.is_visible === "boolean" ? r.is_visible : d.is_visible,
      sort_order: Number.isFinite(Number(r.sort_order)) ? Number(r.sort_order) : d.sort_order,
      config: { ...d.config, ...cfg },
    };
  }).sort((a, b) => a.sort_order - b.sort_order || a.key.localeCompare(b.key));
}

// Which hub tabs have published content, and whether the hub should exist at all.
export function hubState(counts) {
  if (!counts) return { known: false, tabs: [], hasContent: false };
  const tabs = HUB_TABS.filter(k => Number(counts[k]) > 0);
  return { known: true, tabs, hasContent: tabs.length > 0 };
}

// A section is shown only if the admin left it visible; the hub additionally needs content.
export function isSectionShown(section, hub) {
  if (!section.is_visible) return false;
  if (section.key === "updates") return !!hub?.hasContent;
  return true;
}

export function moveSection(list, key, dir) {
  const arr = list.map(s => ({ ...s }));
  const i = arr.findIndex(s => s.key === key);
  const j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= arr.length) return arr;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  return arr.map((s, idx) => ({ ...s, sort_order: (idx + 1) * 10 }));
}

// ---------- state ----------

let SECTIONS = mergeSections([]);
let HUB_COUNTS = null;

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const section = (key) => SECTIONS.find(s => s.key === key);

// ---------- public rendering ----------

async function fetchSectionsPublic() {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/homepage_sections?select=section_key,is_visible,sort_order,config&order=sort_order.asc`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    });
    if (!res.ok) return null; // table not migrated yet / network — defaults stay in force
    return await res.json();
  } catch (_) { return null; }
}

// Founder's Vision: read-only, uses the published Founder profile (portrait + own words).
async function applyFounder() {
  const box = document.querySelector("[data-hp-founder]"); if (!box) return;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/site_team_members?select=name,image_url,description,site_teams!inner(slug)&site_teams.slug=eq.founding-team&role=eq.Founder&is_published=eq.true&limit=1`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    });
    if (!res.ok) return;
    const [founder] = await res.json();
    const vision = founder?.description?.match(/My vision is[^\n]*/)?.[0];
    if (!founder?.image_url || !vision) return;
    const img = box.querySelector("[data-hp-founder-img]");
    img.src = founder.image_url; img.alt = founder.name;
    box.querySelector("[data-hp-founder-text]").textContent = vision;
    box.querySelector("[data-hp-founder-name]").textContent = `${founder.name}, Founder`;
    box.hidden = false;
  } catch (_) { /* block stays hidden */ }
}

export function applyOrderAndVisibility() {
  const main = $("#home-main"); if (!main) return;
  const hub = hubState(HUB_COUNTS);
  SECTIONS.forEach(s => {
    const el = main.querySelector(`[data-hp-section="${s.key}"]`); if (!el) return;
    main.appendChild(el); // appending in sorted order = reordering
    const shown = isSectionShown(s, hub);
    el.hidden = !shown;
    el.classList.toggle("hp-hidden", !shown);
  });
  // keep the article reader modal as the last child; it is not a homepage section
  const modal = $("#jc-pub-article-modal"); if (modal) main.appendChild(modal);
}

function setMeta(selector, attr, value) {
  document.querySelectorAll(selector).forEach(m => m.setAttribute(attr, value));
}

export function applyHeroAndSeo() {
  const h = section("hero")?.config || {};
  const set = (id, text) => { const el = document.getElementById(id); if (el && text) el.textContent = text; };
  set("site-hero-eyebrow", cleanText(h.badge, 120));
  set("site-hero-heading", cleanText(h.headline, 160));
  set("site-hero-subtext", cleanText(h.subheadline, 420));
  [["site-hero-cta", h.cta1_label, h.cta1_href], ["site-hero-cta2", h.cta2_label, h.cta2_href]].forEach(([id, label, href]) => {
    const a = document.getElementById(id); if (!a) return;
    if (cleanText(label, 60)) a.textContent = cleanText(label, 60);
    const ok = safeHref(href); if (ok) a.setAttribute("href", ok);
  });
  const title = cleanText(h.seo_title, 70), desc = cleanText(h.seo_description, 170);
  if (title) {
    document.title = title;
    const t = $("#meta-title"); if (t) t.textContent = title;
    setMeta('meta[property="og:title"], meta[name="twitter:title"]', "content", title);
  }
  if (desc) setMeta('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]', "content", desc);
  try {
    const ld = $("#jc-jsonld");
    if (ld && (title || desc)) {
      const j = JSON.parse(ld.textContent);
      if (title) j.name = title;
      if (desc) j.description = desc;
      ld.textContent = JSON.stringify(j);
    }
  } catch (_) {}
}

// Preset badge text maps to a tone so "Coming Soon" / "Beta" / "Live" (or a
// lowercase/odd-cased variant of them) get real color coding instead of all
// looking the same; any custom text the admin types falls back to the
// neutral tone rather than being left unstyled.
const BADGE_TONES = { "coming soon": "warn", "beta": "accent", "live": "ok" };
export function applyAiBadge() {
  const badge = cleanText(section("ai_spotlight")?.config?.status_badge, 24);
  const tone = BADGE_TONES[badge.toLowerCase()] || "neutral";
  document.querySelectorAll("[data-hp-ai-badge]").forEach(el => {
    el.textContent = badge;
    el.hidden = !badge;
    el.dataset.tone = tone;
    el.setAttribute("role", "status");
  });
}

// Applies the admin's saved theme (hero.config, sanitized) as CSS custom properties
// on :root. Anything missing/invalid is removed rather than set, so
// styles/homepage-theme-tokens.css's own var(--hp-x, var(--base-token)) fallback
// takes over cleanly — this never writes raw admin text into a style/attribute
// beyond a validated hex string or a clamped integer.
export function applyThemeTokens() {
  const root = document.documentElement; if (!root?.style) return;
  const theme = sanitizeTheme(section("hero")?.config || {});
  const set = (prop, value, suffix = "") => {
    if (value) root.style.setProperty(prop, value + suffix); else root.style.removeProperty(prop);
  };
  set("--hp-accent", theme.accent);
  set("--hp-surface", theme.surface);
  set("--hp-ink-head", theme.ink_head);
  set("--hp-ink-body", theme.ink_body);
  set("--hp-fs-hero", theme.fs_hero, "px");
  set("--hp-fs-heading", theme.fs_heading, "px");
  set("--hp-fs-body", theme.fs_body, "px");
}

// Applies each section's saved {eyebrow, heading, sub} override onto its
// data-hp-eyebrow/data-hp-heading/data-hp-sub hook in index.html. A blank/missing
// value is left completely alone, so the shipped copy in the HTML is always the
// safe default — this never needs an "else set back to X" branch.
export function applySectionText() {
  SECTION_TEXT_KEYS.forEach(key => {
    const t = sanitizeSectionText(section(key)?.config);
    const eyebrowEl = document.querySelector(`[data-hp-eyebrow="${key}"]`);
    if (eyebrowEl && t.eyebrow) eyebrowEl.textContent = t.eyebrow;
    const headingEl = document.querySelector(`[data-hp-heading="${key}"]`);
    if (headingEl && t.heading) headingEl.textContent = t.heading;
    if (SECTION_TEXT_HAS_SUB[key]) {
      const subEl = document.querySelector(`[data-hp-sub="${key}"]`);
      if (subEl && t.sub) subEl.textContent = t.sub;
    }
  });
}

function applyAll() { applyOrderAndVisibility(); applyHeroAndSeo(); applyAiBadge(); applyThemeTokens(); applySectionText(); }

// ---------- Unified Updates Hub ----------

function readHubCounts() {
  const map = { blog: "jc-pub-blog-grid", articles: "jc-pub-articles-grid", events: "jc-pub-events-grid", notices: "jc-pub-notices-grid" };
  const counts = {};
  for (const [k, id] of Object.entries(map)) {
    const g = document.getElementById(id);
    // A grid that never reported (load failed) counts as empty — never show a placeholder.
    counts[k] = g ? Number(g.dataset.count || 0) : 0;
  }
  return counts;
}

export function showHubTab(key) {
  document.querySelectorAll("[data-hp-tab]").forEach(b => {
    const on = b.dataset.hpTab === key;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    b.classList.toggle("is-active", on);
  });
  document.querySelectorAll("[data-hp-panel]").forEach(p => { p.hidden = p.dataset.hpPanel !== key; });
}

function syncHub() {
  HUB_COUNTS = readHubCounts();
  const hub = hubState(HUB_COUNTS);
  document.querySelectorAll("[data-hp-tab]").forEach(b => { b.hidden = !hub.tabs.includes(b.dataset.hpTab); });
  document.querySelectorAll("[data-hp-panel]").forEach(p => { if (!hub.tabs.includes(p.dataset.hpPanel)) p.hidden = true; });
  const current = document.querySelector("[data-hp-tab][aria-selected='true']")?.dataset.hpTab;
  if (hub.hasContent) showHubTab(hub.tabs.includes(current) ? current : hub.tabs[0]);
  applyOrderAndVisibility();
}

function bindHubTabs() {
  const list = $("[data-hp-tablist]"); if (!list || list.dataset.bound) return;
  list.dataset.bound = "1";
  list.addEventListener("click", (e) => { const b = e.target.closest("[data-hp-tab]"); if (b) showHubTab(b.dataset.hpTab); });
  list.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tabs = [...list.querySelectorAll("[data-hp-tab]")].filter(b => !b.hidden); if (!tabs.length) return;
    const i = tabs.findIndex(b => b === document.activeElement);
    let n = i;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    if (e.key === "Home") n = 0;
    if (e.key === "End") n = tabs.length - 1;
    e.preventDefault(); tabs[n].focus(); showHubTab(tabs[n].dataset.hpTab);
  });
}

// ---------- Library quick search ----------

function bindLibrarySearch() {
  const form = $("#hp-lib-form"); if (!form || form.dataset.bound) return;
  form.dataset.bound = "1";
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = cleanText($("#hp-lib-q")?.value, 120);
    location.href = "/legal-research" + (q ? "?q=" + encodeURIComponent(q) : "") + "#statutes";
  });
}

// ---------- Admin: "Homepage & Visual Manager" tab ----------

let ADMIN_DRAFT = null;
let ADMIN_COUNTS = null;

function adminClient() { return window.jcSupabaseClient || null; }

async function adminLoad() {
  const sb = adminClient();
  let rows = null;
  if (sb) {
    const r = await sb.from("homepage_sections").select("*");
    if (!r.error) rows = r.data;
  }
  if (!rows) rows = await fetchSectionsPublic();
  ADMIN_DRAFT = mergeSections(rows);
  ADMIN_COUNTS = null;
  if (sb) {
    try {
      const r = await sb.from("news_articles").select("content_type").not("published_at", "is", null);
      if (!r.error) {
        const c = { blog: 0, articles: 0, events: 0, notices: 0 };
        (r.data || []).forEach(x => {
          if (x.content_type === "blog") c.blog++;
          else if (x.content_type === "article") c.articles++;
          else if (x.content_type === "event") c.events++;
          else if (x.content_type === "notice" || x.content_type === "announcement") c.notices++;
        });
        ADMIN_COUNTS = c;
      }
    } catch (_) {}
  }
}

function field(id, label, value, { max = 200, textarea = false, placeholder = "", list = "" } = {}) {
  const v = esc(value ?? "");
  const control = textarea
    ? `<textarea class="input" id="${id}" rows="3" maxlength="${max}" placeholder="${esc(placeholder)}">${v}</textarea>`
    : `<input class="input" id="${id}" maxlength="${max}" value="${v}" placeholder="${esc(placeholder)}"${list ? ` list="${list}"` : ""}>`;
  return `<div class="field-group"><label for="${id}" style="display:block;font-size:12.5px;color:var(--muted);margin-bottom:4px">${esc(label)}</label>${control}</div>`;
}

// One color control: a native <input type=color> picker synced with a text field
// (so an admin can paste a hex too), plus a "Reset to default" button that clears
// both — clearing falls back to the base token via styles/homepage-theme-tokens.css.
function colorField(key, label, value) {
  const v = isHexColor(value) ? value : "";
  return `<div class="field-group" data-hp-theme-color="${key}">
    <label style="display:block;font-size:12.5px;color:var(--muted);margin-bottom:4px">${esc(label)}</label>
    <div style="display:flex;align-items:center;gap:8px">
      <input type="color" class="hp-theme-swatch" data-hp-color-pick="${key}" value="${v || "#000000"}" aria-label="${esc(label)} picker">
      <input type="text" class="input" data-hp-color-text="${key}" maxlength="7" placeholder="Default" value="${esc(v)}" style="flex:1;font-family:monospace">
      <button type="button" class="btn btn-ghost btn-sm" data-hp-color-reset="${key}">Reset to default</button>
    </div>
  </div>`;
}

// One typography control: a bounded number input (px) + Reset, same "blank = default" rule.
function sizeField(key, label, value) {
  const [min, max] = THEME_FONT_BOUNDS[key];
  const v = clampFontSize(value, key);
  return `<div class="field-group" data-hp-theme-size="${key}">
    <label style="display:block;font-size:12.5px;color:var(--muted);margin-bottom:4px">${esc(label)} (${min}–${max}px)</label>
    <div style="display:flex;align-items:center;gap:8px">
      <input type="number" class="input" min="${min}" max="${max}" step="1" data-hp-size="${key}" value="${v}" placeholder="Default" style="max-width:120px">
      <button type="button" class="btn btn-ghost btn-sm" data-hp-size-reset="${key}">Reset to default</button>
    </div>
  </div>`;
}

function renderAdmin(root) {
  const hero = ADMIN_DRAFT.find(s => s.key === "hero").config;
  const theme = sanitizeTheme(hero);
  const ai = ADMIN_DRAFT.find(s => s.key === "ai_spotlight").config;
  const rows = ADMIN_DRAFT.map((s, i) => {
    const note = s.key === "updates"
      ? `<div class="panel-sub" style="margin:2px 0 0;font-size:12px">${ADMIN_COUNTS
          ? `Published now — Blog ${ADMIN_COUNTS.blog} · Articles ${ADMIN_COUNTS.articles} · Events ${ADMIN_COUNTS.events} · Notices ${ADMIN_COUNTS.notices}. Tabs with 0 items hide automatically; with all 4 at 0 the whole section is hidden.`
          : "Tabs with 0 published items hide automatically; with all 4 empty the whole section is hidden."}</div>`
      : "";
    // Per-section copy override, inline under the row — only for sections that
    // have a single stable heading hook in index.html (see SECTION_TEXT_KEYS).
    const text = SECTION_TEXT_KEYS.includes(s.key) ? sanitizeSectionText(s.config) : null;
    const secField = (sub, label, value, max, textarea) => `<div class="field-group">
      <label style="display:block;font-size:12.5px;color:var(--muted);margin-bottom:4px">${esc(label)}</label>
      ${textarea
        ? `<textarea class="input" rows="2" maxlength="${max}" placeholder="Keep built-in text" data-hm-sec-text="${s.key}:${sub}">${esc(value)}</textarea>`
        : `<input class="input" maxlength="${max}" placeholder="Keep built-in text" value="${esc(value)}" data-hm-sec-text="${s.key}:${sub}">`}
    </div>`;
    const textControls = text ? `<div class="field-row" style="margin-top:8px">
        ${secField("eyebrow", "Eyebrow / kicker", text.eyebrow, 80)}
        ${secField("heading", "Heading", text.heading, 160)}
        ${SECTION_TEXT_HAS_SUB[s.key] ? secField("sub", "Subtitle", text.sub, 300, true) : ""}
      </div>` : "";
    return `<div class="hm-row" data-hm-key="${s.key}" style="padding:10px 0;border-bottom:1px solid var(--border)">
      <div style="display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:center">
        <div style="display:flex;flex-direction:column;gap:2px">
          <button type="button" class="btn btn-ghost btn-sm" data-hm-move="up" data-hm-key="${s.key}" ${i === 0 ? "disabled" : ""} aria-label="Move ${esc(s.label)} up">↑</button>
          <button type="button" class="btn btn-ghost btn-sm" data-hm-move="down" data-hm-key="${s.key}" ${i === ADMIN_DRAFT.length - 1 ? "disabled" : ""} aria-label="Move ${esc(s.label)} down">↓</button>
        </div>
        <div><div style="font-weight:600;font-size:14px">${i + 1}. ${esc(s.label)}</div>${note}</div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer"><input type="checkbox" data-hm-visible="${s.key}" ${s.is_visible ? "checked" : ""}> Visible</label>
      </div>
      ${textControls}
    </div>`;
  }).join("");

  root.innerHTML = `<div data-ss-ignore>
    <div class="ss-section-head"><h3>Home Page</h3><p>One place for everything on the public homepage: hero and section copy, SEO, colors, typography, and which sections show, in what order. Changes go live when you press Save here.</p></div>

    <div style="display:flex;justify-content:flex-end;margin-bottom:4px">
      <button type="button" class="btn btn-ghost btn-sm" id="hm-reset-text">Reset text to default</button>
    </div>

    <div class="ss-card">
      <h4>Hero section</h4>
      ${field("hm-hero-badge", "Top badge", hero.badge, { max: 120, placeholder: "e.g. Legal Practice, Research & Law Student Councils · Pakistan" })}
      ${field("hm-hero-headline", "Headline", hero.headline, { max: 160 })}
      ${field("hm-hero-sub", "Subheadline", hero.subheadline, { max: 420, textarea: true })}
      <div class="field-row">
        ${field("hm-cta1-label", "Button 1 text", hero.cta1_label, { max: 60 })}
        ${field("hm-cta1-href", "Button 1 link (e.g. /signup)", hero.cta1_href, { max: 300 })}
      </div>
      <div class="field-row">
        ${field("hm-cta2-label", "Button 2 text", hero.cta2_label, { max: 60 })}
        ${field("hm-cta2-href", "Button 2 link (e.g. /law-students-councils)", hero.cta2_href, { max: 300 })}
      </div>
      <p class="panel-sub" style="margin-top:2px">Leave a field blank to keep the built-in wording. Links must start with / or # or https://.</p>
    </div>

    <div class="ss-card">
      <h4>Homepage SEO</h4>
      ${field("hm-seo-title", "SEO title (about 50–60 characters)", hero.seo_title, { max: 70 })}
      ${field("hm-seo-desc", "SEO meta description (about 150–160 characters)", hero.seo_description, { max: 170, textarea: true })}
    </div>

    <div class="ss-card">
      <h4>AI Legal Research status badge</h4>
      <datalist id="hm-badge-list">${BADGE_PRESETS.map(b => `<option value="${esc(b)}"></option>`).join("")}</datalist>
      ${field("hm-ai-badge", "Badge text (Coming Soon, Beta, Live — or your own; blank hides the badge)", ai.status_badge, { max: 24, list: "hm-badge-list" })}
    </div>

    <div class="ss-card">
      <h4>Home page colors &amp; typography</h4>
      <p class="panel-sub" style="margin-top:-4px">Leave any field blank (or press Reset) to keep JurisCraft's built-in look. Colors apply in both Light and Dark mode as an accent layer; typography sizes affect the hero title, section headings and body text on the homepage only.</p>
      <div class="field-row">
        ${colorField("accent", "Accent / primary color", theme.accent)}
        ${colorField("surface", "Surface / card tint", theme.surface)}
      </div>
      <div class="field-row">
        ${colorField("ink_head", "Heading text color", theme.ink_head)}
        ${colorField("ink_body", "Body text color", theme.ink_body)}
      </div>
      <div class="field-row">
        ${sizeField("fs_hero", "Hero title size", theme.fs_hero)}
        ${sizeField("fs_heading", "Section heading size", theme.fs_heading)}
        ${sizeField("fs_body", "Body text size", theme.fs_body)}
      </div>
    </div>

    <div class="ss-card">
      <h4>Sections — visibility, order &amp; copy</h4>
      <p class="panel-sub" style="margin-top:-4px">Use the arrows to reorder. Unticking “Visible” hides a section from the public homepage. Where a section has its own eyebrow/heading (and the CTA banner's subtitle), leave the field blank to keep the built-in wording. The footer is always shown.</p>
      <div id="hm-rows">${rows}</div>
    </div>

    <div style="display:flex;gap:10px;align-items:center;margin-top:14px">
      <button type="button" class="btn btn-primary" id="hm-save">Save homepage changes</button>
      <span id="hm-msg" class="panel-sub" role="status" aria-live="polite"></span>
    </div>
  </div>`;
  root.dataset.ready = "1";
}

function readAdminForm() {
  const v = (id) => document.getElementById(id)?.value ?? "";
  const next = ADMIN_DRAFT.map(s => ({ ...s, config: { ...s.config } }));
  document.querySelectorAll("[data-hm-visible]").forEach(cb => {
    const s = next.find(x => x.key === cb.dataset.hmVisible); if (s) s.is_visible = cb.checked;
  });
  const hero = next.find(s => s.key === "hero");
  const errors = [];
  const link = (id, label) => {
    const raw = v(id).trim(); if (!raw) return "";
    const ok = safeHref(raw); if (!ok) errors.push(`${label}: use a link starting with /, # or https://`);
    return ok;
  };
  hero.config = {
    badge: cleanText(v("hm-hero-badge"), 120),
    headline: cleanText(v("hm-hero-headline"), 160),
    subheadline: cleanText(v("hm-hero-sub"), 420),
    cta1_label: cleanText(v("hm-cta1-label"), 60), cta1_href: link("hm-cta1-href", "Button 1 link"),
    cta2_label: cleanText(v("hm-cta2-label"), 60), cta2_href: link("hm-cta2-href", "Button 2 link"),
    seo_title: cleanText(v("hm-seo-title"), 70),
    seo_description: cleanText(v("hm-seo-desc"), 170),
  };
  next.find(s => s.key === "ai_spotlight").config.status_badge = cleanText(v("hm-ai-badge"), 24);

  // Theme tokens: read straight from the live form controls (not by id, since color/size
  // fields are repeated per key) and run every value through sanitizeTheme — a bad hex or
  // out-of-range size is silently dropped to "default" rather than rejected as an error,
  // since these are cosmetic and a typo shouldn't block saving the rest of the page.
  const rawTheme = {};
  document.querySelectorAll("[data-hp-color-text]").forEach(el => { rawTheme[el.dataset.hpColorText] = el.value; });
  document.querySelectorAll("[data-hp-size]").forEach(el => { rawTheme[el.dataset.hpSize] = el.value; });
  Object.assign(hero.config, sanitizeTheme(rawTheme));

  // Per-section copy overrides: each control's data-hm-sec-text is "key:field"
  // (e.g. "cta:heading"); group by key, sanitize, and merge into that section's config.
  const rawSectionText = {};
  document.querySelectorAll("[data-hm-sec-text]").forEach(el => {
    const [key, sub] = el.dataset.hmSecText.split(":");
    (rawSectionText[key] ||= {})[sub] = el.value;
  });
  for (const key of SECTION_TEXT_KEYS) {
    const s = next.find(x => x.key === key); if (!s) continue;
    Object.assign(s.config, sanitizeSectionText(rawSectionText[key] || {}));
  }
  return { next, errors };
}

async function adminSave() {
  const msg = $("#hm-msg"), btn = $("#hm-save");
  const sb = adminClient();
  if (!sb) { if (msg) msg.textContent = "Admin session is not ready yet — please reload and try again."; return; }
  const { next, errors } = readAdminForm();
  if (errors.length) { if (msg) msg.textContent = errors.join(" · "); return; }
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Saving…";
  try {
    const { data: u } = await sb.auth.getUser();
    const now = new Date().toISOString();
    const rows = next.map(s => ({
      section_key: s.key, label: s.label, is_visible: s.is_visible, sort_order: s.sort_order,
      config: s.config, updated_at: now, updated_by: u?.user?.id ?? null,
    }));
    const r = await sb.from("homepage_sections").upsert(rows, { onConflict: "section_key" });
    if (r.error) throw r.error;
    ADMIN_DRAFT = next; SECTIONS = next;
    applyAll();
    if (msg) msg.textContent = "Saved and live.";
  } catch (err) {
    const m = String(err?.message || err || "");
    if (msg) msg.textContent = /relation .*homepage_sections|does not exist|schema cache/i.test(m)
      ? "The homepage_sections table is missing — run the 20261218090000_homepage_sections_manager.sql migration in the Supabase SQL Editor first."
      : /row-level security|permission/i.test(m) ? "Only a platform Admin can change the homepage." : "Could not save: " + m;
  } finally { if (btn) btn.disabled = false; }
}

async function mountAdmin(root) {
  if (root.dataset.ready === "1" || root.dataset.loading === "1") return;
  root.dataset.loading = "1";
  root.innerHTML = `<div class="state-msg">Loading…</div>`;
  try { await adminLoad(); renderAdmin(root); } finally { delete root.dataset.loading; }
}

function bindAdminEvents() {
  document.addEventListener("click", (e) => {
    const mv = e.target.closest("[data-hm-move]");
    if (mv && ADMIN_DRAFT) {
      const { next } = readAdminForm();
      ADMIN_DRAFT = moveSection(next, mv.dataset.hmKey, mv.dataset.hmMove === "up" ? -1 : 1);
      const root = $("#hm-root"); if (root) renderAdmin(root);
      return;
    }
    if (e.target.closest("#hm-save")) adminSave();

    if (e.target.closest("#hm-reset-text")) {
      // Clears every text field (hero copy/CTAs/SEO + per-section eyebrow/heading/sub)
      // back to blank — i.e. back to the safe, shipped default — without touching the
      // separately-reset colors, typography sizes, visibility or order.
      document.querySelectorAll(
        "#hm-hero-badge, #hm-hero-headline, #hm-hero-sub, #hm-cta1-label, #hm-cta1-href, " +
        "#hm-cta2-label, #hm-cta2-href, #hm-seo-title, #hm-seo-desc, [data-hm-sec-text]"
      ).forEach(el => { el.value = ""; });
      return;
    }

    const colorReset = e.target.closest("[data-hp-color-reset]");
    if (colorReset) {
      const key = colorReset.dataset.hpColorReset;
      const wrap = colorReset.closest("[data-hp-theme-color]");
      const text = wrap?.querySelector("[data-hp-color-text]"); if (text) text.value = "";
      const pick = wrap?.querySelector("[data-hp-color-pick]"); if (pick) pick.value = "#000000";
      return;
    }
    const sizeReset = e.target.closest("[data-hp-size-reset]");
    if (sizeReset) {
      const wrap = sizeReset.closest("[data-hp-theme-size]");
      const num = wrap?.querySelector("[data-hp-size]"); if (num) num.value = "";
      return;
    }
  });
  // Keep each color's swatch and its text field in sync in both directions.
  document.addEventListener("input", (e) => {
    const pick = e.target.closest("[data-hp-color-pick]");
    if (pick) {
      const wrap = pick.closest("[data-hp-theme-color]");
      const text = wrap?.querySelector("[data-hp-color-text]"); if (text) text.value = pick.value;
      return;
    }
    const text = e.target.closest("[data-hp-color-text]");
    if (text && isHexColor(text.value)) {
      const wrap = text.closest("[data-hp-theme-color]");
      const pick = wrap?.querySelector("[data-hp-color-pick]"); if (pick) pick.value = text.value;
    }
  });
  // The Site Settings panel is rendered by the main app; mount whenever our slot appears.
  new MutationObserver(() => { const root = $("#hm-root"); if (root && root.dataset.ready !== "1" && root.dataset.loading !== "1") mountAdmin(root); })
    .observe(document.body, { childList: true, subtree: true });
}

// ---------- boot ----------

export async function initHomepageManager() {
  bindHubTabs();
  bindLibrarySearch();
  applyFounder();
  applyAll(); // defaults first: correct order / hidden gallery immediately, even before the fetch
  window.addEventListener("jc:publications-loaded", syncHub);
  // Called by the app after it applies Site Settings, so Homepage Manager copy/SEO wins over the legacy fields.
  window.jcHomepageAfterSettings = () => { applyHeroAndSeo(); };
  bindAdminEvents();
  const rows = await fetchSectionsPublic();
  if (rows) { SECTIONS = mergeSections(rows); applyAll(); }
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initHomepageManager());
  else initHomepageManager();
}
