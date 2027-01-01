import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { PassThrough, Readable } from 'node:stream';
import { after, mock, test } from 'node:test';

process.env.PORT = '3199';
process.env.DATA_DIR = mkdtempSync(`${tmpdir()}/amelie-`);
for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'META_APP_ID', 'META_APP_SECRET']) {
  process.env[k] = k;
}
delete process.env.META_PAGE_ID;

const BASE = 'http://localhost:3199';
const realFetch = globalThis.fetch;
let facebookFails = false;
let pages = [];

// Stands in for the platforms: first match wins.
const fakes = [
  ['oauth2.googleapis.com/token', () => ({ access_token: 'g', refresh_token: 'gr' })],
  ['uploadType=resumable', () => new Response('{}', { headers: { location: 'https://yt.test/session' } })],
  ['yt.test/session', () => ({ id: 'yt1' })],
  ['oauth/access_token', () => ({ access_token: 'm' })],
  ['me/accounts', () => ({ data: pages })],
  ['ig/media_publish', () => ({ id: 'ig1' })],
  ['ig/media', () => ({ id: 'cont', uri: 'https://rupload.facebook.com/ig' })],
  ['cont?fields', () => ({ status_code: 'FINISHED' })],
  ['rupload.facebook.com', () => ({ success: true })],
  ['page/video_reels', (o) => (JSON.parse(o.body).upload_phase === 'start' ? { video_id: 'reel1', upload_url: 'https://rupload.facebook.com/fb' } : { success: true })],
  ['reel1?fields', () => ({ status: { video_status: 'ready' } })],
  ['META_APP_ID/uploads', () => ({ id: 'upload:1' })],
  ['upload:1', () => ({ h: 'handle' })],
  ['page/videos', () => (facebookFails ? { error: { code: 190, message: 'token expired' } } : { id: 'fb1' })],
];
globalThis.fetch = async (url, options = {}) => {
  if (String(url).startsWith(BASE)) return realFetch(url, options);
  const out = fakes.find(([part]) => String(url).includes(part))?.[1](options);
  assert.ok(out, `unexpected call ${url}`);
  return out instanceof Response ? out : Response.json(out);
};

// File uploads go through https.request: count the bytes, then answer from the same fakes.
mock.method(https, 'request', (url, options) => {
  const req = Object.assign(new PassThrough(), { setTimeout() {} });
  let sent = 0;
  req.on('data', (d) => { sent += d.length; }).on('end', async () => {
    assert.equal(sent, options.headers['Content-Length']);
    const res = await globalThis.fetch(url, options);
    req.emit('response', Object.assign(Readable.from([Buffer.from(await res.text())]), { statusCode: res.status }));
  });
  return req;
});

const { server } = await import('./server.js');
after(() => server.close());

const send = async (path, body, headers) => {
  const res = await fetch(BASE + path, { method: 'POST', body, headers });
  return { status: res.status, body: await res.json() };
};
const mp4 = (size) => { const b = Buffer.alloc(size); b.write('ftypisom', 4); return b; };
async function publish(fields) {
  const { status, body } = await send('/posts', JSON.stringify({ title: 'T', youtubePrivacy: 'private', ...fields }));
  assert.equal(status, 202);
  for (;;) {
    const post = await (await fetch(`${BASE}/posts/${body.id}`)).json();
    if (Object.values(post.results).every((r) => r.status !== 'publishing')) return post.results;
    await new Promise((r) => setTimeout(r, 20));
  }
}

test('connecting explains a missing or ambiguous Facebook Page', async () => {
  const connect = async () => {
    const res = await fetch(`${BASE}/connect/meta`, { redirect: 'manual' });
    const state = new URL(res.headers.get('location')).searchParams.get('state');
    return decodeURIComponent((await fetch(`${BASE}/callback/meta?code=c&state=${state}`, { redirect: 'manual' })).headers.get('location'));
  };
  assert.match(await connect(), /did\+not\+share\+any\+Page/);
  pages = [{ id: '1', name: 'A' }, { id: '2', name: 'B' }];
  assert.match(await connect(), /META_PAGE_ID.*A\+\(1\),\+B\+\(2\)/);
  pages = [{ id: 'page', name: 'P', access_token: 'pt', instagram_business_account: { id: 'ig' } }];
});

test('connects every provider and rejects a forged state', async () => {
  for (const p of ['google', 'meta']) {
    const res = await fetch(`${BASE}/connect/${p}`, { redirect: 'manual' });
    const state = new URL(res.headers.get('location')).searchParams.get('state');
    const callback = async (s) => (await fetch(`${BASE}/callback/${p}?code=c&state=${s}`, { redirect: 'manual' })).headers.get('location');
    assert.match(await callback('bad'), /^\/\?error=Login/);
    assert.equal(await callback(state), '/');
  }
  assert.deepEqual(await (await fetch(`${BASE}/accounts`)).json(), { google: true, meta: true, instagram: true });
  assert.match((await fetch(BASE)).headers.get('content-type'), /html/);
});

test('publishes everywhere, and one failure does not affect the others', async () => {
  const { body: { id: video } } = await send('/videos', mp4(25_000_123));
  const ids = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.id]));
  const all = ['youtube', 'instagram', 'facebook'];
  assert.deepEqual(ids(await publish({ video, platforms: all, kind: 'short' })), { youtube: 'yt1', instagram: 'ig1', facebook: 'reel1' });
  assert.equal((await publish({ video, platforms: ['facebook'], kind: 'long' })).facebook.id, 'fb1');

  facebookFails = true;
  const mixed = await publish({ video, platforms: ['youtube', 'facebook'], kind: 'long' });
  assert.equal(mixed.youtube.id, 'yt1');
  assert.match(mixed.facebook.error, /token expired/);
});

test('rejects bad input and other websites', async () => {
  assert.equal((await send('/videos', 'not a video, clearly')).status, 400);
  const { body: { id: video } } = await send('/videos', mp4(100));
  const ok = { video, platforms: ['youtube'], kind: 'short', title: 'T', youtubePrivacy: 'private' };
  for (const bad of [{ video: '../../etc/passwd' }, { platforms: ['toString'] }, { kind: 'x' }, { title: '' }, { youtubePrivacy: undefined }]) {
    assert.equal((await send('/posts', JSON.stringify({ ...ok, ...bad }))).status, 400);
  }
  assert.equal((await send('/posts', JSON.stringify(ok), { Origin: 'https://evil.test' })).status, 403);
});
