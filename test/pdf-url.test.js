import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8');
const start = source.indexOf('function isPdfUrl(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'background.js must define isPdfUrl');
const isPdfUrl = vm.runInNewContext('(' + source.slice(start, end) + ')');

test('recognizes PDF filenames with query strings and fragments', () => {
  assert.equal(isPdfUrl('https://example.com/report.pdf'), true);
  assert.equal(isPdfUrl('https://example.com/report.PDF?download=1'), true);
  assert.equal(isPdfUrl('https://example.com/report.pdf#page=4'), true);
});

test('recognizes extensionless PDF viewer routes', () => {
  assert.equal(isPdfUrl('https://arxiv.org/pdf/1706.03762'), true);
  assert.equal(isPdfUrl('https://example.com/pdf/document-id'), true);
  assert.equal(isPdfUrl('https://example.com/pdf'), true);
});

test('does not classify unrelated routes as PDFs', () => {
  assert.equal(isPdfUrl('https://example.com/document/1706.03762'), false);
  assert.equal(isPdfUrl('https://example.com/pdf-viewer/1706.03762'), false);
  assert.equal(isPdfUrl(''), false);
  assert.equal(isPdfUrl(null), false);
});
