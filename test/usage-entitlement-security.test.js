import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("plan-parameterized usage RPCs are restricted to the server role", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202612140001_lock_usage_entitlements_to_server.sql", import.meta.url),
    "utf8"
  );
  assert.match(migration, /revoke all on function public\.snip_api_get_usage\(text\) from public, anon, authenticated/i);
  assert.match(migration, /revoke all on function public\.snip_api_reserve_usage\(text\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.snip_api_get_usage\(text\) to service_role/i);
  assert.match(migration, /grant execute on function public\.snip_api_reserve_usage\(text\) to service_role/i);
});

test("usage API uses server-only database credentials and never forwards caller JWT to quota RPCs", async () => {
  const source = await readFile(new URL("../api/usage.js", import.meta.url), "utf8");
  assert.match(source, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(source, /Authorization: "Bearer " \+ SERVICE_ROLE/);
  assert.match(source, /const userId = await verifyUser\(token\)/);
  assert.match(source, /snip_reserve_usage/);
  assert.doesNotMatch(source, /rpc\(fn,\s*\{[^}]*\},\s*token\)/);
});