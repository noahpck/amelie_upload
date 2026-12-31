# Suds by Amelie uploads

A page on your own computer that posts one video to YouTube, Instagram and Facebook.

## Set up on a new computer

You don't need git or any coding tools.

### 1. Install Node.js

Download the **LTS** installer from https://nodejs.org and run it with the default options. You need version 24 or newer.

### 2. Download this project

1. Sign in to GitHub in your browser. The project is private, so the link shows "404" if you aren't signed in with an account that has access.
2. Open https://github.com/noahpck/amelie_upload
3. Click the green **Code** button, then **Download ZIP**.
4. Unzip it (on Windows: right-click, **Extract All**) and move the `amelie_upload-main` folder somewhere permanent, such as Documents.

### 3. Open a terminal in the folder

- **Windows:** open the folder that contains `package.json`, click the address bar, type `cmd` and press Enter.
- **Mac:** open the Terminal app, type `cd ` with a space after it, drag the folder into the window and press Enter.
- **Linux:** right-click inside the folder and choose **Open in Terminal**.

Check that Node works. This should print `v24` or higher:

    node --version

### 4. Add your keys

The keys live in a file called `.env`. It is never on GitHub, so it isn't in the ZIP.

**If you already use this on another computer,** copy its `.env` file into this folder with a USB stick or a password manager. Don't email it or put it in a chat. Files starting with a dot can be hidden: press Ctrl+H on Linux or Cmd+Shift+. on Mac to see them.

**If you are starting from nothing,** make a blank one, then get the keys from [Getting the keys](#getting-the-keys):

Windows:

    copy .env.example .env
    notepad .env

Mac:

    cp .env.example .env
    open -e .env

Linux:

    cp .env.example .env
    xdg-open .env

### 5. Start it

    npm start

Leave that window open and go to http://localhost:3000. Use exactly that address.

### 6. Connect your accounts

Click **Connect** next to each platform and log in. You do this once per computer. Facebook and Instagram connect together.

Do a first test on YouTube, which starts on **Private**.

## Everyday use

1. Open a terminal in the folder (step 3) and run `npm start`.
2. Go to http://localhost:3000, drop in an .mp4, and publish.
3. To stop, press Ctrl+C in the terminal.

Keep the computer awake until everything says Published.

## Getting the keys

The app never sees your passwords. You register your own small app with Google and Meta, and log in on their pages.

### Google (YouTube)

1. At https://console.cloud.google.com create a project and enable **YouTube Data API v3**.
2. In **Google Auth Platform**, fill in the app details and choose **External**.
3. Under **Audience > Test users**, add the Google account that owns the YouTube channel.
4. Under **Clients**, create a **Web application** client with this authorized redirect URI:

       http://localhost:3000/callback/google

5. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

### Meta (Facebook and Instagram)

You need a Facebook Page, and a professional Instagram account linked to it.

1. At https://developers.facebook.com/apps create an app for managing a Page and Instagram content. For Instagram, choose the setup with **Facebook Login**.
2. Add these permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
3. In the Facebook Login settings, add this redirect URI, unless Meta says localhost is already allowed:

       http://localhost:3000/callback/meta

4. From **App settings > Basic**, put the app ID and secret in `.env` as `META_APP_ID` and `META_APP_SECRET`.

## If something goes wrong

| You see | Do this |
|---|---|
| `node` or `npm` is not recognized / not found | Install Node (step 1), then open a new terminal |
| `npm` "cannot be loaded because running scripts is disabled" | You are in PowerShell. Use `cmd` as in step 3 |
| `.env: not found` | Do step 4, and check the file isn't named `.env.txt` |
| `Could not read package.json` | The terminal is in the wrong folder, see step 3 |
| `EADDRINUSE` | It is already running in another window |
| `Missing ... credentials in .env` | Fill in those keys, save, then restart with `npm start` |
| `redirect_uri_mismatch` | The redirect URI in Google must match the one above exactly |
| `access_denied` | Add your account under **Test users** in Google |
| `invalid_grant` | The YouTube login expired. Open http://localhost:3000/connect/google |
| `Need exactly one Facebook Page` | Put the right Page number in `.env` as `META_PAGE_ID`, restart, connect again |

After changing `.env`, always stop and restart the app.

## Good to know

- Only .mp4 files work.
- `.env` and the `data` folder hold your keys and logins. Keep them private.
- Uploaded videos stay in `data/videos`. Delete them when you need the space.
- On Facebook, a Reel must be 3 to 90 seconds.
- To update, download the ZIP again and copy your `.env` and `data` folder into the new folder.

## For developers

No dependencies. `npm test` runs the tests against fake platforms.

| Request | Does |
|---|---|
| `GET /accounts` | which accounts are connected |
| `POST /videos` | raw .mp4 bytes as the body, returns `{ id }` |
| `POST /posts` | starts publishing, returns the post with its `id` |
| `GET /posts/:id` | result per platform: `publishing`, `published` or `failed` |

`POST /posts` takes JSON: `video`, `platforms`, `kind` (`short` or `long`, only affects Facebook), `title`, `description`, `youtubePrivacy`.
