# Poditor Worker

A small Cloudflare Worker with two jobs:

1. **Data API** (`/api/...`): saves shows and episodes in a Cloudflare D1 database called `poditor`. Every request carries the person's Google sign-in. The Worker asks Google who the token belongs to, checks it was issued to Poditor's client ID, and only returns shows that person is on the team of. Each show's team has Producers, Talent and Guests; the rules for what each role can change live in `src/lib/permissions.ts`, shared with the app, and the Worker applies them on every save. Team invites are stored here too; Poditor sends no email itself.
2. **Film lookup** (`/search`, `/movie/:id`): keeps the TMDB key on Cloudflare instead of in the browser or this repo.

AI provider keys never reach the Worker or the database.

It also runs a **daily cleanup** (a Cloudflare Cron Trigger, set in `wrangler.toml`, free plan): shows and episodes deleted more than 7 days ago are erased for good, and transcripts and YouTube snapshots older than 30 days are removed, as YouTube's developer policies require. `DELETE /api/me` erases a person's data right away when they use **Delete my data** in Settings.

## Deploy from GitHub (recommended)

The **Deploy Worker and database** workflow (`.github/workflows/worker.yml`) runs whenever `worker/` changes on `main`, or by hand from the Actions tab. It creates the `poditor` database the first time, applies migrations from `migrations/`, and deploys the Worker with `GOOGLE_CLIENT_ID` taken from the repo's `VITE_GOOGLE_CLIENT_ID` variable.

It needs two repository secrets (**Settings > Secrets and variables > Actions > Secrets**):

| Secret | Where to get it |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard, **Workers & Pages** overview, right-hand side |
| `CLOUDFLARE_API_TOKEN` | **My Profile > API Tokens > Create Token**, start from **Edit Cloudflare Workers**, and add the permission **Account > D1 > Edit** |

Until both are set, the workflow skips the deploy with a warning.

After the first deploy, the Worker URL (for example `https://poditor-tmdb.<your-subdomain>.workers.dev`) goes in the repo variable `VITE_TMDB_PROXY_URL`, then re-run the app's Pages deploy.

## TMDB token (film lookup)

Get the **API Read Access Token** from https://www.themoviedb.org/settings/api and add it as a Worker secret, either in the Cloudflare dashboard (**Workers & Pages > poditor-tmdb > Settings > Variables and Secrets**, type Secret, name `TMDB_TOKEN`) or with `npx wrangler secret put TMDB_TOKEN`. Secrets stay in place across deploys.

## Tests

`npm test` in the repo root runs the data API against an in-memory copy of the database (`worker/test/`), including the migrations.

## Local testing

```sh
npx wrangler d1 migrations apply poditor --local
npx wrangler dev --var GOOGLE_CLIENT_ID:<your client id>
```

`ALLOWED_ORIGINS` in `wrangler.toml` limits which sites can call the Worker.

TMDB's terms ask apps to show "This product uses the TMDB API but is not endorsed or certified by TMDB." Poditor shows it on the film search card.
