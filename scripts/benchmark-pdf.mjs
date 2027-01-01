import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import {
  extractFinancialRows,
  extractFinancialRowsFromItems,
  extractPageLines
} from "../lib/pdf-search-utils.js";
import { splitIntoPassages } from "../lib/passage-segmentation.js";

const input = String(process.env.SNIP_BENCH_PDF_PATH || "").trim();
if (!input) {
  console.error("Set SNIP_BENCH_PDF_PATH to a local PDF file.");
  process.exit(2);
}
const filePath = path.resolve(input);
if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
  console.error("PDF benchmark file not found:", filePath);
  process.exit(2);
}
const stat = fs.statSync(filePath);
const maxBytes = 100 * 1024 * 1024;
if (stat.size > maxBytes) {
  console.error("Benchmark PDF exceeds Snip's 100 MB maximum plan limit.");
  process.exit(2);
}

const bytes = fs.readFileSync(filePath);
const memoryBefore = process.memoryUsage();
const started = performance.now();
let pageCount = 0;
let characterCount = 0;
let financialRowCount = 0;
let passageCount = 0;

const parsed = await pdfParse(bytes, {
  pagerender: async pageData => {
    pageCount += 1;
    const content = await pageData.getTextContent();
    const items = Array.isArray(content?.items) ? content.items : [];
    const lines = extractPageLines(items);
    const text = lines.join("\n");
    characterCount += text.length;
    const rows = items.length
      ? extractFinancialRowsFromItems(items, pageCount, financialRowCount)
      : extractFinancialRows(text, pageCount, financialRowCount);
    financialRowCount += rows.length;
    return `\n[[SNIP_PAGE_${pageCount}]]\n${text}\n`;
  }
});
const extractedText = String(parsed.text || "");
passageCount = splitIntoPassages(extractedText).length;
const elapsedMs = performance.now() - started;
const memoryAfter = process.memoryUsage();
const sizeMb = stat.size / (1024 * 1024);
const maxElapsedMs = Number(process.env.SNIP_BENCH_MAX_ELAPSED_MS || 15000);
const maxRssMb = Number(process.env.SNIP_BENCH_MAX_RSS_MB || 512);
const performanceBudgetPassed = elapsedMs <= maxElapsedMs && memoryAfter.rss / (1024 * 1024) <= maxRssMb;
const result = {
  file: path.basename(filePath),
  sizeMb: Number(sizeMb.toFixed(2)),
  pageCount: Number(parsed.numpages || pageCount),
  extractedCharacters: characterCount,
  passages: passageCount,
  financialRows: financialRowCount,
  elapsedMs: Number(elapsedMs.toFixed(1)),
  pagesPerSecond: Number((pageCount / Math.max(elapsedMs / 1000, 0.001)).toFixed(2)),
  mbPerSecond: Number((sizeMb / Math.max(elapsedMs / 1000, 0.001)).toFixed(2)),
  heapDeltaMb: Number(((memoryAfter.heapUsed - memoryBefore.heapUsed) / (1024 * 1024)).toFixed(2)),
  rssMb: Number((memoryAfter.rss / (1024 * 1024)).toFixed(2)),
  maxElapsedMs,
  maxRssMb,
  performanceBudgetPassed
};
console.log("SNIP_PDF_BENCHMARK " + JSON.stringify(result));
if (!performanceBudgetPassed) {
  console.error(`PDF benchmark exceeded budget: elapsed ${elapsedMs.toFixed(1)}ms (max ${maxElapsedMs}ms), RSS ${(memoryAfter.rss / (1024 * 1024)).toFixed(2)}MB (max ${maxRssMb}MB).`);
  process.exitCode = 1;
}
