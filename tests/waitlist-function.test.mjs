// The Cloudflare Pages Function is what getdawnbrief.com runs (static export + functions/); the Next route is not deployed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/waitlist.js';

const call = async (body, { env = {}, headers = {} } = {}) => {
  const pending = [];
  const res = await onRequestPost({
    request: new Request('https://site.test/api/waitlist', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body }),
    env,
    waitUntil: (p) => pending.push(p),
  });
  await Promise.all(pending);
  return res;
};

test('bad input is rejected and never reaches Resend', async () => {
  const real = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{}'); };
  try {
    const env = { RESEND_API_KEY: 'k', WAITLIST_NOTIFY_EMAIL: 'o@company.com' };
    assert.equal((await call('{}', { env, headers: { 'cf-connecting-ip': '198.51.100.1' } })).status, 400);
    assert.equal((await call('not json', { env, headers: { 'cf-connecting-ip': '198.51.100.2' } })).status, 400);
    assert.equal((await call('{"email":"a@example.com"}', { env, headers: { 'cf-connecting-ip': '198.51.100.3' } })).status, 400);
    assert.equal((await call(JSON.stringify({ email: 'x'.repeat(5000) }), { env, headers: { 'cf-connecting-ip': '198.51.100.4' } })).status, 400);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = real; }
});

test('a valid signup sends one DawnBrief notice to the owner only; the 4th request in a minute is limited', async () => {
  const real = globalThis.fetch; const sent = [];
  globalThis.fetch = async (u, o) => { sent.push({ u: String(u), b: JSON.parse(o.body) }); return new Response('{}'); };
  try {
    const opt = { env: { RESEND_API_KEY: 'k', WAITLIST_NOTIFY_EMAIL: 'o@company.com' }, headers: { 'cf-connecting-ip': '198.51.100.9' } };
    const body = '{"email":"new@realco.com"}';
    for (const want of [200, 200, 200, 429]) assert.equal((await call(body, opt)).status, want);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].b.to, 'o@company.com');
    assert.match(sent[0].b.from, /^DawnBrief </);
  } finally { globalThis.fetch = real; }
});
