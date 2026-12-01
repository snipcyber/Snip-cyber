import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = path => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const background = read("../background.js");
const contentScript = read("../content.js");
const findApi = read("../api/find.js");
const pdfApi = read("../api/pdf-find.js");
const pdfViewer = read("../pdf.js");

test("web search client timeouts allow the backend OpenAI timeout to finish", () => {
  const backendBlock = background.slice(
    background.indexOf("async function requestSnipEvidence"),
    background.indexOf("chrome.runtime.onMessage.addListener")
  );
  const backendTimeout = Number(
    backendBlock.match(/setTimeout\(\(\) => controller\.abort\(\), (\d+)\)/)?.[1]
  );
  const clientBlock = contentScript.slice(
    contentScript.indexOf("async function requestEvidence(blocks)"),
    contentScript.indexOf("async function renewReservation()")
  );
  const clientTimeout = Number(clientBlock.match(/\},\s*(\d+)\s*\);/)?.[1]);
  const openAiTimeout = Number(findApi.match(/const DEFAULT_OPENAI_TIMEOUT_MS = (\d+);/)?.[1]);

  assert.ok(Number.isFinite(backendTimeout), "background search timeout must be explicit");
  assert.ok(Number.isFinite(clientTimeout), "content-script search timeout must be explicit");
  assert.ok(Number.isFinite(openAiTimeout), "backend OpenAI timeout must be explicit");
  assert.ok(backendTimeout >= openAiTimeout + 10000, "background must allow backend timeout plus response overhead");
  assert.ok(clientTimeout >= backendTimeout + 5000, "content script must allow background timeout plus response overhead");
});

test("PDF client timeout exceeds the 120-second backend extraction timeout", () => {
  const backendTimeout = Number(pdfApi.match(/const DEFAULT_TIMEOUT_MS = (\d+);/)?.[1]);
  const pdfBlock = background.slice(
    background.indexOf("if (message?.type === 'SNIP_BACKEND_PDF_FIND')"),
    background.indexOf("if (message?.type === 'SNIP_BACKEND_PDF_SUMMARY')")
  );
  const clientTimeout = Number(pdfBlock.match(/AbortSignal\.timeout\((\d+)\)/)?.[1]);

  assert.equal(backendTimeout, 120000);
  assert.ok(clientTimeout >= backendTimeout + 10000, "PDF client must allow extraction timeout plus response overhead");
});

test("PDF viewer waits long enough for PDF search and summary requests", () => {
  const sendBlock = pdfViewer.slice(
    pdfViewer.indexOf("function send(message)"),
    pdfViewer.indexOf("function usageText(x)")
  );
  const timeouts = sendBlock.match(
    /const timeoutMs = message\?\.type === 'SNIP_BACKEND_PDF_FIND'\s*\? (\d+)\s*:\s*message\?\.type === 'SNIP_BACKEND_PDF_SUMMARY'\s*\? (\d+)\s*:\s*(\d+);/
  );

  assert.ok(timeouts, "PDF message timeout must be selected by request type");
  assert.equal(Number(timeouts[1]), 140000);
  assert.equal(Number(timeouts[2]), 70000);
  assert.equal(Number(timeouts[3]), 16000);
});
