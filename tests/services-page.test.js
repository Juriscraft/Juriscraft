import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html = readFileSync('services.html', 'utf8');
const css = readFileSync('styles/services-page.css', 'utf8');

test('services page has hero, search and filter chips', () => {
  assert.match(html, /id="sv-search"/);
  assert.match(html, /id="sv-chips"/);
  for (const label of ['All', 'Core Legal Services', 'Practice Areas & Tools', 'Learning & Courses', 'Library & Publications', 'JLSC']) {
    assert.ok(html.includes(`'${label}'`), `missing chip ${label}`);
  }
});

test('services page groups cards into the four titled sections', () => {
  for (const t of ['Core Legal Services & Practice Areas', 'Legal Tools & Research', 'Learning, Courses & Training', 'Library, Publications & JLSC']) {
    assert.ok(html.includes(t), `missing section ${t}`);
  }
  assert.match(css, /repeat\(auto-fit,minmax\(280px,1fr\)\)/);
});

test('badge is a separate block above the title and CTA is bottom-aligned', () => {
  assert.match(html, /<span class="sv-badge">[^]*?<\/span><h3>/);
  assert.match(css, /\.sv-badge\{[^}]*text-transform:uppercase/);
  assert.match(css, /\.sv-card\{[^}]*flex-direction:column/);
  assert.match(css, /\.sv-cta\{[^}]*margin-top:auto/);
  assert.ok(html.includes('Open →'));
});

test('self-link and unpublished rows are excluded', () => {
  assert.match(html, /slug !== 'services'/);
  assert.match(html, /is_published !== false/);
  assert.match(html, /\.eq\('is_published', true\)/);
});

test('canonical and sitemap still cover services page', () => {
  assert.match(html, /<link rel="canonical" href="https:\/\/juriscraftpakistan\.com\/services"/);
  assert.match(readFileSync('sitemap.xml', 'utf8'), /\/services/);
});

test('legacy scripts archived and sw cache bumped', () => {
  assert.ok(!existsSync('scripts/practice-areas-data.js'));
  assert.ok(!existsSync('scripts/syllabus-router-patch.js'));
  assert.ok(existsSync('archive/legacy-scripts/README.md'));
  assert.match(readFileSync('sw.js', 'utf8'), /jc-v\d+-/);
});

test('phase 3: robots.txt keeps old blocks and adds cleanup folders', () => {
  const r = readFileSync('robots.txt', 'utf8');
  for (const d of ['/api/', '/dev-docs/', '/qa/', '/archive/', '/updated-files/', '/tests/', '/docs/']) assert.ok(r.includes(`Disallow: ${d}`), d);
  assert.match(r, /Sitemap: https:\/\/juriscraftpakistan\.com\/sitemap\.xml/);
  const s = readFileSync('sitemap.xml', 'utf8');
  assert.ok(!/archive\/|updated-files|\/tests\/|\/docs\//.test(s));
});

test('phase 3: .vercelignore and sw.js header', () => {
  const ig = readFileSync('.vercelignore', 'utf8').split('\n');
  for (const d of ['archive/', 'updated-files/', 'tests/']) assert.ok(ig.includes(d), d);
  const v = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const h = v.headers.find((x) => x.source === '/sw.js');
  assert.ok(h.headers.some((x) => x.key === 'Cache-Control' && /max-age=0/.test(x.value)));
  assert.ok(v.rewrites.length >= 73 && v.redirects.length >= 9);
});
