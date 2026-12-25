import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const courses = readFileSync('courses.html', 'utf8');
const track = readFileSync('course-track.html', 'utf8');
const js = readFileSync('scripts/public-course-catalog.js', 'utf8');
const css = readFileSync('styles/courses-page.css', 'utf8');
const sitemap = readFileSync('sitemap.xml', 'utf8');

test('courses page has hero, live search, chip container and catalog mount', () => {
  assert.match(courses, /id="cs-search"/);
  assert.match(courses, /id="cs-chips"/);
  assert.match(courses, /id="public-course-catalog"/);
  assert.match(courses, /<body class="cs-page">/);
  assert.match(courses, /courses-page\.css/);
  assert.match(track, /id="public-track-nav"/);
  assert.match(track, /courses-page\.css/);
});

test('every track (LAT, GAT, Judiciary, LL.B., LLM, PhD, Bar Vocational) is a tab with a hash slug', () => {
  for (const slug of ['lat', 'gat', 'judiciary', 'llb', 'llm', 'phd-law', 'bar-vocational']) {
    assert.ok(js.includes(`slug: "${slug}"`), slug);
  }
  assert.match(js, /llb-sem-/);
  assert.match(js, /hashchange/);
});

test('cards: badge on its own line before the title, 2-line description, bottom-pinned CTA', () => {
  assert.match(js, /class="cs-badge">[\s\S]*?<h3>/);
  assert.ok(js.includes('View track →') && js.includes('View modules →'));
  assert.match(css, /\.cs-badge\{[^}]*text-transform:uppercase/);
  assert.match(css, /\.cs-card\{[^}]*flex-direction:column/);
  assert.match(css, /\.cs-cta\{[^}]*margin-top:auto/);
  assert.match(css, /-webkit-line-clamp:2/);
  assert.match(css, /repeat\(auto-fit,minmax\(280px,1fr\)\)/);
});

test('display-only typo fixes and brand name', () => {
  assert.match(js, /English grammer/);
  assert.match(js, /"English Grammar"/);
  for (const f of [courses, track]) assert.ok(!f.includes('JurisCraft AI'));
  assert.match(courses, /JurisCraft Pakistan/);
  assert.match(js, /\| JurisCraft Pakistan/);
});

test('Phase B2: card badge prefers course_category, falls back to track label then Open Track', () => {
  assert.match(js, /course_category/);
  assert.match(js, /course\.course_category \|\| info\.short \|\| "Open Track"/);
});

test('only published rows are fetched and courses table is never written to', () => {
  assert.match(js, /\.eq\("status", "published"\)/);
  assert.ok(!/\.(insert|update|delete|upsert)\(/.test(js));
});

test('sitemap lists each track page and the courses index, canonical set per track', () => {
  assert.ok(sitemap.includes('https://juriscraftpakistan.com/courses<'));
  for (const t of ['lat', 'gat', 'llb', 'llm', 'phd-law']) assert.ok(sitemap.includes(`/course-track?track=${t}<`), t);
  assert.ok(!sitemap.includes('/course-track<'));
  assert.match(js, /canonical/);
  assert.match(js, /location\.replace\("\/courses"\)/);
});

test('softened Direct answer line and service worker cache bump', () => {
  assert.match(css, /body\.cs-page \.jc-aeo-answer/);
  assert.match(readFileSync('sw.js', 'utf8'), /jc-v20-auth-logo-profile-hero/);
});
