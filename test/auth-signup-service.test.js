import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
const start = source.indexOf('async function authSignup(email, password) {');
const end = source.indexOf('\nasync function authLogin(', start);
assert.notEqual(start, -1, 'authSignup must exist');
assert.notEqual(end, -1, 'authSignup boundary must exist');
const authSignupSource = source.slice(start, end);

function makeSignup(error) {
  const calls = [];
  const saved = [];
  const context = {
    supabaseAuth: async (path, options) => {
      calls.push({ path, options });
      if (error) throw error;
      return { access_token: 'access-token', refresh_token: 'refresh-token' };
    },
    saveSession: async session => saved.push(session)
  };
  vm.runInNewContext(`${authSignupSource}\nglobalThis.runSignup = authSignup;`, context);
  return { run: () => context.runSignup('person@example.com', 'long-enough-password'), calls, saved };
}

test('signup converts upstream 5xx into a clear account-service message without blocking anonymous use', async () => {
  const h = makeSignup(Object.assign(new Error('unexpected EOF'), { statusCode: 500 }));
  await assert.rejects(h.run(), error => {
    assert.match(error.message, /Account creation is temporarily unavailable/);
    assert.match(error.message, /continue using Snip without an account/);
    assert.equal(error.statusCode, 500);
    return true;
  });
  assert.equal(h.calls.length, 1);
  assert.equal(h.saved.length, 0);
});

test('signup preserves actionable client errors such as duplicate email or weak password', async () => {
  const h = makeSignup(Object.assign(new Error('Password should be at least 6 characters.'), { statusCode: 422 }));
  await assert.rejects(h.run(), /Password should be at least 6 characters/);
});

test('successful signup creates the account without persisting a login session', async () => {
  const h = makeSignup(null);
  const result = await h.run();
  assert.equal(result.access_token, 'access-token');
  assert.equal(h.saved.length, 0);
  assert.equal(h.calls[0].path, '/auth/v1/signup');
});