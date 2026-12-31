# amelie_upload

Uploads one video to YouTube, Instagram, Facebook and TikTok. Runs on your own computer. Needs Node 24, nothing to install.

    cp .env.example .env    # fill in, see below
    npm start               # http://localhost:3000
    npm test

## Setup (once)

The app never sees account passwords. You create a developer app per company, and log in on their own page.

| Company | Where | Redirect URI to register | Enable |
|---|---|---|---|
| Google | console.cloud.google.com | `http://localhost:3000/callback/google` | YouTube Data API v3, OAuth client type "Web application" |
| Meta | developers.facebook.com | `http://localhost:3000/callback/meta` | Facebook Login, Pages and Instagram publishing permissions |
| TikTok | developers.tiktok.com | `http://localhost:3000/callback/tiktok` | Login Kit (**Desktop**, not Web), Content Posting API with Direct Post |

Instagram must be a professional account linked to your Facebook Page.
Then open `/connect/google`, `/connect/meta` and `/connect/tiktok` in your browser. Logins are saved in `data/tokens.json`; keep it private.

## API

| Request | Does |
|---|---|
| `GET /accounts` | which accounts are connected |
| `POST /videos` | raw .mp4 bytes as the body, returns `{ id }` |
| `POST /posts` | starts publishing, returns the post with its `id` |
| `GET /posts/:id` | result per platform: `publishing`, `published` or `failed` |

    curl -T video.mp4 -X POST http://localhost:3000/videos
    curl http://localhost:3000/posts -d '{"video":"<id>","platforms":["youtube","tiktok"],"kind":"short",
      "title":"Hello","description":"...","youtubePrivacy":"private","tiktokPrivacy":"SELF_ONLY"}'

`kind` only changes Facebook: `short` posts a Reel (3 to 90 seconds), `long` a normal video.
To retry a failed platform, post again with the same video id and only that platform.
