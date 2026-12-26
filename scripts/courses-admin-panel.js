// Phase B2 — Course Catalog admin surface (Site Settings tab 13).
// Loaded by app-part2.js so the protected app-bundle.js/app-main.js remain unchanged.
// Mirrors the services-admin-panel.js pattern: standalone IIFE, own tab + panel markup,
// own esc()/client() helpers, no new CSS file (reuses the shared admin CSS classes
// already loaded by the dashboard, plus small inline styles for the live preview).
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const client = () => window.jcSupabaseClient || window.supabase || null;
  const isAdmin = () => window.JC_CURRENT_ROLE === 'admin';
  const errMsg = (err) => (typeof window.jcErrMsg === 'function' ? window.jcErrMsg(err) : (err?.message || 'Something went wrong.'));
  const say = (msg, isErr) => { if (typeof window.toast === 'function') window.toast(msg, !!isErr); };
  const ask = (title, body) => (typeof window.confirmModal === 'function' ? window.confirmModal(title, body) : Promise.resolve(window.confirm(body || title)));

  // Independent from app-bundle.js's internal TRACK_LABELS (which mislabels
  // judiciary_prep as "Bar Vocational Course" and has no bar_vocational entry at
  // all). This panel needs its own correct, complete map now that both tracks exist.
  const TRACKS = [
    ['lat', 'LAT'],
    ['gat', 'GAT'],
    ['judiciary_prep', 'Judiciary Preparation'],
    ['bar_vocational', 'Bar Vocational Course'],
    ['llb_course', 'LL.B. Course'],
    ['llm', 'LL.M'],
    ['phd_law', 'PhD Law'],
  ];
  const TRACK_LABEL = Object.fromEntries(TRACKS);
  const CATEGORIES = ['Core Course', 'General Education', 'Interdisciplinary', 'Specialization Elective', 'Open Track'];
  const STATUSES = ['draft', 'published', 'archived'];
  const FORMATS = ['course', 'webinar'];
  const SELECT_COLS = 'id,title,title_ur,track,semester_number,course_category,format,description,poster_url,status,sort_order,created_by,created_at';

  let rows = [];
  let editingId = null;

  function statusBadge(s) {
    const color = s === 'published' ? 'var(--ok)' : s === 'archived' ? 'var(--muted)' : 'var(--warn, #b7791f)';
    return `<span style="color:${color};font-weight:700;text-transform:capitalize">${esc(s || 'draft')}</span>`;
  }

  function addTab() {
    if (!isAdmin()) return;
    const side = document.querySelector('#ss-sidenav');
    const content = document.querySelector('#ss-content');
    if (!side || !content || side.querySelector('[data-sstab="courses-catalog"]')) return;
    side.insertAdjacentHTML('beforeend', '<button type="button" class="ss-tab-btn" data-sstab="courses-catalog"><span class="ss-tab-num">13</span><span>Course Catalog</span><span class="ss-tab-dirty"></span></button>');
    content.insertAdjacentHTML('beforeend', `
<section class="ss-section" data-sspanel="courses-catalog">
  <div class="ss-section-head">
    <h3>Course Catalog</h3>
    <p>Admin-only directory of every course/webinar row, independent from Course &amp; Batch Management (which handles modules/lessons). Publishing and categorisation here drive the public <code>/courses</code> and <code>/course-track</code> pages directly.</p>
  </div>
  <div class="ss-card">
    <div id="cc-admin-status" class="field-msg" role="status"></div>
    <div class="field-row" style="grid-template-columns:2fr 1fr 1fr 1fr 1fr auto;align-items:end">
      <div class="field-group"><label>Search<input class="input" id="cc-q" placeholder="Title…"></label></div>
      <div class="field-group"><label>Track<select class="input" id="cc-f-track"><option value="">All</option>${TRACKS.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></label></div>
      <div class="field-group"><label>Semester<select class="input" id="cc-f-sem"><option value="">All</option>${Array.from({length:10}, (_, i) => i + 1).map(n => `<option value="${n}">${n}</option>`).join('')}<option value="0">Open</option></select></label></div>
      <div class="field-group"><label>Category<select class="input" id="cc-f-cat"><option value="">All</option>${CATEGORIES.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label></div>
      <div class="field-group"><label>Status<select class="input" id="cc-f-status"><option value="">All</option>${STATUSES.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></label></div>
      <button class="btn btn-primary btn-sm" type="button" id="cc-add-btn">Add course</button>
    </div>
    <div id="cc-admin-list"><div class="state-msg">Loading course catalog…</div></div>
  </div>
</section>
<div id="cc-modal" class="modal" hidden style="position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.45);align-items:center;justify-content:center;padding:16px">
  <div id="cc-modal-card" style="position:relative;background:var(--surface,#fff);border-radius:var(--radius,12px);max-width:720px;width:100%;max-height:92vh;overflow:auto;padding:20px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <h4 id="cc-modal-title" style="margin:0">Add course</h4>
      <button class="btn btn-ghost btn-sm" type="button" id="cc-modal-close" style="position:relative;z-index:2001;pointer-events:auto" aria-label="Close">✕</button>
    </div>
    <div id="cc-preview" style="border:1px solid var(--border);border-radius:var(--radius,12px);padding:14px;margin-bottom:14px;max-width:280px">
      <span id="cc-preview-badge" style="display:inline-block;padding:3px 10px;border-radius:999px;background:var(--accent-soft,#eef);color:var(--accent,#335);font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase">Open Track</span>
      <h3 id="cc-preview-title" style="margin:8px 0 2px;font-size:16px">Untitled course</h3>
      <p id="cc-preview-meta" style="margin:0;color:var(--muted);font-size:12px"></p>
      <p id="cc-preview-desc" style="margin:6px 0 0;font-size:13px;color:var(--muted)"></p>
    </div>
    <form id="cc-form">
      <input type="hidden" id="cc-id">
      <div class="field-row">
        <div class="field-group"><label>Title (EN)<input class="input" id="cc-title" maxlength="180" required></label></div>
        <div class="field-group"><label>Title (UR, optional)<input class="input" id="cc-title-ur" dir="rtl" maxlength="180"></label></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Track<select class="input" id="cc-track" required>${TRACKS.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></label></div>
        <div class="field-group" id="cc-sem-wrap"><label>Semester (LL.B. only)<select class="input" id="cc-sem"><option value="">— Open Track —</option>${Array.from({length:10}, (_, i) => i + 1).map(n => `<option value="${n}">Semester ${n}</option>`).join('')}</select></label></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Category<select class="input" id="cc-cat"><option value="">— none —</option>${CATEGORIES.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label></div>
        <div class="field-group"><label>Format<select class="input" id="cc-format">${FORMATS.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}</select></label></div>
        <div class="field-group"><label>Status<select class="input" id="cc-status">${STATUSES.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></label></div>
      </div>
      <div class="field-group"><label>Description <small>(~200 chars fits the 2-line card)</small><textarea class="input" id="cc-desc" rows="3" maxlength="500"></textarea></label><small id="cc-desc-count">0 / 200</small></div>
      <div class="field-row">
        <div class="field-group"><label>Poster image<input type="file" class="input" id="cc-poster-file" accept="image/*"></label></div>
        <div class="field-group"><label>Poster URL<input class="input" id="cc-poster-url" placeholder="https://…"></label></div>
      </div>
      <div class="form-actions"><button class="btn btn-ghost btn-sm" type="button" id="cc-modal-cancel">Cancel</button><button class="btn btn-primary btn-sm" type="submit" id="cc-save-btn">Save course</button></div>
    </form>
  </div>
</div>`);
    wireOnce();
  }

  function syncSemesterGate() {
    const track = document.querySelector('#cc-track')?.value;
    const wrap = document.querySelector('#cc-sem-wrap');
    const sel = document.querySelector('#cc-sem');
    if (!wrap || !sel) return;
    const llb = track === 'llb_course';
    wrap.style.display = llb ? '' : 'none';
    sel.disabled = !llb;
    if (!llb) sel.value = '';
  }

  function updatePreview() {
    const title = document.querySelector('#cc-title')?.value.trim() || 'Untitled course';
    const desc = document.querySelector('#cc-desc')?.value.trim() || '';
    const track = document.querySelector('#cc-track')?.value;
    const cat = document.querySelector('#cc-cat')?.value;
    const sem = document.querySelector('#cc-sem')?.value;
    const badge = document.querySelector('#cc-preview-badge');
    const t = document.querySelector('#cc-preview-title');
    const meta = document.querySelector('#cc-preview-meta');
    const d = document.querySelector('#cc-preview-desc');
    if (badge) badge.textContent = cat || TRACK_LABEL[track] || 'Open Track';
    if (t) t.textContent = title;
    if (meta) meta.textContent = track === 'llb_course' && sem ? `Semester ${sem}` : '';
    if (d) d.textContent = desc;
    const count = document.querySelector('#cc-desc-count');
    if (count) count.textContent = `${desc.length} / 200`;
  }

  let ccPrevFocus = null;
  function openModal(row) {
    editingId = row ? row.id : null;
    document.querySelector('#cc-modal-title').textContent = row ? 'Edit course' : 'Add course';
    document.querySelector('#cc-id').value = row?.id || '';
    document.querySelector('#cc-title').value = row?.title || '';
    document.querySelector('#cc-title-ur').value = row?.title_ur || '';
    document.querySelector('#cc-track').value = row?.track || 'llb_course';
    document.querySelector('#cc-sem').value = row?.semester_number ?? '';
    document.querySelector('#cc-cat').value = row?.course_category || '';
    document.querySelector('#cc-format').value = row?.format || 'course';
    document.querySelector('#cc-status').value = row?.status || 'draft';
    document.querySelector('#cc-desc').value = row?.description || '';
    document.querySelector('#cc-poster-url').value = row?.poster_url || '';
    document.querySelector('#cc-poster-file').value = '';
    syncSemesterGate();
    updatePreview();
    ccPrevFocus = document.activeElement;
    const modal = document.querySelector('#cc-modal');
    modal.hidden = false;
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    const status = document.querySelector('#cc-admin-status');
    if (status) status.textContent = '';
    setTimeout(() => document.querySelector('#cc-title')?.focus(), 0);
  }
  function closeModal() {
    const modal = document.querySelector('#cc-modal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    modal.style.display = 'none';
    document.body.style.overflow = '';
    editingId = null;
    if (ccPrevFocus && typeof ccPrevFocus.focus === 'function') ccPrevFocus.focus();
    ccPrevFocus = null;
  }

  function rowMarkup(r, idx, list) {
    const sem = r.track === 'llb_course' ? (r.semester_number || 'Open') : '—';
    const canUp = idx > 0, canDown = idx < list.length - 1;
    return `<tr data-course-row="${esc(r.id)}">
      <td><b>${esc(r.title)}</b>${r.title_ur ? ` <span dir="rtl" style="color:var(--muted)">(${esc(r.title_ur)})</span>` : ''}</td>
      <td>${esc(TRACK_LABEL[r.track] || r.track)}</td>
      <td>${esc(String(sem))}</td>
      <td>${esc(r.course_category || '—')}</td>
      <td>${statusBadge(r.status)}</td>
      <td style="white-space:nowrap">
        <button class="btn-icon" type="button" data-cc-act="up" data-id="${esc(r.id)}" ${canUp ? '' : 'disabled'} title="Move up">↑</button>
        <button class="btn-icon" type="button" data-cc-act="down" data-id="${esc(r.id)}" ${canDown ? '' : 'disabled'} title="Move down">↓</button>
        <button class="btn btn-ghost btn-sm" type="button" data-cc-act="edit" data-id="${esc(r.id)}">Edit</button>
        <button class="btn btn-ghost btn-sm" type="button" data-cc-act="toggle" data-id="${esc(r.id)}">${r.status === 'published' ? 'Unpublish' : 'Publish'}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-cc-act="archive" data-id="${esc(r.id)}" ${r.status === 'archived' ? 'disabled' : ''}>Archive</button>
        <button class="btn btn-danger btn-sm" type="button" data-cc-act="delete" data-id="${esc(r.id)}">Delete</button>
      </td></tr>`;
  }

  function filtered() {
    const q = (document.querySelector('#cc-q')?.value || '').trim().toLowerCase();
    const track = document.querySelector('#cc-f-track')?.value || '';
    const sem = document.querySelector('#cc-f-sem')?.value || '';
    const cat = document.querySelector('#cc-f-cat')?.value || '';
    const status = document.querySelector('#cc-f-status')?.value || '';
    return rows.filter((r) => {
      if (q && !`${r.title} ${r.title_ur || ''}`.toLowerCase().includes(q)) return false;
      if (track && r.track !== track) return false;
      if (sem && String(r.semester_number ?? 0) !== sem) return false;
      if (cat && r.course_category !== cat) return false;
      if (status && r.status !== status) return false;
      return true;
    });
  }

  function renderList() {
    const box = document.querySelector('#cc-admin-list');
    if (!box) return;
    const list = filtered();
    box.innerHTML = list.length
      ? `<table class="data-table"><thead><tr><th>Title</th><th>Track</th><th>Semester</th><th>Category</th><th>Status</th><th></th></tr></thead><tbody>${list.map((r, i) => rowMarkup(r, i, list)).join('')}</tbody></table>`
      : '<div class="empty-box">No courses match these filters.</div>';
  }

  async function loadRows() {
    const box = document.querySelector('#cc-admin-list');
    const db = client();
    if (!box || !db) return;
    box.innerHTML = '<div class="state-msg">Loading course catalog…</div>';
    const result = await db.from('courses').select(SELECT_COLS).order('sort_order', { ascending: true });
    if (result.error) { box.innerHTML = `<div class="empty-box">Course catalog unavailable: ${esc(errMsg(result.error))}</div>`; return; }
    rows = result.data || [];
    renderList();
  }

  // Every write verifies a row actually came back, so a silent RLS rejection
  // (write accepted by Postgres, blocked by policy, no error thrown) still surfaces.
  async function writeAndVerify(db, builder, failMsg) {
    const result = await builder.select('id');
    if (result.error) return { ok: false, msg: errMsg(result.error) };
    if (!result.data || !result.data.length) return { ok: false, msg: failMsg || 'No row was saved — this may be blocked by a permission policy.' };
    return { ok: true, data: result.data };
  }

  async function saveForm(e) {
    e.preventDefault();
    const db = client(); if (!db) return;
    const btn = document.querySelector('#cc-save-btn');
    const status = document.querySelector('#cc-admin-status');
    const title = document.querySelector('#cc-title').value.trim();
    if (!title) { if (status) status.textContent = 'Title is required.'; return; }
    const track = document.querySelector('#cc-track').value;
    const semRaw = document.querySelector('#cc-sem').value;
    const posterFile = document.querySelector('#cc-poster-file').files?.[0] || null;
    let posterUrl = document.querySelector('#cc-poster-url').value.trim() || null;
    if (posterFile) {
      if (typeof window.uploadSiteAsset === 'function') {
        const uploaded = await window.uploadSiteAsset(posterFile, 'course-posters');
        if (!uploaded) { if (status) status.textContent = 'Poster upload failed — course was not saved.'; return; }
        posterUrl = uploaded;
      } else {
        if (status) status.textContent = 'Poster upload helper unavailable here — paste a poster URL instead.';
        return;
      }
    }
    const payload = {
      title,
      title_ur: document.querySelector('#cc-title-ur').value.trim() || null,
      track,
      // Only LL.B. rows may carry a semester — enforced again here even though the
      // UI already hides/clears the field, mirroring the B1 CHECK constraint.
      semester_number: track === 'llb_course' && semRaw ? Number(semRaw) : null,
      course_category: document.querySelector('#cc-cat').value || null,
      format: document.querySelector('#cc-format').value,
      status: document.querySelector('#cc-status').value,
      description: document.querySelector('#cc-desc').value.trim() || null,
      poster_url: posterUrl,
    };
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      let outcome;
      if (editingId) {
        outcome = await writeAndVerify(db, db.from('courses').update(payload).eq('id', editingId));
      } else {
        payload.created_by = (await db.auth?.getUser?.())?.data?.user?.id || null;
        payload.sort_order = (rows.at(-1)?.sort_order ?? 0) + 10;
        outcome = await writeAndVerify(db, db.from('courses').insert(payload));
      }
      if (!outcome.ok) { if (status) status.textContent = outcome.msg; return; }
      if (status) status.textContent = 'Saved.';
      closeModal();
      await loadRows();
    } finally {
      btn.disabled = false; btn.textContent = 'Save course';
    }
  }

  async function act(action, id) {
    const db = client(); if (!db) return;
    const status = document.querySelector('#cc-admin-status');
    const row = rows.find((r) => r.id === id);
    if (!row) return;

    if (action === 'edit') { openModal(row); return; }

    if (action === 'toggle') {
      const next = row.status === 'published' ? 'draft' : 'published';
      const outcome = await writeAndVerify(db, db.from('courses').update({ status: next }).eq('id', id));
      if (status) status.textContent = outcome.ok ? `Marked ${next}.` : outcome.msg;
      if (outcome.ok) await loadRows();
      return;
    }

    if (action === 'archive') {
      const ok = await ask('Archive this course?', 'The course is hidden from the public catalog but kept, and can be restored later. This does not delete any data.');
      if (!ok) return;
      const outcome = await writeAndVerify(db, db.from('courses').update({ status: 'archived' }).eq('id', id));
      if (status) status.textContent = outcome.ok ? 'Archived.' : outcome.msg;
      if (outcome.ok) await loadRows();
      return;
    }

    if (action === 'delete') {
      const ok = await ask('Permanently delete this course?', 'This is a hard delete and cannot be undone. If students, modules, batches or payments are linked to it, the server will refuse and tell you what\u2019s attached — archiving is the safer default for that case.');
      if (!ok) return;
      const result = await db.from('courses').delete().eq('id', id).select('id');
      if (result.error) {
        // Surface the B1 delete-guard trigger's message (which names the
        // blocking tables and row counts) exactly as Postgres raised it.
        if (status) status.textContent = errMsg(result.error);
        say(errMsg(result.error), true);
        return;
      }
      if (!result.data || !result.data.length) {
        if (status) status.textContent = 'Delete was not applied — this may be blocked by a permission policy.';
        return;
      }
      if (status) status.textContent = 'Deleted.';
      await loadRows();
      return;
    }

    if (action === 'up' || action === 'down') {
      const list = filtered();
      const i = list.findIndex((r) => r.id === id);
      const j = action === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= list.length) return;
      const a = list[i], b = list[j];
      const r1 = await writeAndVerify(db, db.from('courses').update({ sort_order: b.sort_order }).eq('id', a.id));
      const r2 = r1.ok ? await writeAndVerify(db, db.from('courses').update({ sort_order: a.sort_order }).eq('id', b.id)) : r1;
      if (status) status.textContent = (r1.ok && r2.ok) ? 'Reordered.' : (r1.msg || r2.msg);
      if (r1.ok && r2.ok) await loadRows();
    }
  }

  let wired = false;
  function wireOnce() {
    if (wired) return; wired = true;
    document.querySelector('#cc-add-btn')?.addEventListener('click', () => openModal(null));
    document.querySelector('#cc-modal-close')?.addEventListener('click', closeModal);
    document.querySelector('#cc-modal-cancel')?.addEventListener('click', closeModal);
    // Backdrop click: only when the click lands on the backdrop itself, not the card inside it.
    document.querySelector('#cc-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'cc-modal') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const modal = document.querySelector('#cc-modal');
      if (modal && !modal.hidden) closeModal();
    });
    document.querySelector('#cc-form')?.addEventListener('submit', saveForm);
    document.querySelector('#cc-track')?.addEventListener('change', () => { syncSemesterGate(); updatePreview(); });
    ['#cc-title', '#cc-desc', '#cc-sem', '#cc-cat'].forEach((sel) => document.querySelector(sel)?.addEventListener('input', updatePreview));
    document.querySelector('#cc-cat')?.addEventListener('change', updatePreview);
    document.querySelector('#cc-sem')?.addEventListener('change', updatePreview);
    ['#cc-q', '#cc-f-track', '#cc-f-sem', '#cc-f-cat', '#cc-f-status'].forEach((sel) => {
      const el = document.querySelector(sel);
      el?.addEventListener(sel === '#cc-q' ? 'input' : 'change', renderList);
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cc-act]');
      if (b) act(b.dataset.ccAct, b.dataset.id);
    });
  }

  function observe() {
    // Only inject the tab from the observer. Calling loadRows() here looped forever:
    // it rewrites #cc-admin-list, which re-triggers this body-wide observer and froze
    // the page. Rows load on tab click (below) and after save/actions.
    const ready = () => {
      addTab();
      if (document.querySelector('[data-sstab="courses-catalog"]')) observer.disconnect();
    };
    const observer = new MutationObserver(ready);
    observer.observe(document.body, { childList: true, subtree: true });
    ready();
    document.addEventListener('click', (e) => { if (e.target.closest('[data-sstab="courses-catalog"]')) setTimeout(loadRows, 0); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observe, { once: true }); else observe();
})();
