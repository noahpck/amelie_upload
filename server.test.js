import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { PassThrough, Readable } from 'node:stream';
import { after, mock, test } from 'node:test';

process.env.DATA_DIR = mkdtempSync(`${tmpdir()}/amelie-`);
for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'META_APP_ID', 'META_APP_SECRET', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']) {
  process.env[k] = k;
}
delete process.env.META_PAGE_ID;

const BASE = 'http://localhost:3000';
const realFetch = globalThis.fetch;
const calls = [];
let tiktokFails = false;

// Stands in for the platforms: first match wins.
const fakes = [
  ['oauth2.googleapis.com/token', () => ({ access_token: 'g', refresh_token: 'gr' })],
  ['uploadType=resumable', () => new Response('{}', { headers: { location: 'https://yt.test/session' } })],
  ['yt.test/session', () => ({ id: 'yt1' })],
  ['v2/oauth/token/', () => ({ access_token: 't', refresh_token: `tr${calls.length}` })],
  ['creator_info/query', () => ({ data: { privacy_level_options: ['SELF_ONLY'] }, error: { code: 'ok' } })],
  ['video/init', () => ({ data: { publish_id: 'tt1', upload_url: 'https://tt.test/up' }, error: { code: 'ok' } })],
  ['tt.test/up', () => new Response('', { status: 206 })],
  ['status/fetch', () => ({ data: tiktokFails ? { status: 'FAILED', fail_reason: 'spam_risk' } : { status: 'PUBLISH_COMPLETE' }, error: { code: 'ok' } })],
  ['oauth/access_token', () => ({ access_token: 'm' })],
  ['me/accounts', () => ({ data: [{ id: 'page', name: 'P', access_token: 'pt', instagram_business_account: { id: 'ig' } }] })],
  ['ig/media_publish', () => ({ id: 'ig1' })],
  ['ig/media', () => ({ id: 'cont', uri: 'https://rupload.facebook.com/ig' })],
  ['cont?fields', () => ({ status_code: 'FINISHED' })],
  ['rupload.facebook.com', () => ({ success: true })],
  ['page/video_reels', (o) => (JSON.parse(o.body).upload_phase === 'start' ? { video_id: 'reel1', upload_url: 'https://rupload.facebook.com/fb' } : { success: true })],
  ['reel1?fields', () => ({ status: { video_status: 'ready' } })],
  ['META_APP_ID/uploads', () => ({ id: 'upload:1' })],
  ['upload:1', () => ({ h: 'handle' })],
  ['page/videos', () => ({ id: 'fb1' })],
];
globalThis.fetch = async (url, options = {}) => {
  if (String(url).startsWith(BASE)) return realFetch(url, options);
  calls.push({ url: String(url), options });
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
  const { status, body } = await send('/posts', JSON.stringify({ title: 'T', youtubePrivacy: 'private', tiktokPrivacy: 'SELF_ONLY', ...fields }));
  assert.equal(status, 202);
  for (;;) {
    const post = await (await fetch(`${BASE}/posts/${body.id}`)).json();
    if (Object.values(post.results).every((r) => r.status !== 'publishing')) return post.results;
    await new Promise((r) => setTimeout(r, 20));
  }
}

test('connects every provider and rejects a forged state', async () => {
  for (const p of ['google', 'meta', 'tiktok']) {
    const res = await fetch(`${BASE}/connect/${p}`, { redirect: 'manual' });
    const state = new URL(res.headers.get('location')).searchParams.get('state');
    assert.equal((await fetch(`${BASE}/callback/${p}?code=c&state=bad`)).status, 500);
    assert.equal((await fetch(`${BASE}/callback/${p}?code=c&state=${state}`)).status, 200);
    if (p === 'tiktok') {
      const verifier = calls.at(-1).options.body.get('code_verifier');
      const challenge = new URL(res.headers.get('location')).searchParams.get('code_challenge');
      assert.equal(challenge, createHash('sha256').update(verifier).digest('hex'));
    }
  }
  assert.deepEqual(await (await fetch(`${BASE}/accounts`)).json(), { google: true, meta: true, instagram: true, tiktok: true });
});

test('publishes to all four, and folds the TikTok remainder into the last chunk', async () => {
  const { body: { id: video } } = await send('/videos', mp4(25_000_123));
  const all = ['youtube', 'instagram', 'facebook', 'tiktok'];
  const ids = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.id]));
  assert.deepEqual(ids(await publish({ video, platforms: all, kind: 'short' })), { youtube: 'yt1', instagram: 'ig1', facebook: 'reel1', tiktok: 'tt1' });
  const chunks = calls.filter((c) => c.url.includes('tt.test'));
  assert.deepEqual(chunks.map((c) => c.options.headers['Content-Range']), ['bytes 0-9999999/25000123', 'bytes 10000000-25000122/25000123']);
  assert.equal(chunks[1].options.headers['Content-Length'], 15_000_123);

  tiktokFails = true;
  const long = await publish({ video, platforms: ['facebook', 'tiktok'], kind: 'long' });
  assert.equal(long.facebook.id, 'fb1');
  assert.match(long.tiktok.error, /spam_risk/);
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
