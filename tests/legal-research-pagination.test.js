import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../legal-research.html', import.meta.url), 'utf8');

test('statute results are paged in groups of exactly 20 with previous/next navigation', () => {
  assert.match(page, /const STATUTE_PAGE_SIZE = 20/);
  assert.match(page, /\.range\(offset, offset \+ STATUTE_PAGE_SIZE - 1\)/);
  assert.match(page, /Page \$\{statutePage \+ 1\} of \$\{pageCount\}/);
  assert.match(page, /previous\.disabled = statutePage === 0/);
  assert.match(page, /next\.disabled = statutePage \+ 1 >= pageCount/);
  assert.match(page, /load\(statutePage \+ 1\)/);
  assert.match(page, /load\(statutePage - 1\)/);
});

test('PDF preview uses the official direct URL and keeps a new-tab fallback', () => {
  assert.match(page, /frame\.src = pdfHref/);
  assert.match(page, /Preview official PDF/);
  assert.match(page, /Open official PDF in a new tab/);
  assert.match(page, /pdfLink\.rel = 'noopener noreferrer'/);
});
