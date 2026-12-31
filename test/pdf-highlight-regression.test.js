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

test("PDF text-range matching preserves word boundaries across positioned text spans", () => {
  assert.match(pdf, /getBoundingClientRect\?\.\(\)/);
  assert.match(pdf, /const sameLine = Math\.abs\(currentMidY - previousMidY\)/);
  assert.match(pdf, /gap > Math\.max\(0\.75, Math\.min\(2\.5/);
});

test("PDF.js iframe uses the soft purple palette for both normal and selected matches", () => {
  assert.match(viewerCss, /--highlight-bg-color:\s*rgba\(150,\s*140,\s*255,\s*0\.24\)/);
  assert.match(viewerCss, /--highlight-selected-bg-color:\s*rgba\(150,\s*140,\s*255,\s*0\.42\)/);
  assert.doesNotMatch(viewerCss, /--highlight-(?:selected-)?bg-color:\s*rgba\(255,\s*255,\s*0/);
  assert.match(pdf, /\.textLayer \.highlight\.selected\{background-color:rgba\(150,140,255,\.42\)!important;color:inherit!important\}/);
  assert.match(pdf, /doc\.documentElement\.style\.setProperty\('--highlight-selected-bg-color', 'rgba\(150,140,255,\.42\)'\)/);
  assert.match(pdf, /::highlight\(snip-pdf-evidence\)\{background-color:rgba\(150,140,255,\.42\)/);
});

test("web and PDF evidence use the same soft purple palette", () => {
  assert.match(web, /rgba\(150,140,255,\.36\)/);
  assert.match(web, /rgba\(150, 140, 255, \.42\)/);
  assert.match(css, /rgba\(150,140,255,\.36\)/);
  assert.match(pdf, /rgba\(150,140,255,\.42\)/);
  assert.doesNotMatch(web, /rgba\(255,\s*255,\s*0/);
  assert.doesNotMatch(pdf, /rgba\(255,\s*225,\s*0/);
});

test("Executive Brief is removed from the PDF product and message handler", () => {
  assert.doesNotMatch(pdfHtml, /Executive Brief|brief-panel|brief-output/);
  assert.doesNotMatch(viewerHtml, /Executive Brief|executive-brief|brief-panel|brief-output/i);
  assert.doesNotMatch(pdf, /createExecutiveBrief|SNIP_BACKEND_PDF_SUMMARY/);
  assert.doesNotMatch(background, /SNIP_BACKEND_PDF_SUMMARY|\/api\/summary/);
});
