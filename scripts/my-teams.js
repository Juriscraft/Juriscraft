import { findTeamByRoute, teamRoutePath, topLevelTeams } from "./team-directory-utils.js";

const supabase = window.jcSupabase;
const tabs = document.getElementById('team-tabs');
const content = document.getElementById('team-content');
const status = document.getElementById('my-teams-status');
let teams = [];
let activeTeam = 0;
let activeMember = 0;
let routeUnavailable = false;

// Menu links (/my-teams#...) follow the JLSC Constitution: a team slug, or one tier of councils.
const tier = (number) => (team) => (team.title || '').startsWith(`Tier ${number}:`);
const GROUPS = {
  'founding-team': (team) => team.slug === 'founding-team',
  'national-council': (team) => team.slug === 'national-council',
  'provincial-councils': (team) => !team.parent_team_id && tier(2)(team),
  'divisional-councils': (team) => !team.parent_team_id && tier(3)(team),
  'local-units': (team) => !team.parent_team_id && tier(4)(team),
  'campus-councils': (team) => !team.parent_team_id && tier(5)(team),
  'core-teams': (team) => !team.parent_team_id && team.slug.startsWith('core-'),
};
// Links published before the menu was renamed.
const OLD_HASHES = {
  'founders-co-founders': 'founding-team',
  'founder-cabinets': 'founding-team',
  'national-wide-cabinets': 'national-council',
  'province-wise-cabinets': 'provincial-councils',
  'province-chapters': 'provincial-councils',
  'tehsil-level-cabinets': 'local-units',
};

function applyLocation() {
  const segments = window.location.pathname.split('/').filter(Boolean);
  if (segments[0] === 'teams' && (segments.length === 2 || segments.length === 3)) {
    let slugs;
    try { slugs = segments.slice(1).map((segment) => decodeURIComponent(segment)); }
    catch { slugs = []; }
    const selected = slugs.length === 1
      ? findTeamByRoute(teams, { teamSlug: slugs[0] })
      : slugs.length === 2 ? findTeamByRoute(teams, { parentSlug: slugs[0], teamSlug: slugs[1] }) : null;
    routeUnavailable = !selected;
    activeTeam = selected ? teams.findIndex((team) => team.id === selected.id) : 0;
    activeMember = 0;
    renderTabs();
    renderTeam();
    if (routeUnavailable) status.textContent = 'This Team is not published or could not be found.';
    return;
  }
  routeUnavailable = false;
  const hash = window.location.hash.slice(1);
  const key = OLD_HASHES[hash] || hash;
  const matches = GROUPS[key] || ((team) => team.slug === key);
  const roots = topLevelTeams(teams);
  const chosen = key ? roots.find(matches) : roots[0];
  const index = chosen ? teams.findIndex((team) => team.id === chosen.id) : -1;
  activeTeam = index < 0 ? 0 : index;
  activeMember = 0;
  renderTabs();
  renderTeam();
}

function setSiteBranding(settings = {}) {
  const image = document.getElementById('site-logo-img');
  const fallback = document.getElementById('site-wordmark-text');
  const url = settings.logo_url || settings.logo_dark_url;
  if (fallback && settings.site_title) fallback.innerHTML = escapeHtml(settings.site_title);
  if (image && url) { image.src = url; image.alt = settings.site_title || 'JurisCraft Pakistan'; image.style.display = 'block'; if (fallback) fallback.style.display = 'none'; }
}

function initNavigation() {
  const nav = document.getElementById('site-navlinks');
  document.querySelectorAll('.jc-nav .dd-wrap > a').forEach((link) => link.addEventListener('click', (event) => {
    const menu = link.parentElement.querySelector('.dd-menu');
    if (!menu) return;
    event.preventDefault();
    document.querySelectorAll('.jc-nav .dd-menu.show').forEach((item) => { if (item !== menu) item.classList.remove('show'); });
    menu.classList.toggle('show');
  }));
  document.addEventListener('click', (event) => { if (!event.target.closest('.jc-nav')) document.querySelectorAll('.jc-nav .dd-menu.show').forEach((item) => item.classList.remove('show')); });
  window.toggleMobileNav = (event) => { event?.preventDefault(); nav?.classList.toggle('show'); return false; };
}

async function loadSiteBranding() {
  if (!supabase) return;
  const { data, error } = await supabase.from('site_settings').select('logo_url,logo_dark_url,site_title').eq('id', 1).maybeSingle();
  if (!error) setSiteBranding(data || {});
}

const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'JC';

// description holds "location · email" (optionally " · phone" too) on the
// first line, then the bio after a blank line (see jtmBuildDescription /
// jtmFindRowData in app-main.js -- there is no separate email/phone/institution
// column, so the public page parses it the same way). Phone is detected by
// shape (digits/+/-/spaces only), not position, so existing two-bit
// "location · email" records (no phone) parse exactly as before.
const PHONE_PATTERN = /^[+0-9][0-9\-\s]{6,}$/;
function parseMemberMeta(description = '') {
  const parts = (description || '').split('\n\n');
  const metaLine = parts[0] || '';
  const bio = parts.slice(1).join('\n\n').trim();
  const metaBits = metaLine.split(' · ').map((bit) => bit.trim()).filter(Boolean);
  const email = metaBits.find((bit) => bit.includes('@')) || '';
  const phone = metaBits.find((bit) => bit !== email && PHONE_PATTERN.test(bit)) || '';
  const location = metaBits.filter((bit) => bit && bit !== email && bit !== phone).join(' · ');
  return { location, email, phone, bio };
}

// Bio can be one flat paragraph (old behaviour, unchanged) or can contain its
// own subsection headings -- any standalone line ending in ":" (e.g.
// "Professional Experience / Expertise:") starts a new named section; every
// paragraph before the first such heading is "About Me". A paragraph whose
// every line starts with "-" or "•" renders as a bullet list. This is purely
// additive: a bio with no heading-shaped lines still renders as a single
// "About Me" paragraph exactly as before.
function parseBioSections(bio = '') {
  if (!bio) return [];
  const blocks = bio.split(/\n\n+/);
  const sections = [];
  let current = null;
  blocks.forEach((block) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return;
    const [first, ...rest] = lines;
    const isHeading = first.length <= 80 && /:$/.test(first) && !/^[-•]/.test(first);
    if (isHeading) {
      current = { heading: first.slice(0, -1).trim(), paragraphs: [] };
      sections.push(current);
      if (rest.length) current.paragraphs.push(rest);
    } else {
      if (!current) { current = { heading: 'About Me', paragraphs: [] }; sections.push(current); }
      current.paragraphs.push(lines);
    }
  });
  return sections;
}

function renderBioParagraph(lines) {
  const isBulleted = lines.every((line) => /^[-•]\s+/.test(line));
  if (isBulleted) return `<ul class="team-about-list">${lines.map((line) => `<li>${escapeHtml(line.replace(/^[-•]\s+/, ''))}</li>`).join('')}</ul>`;
  return `<p>${lines.map((line) => escapeHtml(line)).join('<br>')}</p>`;
}

const VERIFIED_BADGE = `<span class="team-verified-badge" title="Verified Profile" aria-label="Verified Profile" tabindex="0"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#1877f2" d="M12 2 14.6 4 18 3.4 18.6 6.8 21.5 8.8 20 12l1.5 3.2-2.9 2-0.6 3.4L14.6 20 12 22 9.4 20 6 20.6 5.4 17.2 2.5 15.2 4 12 2.5 8.8 5.4 6.8 6 3.4 9.4 4Z"/><path fill="#fff" d="M9.9 12.4 11.4 14l3.3-3.9" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg></span>`;
// Red tick is for the Founder only; Co-Founders and other verified members stay blue.
const verifiedBadge = (member) => /^founder$/i.test((member.role || '').trim())
  ? VERIFIED_BADGE.replace('#1877f2', '#d92d20').replaceAll('Verified Profile', 'Verified Founder')
  : VERIFIED_BADGE;
const isVerified = (member) => member.review_status === 'approved' && member.is_published !== false;

function renderTabs() {
  const roots = topLevelTeams(teams);
  const active = teams[activeTeam];
  const activeRootId = routeUnavailable ? null : (active?.parent_team_id || active?.id);
  tabs.innerHTML = roots.map((team) => `<button class="team-tab${team.id === activeRootId ? ' is-active' : ''}" type="button" role="tab" aria-selected="${team.id === activeRootId}" aria-controls="team-panel-${escapeHtml(team.slug)}" data-team-id="${escapeHtml(team.id)}">${escapeHtml(team.name)}</button>`).join('');
  tabs.querySelectorAll('[data-team-id]').forEach((button) => button.addEventListener('click', () => {
    activeTeam = teams.findIndex((team) => team.id === button.dataset.teamId);
    activeMember = 0;
    routeUnavailable = false;
    const selected = teams[activeTeam];
    if (selected) history.pushState(null, '', teamRoutePath(selected, teams));
    status.textContent = `${roots.length} published team${roots.length === 1 ? '' : 's'}`;
    renderTabs();
    renderTeam();
  }));
}

function renderChapterNavigation(team) {
  const mount = document.getElementById('team-chapter-nav');
  if (!mount) return;
  mount.replaceChildren();
  if (!team) { mount.hidden = true; return; }
  const parent = team.parent_team_id ? teams.find((candidate) => candidate.id === team.parent_team_id) : team;
  if (!parent) { mount.hidden = true; return; }
  const chapters = teams.filter((candidate) => candidate.parent_team_id === parent.id)
    .sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name));
  if (!team.parent_team_id && !chapters.length) { mount.hidden = true; return; }
  mount.hidden = false;
  const breadcrumb = document.createElement('div');
  breadcrumb.className = 'team-breadcrumb';
  breadcrumb.append(document.createTextNode('Teams / '));
  const parentLink = document.createElement('a');
  parentLink.href = teamRoutePath(parent, teams);
  parentLink.textContent = parent.name;
  breadcrumb.append(parentLink);
  if (team.parent_team_id) {
    breadcrumb.append(document.createTextNode(' / '));
    const current = document.createElement('span');
    current.textContent = team.name;
    current.setAttribute('aria-current', 'page');
    breadcrumb.append(current);
  }
  mount.append(breadcrumb);
  if (chapters.length) {
    const nav = document.createElement('nav');
    nav.className = 'team-chapter-links';
    nav.setAttribute('aria-label', `${parent.name} chapters`);
    nav.append(document.createTextNode('Chapters: '));
    chapters.forEach((chapter, index) => {
      if (index) nav.append(document.createTextNode(' · '));
      const link = document.createElement('a');
      link.href = teamRoutePath(chapter, teams);
      link.textContent = chapter.name;
      if (chapter.id === team.id) link.setAttribute('aria-current', 'page');
      nav.append(link);
    });
    mount.append(nav);
  }
}

const DOC_SECTION = (kind) => (kind === 'cv' ? 'credential' : 'other');
async function renderMemberDocuments(member) {
  const mount = document.getElementById(`team-docs-${member.id}`);
  if (!mount || !supabase) return;
  const { data, error } = await supabase.from('jlsc_controlled_documents').select('id,title,public_url,metadata').contains('metadata', { site_team_member_id: member.id }).eq('is_public', true).eq('lifecycle_status', 'issued');
  if (error || !data || !data.length) { mount.innerHTML = ''; return; }
  const credentials = data.filter((doc) => DOC_SECTION(doc.metadata?.doc_kind) === 'credential');
  const other = data.filter((doc) => DOC_SECTION(doc.metadata?.doc_kind) === 'other');
  const docLink = (doc) => `<a class="team-doc-link" href="${escapeHtml(doc.public_url || '#')}" target="_blank" rel="noopener">${escapeHtml(doc.title || 'Document')}</a>`;
  mount.innerHTML = [
    credentials.length ? `<div class="team-section team-section-credentials"><h4 class="team-section-label">Certificates / Credentials</h4><div class="team-doc-row">${credentials.map(docLink).join('')}</div></div>` : '',
    other.length ? `<div class="team-section team-section-other"><h4 class="team-section-label">Other Mentioned Details</h4><div class="team-doc-row">${other.map(docLink).join('')}</div></div>` : '',
  ].join('');
}

// Long About/Experience/Research/Vision sections collapse to a fixed max-height
// with a fade and a "Read more" toggle, so one very long profile doesn't push
// the rest of the card's rhythm around or change the grid's height parity.
const COLLAPSE_HEIGHT = 220;
function wireCollapsibleSections() {
  content.querySelectorAll('.team-section-about').forEach((section) => {
    const body = section.querySelector('.team-section-body');
    if (!body || body.scrollHeight <= COLLAPSE_HEIGHT + 24) return;
    section.classList.add('is-collapsible', 'is-collapsed');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'team-section-toggle';
    toggle.textContent = 'Read more';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => {
      const collapsed = section.classList.toggle('is-collapsed');
      toggle.textContent = collapsed ? 'Read more' : 'Read less';
      toggle.setAttribute('aria-expanded', String(!collapsed));
    });
    section.append(toggle);
  });
}

function cardOffsetClass(index, active, count) {
  if (count <= 1) return 'center';
  const offset = (index - active + count) % count;
  if (offset === 0) return 'center';
  if (offset === 1) return 'right-1';
  if (offset === 2) return 'right-2';
  if (offset === count - 1) return 'left-1';
  if (offset === count - 2) return 'left-2';
  return 'hidden';
}

function renderTeam() {
  const team = teams[activeTeam];
  renderChapterNavigation(routeUnavailable ? null : team);
  if (routeUnavailable) {
    content.innerHTML = '<div class="team-empty">This Team is not published or could not be found.</div>';
    return;
  }
  if (!team) {
    content.innerHTML = '<div class="team-empty">Published team profiles will appear here as they are approved.</div>';
    return;
  }
  const members = team.members || [];
  const member = members[activeMember] || members[0];
  if (!member) {
    content.innerHTML = `<article class="team-intro" id="team-panel-${escapeHtml(team.slug)}"><div><p class="eyebrow">${escapeHtml(team.title || 'JurisCraft team')}</p><h3>${escapeHtml(team.name)}</h3><p>${escapeHtml(team.description || 'This team profile is being prepared.')}</p></div></article>`;
    return;
  }
  const count = members.length;
  const multiMember = count > 1;
  const { location, email, phone, bio } = parseMemberMeta(member.description);

  const cards = members.map((item, index) => `<div class="jtc-card ${cardOffsetClass(index, activeMember, count)}" data-member-index="${index}" role="button" tabindex="0" aria-label="View ${escapeHtml(item.name)}">${item.image_url ? `<img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.alt_text || item.name)}" loading="${index === activeMember ? 'eager' : 'lazy'}" style="object-fit:cover;object-position:top">` : `<span class="jtc-initials">${escapeHtml(initials(item.name))}</span>`}</div>`).join('');

  const sections = [];
  sections.push(`<div class="team-section team-section-role"><h4 class="team-section-label">Role / Title</h4><p class="team-section-body team-role-line">${escapeHtml(member.role || '')}${member.title ? ` · ${escapeHtml(member.title)}` : ''}</p></div>`);
  sections.push(`<div class="team-section team-section-cabinet"><h4 class="team-section-label">Department / Cabinet</h4><p class="team-section-body">${escapeHtml(team.name)}</p></div>`);
  if (email) sections.push(`<div class="team-section team-section-email"><h4 class="team-section-label">Email</h4><p class="team-section-body"><a class="team-email-link" href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></p></div>`);
  if (phone) sections.push(`<div class="team-section team-section-contact"><h4 class="team-section-label">Contact</h4><p class="team-section-body"><a class="team-contact-link" href="tel:${escapeHtml(phone.replace(/[^\d+]/g, ''))}">${escapeHtml(phone)}</a></p></div>`);
  if (location) sections.push(`<div class="team-section team-section-location"><h4 class="team-section-label">Based In</h4><p class="team-section-body">${escapeHtml(location)}</p></div>`);
  parseBioSections(bio).forEach((bioSection) => {
    const body = bioSection.paragraphs.map(renderBioParagraph).join('');
    sections.push(`<div class="team-section team-section-about"><h4 class="team-section-label">${escapeHtml(bioSection.heading)}</h4><div class="team-section-body team-about-body">${body}</div></div>`);
  });

  content.innerHTML = `<article class="team-carousel" id="team-panel-${escapeHtml(team.slug)}">
    <div class="team-intro"><p class="eyebrow">${escapeHtml(team.title || 'JurisCraft team')}</p><h3>${escapeHtml(team.name)}</h3><p>${escapeHtml(team.description || '')}</p></div>
    <div class="jtc-stage">
      <button class="jtc-arrow left${multiMember ? '' : ' is-disabled'}" type="button" data-direction="-1" aria-label="Previous team member"${multiMember ? '' : ' disabled aria-hidden="true"'}>&#8249;</button>
      <div class="jtc-track">${cards}</div>
      <button class="jtc-arrow right${multiMember ? '' : ' is-disabled'}" type="button" data-direction="1" aria-label="Next team member"${multiMember ? '' : ' disabled aria-hidden="true"'}>&#8250;</button>
    </div>
    <div class="jtc-member-info">
      <h2 class="jtc-member-name">${escapeHtml(member.name)}${isVerified(member) ? verifiedBadge(member) : ''}</h2>
    </div>
    <div class="team-sections">${sections.join('')}</div>
    <div id="team-docs-${escapeHtml(member.id)}"></div>
    ${multiMember ? `<div class="team-dots" aria-label="Team member navigation">${members.map((item, index) => `<button type="button" class="team-dot${index === activeMember ? ' is-active' : ''}" data-member-index="${index}" aria-label="Show ${escapeHtml(item.name)}" aria-current="${index === activeMember ? 'true' : 'false'}"></button>`).join('')}</div>` : ''}
  </article>`;

  content.querySelectorAll('[data-member-index]').forEach((element) => element.addEventListener('click', () => { activeMember = Number(element.dataset.memberIndex); renderTeam(); }));
  content.querySelectorAll('[data-member-index]').forEach((element) => element.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activeMember = Number(element.dataset.memberIndex); renderTeam(); } }));
  if (multiMember) content.querySelectorAll('[data-direction]').forEach((button) => button.addEventListener('click', () => { activeMember = (activeMember + Number(button.dataset.direction) + members.length) % members.length; renderTeam(); }));
  wireCollapsibleSections();
  renderMemberDocuments(member);
}

async function loadTeams() {
  if (!supabase) { status.textContent = 'The team directory is temporarily unavailable.'; return; }
  const { data, error } = await supabase.from('site_teams').select('id,name,slug,title,description,image_url,alt_text,sort_order,is_published,review_status,parent_team_id,site_team_members(id,name,slug,role,title,description,image_url,alt_text,sort_order,is_published,review_status)').eq('is_published', true).eq('review_status', 'approved').order('sort_order', { ascending: true }).order('name', { ascending: true }).limit(200);
  if (error) { console.warn('site_teams load', error); status.textContent = 'The team directory is temporarily unavailable.'; return; }
  teams = (data || []).map((team) => ({ ...team, members: (team.site_team_members || []).filter((member) => member.is_published === true && member.review_status === 'approved').sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name)) }));
  const rootCount = topLevelTeams(teams).length;
  status.textContent = rootCount ? `${rootCount} published team${rootCount === 1 ? '' : 's'}` : 'Profiles are being prepared';
  applyLocation();
}

window.addEventListener('hashchange', () => { if (teams.length) applyLocation(); });
window.addEventListener('popstate', () => { if (teams.length) applyLocation(); });

document.addEventListener('keydown', (event) => {
  if (!teams.length || !content.contains(document.activeElement)) return;
  const members = teams[activeTeam]?.members || [];
  if (members.length <= 1) return;
  if (event.key === 'ArrowLeft') { activeMember = (activeMember - 1 + members.length) % members.length; renderTeam(); }
  if (event.key === 'ArrowRight') { activeMember = (activeMember + 1) % members.length; renderTeam(); }
});

initNavigation();
Promise.all([loadSiteBranding(), loadTeams()]);
