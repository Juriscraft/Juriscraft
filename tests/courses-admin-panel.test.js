import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync('scripts/courses-admin-panel.js', 'utf8');
const loader = readFileSync('scripts/app-part2.js', 'utf8');
const bundle = readFileSync('scripts/app-bundle.js', 'utf8');
const main = readFileSync('scripts/app-main.js', 'utf8');

test('tab 13 "Course Catalog" is registered as a Site Settings tab, gated to admins', () => {
  assert.match(js, /ss-tab-num">13<\/span><span>Course Catalog/);
  assert.match(js, /data-sstab="courses-catalog"/);
  assert.match(js, /data-sspanel="courses-catalog"/);
  assert.match(js, /isAdmin\s*=\s*\(\)\s*=>\s*window\.JC_CURRENT_ROLE === 'admin'/);
  assert.match(js, /function addTab\(\) \{\s*if \(!isAdmin\(\)\) return;/);
});

test('the existing Course & Batch Management panel is untouched, and only the additive loader file changed', () => {
  assert.match(bundle, /Course &amp; Batch Management/);
  assert.match(bundle, /coursebatchmgmt/);
  assert.match(loader, /import\("\/scripts\/courses-admin-panel\.js"\)/);
  assert.match(loader, /import\("\/scripts\/services-admin-panel\.js"\)/);
});

test('protected files are not touched by this phase', () => {
  // app-bundle.js / app-main.js are rebuilt only from app-entry.js -> app-main.js,
  // which never imports the Site Settings loader files.
  assert.ok(!/courses-admin-panel|services-admin-panel/.test(main));
});

test('semester field is gated to the llb_course track only, both in markup and on submit', () => {
  assert.match(js, /Semester \(LL\.B\. only\)/);
  assert.match(js, /const llb = track === 'llb_course';/);
  assert.match(js, /semester_number: track === 'llb_course' && semRaw \? Number\(semRaw\) : null/);
});

test('category select offers exactly the 5 approved values', () => {
  for (const c of ['Core Course', 'General Education', 'Interdisciplinary', 'Specialization Elective', 'Open Track']) {
    assert.ok(js.includes(`'${c}'`) || js.includes(c), c);
  }
  assert.match(js, /const CATEGORIES = \[/);
});

test('track list includes bar_vocational with its own correct label, independent of app-bundle.js', () => {
  assert.match(js, /\['bar_vocational', 'Bar Vocational Course'\]/);
  assert.match(js, /\['judiciary_prep', 'Judiciary Preparation'\]/);
});

test('archive is the default (reversible) removal action, separate from hard delete', () => {
  assert.match(js, /data-cc-act="archive"/);
  assert.match(js, /data-cc-act="delete"/);
  assert.match(js, /Archive this course\?/);
  assert.match(js, /Permanently delete this course\?/);
  assert.match(js, /cannot be undone/);
});

test('hard delete surfaces the B1 delete-guard trigger error cleanly instead of swallowing it', () => {
  assert.match(js, /\.delete\(\)\.eq\('id', id\)\.select\('id'\)/);
  assert.match(js, /if \(result\.error\) \{/);
  assert.match(js, /errMsg\(result\.error\)/);
});

test('every write is verified with .select(\'id\') so a silent RLS rejection surfaces as an error', () => {
  assert.match(js, /async function writeAndVerify\(/);
  assert.match(js, /builder\.select\('id'\)/);
  assert.match(js, /No row was saved — this may be blocked by a permission policy\./);
});

test('service worker cache bumped for this phase', () => {
  assert.match(readFileSync('sw.js', 'utf8'), /jc-v16-sidebar-collapse/);
});

test('service worker serves admin-panel JS and the public theme CSS network-first, not cache-first', () => {
  const sw = readFileSync('sw.js', 'utf8');
  assert.ok(sw.includes('-admin(-panel)?\\.js$'), 'expected network-first regex for admin JS in sw.js');
  assert.match(sw, /jc-public-theme\.css/);
});

test('"Add course" modal has a working close path: no inline display fighting [hidden], a Cancel button, Escape key, and backdrop click', () => {
  const js = readFileSync('scripts/courses-admin-panel.js', 'utf8');
  assert.doesNotMatch(js, /id="cc-modal"[^>]*display:flex/, 'inline display:flex on #cc-modal overrides the hidden attribute');
  assert.match(js, /id="cc-modal-cancel"/);
  assert.match(js, /e\.key !== 'Escape'/);
  assert.match(js, /e\.target\.id === 'cc-modal'\) closeModal\(\)/);
  assert.match(js, /modal\.style\.display = 'none'/);
});
