import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import https from 'node:https';
import { text } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';

// Parses the reply, throwing on every error shape these platforms use.
function parse(url, status, raw) {
  let body = {};
  try {
    body = JSON.parse(raw);
  } catch {
    // Some upload steps answer with an empty or plain-text body.
  }
  // TikTok sends error.code "ok" on success; Meta's upload host sends success: false.
  const failed = status < 200 || status > 299 || (body.error && body.error.code !== 'ok') || body.success === false;
  if (failed) {
    const reason = body.error_description ?? body.error?.message ?? body.debug_info?.message ?? raw.slice(0, 500);
    const code = body.error?.code ?? body.error ?? '';
    throw new Error(`${new URL(url).host} ${status}: ${code} ${reason}`);
  }
  return body;
}

export async function api(url, options) {
  const res = await fetch(url, options);
  return Object.assign(parse(url, res.status, await res.text()), { headers: res.headers });
}

// Sends bytes start..end of a file. Not fetch: it buffers the whole body in memory.
export async function upload(url, { method, headers }, path, start, end) {
  const req = https.request(url, { method, headers: { ...headers, 'Content-Length': end - start } });
  req.setTimeout(300_000, () => req.destroy(new Error('Upload stalled for 5 minutes')));
  try {
    const response = once(req, 'response');
    const sent = pipeline(createReadStream(path, { start, end: end - 1 }), req);
    // A platform may reject early, before the whole file is sent.
    const [res] = await Promise.race([response, sent.then(() => response)]);
    return parse(url, res.statusCode, await text(res));
  } finally {
    req.destroy();
  }
}
