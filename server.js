import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { createServer } from 'node:http';
import { json as readJson } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { connectUrl, DATA, finishConnect, PORT, providers, tokens } from './auth.js';
import { platforms } from './platforms.js';

const ORIGIN = `http://localhost:${PORT}`;
const PAGES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/bagel.woff2': ['bagel.woff2', 'font/woff2'],
  '/onest.woff2': ['onest.woff2', 'font/woff2'],
};
const ID = /^[0-9a-f-]{36}$/;
const videoPath = (id) => `${DATA}/videos/${id}.mp4`;
const postPath = (id) => `${DATA}/posts/${id}.json`;
const readPost = (id) => JSON.parse(readFileSync(postPath(id), 'utf8'));
const savePost = (post) => {
  writeFileSync(`${postPath(post.id)}.tmp`, JSON.stringify(post, null, 2));
  renameSync(`${postPath(post.id)}.tmp`, postPath(post.id));
};
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

mkdirSync(`${DATA}/videos`, { recursive: true });
mkdirSync(`${DATA}/posts`, { recursive: true });

// A restart kills running uploads, and we cannot know whether the platform already published.
for (const file of readdirSync(`${DATA}/posts`).filter((f) => f.endsWith('.json'))) {
  const post = readPost(file.slice(0, -5));
  const cut = Object.values(post.results).filter((r) => r.status === 'publishing');
  for (const r of cut) Object.assign(r, { status: 'failed', error: 'Server restarted; check the platform before posting again' });
  if (cut.length) savePost(post);
}

async function saveVideo(req) {
  const id = randomUUID();
  const part = `${videoPath(id)}.part`;
  try {
    await pipeline(req, createWriteStream(part));
    const file = await open(part);
    const { buffer } = await file.read(Buffer.alloc(12), 0, 12, 0);
    await file.close();
    // iPhone .mov files share this header but use the brand "qt  ".
    if (buffer.toString('latin1', 4, 8) !== 'ftyp' || buffer.toString('latin1', 8, 12) === 'qt  ') {
      fail(400, 'Only .mp4 files are supported');
    }
    renameSync(part, videoPath(id));
  } finally {
    rmSync(part, { force: true });
  }
  return { id };
}

export function parsePost(b) {
  if (!ID.test(b?.video) || !existsSync(videoPath(b.video))) fail(400, 'video: unknown id');
  if (!Array.isArray(b.platforms) || !b.platforms.length || !b.platforms.every((p) => Object.hasOwn(platforms, p))) {
    fail(400, `platforms: pick from ${Object.keys(platforms).join(', ')}`);
  }
  if (!['short', 'long'].includes(b.kind)) fail(400, 'kind: short or long');
  if (typeof b.title !== 'string' || !b.title.trim() || b.title.length > 100 || /[<>]/.test(b.title)) {
    fail(400, 'title: required, up to 100 characters, no < or >');
  }
  const { description = '' } = b;
  const max = b.platforms.includes('instagram') ? 2200 : 5000;
  if (typeof description !== 'string' || description.length > max) fail(400, `description: up to ${max} characters`);
  if (b.platforms.includes('youtube') && !['public', 'unlisted', 'private'].includes(b.youtubePrivacy)) {
    fail(400, 'youtubePrivacy: public, unlisted or private');
  }
  return {
    id: randomUUID(), video: b.video, kind: b.kind, title: b.title, description,
    youtubePrivacy: b.youtubePrivacy,
    results: Object.fromEntries(b.platforms.map((p) => [p, { status: 'publishing' }])),
  };
}

async function publish(post) {
  const path = videoPath(post.video);
  const file = { path, size: statSync(path).size };
  await Promise.all(Object.keys(post.results).map(async (name) => {
    try {
      post.results[name] = { status: 'published', id: await platforms[name](file, post) };
    } catch (e) {
      post.results[name] = { status: 'failed', error: [e.message, e.cause?.message].filter(Boolean).join(': ') };
    }
    savePost(post);
  }));
}

// One post at a time, so uploads do not compete for bandwidth.
let queue = Promise.resolve();

// Logins happen in the browser's address bar, so errors go back to the page instead of showing JSON.
async function redirect(res, target) {
  let location;
  try {
    location = await target();
  } catch (e) {
    console.error(e);
    location = `/?${new URLSearchParams({ error: e.message })}`;
  }
  res.setHeader('Location', location);
  return [302, {}];
}

async function route(req, res) {
  // Other websites in your browser can reach localhost; only accept requests from our own page.
  if (req.headers.host !== `localhost:${PORT}`) fail(403, `Use ${ORIGIN}`);
  if (req.method !== 'GET' && (req.headers.origin ?? ORIGIN) !== ORIGIN) fail(403, 'Wrong origin');

  const url = new URL(req.url, ORIGIN);
  const [, resource, id] = url.pathname.split('/');
  const key = `${req.method} /${resource}`;

  if (req.method === 'GET' && Object.hasOwn(PAGES, url.pathname)) {
    const [file, type] = PAGES[url.pathname];
    res.setHeader('Content-Type', type);
    return [200, readFileSync(new URL(`public/${file}`, import.meta.url))];
  }
  if (key === 'GET /accounts') {
    const t = tokens();
    return [200, { google: !!t.google, meta: !!t.meta, instagram: !!t.meta?.instagram_id }];
  }
  if (key === 'GET /connect' && Object.hasOwn(providers, id)) {
    return redirect(res, () => connectUrl(id));
  }
  if (key === 'GET /callback' && Object.hasOwn(providers, id)) {
    return redirect(res, async () => {
      await finishConnect(id, url.searchParams);
      return '/';
    });
  }
  if (key === 'POST /videos') return [201, await saveVideo(req)];
  if (key === 'POST /posts') {
    const post = parsePost(await readJson(req).catch(() => fail(400, 'Invalid JSON')));
    savePost(post);
    queue = queue.then(() => publish(post)).catch(console.error);
    return [202, post];
  }
  if (key === 'GET /posts' && ID.test(id) && existsSync(postPath(id))) return [200, readPost(id)];
  return fail(404, 'Not found');
}

// requestTimeout 0: the default cuts off uploads that take longer than 5 minutes.
export const server = createServer({ requestTimeout: 0 }, async (req, res) => {
  let status, body;
  try {
    [status, body] = await route(req, res);
  } catch (e) {
    [status, body] = [e.status ?? 500, { error: e.message }];
    if (!e.status) console.error(e);
  }
  if (res.destroyed) return;
  if (Buffer.isBuffer(body)) return res.writeHead(status).end(body);
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}).listen(PORT, '127.0.0.1', () => console.log(`Listening on ${ORIGIN}`));
