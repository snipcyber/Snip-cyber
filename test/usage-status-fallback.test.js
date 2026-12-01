import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const contentSource = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
const pdfSource = fs.readFileSync(new URL("../pdf.js", import.meta.url), "utf8");

function extract(source, startSignature, endSignature) {
  const start = source.indexOf(startSignature);
  assert.notEqual(start, -1, `missing function: ${startSignature}`);
  const end = source.indexOf(endSignature, start);
  assert.notEqual(end, -1, `missing function boundary: ${endSignature}`);
  return source.slice(start, end).trim();
}

test("usage errors do not mislabel a user's plan as unavailable", () => {
  assert.doesNotMatch(contentSource, /Plan unavailable/i);
  assert.doesNotMatch(pdfSource, /Plan unavailable/i);

  const formatUsage = extract(contentSource, "function formatUsage(data)", "\n  async function refreshUsage(root)");
  const pdfUsageText = extract(pdfSource, "function usageText(x)", "\n  async function refresh()");
  const contentContext = {};
  const pdfContext = {};
  vm.runInNewContext(`${formatUsage}\nglobalThis.run = formatUsage;`, contentContext);
  vm.runInNewContext(`${pdfUsageText}\nglobalThis.run = usageText;`, pdfContext);

  assert.equal(contentContext.run({ ok: false }), "Usage status could not be checked. Try again.");
  assert.equal(pdfContext.run({ ok: false }), "Usage status could not be checked. Try again.");
});

test("temporary usage API errors preserve the last verified plan-card state", async () => {
  const refreshUsage = extract(contentSource, "async function refreshUsage(root)", "\n  function updatePlanCardState(root, knownUsage)");
  const usage = { textContent: "Pro · 250 of 500 Snips left this month" };
  const root = {
    isConnected: true,
    querySelector(selector) {
      return selector === ".snip-usage" ? usage : null;
    }
  };
  let planCardUpdates = 0;
  const context = {
    sendRuntimeMessage: async () => ({ ok: false, error: "temporary outage" }),
    formatUsage: () => "should not be called",
    updatePlanCardState: () => { planCardUpdates += 1; }
  };
  vm.runInNewContext(`${refreshUsage}\nglobalThis.run = refreshUsage;`, context);

  const result = await context.run(root);
  assert.equal(result.ok, false);
  assert.equal(usage.textContent, "Usage status could not be checked. Try again.");
  assert.equal(planCardUpdates, 0);
});
