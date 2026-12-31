import { setTimeout as sleep } from 'node:timers/promises';
import { api, upload } from './api.js';
import { freshToken, GRAPH, metaAccount } from './auth.js';

const json = (token, body) => ({
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(body),
});

// check() returns a value when done, undefined while still processing, and throws on failure.
async function poll(check) {
  for (let i = 0; i < 120; i++) {
    const done = await check();
    if (done !== undefined) return done;
    await sleep(15_000);
  }
  throw new Error('Still processing after 30 minutes; check the platform before posting again');
}

// shortcut: uploads restart from zero if the connection drops, add offset resume when big files fail often.
const metaUpload = (url, token, file) => upload(url, {
  method: 'POST',
  headers: {
    Authorization: `OAuth ${token}`, offset: '0', file_size: String(file.size),
    'Content-Type': 'application/octet-stream',
  },
}, file.path, 0, file.size);

async function youtube(file, post) {
  const token = await freshToken('google');
  const start = json(token, {
    snippet: { title: post.title, description: post.description },
    status: { privacyStatus: post.youtubePrivacy },
  });
  start.headers['X-Upload-Content-Length'] = String(file.size);
  start.headers['X-Upload-Content-Type'] = 'video/mp4';
  const { headers } = await api(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', start);
  const video = await upload(headers.get('location'), {
    method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'video/mp4' },
  }, file.path, 0, file.size);
  return video.id;
}

async function instagram(file, post) {
  const { page, instagram_id } = metaAccount();
  if (!instagram_id) throw new Error('No Instagram professional account is linked to this Facebook Page');
  const token = page.access_token;
  // Reels are the only feed video type in this API, so long videos go out as Reels too.
  const container = await api(`${GRAPH}/${instagram_id}/media`,
    json(token, { upload_type: 'resumable', media_type: 'REELS', caption: post.description || post.title }));
  await metaUpload(container.uri, token, file);
  await poll(async () => {
    const s = await api(`${GRAPH}/${container.id}?fields=status,status_code`,
      { headers: { Authorization: `OAuth ${token}` } });
    if (['ERROR', 'EXPIRED'].includes(s.status_code)) throw new Error(`Instagram: ${s.status}`);
    if (s.status_code === 'FINISHED') return true;
  });
  return (await api(`${GRAPH}/${instagram_id}/media_publish`, json(token, { creation_id: container.id }))).id;
}

const facebook = (file, post) => (post.kind === 'short' ? facebookReel : facebookVideo)(file, post);

async function facebookReel(file, post) {
  const { page } = metaAccount();
  const url = `${GRAPH}/${page.id}/video_reels`;
  const { video_id, upload_url } = await api(url, json(page.access_token, { upload_phase: 'start' }));
  await metaUpload(upload_url, page.access_token, file);
  await api(url, json(page.access_token, {
    video_id, upload_phase: 'finish', video_state: 'PUBLISHED', title: post.title, description: post.description,
  }));
  return poll(async () => {
    const { status } = await api(`${GRAPH}/${video_id}?fields=status`,
      { headers: { Authorization: `OAuth ${page.access_token}` } });
    const phases = [status.uploading_phase, status.processing_phase, status.publishing_phase];
    if (['error', 'expired', 'upload_failed'].includes(status.video_status) || phases.some((p) => p?.status === 'error')) {
      throw new Error(`Facebook: ${JSON.stringify(status)}`);
    }
    if (status.publishing_phase?.publish_status === 'published' || status.video_status === 'ready') return video_id;
  });
}

async function facebookVideo(file, post) {
  const { access_token, page } = metaAccount();
  const query = new URLSearchParams({ file_name: 'video.mp4', file_length: file.size, file_type: 'video/mp4' });
  const session = await api(`${GRAPH}/${process.env.META_APP_ID}/uploads?${query}`,
    { method: 'POST', headers: { Authorization: `OAuth ${access_token}` } });
  const { h } = await upload(`${GRAPH}/${session.id}`, {
    method: 'POST', headers: { Authorization: `OAuth ${access_token}`, file_offset: '0' },
  }, file.path, 0, file.size);
  const body = new FormData();
  body.set('access_token', page.access_token);
  body.set('title', post.title);
  body.set('description', post.description);
  body.set('fbuploader_video_file_chunk', h);
  return (await api(`${GRAPH.replace('graph.', 'graph-video.')}/${page.id}/videos`, { method: 'POST', body })).id;
}

const CHUNK = 10_000_000;

async function tiktok(file, post) {
  const token = await freshToken('tiktok');
  const url = 'https://open.tiktokapis.com/v2/post/publish';
  const { data: creator } = await api(`${url}/creator_info/query/`, json(token, {}));
  if (!creator.privacy_level_options.includes(post.tiktokPrivacy)) {
    throw new Error(`TikTok allows this account only: ${creator.privacy_level_options.join(', ')}`);
  }
  // The last chunk absorbs the remainder, because TikTok rejects chunks under 5 MB.
  const count = Math.max(1, Math.floor(file.size / CHUNK));
  const { data } = await api(`${url}/video/init/`, json(token, {
    post_info: {
      title: post.description || post.title,
      privacy_level: post.tiktokPrivacy,
      brand_content_toggle: false,
      brand_organic_toggle: false,
    },
    source_info: {
      source: 'FILE_UPLOAD', video_size: file.size, chunk_size: Math.min(CHUNK, file.size), total_chunk_count: count,
    },
  }));
  for (let i = 0; i < count; i++) {
    const start = i * CHUNK;
    const end = i === count - 1 ? file.size : start + CHUNK;
    await upload(data.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end - 1}/${file.size}` },
    }, file.path, start, end);
  }
  return poll(async () => {
    const { data: s } = await api(`${url}/status/fetch/`, json(token, { publish_id: data.publish_id }));
    if (s.status === 'FAILED') throw new Error(`TikTok: ${s.fail_reason}`);
    if (s.status === 'PUBLISH_COMPLETE') return data.publish_id;
  });
}

export const platforms = { youtube, instagram, facebook, tiktok };
