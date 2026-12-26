const supabase = window.jcSupabase;
const tabs = document.getElementById('team-tabs');
const content = document.getElementById('team-content');
const status = document.getElementById('my-teams-status');
let teams = [];
let activeTeam = 0;
let activeMember = 0;

// Menu links (/my-teams#...) follow the JLSC Constitution: a team slug, or one tier of councils.
const tier = (number) => (team) => (team.title || '').startsWith(`Tier ${number}:`);
const GROUPS = {
  'founding-team': (team) => team.slug === 'founding-team',
  'national-council': (team) => team.slug === 'national-council',
  'provincial-councils': tier(2),
  'divisional-councils': tier(3),
  'local-units': tier(4),
  'campus-councils': tier(5),
  'core-teams': (team) => team.slug.startsWith('core-'),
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

function applyHash() {
  const hash = window.location.hash.slice(1);
  const key = OLD_HASHES[hash] || hash;
  const matches = GROUPS[key] || ((team) => team.slug === key);
  const index = key ? teams.findIndex(matches) : 0;
  activeTeam = index === -1 && !GROUPS[key] ? 0 : index;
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

function renderTabs() {
  tabs.innerHTML = teams.map((team, index) => `<button class="team-tab${index === activeTeam ? ' is-active' : ''}" type="button" role="tab" aria-selected="${index === activeTeam}" aria-controls="team-panel-${escapeHtml(team.slug)}" data-team-index="${index}">${escapeHtml(team.name)}</button>`).join('');
  tabs.querySelectorAll('[data-team-index]').forEach((button) => button.addEventListener('click', () => {
    activeTeam = Number(button.dataset.teamIndex);
    activeMember = 0;
    renderTabs();
    renderTeam();
  }));
}

const jtmDocLabel = (kind) => (kind === 'cv' ? 'CV' : 'Verification document');
async function renderMemberDocuments(member) {
  const mount = document.getElementById(`team-docs-${member.id}`);
  if (!mount || !supabase) return;
  // Only Founder and President entries carry public documents (Step 1 scope).
  if (!/founder|president/i.test(member.role || '')) { mount.innerHTML = ''; return; }
  const { data, error } = await supabase.from('jlsc_controlled_documents').select('id,title,public_url,metadata').contains('metadata', { site_team_member_id: member.id }).eq('is_public', true).eq('lifecycle_status', 'issued');
  if (error || !data || !data.length) { mount.innerHTML = ''; return; }
  mount.innerHTML = `<div class="team-docs"><p class="team-docs-label">Verified documents</p>${data.map((doc) => `<a class="team-doc-link" href="${escapeHtml(doc.public_url || '#')}" target="_blank" rel="noopener">${escapeHtml(jtmDocLabel(doc.metadata?.doc_kind))}</a>`).join('')}</div>`;
}
function renderTeam() {
  const team = teams[activeTeam];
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
  const cards = members.map((item, index) => `<button class="team-card${index === activeMember ? ' is-active' : ''}" type="button" data-member-index="${index}" aria-label="View ${escapeHtml(item.name)}"><span class="team-photo">${item.image_url ? `<img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.alt_text || item.name)}" loading="${index === activeMember ? 'eager' : 'lazy'}">` : `<span class="team-initials">${escapeHtml(initials(item.name))}</span>`}</span><span class="team-card-label">${escapeHtml(item.name)}</span></button>`).join('');
  content.innerHTML = `<article class="team-carousel" id="team-panel-${escapeHtml(team.slug)}"><div class="team-intro"><p class="eyebrow">${escapeHtml(team.title || 'JurisCraft team')}</p><h3>${escapeHtml(team.name)}</h3><p>${escapeHtml(team.description || '')}</p></div><div class="team-stage"><button class="team-arrow" type="button" data-direction="-1" aria-label="Previous team member">‹</button><div class="team-cards">${cards}</div><button class="team-arrow" type="button" data-direction="1" aria-label="Next team member">›</button></div><div class="team-detail"><p class="team-role">${escapeHtml(member.role)}</p><h3>${escapeHtml(member.name)}</h3><p class="team-member-title">${escapeHtml(member.title)}</p><p>${escapeHtml(member.description)}</p><div id="team-docs-${escapeHtml(member.id)}"></div></div><div class="team-dots" aria-label="Team member navigation">${members.map((item, index) => `<button type="button" class="team-dot${index === activeMember ? ' is-active' : ''}" data-member-index="${index}" aria-label="Show ${escapeHtml(item.name)}" aria-current="${index === activeMember ? 'true' : 'false'}"></button>`).join('')}</div></article>`;
  content.querySelectorAll('[data-member-index]').forEach((button) => button.addEventListener('click', () => { activeMember = Number(button.dataset.memberIndex); renderTeam(); }));
  content.querySelectorAll('[data-direction]').forEach((button) => button.addEventListener('click', () => { activeMember = (activeMember + Number(button.dataset.direction) + members.length) % members.length; renderTeam(); }));
  renderMemberDocuments(member);
}

async function loadTeams() {
  if (!supabase) { status.textContent = 'The team directory is temporarily unavailable.'; return; }
  const { data, error } = await supabase.from('site_teams').select('id,name,slug,title,description,image_url,alt_text,sort_order,site_team_members(id,name,slug,role,title,description,image_url,alt_text,sort_order,is_published)').eq('is_published', true).order('sort_order', { ascending: true }).order('name', { ascending: true }).limit(50);
  if (error) { console.warn('site_teams load', error); status.textContent = 'The team directory is temporarily unavailable.'; return; }
  teams = (data || []).map((team) => ({ ...team, members: (team.site_team_members || []).filter((member) => member.is_published !== false).sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name)) }));
  status.textContent = teams.length ? `${teams.length} published team${teams.length === 1 ? '' : 's'}` : 'Profiles are being prepared';
  applyHash();
}

window.addEventListener('hashchange', () => { if (teams.length) applyHash(); });

document.addEventListener('keydown', (event) => {
  if (!teams.length || !content.contains(document.activeElement)) return;
  const members = teams[activeTeam]?.members || [];
  if (!members.length) return;
  if (event.key === 'ArrowLeft') { activeMember = (activeMember - 1 + members.length) % members.length; renderTeam(); }
  if (event.key === 'ArrowRight') { activeMember = (activeMember + 1) % members.length; renderTeam(); }
});

initNavigation();
Promise.all([loadSiteBranding(), loadTeams()]);
