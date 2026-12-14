# Poditor TMDB Worker

A small Cloudflare Worker that looks up films on TMDB for Poditor Studio. It exists only so the TMDB key stays on Cloudflare instead of in the browser or this repo. The rest of the app works without it.

## Deploy

1. Get a TMDB account and copy the **API Read Access Token** from https://www.themoviedb.org/settings/api.
2. From this folder:
   ```sh
   npx wrangler login
   npx wrangler secret put TMDB_TOKEN   # paste the token when asked
   npx wrangler deploy
   ```
3. Wrangler prints the Worker URL, for example `https://poditor-tmdb.<your-subdomain>.workers.dev`.
4. In the poditor-app repo, add it as the Actions variable `VITE_TMDB_PROXY_URL` (Settings > Secrets and variables > Actions > Variables), then re-run the deploy. You can also paste it into Poditor Studio under Settings > Film lookup.

`ALLOWED_ORIGINS` in `wrangler.toml` limits which sites can call the Worker.

TMDB's terms ask apps to show "This product uses the TMDB API but is not endorsed or certified by TMDB." Poditor shows it on the film search card.
