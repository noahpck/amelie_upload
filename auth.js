import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { api } from './api.js';

const env = process.env;
export const PORT = 3000;
export const DATA = env.DATA_DIR ?? 'data';
export const GRAPH = 'https://graph.facebook.com/v27.0';
const TIKTOK_TOKEN = 'https://open.tiktokapis.com/v2/oauth/token/';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const FILE = `${DATA}/tokens.json`;

mkdirSync(DATA, { recursive: true, mode: 0o700 });

export function tokens() {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
}

function save(provider, value) {
  writeFileSync(FILE, JSON.stringify({ ...tokens(), [provider]: value }, null, 2), { mode: 0o600 });
}

const redirectUri = (provider) => `http://localhost:${PORT}/callback/${provider}`;
const form = (fields) => ({ method: 'POST', body: new URLSearchParams(fields) });

const google = () => ({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET });
const tiktok = () => ({ client_key: env.TIKTOK_CLIENT_KEY, client_secret: env.TIKTOK_CLIENT_SECRET });
const meta = () => ({ client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET });

export const providers = {
  google: {
    app: google,
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    params: () => ({
      client_id: env.GOOGLE_CLIENT_ID,
      scope: 'https://www.googleapis.com/auth/youtube.upload',
      access_type: 'offline',
      prompt: 'consent',
    }),
    exchange: (code, redirect_uri) =>
      api(GOOGLE_TOKEN, form({ ...google(), code, redirect_uri, grant_type: 'authorization_code' })),
  },
  meta: {
    app: meta,
    authorize: 'https://www.facebook.com/v27.0/dialog/oauth',
    params: () => ({
      client_id: env.META_APP_ID,
      scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish',
    }),
    exchange: async (code, redirect_uri) => {
      const url = `${GRAPH}/oauth/access_token`;
      const short = await api(url, form({ ...meta(), code, redirect_uri }));
      const { access_token } = await api(url, form({
        ...meta(), grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token,
      }));
      const { data } = await api(
        `${GRAPH}/me/accounts?limit=100&fields=id,name,access_token,instagram_business_account`,
        { headers: { Authorization: `OAuth ${access_token}` } },
      );
      const pages = env.META_PAGE_ID ? data.filter((p) => p.id === env.META_PAGE_ID) : data;
      if (pages.length !== 1) {
        const seen = data.map((p) => `${p.name} (${p.id})`).join(', ') || 'none';
        throw new Error(`Need exactly one Facebook Page; set META_PAGE_ID in .env. Pages found: ${seen}`);
      }
      const [page] = pages;
      return {
        access_token,
        page: { id: page.id, name: page.name, access_token: page.access_token },
        instagram_id: page.instagram_business_account?.id,
      };
    },
  },
  tiktok: {
    app: tiktok,
    authorize: 'https://www.tiktok.com/v2/auth/authorize/',
    params: (verifier) => ({
      client_key: env.TIKTOK_CLIENT_KEY,
      scope: 'video.publish',
      // TikTok wants hex here, not the base64url that the PKCE standard uses.
      code_challenge: createHash('sha256').update(verifier).digest('hex'),
      code_challenge_method: 'S256',
    }),
    exchange: (code, redirect_uri, code_verifier) =>
      api(TIKTOK_TOKEN, form({ ...tiktok(), code, redirect_uri, code_verifier, grant_type: 'authorization_code' })),
  },
};

const pending = new Map();

export function connectUrl(provider) {
  const p = providers[provider];
  if (Object.values(p.app()).some((v) => !v)) throw new Error(`Missing ${provider} credentials in .env`);
  const state = randomBytes(24).toString('hex');
  const verifier = randomBytes(32).toString('hex');
  pending.set(state, { provider, verifier });
  return `${p.authorize}?${new URLSearchParams({
    ...p.params(verifier), redirect_uri: redirectUri(provider), response_type: 'code', state,
  })}`;
}

export async function finishConnect(provider, query) {
  const login = pending.get(query.get('state'));
  pending.delete(query.get('state'));
  if (login?.provider !== provider) throw new Error('Login expired or invalid, start again');
  if (!query.get('code')) throw new Error(query.get('error_description') ?? query.get('error') ?? 'Login failed');
  save(provider, await providers[provider].exchange(query.get('code'), redirectUri(provider), login.verifier));
}

function saved(provider) {
  const t = tokens()[provider];
  if (!t) throw new Error(`Not connected: open http://localhost:${PORT}/connect/${provider}`);
  return t;
}

export const metaAccount = () => saved('meta');

// Refreshes on every publish, so there is no expiry bookkeeping. TikTok rotates its refresh token.
export async function freshToken(provider) {
  const old = saved(provider);
  const [url, app] = provider === 'google' ? [GOOGLE_TOKEN, google()] : [TIKTOK_TOKEN, tiktok()];
  const next = await api(url, form({ ...app, grant_type: 'refresh_token', refresh_token: old.refresh_token }));
  save(provider, { ...old, ...next });
  return next.access_token;
}
