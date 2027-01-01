import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = path => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const pdf = read("../pdf.js");
const web = read("../content.js");
const css = read("../content.css");
const pdfHtml = read("../pdf.html");
const background = read("../background.js");
const viewerCss = read("../web/viewer.css");
const viewerHtml = read("../web/viewer.html");

test("PDF text-layer render events cannot bypass the DOM readiness check", () => {
  assert.match(pdf, /const onRendered = evt => \{ if \(evt\?\.pageNumber === page && isReady\(\)\) finish\(true\); \};/);
});

test("PDF text-range matching preserves word boundaries and renders positioned multi-line marks", () => {
  assert.match(pdf, /getBoundingClientRect\?\.\(\)/);
  assert.match(pdf, /const sameLine = Math\.abs\(/);
  assert.match(pdf, /range\.getClientRects\(\)/);
  assert.match(pdf, /snip-pdf-range-overlay/);
  assert.match(pdf, /range\.setEnd\(last\.node,last\.offset\+last\.length\)/);
});

test("large PDF indexes are prewarmed without blocking the viewer and use bounded parallel extraction", () => {
  assert.match(pdf, /const concurrency = Math\.min\(3, total\)/);
  assert.match(pdf, /Promise\.all\(Array\.from\(\{ length: concurrency \}, \(\) => worker\(\)\)\)/);
  assert.match(pdf, /Warm the reusable local text index after the first render/);
  assert.match(pdf, /setTimeout\(\(\) => \{/);
  assert.match(pdf, /buildPdfIndex\(app\)\.catch/);
});

test("PDF.js iframe uses Snip teal for normal and selected matches", () => {
  assert.match(viewerCss, /--highlight-bg-color:\s*rgba\(0,\s*184,\s*208,\s*0\.30\)/);
  assert.match(viewerCss, /--highlight-selected-bg-color:\s*rgba\(0,\s*184,\s*208,\s*0\.42\)/);
  assert.doesNotMatch(viewerCss, /--highlight-(?:selected-)?bg-color:\s*rgba\(255,\s*255,\s*0/);
  assert.match(pdf, /\.textLayer \.highlight\.selected\{background-color:rgba\(0,184,208,\.42\)!important;color:inherit!important\}/);
  assert.match(pdf, /snip-pdf-range-overlay/);
  assert.match(pdf, /background:rgba\(0,184,208,\.34\)/);
});

test("web and PDF evidence use the same Snip teal palette", () => {
  assert.match(web, /rgba\(0,184,208,\.30\)/);
  assert.match(web, /rgba\(0, 184, 208, \.34\)/);
  assert.match(css, /rgba\(0,184,208,\.30\)/);
  assert.match(pdf, /rgba\(0,184,208,\.34\)/);
  assert.doesNotMatch(web, /rgba\(255,\s*255,\s*0/);
  assert.doesNotMatch(pdf, /rgba\(255,\s*225,\s*0/);
});

test("Executive Brief is removed from the PDF product and message handler", () => {
  assert.doesNotMatch(pdfHtml, /Executive Brief|brief-panel|brief-output/);
  assert.doesNotMatch(viewerHtml, /Executive Brief|executive-brief|brief-panel|brief-output/i);
  assert.doesNotMatch(pdf, /createExecutiveBrief|SNIP_BACKEND_PDF_SUMMARY/);
  assert.doesNotMatch(background, /SNIP_BACKEND_PDF_SUMMARY|\/api\/summary/);
});

test("multi-PDF chooser deduplicates documents, prioritizes the current PDF, and defaults to five selections", () => {
  assert.match(pdf, /if \(!known\.has\(doc\.url\)\) known\.set\(doc\.url, doc\)/);
  assert.match(pdf, /Number\(b\.url === pdfUrl\) - Number\(a\.url === pdfUrl\)/);
  assert.match(pdf, /checkbox\.checked = index < 5/);
  assert.match(pdf, /selected\.length > 5/);
});

test("multi-PDF search keeps the single-PDF Find action locked between document searches", () => {
  assert.match(pdf, /finally \{ searchInProgress = false; \$\('find'\)\.disabled=multiSearchInProgress; \}/);
  assert.match(pdf, /multiSearchEvidence\.push\(selectedForUi\)/);
  assert.match(pdf, /SNIP_USAGE_RESERVE/);
  assert.match(pdf, /SNIP_USAGE_COMMIT/);
  assert.match(pdf, /SNIP_USAGE_RELEASE/);
});
