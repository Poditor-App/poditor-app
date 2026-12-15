# Poditor Studio v0.2.2: capitalized name

- **The app is now "Poditor Studio"** (and "Poditor" for short), with capitals, in the sidebar, the sign-in page, the browser tab and the Publish tab. Domains, repo names and file names stay lowercase.
- **Drive folder renamed back.** The first time the app opens your Drive, it renames a "poditor studio" folder to "Poditor Studio". Nothing inside it moves, and no second folder is made.

# poditor studio v0.2.1: name

- **The app is now "poditor studio", all lowercase**, in the sidebar, the sign-in page, the browser tab and the Drive folder.
- **Opus Nexus typeface.** The wordmark, page titles and card titles use Tony's Opus Nexus (Regular), served from the app itself. Body text stays the system font. Opus Nexus has no numbers or most punctuation yet, so those characters in a heading show in the system font. When the Bold file is ready it drops into public/fonts with no other change.
- **Drive folder renamed.** The first time the app opens your Drive, it renames your existing "Poditor Studio" folder to "poditor studio". Nothing inside it moves.

# Poditor Studio v0.2.0, part 2: show header and labeled tabs

- **Show header from the podcast feed.** Paste the show's RSS feed link on the show page (in Spotify for Creators it's under Settings > Distribution) and click **Load feed**. The top of the show page then shows the cover art, title, host, description, categories, explicit flag, episode count, and the latest episode with its date. Poditor checks the feed again when you open the page, at most once an hour, or when you click **Check now**.
- **Episodes marked Published from the feed.** When an episode's final title, YouTube title or working title matches an episode in the feed, Poditor marks it Published and shows the feed link on its Publish tab.
- **Labeled episode tabs.** The tabs on an episode are grouped under **Pre-production** (Plan, Rundown, Research, Films) and **Post-production** (Replay & transcript, Digital Producer, Publish).

# Poditor Studio v0.2.0, part 1: backend

## Data moves to Poditor's database
- Shows and episodes are now saved in Poditor's own database on Cloudflare, one item at a time, instead of one big file in Drive. This is the base for team features in the next part.
- Every request is checked against your Google sign-in, so people only see shows they are a member of. For now, whoever creates a show is its owner. Roles for Producer, Host, Editor and Viewer are already in the database for the team features.
- If the same show or episode was changed on another device, Poditor loads the newer copy instead of overwriting it. Coming back to the tab pulls in changes made elsewhere.
- The sidebar shows "Saved to Poditor" while this is working.

## One-time move from Drive
- The first time you sign in after the database is set up, Poditor copies the shows and episodes from your old Drive data file (and this browser) into the database. It runs once per person and never overwrites anything already there.
- Drive is still where transcripts and show notes Docs are exported.

## Unchanged
- AI keys stay in your browser and are never sent to the database.
- Until the database is set up, Poditor keeps saving to Drive exactly as before.

# Poditor Studio v0.1.0 (beta)

First beta of the studio app at studio.poditor.app.

## Shows
- Add any number of shows. Each one links to a YouTube channel or playlist.
- Each show has a writing profile: tone, title format, words to avoid, and length limits for titles, the Spotify summary and the YouTube description.
- Film lookup can be turned on per show (for example, on for Popcorn Tribunal).
- Each show has its own publish checklist template.

## Pre-production
- Episode plan: working title, topic, air date, guests and notes.
- Rundown of timed segments with talking points, running start times and a total.
- Research links with notes.
- Film lookup through TMDB adds the poster, director, cast, runtime and synopsis.
- Statuses: Idea, Planned, Scheduled.

## Post-production
- Find the stream replay on the show's channel (replays are labeled) or paste a video link.
- Request the replay's transcript from YouTube. Poditor cleans the auto captions (removes the repeated rolling text and tags like [Music]) and shows it with clickable timestamps.
- Export the transcript as TXT or SRT.
- AI writing from the transcript plus the plan notes, film details and show profile: 5 title options, a Spotify summary, a YouTube description, chapters and keywords. Each section can be regenerated or edited, and shows a character count against the show's limits.
- Chapters are checked so they start at 00:00, run in order and are at least 10 seconds apart.
- Publish checklist per episode. Ticking the last item marks the episode Published.
- Statuses: Streamed, Transcribed, Ready, Published. The app moves an episode forward when you link a replay, pull the transcript and finish the writing.

## AI provider
- Bring your own: Claude, OpenAI or Gemini, set in Settings with your own key and model.
- Calls go straight from the browser to the provider. The key is kept for the current tab only, unless you tick "Remember on this device".

## Google Drive
- Signing in with Google saves all app data to a "Poditor Studio" folder in your Drive and loads it on any computer you sign in from.
- "Save to Drive" on an episode creates Poditor Studio / Show / Episode with transcript.txt, transcript.srt and a "Show notes" Google Doc.
- Poditor uses the drive.file permission, so it can only see files it created.

## YouTube is read-only
- Poditor lists videos and requests caption files. It never uploads, edits or deletes anything on YouTube.
- Google only lets a channel's owner or managers download its captions, and its permission for that is called youtube.force-ssl. Google's consent screen describes it broadly ("see, edit and permanently delete"), but Poditor only reads with it, and only asks for it the first time you request a transcript.

## Design
- Sidebar layout with cards and tables, a neutral palette with one red accent taken from the logo, and light, dark and system themes.

## Infrastructure
- React + Vite, deployed to GitHub Pages by GitHub Actions on every push to main.
- A small Cloudflare Worker (in /worker) holds the TMDB key. Only film lookup needs it; the rest of the app runs without it.
- No API keys, secrets or cookies in the repo or the browser bundle. The Google client ID is public by design.

## Not in this release
- Audio upload and pushing to Spotify.
- Any writing to YouTube.

## Known limits
- YouTube makes auto captions a few hours after a stream ends, so the transcript may not be ready right away.
- The Google sign-in lasts about an hour, then Poditor asks again when it needs access.
- The OAuth app is in Google's testing mode, so only accounts added as test users can sign in.
