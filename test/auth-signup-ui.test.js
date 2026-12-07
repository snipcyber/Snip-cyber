import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const contentSource = fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8');
const pdfSource = fs.readFileSync(new URL('../pdf.js', import.meta.url), 'utf8');

function extractFunction(source, signature, nextSignature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const end = source.indexOf(nextSignature, start);
  assert.notEqual(end, -1, `missing function boundary: ${nextSignature}`);
  return source.slice(start, end).trim();
}

function popupHarness(replies, mode = 'signup') {
  const calls = [];
  const actions = [];
  const email = { value: 'person@example.com', disabled: false, focus() { actions.push('email-focus'); } };
  const password = { value: 'secret123', disabled: false, autocomplete: 'new-password' };
  const submit = { textContent: 'Create account', disabled: false };
  const status = { textContent: '' };
  const mainStatus = { textContent: '' };
  const panel = { hidden: false };
  const root = {
    isConnected: true,
    __authMode: mode,
    querySelector(selector) {
      return ({
        '.snip-auth-email': email,
        '.snip-auth-password': password,
        '.snip-auth-submit': submit,
        '.snip-auth-status': status,
        '.snip-status': mainStatus,
        '.snip-auth-panel': panel
      })[selector] || null;
    }
  };
  let replyIndex = 0;
  const context = {
    activeRoot: root,
    sendRuntimeMessageWithTimeout: async message => {
      calls.push(message);
      const reply = replies[replyIndex++];
      return typeof reply === "function" ? reply(message, root) : reply;
    },
    updateAuthUI: user => actions.push(['auth-ui', user.id]),
    showPlanChooser: () => actions.push('plan-chooser'),
    refreshUsage: async () => actions.push('refresh-usage'),
    console
  };
  const fn = extractFunction(contentSource, 'async function submitAuth()', '\n  function showPlanChooser(root)');
  vm.runInNewContext(`${fn}\nglobalThis.runSubmitAuth = submitAuth;`, context);
  return { run: () => context.runSubmitAuth(), calls, actions, email, password, submit, status, mainStatus, panel, root };
}

function pdfHarness(replies, mode = 'signup') {
  const calls = [];
  const actions = [];
  const elements = {
    email: { value: 'person@example.com', focus() { actions.push('email-focus'); } },
    password: { value: 'secret123', placeholder: 'Create password' },
    'auth-submit': { textContent: 'Create account', disabled: false },
    'auth-status': { textContent: '' },
    status: { textContent: '' },
    auth: { hidden: false }
  };
  let replyIndex = 0;
  const context = {
    authMode: mode,
    $: id => elements[id],
    send: async message => { calls.push(message); return replies[replyIndex++]; },
    refresh: async () => actions.push('refresh'),
    console
  };
  const fn = extractFunction(pdfSource, 'async function submitAuth()', '\n  async function search()');
  vm.runInNewContext(`${fn}\nglobalThis.runSubmitAuth = submitAuth;`, context);
  return { run: () => context.runSubmitAuth(), calls, actions, elements, context };
}

test('popup signup progress is displayed only once in the authentication panel', async () => {
  let resolveSignup;
  const h = popupHarness([], 'signup');
  const pending = new Promise(resolve => { resolveSignup = resolve; });
  // Replace the harness request with a deferred response so the in-flight UI can be inspected.
  const context = {
    activeRoot: h.root,
    sendRuntimeMessageWithTimeout: async () => pending,
    console
  };
  const fn = extractFunction(contentSource, 'async function submitAuth()', '\n  function showPlanChooser(root)');
  vm.runInNewContext(`${fn}\nglobalThis.runSubmitAuth = submitAuth;`, context);
  const running = context.runSubmitAuth();
  assert.equal(h.status.textContent, 'Creating your account…');
  assert.notEqual(h.mainStatus.textContent, 'Creating your account…');
  resolveSignup({ ok: true, needsEmailConfirmation: true });
  await running;
  assert.match(h.status.textContent, /confirm your account/);
  assert.notEqual(h.mainStatus.textContent, 'Creating your account…');
});

test('popup signup creates the account and requires a separate login', async () => {
  const h = popupHarness([{ ok: true, needsEmailConfirmation: false }]);
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_SIGNUP']);
  assert.equal(h.panel.hidden, false);
  assert.equal(h.root.__authMode, 'login');
  assert.equal(h.email.value, 'person@example.com');
  assert.equal(h.password.value, '');
  assert.match(h.status.textContent, /Account successfully created\. Please log in/);
  assert.match(h.mainStatus.textContent, /Account successfully created\. Please log in/);
  assert.equal(h.actions.some(x => Array.isArray(x) && x[0] === 'auth-ui'), false);
  assert.equal(h.actions.includes('plan-chooser'), false);
});

test('popup signup requiring email confirmation remains signed out', async () => {
  const h = popupHarness([{ ok: true, needsEmailConfirmation: true }]);
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_SIGNUP']);
  assert.equal(h.panel.hidden, false);
  assert.equal(h.root.__authMode, 'login');
  assert.equal(h.password.value, '');
  assert.match(h.status.textContent, /confirm your account/);
  assert.deepEqual(h.actions, ['email-focus']);
});

test('popup signup never treats account creation as an authenticated session', async () => {
  const h = popupHarness([{ ok: true, needsEmailConfirmation: false }]);
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_SIGNUP']);
  assert.equal(h.panel.hidden, false);
  assert.doesNotMatch(h.mainStatus.textContent, /Signed in successfully/);
  assert.match(h.status.textContent, /Account successfully created\. Please log in/);
  assert.equal(h.actions.some(x => Array.isArray(x) && x[0] === 'auth-ui'), false);
});

test('PDF signup creates the account and requires a separate login', async () => {
  const h = pdfHarness([{ ok: true, needsEmailConfirmation: false }]);
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_SIGNUP']);
  assert.equal(h.elements.auth.hidden, false);
  assert.equal(h.elements.email.value, 'person@example.com');
  assert.equal(h.elements.password.value, '');
  assert.equal(h.actions.length, 1);
  assert.match(h.elements['auth-status'].textContent, /Account successfully created\. Please log in/);
  assert.match(h.elements.status.textContent, /Account successfully created\. Please log in/);
});

test('PDF signup requiring email confirmation remains signed out', async () => {
  const h = pdfHarness([{ ok: true, needsEmailConfirmation: true }]);
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_SIGNUP']);
  assert.equal(h.elements.auth.hidden, false);
  assert.match(h.elements['auth-status'].textContent, /confirm your account/);
  assert.equal(h.actions.length, 1); // email focus
});

test('PDF signup never treats account creation as an authenticated session', async () => {
  const h = pdfHarness([{ ok: true, needsEmailConfirmation: false }]);
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_SIGNUP']);
  assert.equal(h.elements.auth.hidden, false);
  assert.match(h.elements['auth-status'].textContent, /Account successfully created\. Please log in/);
  assert.equal(h.actions.includes('refresh'), false);
});

test('popup login verifies the persisted session before signing in', async () => {
  const h = popupHarness([
    { ok: true, user: { id: 'login-response-user' } },
    { ok: true, user: { id: 'verified-login-user' } }
  ], 'login');
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_LOGIN', 'SNIP_AUTH_GET_SESSION']);
  assert.equal(h.panel.hidden, true);
  assert.ok(h.actions.some(x => Array.isArray(x) && x[0] === 'auth-ui' && x[1] === 'verified-login-user'));
  assert.ok(h.actions.includes('plan-chooser'));
});

test('popup login stays signed out when persisted session verification fails', async () => {
  const h = popupHarness([
    { ok: true, user: { id: 'login-response-user' } },
    { ok: false, user: { id: 'stale-user' } }
  ], 'login');
  await h.run();
  assert.equal(h.panel.hidden, false);
  assert.doesNotMatch(h.mainStatus.textContent, /Signed in successfully/);
  assert.match(h.status.textContent, /Login could not be verified/);
  assert.equal(h.actions.some(x => Array.isArray(x) && x[0] === 'auth-ui'), false);
  assert.equal(h.actions.includes('plan-chooser'), false);
});

test('PDF login verifies the persisted session before signing in', async () => {
  const h = pdfHarness([
    { ok: true, user: { id: 'login-response-user' } },
    { ok: true, user: { id: 'verified-pdf-user' } }
  ], 'login');
  await h.run();
  assert.deepEqual(h.calls.map(x => x.type), ['SNIP_AUTH_LOGIN', 'SNIP_AUTH_GET_SESSION']);
  assert.equal(h.elements.auth.hidden, true);
  assert.deepEqual(h.actions, ['refresh']);
  assert.match(h.elements.status.textContent, /Logged in successfully/);
});

test('PDF login rejects a user object when session verification itself failed', async () => {
  const h = pdfHarness([
    { ok: true, user: { id: 'login-response-user' } },
    { ok: false, user: { id: 'stale-user' } }
  ], 'login');
  await h.run();
  assert.equal(h.elements.auth.hidden, false);
  assert.match(h.elements['auth-status'].textContent, /could not verify your login/i);
  assert.equal(h.actions.includes('refresh'), false);
});

test('popup and PDF login code still performs session verification', () => {
  assert.match(contentSource, /const loginSession = await sendRuntimeMessageWithTimeout/);
  assert.match(pdfSource, /if \(!sessionState\?\.ok \|\| !sessionState\.user\)/);
});


test('popup signup success preserves the email and leaves the user signed out', async () => {
  const h = popupHarness([{ ok: true, needsEmailConfirmation: false }]);
  await h.run();
  assert.equal(h.panel.hidden, false);
  assert.equal(h.email.value, 'person@example.com');
  assert.equal(h.password.value, '');
  assert.equal(h.actions.some(x => Array.isArray(x) && x[0] === 'auth-ui'), false);
  assert.equal(h.actions.includes('plan-chooser'), false);
});
