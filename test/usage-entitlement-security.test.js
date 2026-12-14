import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("authenticated quota RPCs require a server HMAC signature", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202612140002_add_signed_quota_entitlement_rpc.sql", import.meta.url),
    "utf8"
  );
  assert.match(migration, /auth\.uid\(\) <> p_user_id/i);
  assert.match(migration, /extensions\.hmac/i);
  assert.match(migration, /p_issued_at/i);
  assert.match(migration, /grant execute on function public\.snip_api_reserve_usage_verified\(uuid,text,bigint,text\) to authenticated/i);
  assert.match(migration, /revoke all on schema private from public, anon, authenticated/i);
});

test("usage API signs the verified ExtensionPay plan and forwards the caller JWT", async () => {
  const source = await readFile(new URL("../api/usage.js", import.meta.url), "utf8");
  assert.match(source, /QUOTA_ENTITLEMENT_SECRET/);
  assert.match(source, /createHmac\("sha256", QUOTA_SECRET\)/);
  assert.match(source, /const userId = await verifyUser\(token\)/);
  assert.match(source, /snip_api_reserve_usage_verified/);
  assert.match(source, /p_signature: signature/);
});