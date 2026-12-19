import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html = readFileSync('feedback.html', 'utf8');
const css = readFileSync('styles/feedback-page.css', 'utf8');
const sitemap = readFileSync('sitemap.xml', 'utf8');
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const sw = readFileSync('sw.js', 'utf8');
const origin = 'https://juriscraftpakistan.com';

test('public Survey page preserves its hero, category guide, form, FAQ, and existing field flow', () => {
  for (const marker of ['id="page-title"', 'id="categories-heading"', 'id="jc-feedback-form-section"', 'id="faq"', 'id="jc-feedback-form"']) {
    assert.ok(html.includes(marker), `missing key Survey element: ${marker}`);
  }
  for (const field of ['name="name"', 'name="email"', 'name="category"', 'name="reference"', 'name="message"']) {
    assert.ok(html.includes(field), `missing form field ${field}`);
  }
  assert.match(html, /mailto:info@juriscraftpakistan\.com/);
});

test('Survey is indexable, canonical, and represented once in sitemap and structured data', () => {
  assert.match(html, /<meta name="robots" content="index,follow/);
  assert.ok(html.includes(`<link rel="canonical" href="${origin}/feedback.html">`));
  assert.ok(sitemap.includes(`<loc>${origin}/feedback.html</loc>`));
  assert.equal((html.match(/<script type="application\/ld\+json">/g) || []).length, 1);
  const schemaText = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  const graph = JSON.parse(schemaText || 'null')['@graph'];
  assert.ok(graph.some((item) => item['@type'] === 'WebPage'));
  assert.ok(graph.some((item) => item['@type'] === 'BreadcrumbList'));
  assert.ok(graph.some((item) => item['@type'] === 'FAQPage'));
});

test('Survey assets exist and markup has no archive, updated-files, or tests references', () => {
  assert.ok(existsSync('styles/feedback-page.css'));
  assert.ok(existsSync('scripts/public-nav.js'));
  assert.match(html, /href="\/styles\/feedback-page\.css\?v=1"/);
  assert.doesNotMatch(html, /(?:archive|updated-files|tests)\//i);
  assert.match(css, /:focus-visible/);
});

test('Survey static route stays direct and service-worker response policy is not overridden', () => {
  assert.ok(!vercel.rewrites.some((rule) => rule.source === '/feedback.html'));
  assert.equal(vercel.headers.length, 1, 'only the /sw.js header rule exists');
  assert.equal(vercel.headers[0].source, '/sw.js');
  assert.match(sw, /jc-v\d+-/);
  assert.ok(!sw.includes('/styles/feedback-page.css'), 'Survey stylesheet is not precached; normal static cache handles it');
});

test('form communicates validation errors and supports keyboard-friendly correction', () => {
  assert.match(html, /form\.checkValidity\(\)/);
  assert.match(html, /form\.reportValidity\(\)/);
  assert.match(html, /invalidField\.focus\(\)/);
  assert.match(html, /aria-invalid/);
  assert.match(html, /aria-live="polite"/);
  assert.match(css, /@media \(max-width: 600px\)/);
});
