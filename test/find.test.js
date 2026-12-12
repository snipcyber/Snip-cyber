import assert from "node:assert/strict";
import test from "node:test";

process.env.OPENAI_API_KEY ||= "test-only";
process.env.SUPABASE_URL ||= "https://test.supabase.co";
process.env.SUPABASE_ANON_KEY ||= "test-anon";
const { default: findHandler } = await import("../api/find.js");

function createResponse() {
  return {
    statusCode: 200,
    headers: { authorization: "Bearer test-token" },
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      return this;
    }
  };
}

const TEST_RESERVATION = "11111111-1111-4111-8111-111111111111";
const TEST_USER = "22222222-2222-4222-8222-222222222222";
function mockSupabase(url, options = {}) {
  if (String(url).endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: TEST_USER }), { status: 200 });
  if (String(url).includes("/rest/v1/rpc/snip_api_claim_usage_reservation")) {
    assert.equal(options.method, "POST");
    const payload = JSON.parse(options.body || "{}");
    return new Response(JSON.stringify({ ok: true, reservation_id: payload.p_reservation_id, plan: "free" }), { status: 200 });
  }
  return null;
}

function mockEmbeddings(url, options) {
  if (!String(url).includes("/v1/embeddings")) return null;
  const { input } = JSON.parse(options.body);
  return new Response(JSON.stringify({
    data: input.map((_, index) => ({ index, embedding: [1, 0, 0] }))
  }), { status: 200, headers: { "content-type": "application/json" } });
}

test("shortened model quote is rejected rather than returned as evidence", async () => {
  const originalFetch = globalThis.fetch;
  const source = "Cash and cash equivalents 18 864.5 1,022.4";
  globalThis.fetch = async (url, options) => {
    const supabase = mockSupabase(url, options);
    if (supabase) return supabase;
    const embeddings = mockEmbeddings(url, options);
    if (embeddings) return embeddings;
    return new Response(JSON.stringify({
    output_text: JSON.stringify({
      evidence: [{ block_index: 0, passage: "Cash and cash equivalents 18 864.5" }]
    })
  }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "What were cash and cash equivalents for FY2025?",
        blocks: [{ index: 0, id: "source", text: source, section: "PDF page 126", page: 126 }]
      },
      headers: { authorization: "Bearer test-token" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.evidence, []);
    // A shortened quote is not accepted as locatable evidence.
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("unrelated searches return no deterministic evidence", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const supabase = mockSupabase(url, options);
    if (supabase) return supabase;
    const embeddings = mockEmbeddings(url, options);
    if (embeddings) return embeddings;
    return new Response(JSON.stringify({
    output_text: JSON.stringify({ evidence: [] })
  }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "What is the meaning of the third instrument?",
        blocks: [{ index: 0, id: "unrelated", text: "The report describes its financial position at year end.", page: 4 }]
      },
      headers: { authorization: "Bearer test-token" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.evidence, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("candidate text budget preserves a highly relevant passage late in a long document", async () => {
  const originalFetch = globalThis.fetch;
  let submittedInput = "";
  globalThis.fetch = async (_url, options) => {
    const supabase = mockSupabase(_url, options);
    if (supabase) return supabase;
    const embeddings = mockEmbeddings(_url, options);
    if (embeddings) return embeddings;
    const request = JSON.parse(options.body);
    submittedInput = JSON.stringify(request.input);
    return new Response(JSON.stringify({
      output_text: JSON.stringify({ evidence: [] })
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const filler = "ordinary corporate disclosure narrative ".repeat(42);
    const blocks = Array.from({ length: 40 }, (_, index) => ({
      index,
      id: `long-${index}`,
      text: filler,
      section: `PDF page ${index + 1}`,
      page: index + 1
    }));
    blocks[39] = {
      index: 39,
      id: "late-answer",
      text: "Cash and cash equivalents for FY2025 were £864.5m at 29 March 2025.",
      section: "PDF page 40",
      page: 40
    };

    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "What were cash and cash equivalents for FY2025?",
        blocks
      },
      headers: { authorization: "Bearer test-token" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.match(submittedInput, /Cash and cash equivalents for FY2025 were £864\.5m/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an explicit section request never falls back to another section", async () => {
  const originalFetch = globalThis.fetch;
  let openAiCalled = false;
  globalThis.fetch = async (url, options) => {
    const supabase = mockSupabase(url, options);
    if (supabase) return supabase;
    const embeddings = mockEmbeddings(url, options);
    if (embeddings) return embeddings;
    openAiCalled = true;
    return new Response(JSON.stringify({ output_text: JSON.stringify({ evidence: [] }) }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  };
  try {
    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "What did the report say in the Legacy section?",
        blocks: [
          { index: 0, id: "other", section: "Financial Review", page: 10, text: "The company reported strong revenue growth in the year." }
        ]
      },
      headers: { authorization: "Bearer test-token" }
    }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.evidence, []);
    assert.equal(openAiCalled, false);
  } finally { globalThis.fetch = originalFetch; }
});

test("an explicit section request searches only matching section metadata", async () => {
  const originalFetch = globalThis.fetch;
  let submittedInput = "";
  globalThis.fetch = async (_url, options) => {
    const supabase = mockSupabase(_url, options);
    if (supabase) return supabase;
    const embeddings = mockEmbeddings(_url, options);
    if (embeddings) return embeddings;
    submittedInput = JSON.stringify(JSON.parse(options.body).input);
    return new Response(JSON.stringify({ output_text: JSON.stringify({ evidence: [] }) }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  };
  try {
    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "What did the report say in the Legacy section?",
        blocks: [
          { index: 0, id: "legacy", section: "Legacy Section", page: 10, text: "The legacy division was sold in 2025 after a strategic review." },
          { index: 1, id: "other", section: "Financial Review", page: 11, text: "The company reported strong revenue growth in the year." }
        ]
      },
      headers: { authorization: "Bearer test-token" }
    }, response);
    assert.equal(response.statusCode, 200);
    assert.match(submittedInput, /legacy division was sold/i);
    assert.doesNotMatch(submittedInput, /strong revenue growth/i);
  } finally { globalThis.fetch = originalFetch; }
});


test("multilingual question terms retain Unicode words for candidate ranking", async () => {
  const originalFetch = globalThis.fetch;
  let submittedInput = "";
  const source = "أعلنت الشركة عن نمو الإيرادات خلال السنة المالية.";
  globalThis.fetch = async (_url, options) => {
    const supabase = mockSupabase(_url, options);
    if (supabase) return supabase;
    const embeddings = mockEmbeddings(_url, options);
    if (embeddings) return embeddings;
    submittedInput = JSON.stringify(JSON.parse(options.body).input);
    return new Response(JSON.stringify({
      output_text: JSON.stringify({ evidence: [{ block_index: 0, passage: source }] })
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "ماذا أعلنت الشركة عن نمو الإيرادات؟",
        blocks: [{ index: 0, id: "arabic-source", text: source, section: "PDF page 2", page: 2 }]
      },
      headers: { authorization: "Bearer test-token" }
    }, response);
    assert.equal(response.statusCode, 200);
    assert.match(submittedInput, /أعلنت الشركة عن نمو الإيرادات/);
    assert.equal(response.body.evidence[0].passage, source);
    assert.equal(response.body.evidence[0].page, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("hybrid search separates lowercase sentence starts in PDF and web evidence", async () => {
  const originalFetch = globalThis.fetch;
  let embeddedPassages = [];
  globalThis.fetch = async (url, options) => {
    const supabase = mockSupabase(url, options);
    if (supabase) return supabase;
    if (String(url).includes("/v1/embeddings")) {
      const { input } = JSON.parse(options.body);
      embeddedPassages = input.slice(1);
      return new Response(JSON.stringify({
        data: input.map((_, index) => ({ index, embedding: [1, 0, 0] }))
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({
      output_text: JSON.stringify({ evidence: [] })
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "How did revenue and operating profit change?",
        blocks: [{
          index: 0,
          id: "source",
          text: "Revenue increased by 4%. operating profit fell by 2%.",
          section: "PDF page 1",
          page: 1
        }]
      },
      headers: { authorization: "Bearer test-token" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(embeddedPassages.sort(), [
      "Revenue increased by 4%.",
      "operating profit fell by 2%."
    ].sort());
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("evidence verification uses the active GPT-6.1 Terra model with low reasoning effort", async () => {
  const originalFetch = globalThis.fetch;
  let modelRequest = null;
  const passage = "The blue research aircraft completed 47 test flights during the 2025 evaluation programme.";
  globalThis.fetch = async (url, options) => {
    const supabase = mockSupabase(url, options);
    if (supabase) return supabase;
    const embeddings = mockEmbeddings(url, options);
    if (embeddings) return embeddings;
    if (String(url).includes("api.openai.com/v1/responses")) {
      modelRequest = JSON.parse(options.body);
      return new Response(JSON.stringify({
        output_text: JSON.stringify({ evidence: [{ block_index: 0, passage }] })
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  try {
    const response = createResponse();
    await findHandler({
      method: "POST",
      body: {
        reservation_id: TEST_RESERVATION,
        question: "How many test flights did the aircraft complete?",
        blocks: [{ index: 0, id: "flight-report", text: passage, section: "Research aircraft test report" }]
      },
      headers: { authorization: "Bearer test-token" }
    }, response);

    assert.equal(modelRequest?.model, "gpt-6.1-terra");
    assert.deepEqual(modelRequest?.reasoning, { effort: "low" });
    assert.equal(response.statusCode, 200);
    assert.ok(response.body.evidence.length > 0);
    assert.match(response.body.evidence[0].passage, /47 test flights/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
