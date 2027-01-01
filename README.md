# Suds by Amelie uploads

A page on your own computer that posts one video to YouTube, Instagram and Facebook.

## Set up on a Mac

You don't need git or any coding tools.

### 1. Install Node.js

Download the **LTS** macOS installer from https://nodejs.org, open it and use the default options. You need version 24 or newer.

### 2. Download this project

1. Sign in to GitHub in your browser. The project is private, so the link shows "404" if you aren't signed in with an account that has access.
2. Open https://github.com/noahpck/amelie_upload
3. Click the green **Code** button, then **Download ZIP**.
4. Safari usually unzips it for you. If not, double-click the ZIP.
5. Move the `amelie_upload-main` folder from Downloads to Documents.

### 3. Open Terminal in the folder

1. Press Cmd+Space, type `Terminal` and press Enter.
2. Type `cd` and a space, drag the `amelie_upload-main` folder into the window, and press Enter.
3. Check that Node works. This should print `v24` or higher:

       node --version

If the Mac asks whether Terminal can access your Documents folder, click **Allow**.

### 4. Add your keys

The keys live in a file called `.env`. It is never on GitHub, so it isn't in the ZIP. Finder hides files that start with a dot: press Cmd+Shift+. (full stop) to show them.

**If you already use this on another computer,** copy its `.env` file into this folder, next to `package.json`. Use a USB stick or a password manager, not email or chat.

**If you are starting from nothing,** make a blank one, then fill it in using [Getting the keys](#getting-the-keys):

    cp .env.example .env
    open -e .env

### 5. Make the app

In the same Terminal window:

    npm run mac-app

This puts **Suds by Amelie** in the Applications folder inside your home folder, and opens a Finder window showing it. Drag it to the Dock to keep it handy. You only do this once, and you can close Terminal afterwards.

### 6. Open it and connect your accounts

1. Click the **Suds by Amelie** icon. The page opens in your browser at http://localhost:3000. If the Mac asks for access to your Documents folder, click **Allow**.
2. Click **Connect** next to each platform and log in. You do this once per computer. Facebook and Instagram connect together.

Do a first test on YouTube, which starts on **Private**.

## Everyday use

1. Click the **Suds by Amelie** icon.
2. Drop in an .mp4 and publish.
3. When everything says Published, quit the app: right-click its Dock icon and choose **Quit**. Closing the browser tab does not quit it.

Lost the page? Click the icon again. The app stops the Mac from going to sleep by itself while it is open, but closing the lid can still interrupt an upload.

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
2. Add these permissions: `pages_show_list`, `business_management`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
3. In the Facebook Login settings, add this redirect URI, unless Meta says localhost is already allowed:

       http://localhost:3000/callback/meta

4. From **App settings > Basic**, put the app ID and secret in `.env` as `META_APP_ID` and `META_APP_SECRET`.

## If something goes wrong

| You see | Do this |
|---|---|
| `command not found: node` or `npm` | Install Node (step 1), then open a new Terminal window |
| `.env: not found` | Do step 4, and check the file isn't named `.env.txt` |
| `Could not read package.json` | Terminal is in the wrong folder, see step 3 |
| `EADDRINUSE` | Something else is using the address, often an `npm start` in a Terminal window. Close it and try again |
| The icon does nothing, or says a file is missing | The project folder or Node has moved. Repeat steps 3 and 5 |
| "The uploader could not start" | The message shows why. The full log is in `data/app.log` |
| `Missing ... credentials in .env` | Fill in those keys, save, then quit and reopen the app |
| `redirect_uri_mismatch` | The redirect URI in Google must match the one above exactly |
| `access_denied` | Add your account under **Test users** in Google |
| `invalid_grant` | The YouTube login expired. Open http://localhost:3000/connect/google |
| `Set META_PAGE_ID in .env` | Copy the right Page's number from the message into `.env`, quit and reopen the app, connect again |
| `Facebook did not share any Page` | Log in as the person who manages the Page, and tick the Page when asked. If you connected before, choose **Edit settings** |
| `Invalid Scopes` | Add the permission it names to your Meta app, under **Use cases > Customize** |

After changing `.env`, always quit the app and open it again.

## Good to know

- Only .mp4 files work. iPhone videos are usually .mov, and renaming them is not enough: convert them first, for example with the free app HandBrake (https://handbrake.fr).
- `.env` and the `data` folder hold your keys and logins. Keep them private.
- Uploaded videos stay in `data/videos`. Delete them when you need the space.
- On Facebook, a Reel must be 3 to 90 seconds.
- Keep the project folder. The icon only opens what is inside it.
- To update, quit the app, download the ZIP again, and copy your `.env` and `data` folder into the new folder. Then repeat steps 3 and 5.

## For developers

No dependencies. `npm start` runs it in Terminal without the Mac app. `npm test` runs the tests against fake platforms.

| Request | Does |
|---|---|
| `GET /accounts` | which accounts are connected |
| `POST /videos` | raw .mp4 bytes as the body, returns `{ id }` |
| `POST /posts` | starts publishing, returns the post with its `id` |
| `GET /posts/:id` | result per platform: `publishing`, `published` or `failed` |

`POST /posts` takes JSON: `video`, `platforms`, `kind` (`short` or `long`, only affects Facebook), `title`, `description`, `youtubePrivacy`.
