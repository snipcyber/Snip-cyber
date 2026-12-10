[stdout cut: the last 4000 of 18050 bytes]
7.2m, an undrawn committed syndicated bank revolving credit facility of £850.0m and undrawn uncommitted facilities amounting to £25.0m."
    }
  ];

  const result = selectLiquidityEvidence(
    "At 28 March 2026, what made up Marks and Spencer Group plc total liquidity? Break down each component and its amount.",
    blocks
  );

  assert.ok(result);
  assert.equal(result.row.page, 24);
  assert.equal(result.row.id, "pdf-24-10");
  assert.equal(result.period, "28 March 2026");
  assert.deepEqual(result.components, [
    { label: "Cash and cash equivalents", amount: "£997.2m" },
    { label: "Undrawn committed syndicated bank revolving credit facility", amount: "£850.0m" },
    { label: "Undrawn uncommitted facilities", amount: "£25.0m" }
  ]);
  assert.ok(result.answer.includes("Total liquidity: £1,872.1m"));
  assert.equal(result.sourceQuote, blocks[0].text);
});

test("liquidity extraction recognises plural components wording", () => {
  const disclosure = "At 28 March 2026, the Group had liquidity of £1,872.1m, comprising cash and cash equivalents of £997.2m, an undrawn committed syndicated bank revolving credit facility of £850.0m, and undrawn uncommitted facilities amounting to £25.0m.";
  const result = selectLiquidityEvidence(
    "What was the Group liquidity at 28 March 2026, and what were its components?",
    [{ id: "p24", index: 10, page: 24, section: "PDF page 24", text: disclosure }]
  );
  assert.ok(result);
  assert.equal(result.period, "28 March 2026");
  assert.equal(result.components.length, 3);
  assert.match(result.answer, /Total liquidity: £1,872\.1m/);
});

test("liquidity extraction joins a disclosure split across PDF text blocks on the same page", () => {
  const blocks = [
    { id: "p24-a", index: 10, page: 24, section: "PDF page 24", text: "At 28 March 2026, the Group had liquidity of £1,872.1m (2024/25: £1,739.5m)," },
    { id: "p24-b", index: 11, page: 24, section: "PDF page 24", text: "comprising cash and cash equivalents of £997.2m (2024/25: £864.5m)," },
    { id: "p24-c", index: 12, page: 24, section: "PDF page 24", text: "an undrawn committed syndicated bank revolving credit facility of £850.0m (set to mature in December 2030)," },
    { id: "p24-d", index: 13, page: 24, section: "PDF page 24", text: "and undrawn uncommitted facilities amounting to £25.0m." }
  ];

  const result = selectLiquidityEvidence(
    "At 28 March 2026, what made up total liquidity? Break down each component.",
    blocks
  );

  assert.ok(result);
  assert.equal(result.row.page, 24);
  assert.equal(result.row.id, "p24-a");
  assert.match(result.sourceQuote, /liquidity of £1,872\.1m/);
  assert.match(result.sourceQuote, /cash and cash equivalents of £997\.2m/);
  assert.match(result.sourceQuote, /undrawn committed syndicated bank revolving credit facility of £850\.0m/);
  assert.match(result.sourceQuote, /undrawn uncommitted facilities amounting to £25\.0m/);
});

test("liquidity extraction respects the requested date and fails closed on incomplete or inconsistent passages", () => {
  const base = "At 28 March 2026, the Group had liquidity of £1,872.1m, comprising cash and cash equivalents of £997.2m, an undrawn committed syndicated bank revolving credit facility of £850.0m, and undrawn uncommitted facilities amounting to £25.0m.";
  const block = (text, page = 24) => [{ id: "p", index: 0, page, section: "PDF", text }];

  assert.equal(
    selectLiquidityEvidence("What made up liquidity at 29 March 2025?", block(base)),
    null
  );
  assert.equal(
    selectLiquidityEvidence("Break down total liquidity at 28 March 2026", block(base.replace("£25.0m", "£250.0m"))),
    null
  );
  assert.equal(
    selectLiquidityEvidence("Break down total liquidity at 28 March 2026", block(base.replace(", and undrawn uncommitted facilities amounting to £25.0m", ""))),
    null
  );
  assert.equal(
    selectLiquidityEvidence("Why did liquidity change at 28 March 2026?", block(base)),
    null
  );
});