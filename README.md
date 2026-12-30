<img src="public/logo-512.png" alt="Poditor logo" width="72">

# Poditor Studio

Plan podcast episodes, pull the stream replay's transcript from YouTube, and write the titles, summaries, descriptions and chapters from it. Runs at **https://studio.poditor.app**. The marketing site lives in [poditor-site](https://github.com/poditor/poditor-site).

See [RELEASE_NOTES.md](RELEASE_NOTES.md) for what's in this version.

## How it fits together

| Piece | Where | Holds secrets? |
| --- | --- | --- |
| Studio app (React + Vite) | GitHub Pages, `studio.poditor.app` | No |
| Google sign-in, YouTube (read only), Drive | Google APIs, called from the browser with the user's own sign-in | No |
| Digital Producer | Works from the episode context with no AI. Optional: the user's own Claude, OpenAI or Gemini key, called from the browser | The user's key stays in their browser |
| Poditor Worker: data API and film lookup | Cloudflare Worker in [`worker/`](worker/) | Yes, the TMDB token, stored as a Cloudflare secret |
| Shows and episodes | Cloudflare D1 database `poditor`, reached only through the Worker | No |
| Exports (transcripts, show notes Docs) | The user's Google Drive | No |

The Worker checks every data request's Google sign-in with Google and only returns shows the signed-in person is a member of. Until the database is set up, the app falls back to saving its data file in Drive, as in v0.1.

## Setup

### 1. Google Cloud (sign-in, YouTube and Drive)

1. Go to https://console.cloud.google.com and create a project called **Poditor**.
2. Under **APIs & Services > Library**, enable **YouTube Data API v3** and **Google Drive API**.
3. Under **Google Auth Platform** (the OAuth consent screen), choose **External**, fill in the app name (Poditor Studio), support email, and the home page `https://poditor.app`. Leave it in **Testing**.
4. Under **Audience > Test users**, add every Google account that will sign in. For channel captions, that is the account that owns or manages each YouTube channel.
5. Under **Data access**, add these scopes:
   - `.../auth/drive.file`
   - `.../auth/youtube.readonly`
   - `.../auth/youtube.force-ssl` (caption downloads, and updating a video's title, description and tags after you approve each change on the Publish tab)
6. Under **Clients**, create an **OAuth client ID** of type **Web application**:
   - Authorized JavaScript origins: `https://studio.poditor.app` and `http://localhost:5173`
   - No redirect URIs are needed.
7. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`). It is public, not a secret.

### 2. GitHub repo settings

1. **Settings > Secrets and variables > Actions > Variables**: add
   - `VITE_GOOGLE_CLIENT_ID` = the client ID from step 1
   - `VITE_TMDB_PROXY_URL` = the Worker URL from step 3. The app uses this one Worker for both film lookup and the database.
2. **Settings > Pages**: set **Source** to **GitHub Actions**.
3. After the first deploy, under **Settings > Pages > Custom domain**, enter `studio.poditor.app`, save, and tick **Enforce HTTPS** once it's available. The `public/CNAME` file keeps this setting on every deploy.

### 3. Poditor Worker and database

See [worker/README.md](worker/README.md). The **Deploy Worker and database** workflow deploys it from GitHub once two Cloudflare secrets are set. Without it, data is saved to Drive and film lookup is off.

### 4. DNS at GoDaddy

Add this record in GoDaddy under **My Products > poditor.app > DNS**:

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| CNAME | `studio` | `poditor.github.io` | 1 hour |

The records for `poditor.app` itself are in the [poditor-site README](https://github.com/poditor/poditor-site#dns-at-godaddy). DNS can take up to an hour to work, and GitHub's HTTPS certificate can take a little longer.

## Using it

1. Open https://studio.poditor.app and sign in with the Google account whose Drive should hold Poditor's data. The first time you use YouTube (listing videos or finding replays), Google asks which channel to use, which can be a Brand Account. Google requires YouTube access to be granted on its own, separate from Drive.
2. Optional: **Settings**, pick an AI provider and model and paste your key, then turn on **Use AI** on the Digital Producer tab. Without it, Digital Producer writes from the episode context.
3. **Shows > Add a show**: paste the channel link (like `youtube.com/@popcorntribunal`), load its videos under **From YouTube** and add the ones you want as episodes, set the tone and limits, and turn on film lookup if the show reviews films.
4. **New episode**: fill in the plan, rundown, research and films.
5. After the stream: **Replay & transcript > Find replays**, pick the replay, then **Request transcript**.
6. **Digital Producer > Write everything**, then edit and pick a title.
7. **Publish**: work through the checklist and **Save to Drive**.

## Development

```sh
npm install
cp .env.example .env.local   # add your client ID
npm run dev                  # http://localhost:5173
npm test                     # caption cleanup and chapter tests
npm run build
```

## Privacy and keys

- No API keys or cookies are stored in the repo or the bundle.
- The Google access token is kept in memory only and is gone when the tab closes.
- The AI key is kept in the tab's session storage, or in local storage only if the user ticks "Remember on this device".
- Shows and episodes are stored in Poditor's Cloudflare D1 database and cached in the browser. Transcript and show notes exports go to the user's own Google Drive.
- AI keys are never sent to the Worker or the database.
