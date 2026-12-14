# Poditor Studio v0.1.0 (beta)

First beta of the studio app at studio.poditor.app.

## Shows
- Add any number of shows. Each one links to a YouTube channel or playlist.
- Each show has a writing profile: tone, title format, words to avoid, and length limits for titles, the Spotify summary and the YouTube description.
- Import the show's last 20 YouTube titles as style examples, or edit the list by hand.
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
