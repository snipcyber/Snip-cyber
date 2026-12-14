import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test, { afterEach } from "node:test";

process.env.SUPABASE_URL ||= "https://test.supabase.co";
process.env.SUPABASE_ANON_KEY ||= "test-anon";
process.env.QUOTA_ENTITLEMENT_SECRET ||= "test-quota-secret";

const { default: usageHandler } = await import("../api/usage.js");
const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
});

function response() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; }
  };
}

async function invoke(body, headers = {}) {
  const res = response();
  await usageHandler({ method: "POST", body, headers }, res);
  return res;
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" }
  });
}

test("anonymous usage status hashes the installation key before calling Supabase", async () => {
  const key = "snip-installation-test";
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return jsonResponse({ ok: true, used: 2, limit: 10, remaining: 8 });
  };

  const res = await invoke({ action: "status" }, {
    "x-snip-extensionpay-key": key  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.plan, "anonymous");
  assert.equal(res.body.authenticated, false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /rpc\/snip_api_anon_get_usage$/);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    p_install_hash: createHash("sha256").update(key).digest("hex")
  });
  assert.equal(calls[0].options.headers.apikey, "test-anon");
  assert.equal("Authorization" in calls[0].options.headers, false);
});

test("anonymous usage reserve uses the hashed install-scoped RPC", async () => {
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return jsonResponse({ ok: true, reservation_id: "22222222-2222-4222-8222-222222222222", used: 3, limit: 10 });
  };
  const res = await invoke({ action: "reserve" }, { "x-snip-extensionpay-key": "snip-installation-test" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.plan, "anonymous");
  assert.ok(calls[0].url.includes("snip_api_anon_reserve_usage"));
  assert.equal(calls[0].options.headers.apikey, "test-anon");
  assert.equal("Authorization" in calls[0].options.headers, false);
});
test("authenticated Pro reservation verifies the session and ExtensionPay plan", async () => {
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const address = String(url);
    calls.push({ url: address, options });
    if (address.endsWith("/auth/v1/user")) return jsonResponse({ id: "user-123" });
    if (address.includes("extensionpay.com")) {
      return jsonResponse({ paid: true, plan: { nickname: "Pro", unitAmountCents: 500, currency: "usd", interval: "month", intervalCount: 1 } });
    }
    return jsonResponse({ ok: true, reservation_id: "reservation-123", used: 1, limit: 500 });
  };

  const res = await invoke({ action: "reserve" }, {
    authorization: "Bearer valid-session",
    "x-snip-extensionpay-key": "extensionpay-key"
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.plan, "pro");
  assert.equal(res.body.authenticated, true);
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /\/auth\/v1\/user$/);
  assert.match(calls[1].url, /extensionpay\.com\/extension\/snip\/api\/v2\/user/);  assert.match(calls[2].url, /rpc\/snip_api_reserve_usage_verified$/);
  const signedArgs = JSON.parse(calls[2].options.body);
  assert.equal(signedArgs.p_user_id, "user-123");
  assert.equal(signedArgs.p_plan, "pro");
  assert.ok(Number.isInteger(signedArgs.p_issued_at));
  assert.match(signedArgs.p_signature, /^[0-9a-f]{64}$/);
  assert.equal(calls[2].options.headers.apikey, "test-anon");
  assert.equal(calls[2].options.headers.Authorization, "Bearer valid-session");
});

test("authenticated Unlimited reservation maps the $15 plan to unlimited", async () => {
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const address = String(url);
    calls.push(address);
    if (address.endsWith("/auth/v1/user")) return jsonResponse({ id: "user-456" });
    if (address.includes("extensionpay.com")) {
      return jsonResponse({ paid: true, plan: { nickname: "Unlimited", unitAmountCents: 1500, currency: "usd", interval: "month", intervalCount: 1 } });
    }
    return jsonResponse({ ok: true, reservation_id: "reservation-456" });
  };

  const res = await invoke({ action: "reserve" }, {
    authorization: "Bearer valid-session",
    "x-snip-extensionpay-key": "extensionpay-key"
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.plan, "unlimited");
  assert.equal(calls.length, 3);
});

test("authenticated commit does not re-check the subscription and scopes the RPC to the user", async () => {
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const address = String(url);
    calls.push({ url: address, options });
    if (address.endsWith("/auth/v1/user")) return jsonResponse({ id: "user-789" });
    return jsonResponse({ ok: true, status: "committed" });
  };

  const res = await invoke({ action: "commit", reservation_id: "11111111-1111-4111-8111-111111111111" }, {
    authorization: "Bearer valid-session",
    "x-snip-extensionpay-key": "extensionpay-key"
  });

  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /rpc\/snip_api_commit_usage$/);
  assert.deepEqual(JSON.parse(calls[1].options.body), {    p_reservation_id: "11111111-1111-4111-8111-111111111111"
  });
  assert.equal(calls[1].options.headers.apikey, "test-anon");
  assert.equal(calls[1].options.headers.Authorization, "Bearer valid-session");
});

test("unknown paid ExtensionPay plans fail closed without creating a reservation", async () => {
  const calls = [];
  global.fetch = async url => {
    const address = String(url);
    calls.push(address);
    if (address.endsWith("/auth/v1/user")) return jsonResponse({ id: "user-unknown" });
    return jsonResponse({ paid: true, plan: { nickname: "Legacy plan", unitAmountCents: 999 } });
  };

  const res = await invoke({ action: "reserve" }, {
    authorization: "Bearer valid-session",
    "x-snip-extensionpay-key": "extensionpay-key"
  });

  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, { error: "Usage service unavailable." });
  assert.equal(calls.length, 2);
});

test("yearly and one-time plans fail closed even when their nickname and price match", async () => {
  for (const interval of ["year", "once"]) {
    const calls = [];
    global.fetch = async url => {
      const address = String(url);
      calls.push(address);
      if (address.endsWith("/auth/v1/user")) return jsonResponse({ id: "user-nonmonthly" });
      return jsonResponse({
        paid: true,
        plan: { nickname: "Pro", unitAmountCents: 500, currency: "usd", interval, intervalCount: interval === "once" ? null : 1 }
      });
    };

    const res = await invoke({ action: "reserve" }, {
      authorization: "Bearer valid-session",
      "x-snip-extensionpay-key": "extensionpay-key"
    });

    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { error: "Usage service unavailable." });
    assert.equal(calls.length, 2, "must reject before creating a reservation");
  }
});

test("anonymous usage requires an installation identity and rejects unknown actions", async () => {  global.fetch = async () => {
    throw new Error("fetch must not run");
  };

  const missingKey = await invoke({ action: "status" });
  assert.equal(missingKey.statusCode, 401);

  const unknownAction = await invoke({ action: "delete" }, {
    "x-snip-extensionpay-key": "snip-installation-test"
  });
  assert.equal(unknownAction.statusCode, 400);
});

test("ExtensionPay subscription lifecycle follows its documented paid flag", async () => {
  const cases = [
    { label: "active subscription", paid: true, subscriptionStatus: "active", expectedPlan: "pro", expectedStatus: 200 },
    { label: "failed payment", paid: false, subscriptionStatus: "past_due", expectedPlan: "free", expectedStatus: 200 },
    { label: "expired cancellation", paid: false, subscriptionStatus: "canceled", expectedPlan: "free", expectedStatus: 200 },
    // A cancellation scheduled for the end of the current paid period remains active until then.
    { label: "cancel at period end", paid: true, subscriptionStatus: "active", subscriptionCancelAt: "2030-01-01T00:00:00.000Z", expectedPlan: "pro", expectedStatus: 200 }
  ];

  for (const scenario of cases) {
    const calls = [];
    global.fetch = async (url, options = {}) => {
      const address = String(url);
      calls.push({ url: address, options });
      if (address.endsWith("/auth/v1/user")) return jsonResponse({ id: "user-lifecycle" });
      if (address.includes("extensionpay.com")) {
        return jsonResponse({
          paid: scenario.paid,
          subscriptionStatus: scenario.subscriptionStatus,
          subscriptionCancelAt: scenario.subscriptionCancelAt || null,
          plan: scenario.paid
            ? { nickname: "Pro", unitAmountCents: 500, currency: "usd", interval: "month", intervalCount: 1 }
            : null
        });
      }
      return jsonResponse({ ok: true, reservation_id: "reservation-lifecycle" });
    };

    const res = await invoke({ action: "reserve" }, {
      authorization: "Bearer valid-session",
      "x-snip-extensionpay-key": "extensionpay-key"
    });

    assert.equal(res.statusCode, scenario.expectedStatus, scenario.label);
    assert.equal(res.body.plan, scenario.expectedPlan, scenario.label);
    assert.equal(calls.length, 3, scenario.label);
    assert.match(calls[2].url, /rpc\/snip_api_reserve_usage_verified$/, scenario.label);
    const signedArgs = JSON.parse(calls[2].options.body);
    assert.equal(signedArgs.p_user_id, "user-lifecycle", scenario.label);
    assert.equal(signedArgs.p_plan, scenario.expectedPlan, scenario.label);
    assert.ok(Number.isInteger(signedArgs.p_issued_at), scenario.label);
    assert.match(signedArgs.p_signature, /^[0-9a-f]{64}$/, scenario.label);
  }
});