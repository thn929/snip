import test from 'node:test';
import assert from 'node:assert/strict';
import { socialBrowser, gateEnvironment, browserLink, browserIntent } from '../web/platform/browser-gate.mjs';
const env = (agent, extra = {}) => gateEnvironment({agent, origin:'https://snip.tuan.fyi', hostname:'snip.tuan.fyi', search:'', ...extra});
test('gate recognizes only Meta markers and always bypasses native snip', () => {
  for (const agent of ['Android Instagram 400', 'iPhone Instagram']) assert.equal(socialBrowser(agent),'Instagram');
  for (const agent of ['[FBAN/FB4A;FBAV/123]', 'FB_IAB', 'FBIOS']) assert.equal(socialBrowser(agent),'Facebook');
  for (const agent of ['Android Chrome/140 Mobile Safari/537.36', 'iPhone Version/18 Safari', 'Android wv', 'Firefox/140']) assert.equal(env(agent),null);
  assert.equal(env('Android Instagram', {origin:'https://appassets.androidplatform.net'}),null);
});
test('preview simulation is private and cannot force a public bypass', () => {
  assert.equal(env('Chrome', {search:'?browser-preview=instagram'}),null);
  assert.equal(env('Chrome', {hostname:'localhost',search:'?browser-preview=instagram'}).app,'Instagram');
  assert.equal(env('Android Instagram',{search:'?browser-preview=off'}).app,'Instagram');
});
test('external links remove simulation and cannot inject intent fields', () => {
  assert.equal(browserLink('https://snip.test/?browser-preview=instagram&x=1'), 'https://snip.test/?x=1');
  const intent = browserIntent('https://snip.test/a;package=evil?browser-preview=instagram#Intent;package=evil');
  assert(intent.includes('a%3Bpackage=evil'));
  assert.equal((intent.match(/;package=/g)||[]).length,0);
  assert(!intent.includes('browser-preview'));
  assert.throws(()=>browserIntent('javascript:alert(1)'));
});
