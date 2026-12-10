import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const catalog = JSON.parse(await readFile(new URL('../data/federal-laws-catalog.json', import.meta.url), 'utf8'));
const page = await readFile(new URL('../legal-research.html', import.meta.url), 'utf8');

test('Federal Laws snapshot keeps unique official record links and complete category metadata', () => {
  assert.equal(catalog.rawPortalRowCount, 1047);
  assert.equal(catalog.uniqueDetailPageCount, 1046);
  assert.equal(catalog.items.length, catalog.uniqueDetailPageCount);
  assert.equal(catalog.categories.length, 23);
  assert.equal(new Set(catalog.items.map(item => item.url)).size, catalog.items.length);
  assert.ok(catalog.items.every(item => item.title && item.url.startsWith('https://pakistancode.gov.pk/english/')));
  assert.ok(catalog.items.every(item => item.categoryIds.every(id => catalog.categories.some(category => category.id === id))));
  assert.equal(catalog.items.filter(item => item.categoryIds.length).length, catalog.categorySearchDistinctRecordCount);
  assert.equal(catalog.items.filter(item => !item.categoryIds.length).length, catalog.notReturnedByCategorySearchCount);
  assert.ok(catalog.categories.every(category => category.snapshotItemCount === catalog.items.filter(item => item.categoryIds.includes(category.id)).length));
});

test('Federal Laws directory renders independently of Supabase and links to official PDF records', () => {
  assert.match(page, /id="federal-catalog"/);
  assert.match(page, /data\/federal-laws-catalog\.json/);
  assert.match(page, /Open official record and PDF viewer/);
  assert.match(page, /same-origin display/);
  assert.match(page, /database search is unavailable in this page context/);
});
