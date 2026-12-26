// Phase 1 Services & Practice Areas admin surface.
// Loaded by app-part2.js so the protected app-bundle.js remains unchanged.
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const client = () => window.jcSupabaseClient || window.supabase || null;
  let rows = [];

  function addTab() {
    const side = document.querySelector('#ss-sidenav');
    const content = document.querySelector('#ss-content');
    if (!side || !content || side.querySelector('[data-sstab="services"]')) return;
    side.insertAdjacentHTML('beforeend', '<button type="button" class="ss-tab-btn" data-sstab="services"><span class="ss-tab-num">12</span><span>Services &amp; Practice Areas</span><span class="ss-tab-dirty"></span></button>');
    content.insertAdjacentHTML('beforeend', `<section class="ss-section" data-sspanel="services"><div class="ss-section-head"><h3>Services &amp; Practice Areas</h3><p>Manage the canonical directory while existing detail URLs remain live. Publishing controls public visibility; source path and route are preserved for migration safety.</p></div><div class="ss-card"><div id="legal-services-admin-status" class="field-msg" role="status"></div><div id="legal-services-admin-list"><div class="state-msg">Loading services…</div></div></div><div class="ss-card"><h4>Add service or practice area</h4><form id="legal-services-admin-form"><div class="field-row"><div class="field-group"><label>Title<input class="input" name="title" maxlength="180" required></label></div><div class="field-group"><label>Category<input class="input" name="category" value="Legal service" maxlength="80" required></label></div></div><div class="field-row"><div class="field-group"><label>Route<input class="input" name="route" placeholder="/new-service.html" maxlength="240" required></label></div><div class="field-group"><label>Source path<input class="input" name="source_path" placeholder="new-service.html" maxlength="240" required></label></div></div><div class="field-group"><label>Summary<textarea class="input" name="summary" rows="2" maxlength="500"></textarea></label></div><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Add service</button></div></form></div></section>`);
    document.addEventListener('submit', (e) => { if (e.target.id === 'legal-services-admin-form') { e.preventDefault(); addService(e.target); } });
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-legal-services-action]'); if (b) saveRow(b.dataset.id); });
  }

  function rowMarkup(r) {
    return `<div class="field-row" data-service-row="${esc(r.id)}" style="grid-template-columns:1.1fr .8fr 1.2fr auto;align-items:end;margin:10px 0;padding-bottom:10px;border-bottom:1px solid var(--border)"><div class="field-group"><label>Title<input class="input" data-field="title" value="${esc(r.title)}"></label><small>${esc(r.slug)} · ${esc(r.source_path)}</small></div><div class="field-group"><label>Category<input class="input" data-field="category" value="${esc(r.category)}"></label></div><div class="field-group"><label>Summary<input class="input" data-field="summary" value="${esc(r.summary)}"></label><label style="display:flex;gap:6px;align-items:center;margin-top:7px"><input type="checkbox" data-field="is_published" ${r.is_published ? 'checked' : ''}> Published</label></div><button class="btn btn-ghost btn-sm" type="button" data-legal-services-action="save" data-id="${esc(r.id)}">Save</button></div>`;
  }

  async function loadServices() {
    const box = document.querySelector('#legal-services-admin-list');
    const db = client();
    if (!box || !db) return;
    box.innerHTML = '<div class="state-msg">Loading services…</div>';
    const result = await db.from('legal_services').select('id,slug,title,category,summary,source_path,is_published,sort_order').order('sort_order');
    if (result.error) { box.innerHTML = `<div class="empty-box">Services catalog unavailable: ${esc(result.error.message)}</div>`; return; }
    rows = result.data || [];
    box.innerHTML = rows.length ? rows.map(rowMarkup).join('') : '<div class="empty-box">No service records yet.</div>';
  }

  async function saveRow(id) {
    const row = document.querySelector(`[data-service-row="${CSS.escape(id)}"]`);
    const db = client(); if (!row || !db) return;
    const payload = {};
    row.querySelectorAll('[data-field]').forEach(el => { payload[el.dataset.field] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
    payload.updated_at = new Date().toISOString();
    const result = await db.from('legal_services').update(payload).eq('id', id);
    const msg = document.querySelector('#legal-services-admin-status');
    if (result.error) { if (msg) msg.textContent = result.error.message; return; }
    if (msg) msg.textContent = 'Service catalog saved.';
    await loadServices();
  }

  async function addService(form) {
    const db = client(); if (!db) return;
    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    const sourcePath = String(fd.get('source_path') || '').trim();
    const route = String(fd.get('route') || '').trim();
    const slug = sourcePath.replace(/^\//, '').replace(/\.html?$/, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
    const result = await db.from('legal_services').insert({ slug, title, category: String(fd.get('category') || 'Legal service').trim(), summary: String(fd.get('summary') || '').trim(), source_path: sourcePath, route, sort_order: (rows.at(-1)?.sort_order || 0) + 10 });
    const msg = document.querySelector('#legal-services-admin-status');
    if (result.error) { if (msg) msg.textContent = result.error.message; return; }
    form.reset(); if (msg) msg.textContent = 'Service added.'; await loadServices();
  }

  function observe() {
    // See courses-admin-panel.js for the full explanation: loadServices() used to be
    // called from this same body-wide mutation callback whenever the panel was active,
    // but loadServices() rewrites #legal-services-admin-list, which re-triggered this
    // observer and re-entered loadServices() before the previous call finished —
    // freezing this tab (and, since the observer watched the whole document, any other
    // tab switch that mutated the DOM while this panel was active). Rows now only load
    // on tab click (below) and after save/add, and the observer disconnects once the
    // tab has been injected.
    const ready = () => {
      addTab();
      if (document.querySelector('[data-sstab="services"]')) observer.disconnect();
    };
    const observer = new MutationObserver(ready);
    observer.observe(document.body, { childList: true, subtree: true });
    ready();
    document.addEventListener('click', (e) => { if (e.target.closest('[data-sstab="services"]')) setTimeout(loadServices, 0); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observe, { once: true }); else observe();
})();
