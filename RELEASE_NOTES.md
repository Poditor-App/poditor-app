# Poditor Studio v0.6.0 (alpha): your YouTube episodes, listed

## Why

Adding a YouTube channel to a show never brought its videos in. The show page only shows episodes created in Poditor, plus one "Latest:" line that comes from the podcast RSS feed. The channel's videos appear only inside an episode, under Replay & transcript, and only the newest 25.

## What changes

- **From YouTube card on the show page.** Lists the videos on the show's channel or playlist, newest first, with thumbnail, title, date and a Stream replay badge. It loads when YouTube is already connected. Otherwise a **Load videos** button connects it first.
- **The whole channel, not just the newest.** Loads 50 at a time, with **Load more** until the end. A playlist kept oldest first is still listed newest first.
- **Add the ones you want.** Tick videos and click **Add selected**, or **Add all shown**. Each becomes an episode with its title, air date and replay already linked, at the Streamed stage and ready for Request transcript.
- **No duplicates.** A video already linked to an episode shows **Open episode** instead of a tick box.
- **Stream replays or all videos.** A simple switch, starting on all videos so nothing looks missing.
- **Upcoming streams** are marked Upcoming and are added at the Scheduled stage.
- **All episodes link** on the show page's Episodes card, which shows only the newest 8.
- **Find replays inside an episode** gets the same Load more button, so older streams can be linked.
- **Clear messages** when a playlist is empty or the channel link is wrong.

## What stays the same

- Listing and adding only read from YouTube. Nothing on the channel changes.
- Only Producers can add episodes this way.
- No new Google permission and no Worker change.
- Transcripts are still requested one episode at a time.

## Deploying

- App only. No Worker or database changes, no new secrets.

# Poditor Studio v0.5.0 (alpha): Digital Producer settings

## Where it lives

- **Settings > Digital Producer**, a new card under **AI provider**. A **Show** picker at the top chooses whose rules you are editing. Each show keeps its own rules, because Popcorn Tribunal titles lead with a film and Lock Stock & Talk titles may not.
- **Copy rules from** another show fills in a new show's rules in one click.
- The **Writing profile** card on a show's page is replaced by a short **Digital Producer** card with an **Edit rules** button that opens Settings on that show. **Film lookup (TMDB) for this show** moves to the **Show** card.
- Everything you already set carries over: **Tone**, **Title format**, **Words to avoid**, **Title max**, **Summary max** and **Description max** become the first rules for each show.
- Rules are saved with the show, so your team uses the same ones. Producers edit them. Talent and Guests see them read only.

## The rules

Every rule is plain text or a simple choice you can read and change. No AI is needed for any of it.

- **Title patterns.** An ordered list, for example `{film} ({year}) | {show}` or `{topic}: {segment}`. Pieces you can use: {film}, {year}, {show}, {title}, {topic}, {guest}, {segment} and {talked about} (the phrase said most in the transcript). Digital Producer fills each pattern in order and skips any whose pieces are missing. The default list leads with the film or topic.
- **Guest credit.** Where guest names go: **Description only** (default), **End of title** ("with Name"), **Featuring** ("ft. Name") or **Never**. Names no longer lead a title.
- **Always use.** Words or lines that should appear, such as the show name in every description or a hashtag.
- **Never use.** The old Words to avoid list. Any title, summary or keyword containing one is dropped.
- **Swap words.** Pairs like "movie > film" or "review > breakdown", applied to everything Digital Producer writes.
- **Tone.** Concrete choices instead of a mood: **Voice** (we, the hosts, or the show name), **Questions in titles** on or off, **Exclamation marks** on or off, an **Opening line** (default "On this episode of {show}:") and a **Sign-off** (for example "New episodes every Tuesday."). The free-text Tone note stays and is passed to AI when Use AI is on.
- **Description structure.** For the **Spotify summary** and the **YouTube description** separately: blocks you can reorder or switch off. Opening line, Notes, In this episode (Rundown), Films discussed, Guests, Sign-off and a **Links** block of fixed text (socials, Patreon, website).
- **Length limits.** **Title max**, **Summary max**, **Description max**, plus **Chapter title max**.
- **Preview.** Pick an episode and see what the current rules write, before you save.

## Start from past episodes (optional)

- Paste a batch of past titles and descriptions into **Learn from past episodes**. Digital Producer reads them and suggests rules: the title pattern you use most (for example the " | Popcorn Tribunal" ending or "Film (Year)"), typical length, the sign-off and links block you repeat, how guests are credited, and words you never use.
- Each suggestion shows the examples it came from, with **Add** and **Skip**. Nothing changes until you add it.
- The pasted text is not kept and is never copied into new titles. It only proposes rules you can read.

## Name spelling fixes in the transcript

- After **Request transcript**, Digital Producer checks the transcript against a list of names it knows: the cast, character names, director and writers of every film on the **Films** tab, the episode's **Guests**, the show's hosts, and a **Names** list you keep in Settings > Digital Producer (recurring names, places, inside jokes).
- It matches by sound and spelling, so "Robert Patson" finds Robert Pattinson and "Shan Conry" finds Sean Connery, even when the name is split across two caption lines.
- Matches appear on the **Transcript** card as **Name fixes**: "Shan Conry > Sean Connery, 4 times", with **Accept**, **Reject** and **Accept all**. Accepted fixes are used for titles, summaries, descriptions, chapters and keywords, and with Use AI on.
- Fixes change Poditor's copy only. Nothing is sent to YouTube.
- What it will miss:
  - Names that are not on any list. A director mentioned in passing for a film that is not on the Films tab is left alone unless you add it to **Names**.
  - Names mangled past recognition ("rob pat in son" can work, "rubber pass" won't).
  - Single surnames that are also common words (Stone, Heath, Pine, Hardy). Those are only suggested when the first name or film is close by, and never applied without Accept.
  - Ordinary misheard words. This fixes names, it is not a general spell checker.
  - Non-English names match less reliably, because sound matching is built for English.
- Writers and character names come from TMDB through the Poditor Worker, which only sends director and top 10 cast today, so this needs a small Worker update. Films added before the update get writers the next time they are opened.

## Title options card

- Titles come from your **Title patterns**, so the first option leads with the film or topic.
- The first descriptive option is preselected. A replay title that is only a date or "live stream" is never used as a title or preselected.
- A note under the options: "Written from your Digital Producer rules. Use AI writes fresher phrasing." Without a provider it links to **AI provider** in Settings.

## With AI

- AI stays optional. With **Use AI** on, every rule is sent to the AI as instructions, and **Never use**, **Swap words** and the length limits are still applied to what comes back.

## Deploying

- App update plus a small **Worker** update (writers and character names from TMDB, and name fixes saved with the episode). The **Deploy Worker and database** workflow runs on merge. No database migration and no new secrets: rules are stored with the show.
- **Order.** Merge, let **Deploy Worker and database** finish, then let the app's Pages deploy finish.

# Poditor Studio v0.4.2 (alpha): Digital Producer fix

- **The transcript alone is now enough.** Before, Digital Producer stopped with "Add a working title, topic or film" when an episode had a transcript but an empty Plan, because new episodes start as "Untitled episode" and only the Plan and Films were used for titles, summaries and descriptions. Now:
  - Titles, the Spotify summary and the YouTube description use the things said most in the transcript when the Plan is empty.
  - The replay's YouTube title stands in for the working title until you set one.
  - Chapters work without a Rundown: the video is split into parts of about 10 minutes, each named by what was said most in it.
- When there really is nothing to work from, the message now says to request the transcript or fill in the Plan.

# Poditor Studio v0.4.1 (alpha): Digital Producer works without AI

- **Write everything works with no AI account.** Digital Producer builds each section from what the episode already has: the Plan, Rundown, Films and transcript, shaped by the show's Writing profile. Nothing leaves the browser.
- **Title options** use the show's Title format (for example "Film Title (Year) | Popcorn Tribunal", or {film}, {year}, {show}, {title}, {guest} and {topic}) with the film title and year, the working title, the topic and guests. Words to avoid are left out.
- **Chapters** start from the Rundown segments. Each one is matched to the moment in the transcript where that segment's words are said near its planned time, and the segment minutes are used when there's no match or no transcript yet.
- **Spotify summary and YouTube description** are built from the Topic, Notes, films (director, cast, year), guests and the Rundown, trimmed to the show's character limits.
- **Keywords** come from film titles, director and cast, guests, the show name and the words said most in the transcript.
- **AI is optional.** A **Use AI** switch appears on the Digital Producer card only after you connect a provider in Settings. Off means context only, and it starts off. On means your AI writes from the same context. The **Set up Digital Producer** detour to Settings is gone.
- Without AI, the summary and description are assembled from your notes rather than written fresh, so fuller Plan notes and Rundown points give better results.

## Deploying

- App only. No Worker or database changes, no new secrets.

# Poditor Studio v0.4.0 (alpha): teams

- **Invite your team.** Producers click **Invite team** at the top right of a show's page, enter an email and pick a role, then send the invite from their own mail app (**Email invite**) or **Copy link**. The person signs in with Google using that email and clicks **Accept** on their Dashboard or on the invite link's page. Invites expire after 14 days.
- **Three roles, set per show.** Producer (everything, including the team and deleting the show), Talent (edits Plan, Rundown, Research and Films, views post-production, can move an episode from Idea up to Streamed) and Guest (sees the Plan and Rundown of the episodes picked for them, and can only approve them). There is no account-wide role: whoever adds a show is its Producer, and whoever is invited gets the role on the invite. Tabs you can't change open read only, with a note saying who can.
- **Manage the team** from the new **Team** card under the **Show** card: change a role, remove someone, resend or cancel an invite, or leave a show. A show always keeps at least one Producer.
- **Guest approvals.** Guests see an **Approve** button on their episodes. Everyone on the team sees "Approved by <name>", and a note if the plan or rundown changed after that.
- **See who changed what.** Each tab shows who edited it last and when.
- **Your keys stay yours.** Digital Producer uses the key of whoever clicks **Write everything**, and keys are never shared. **Request transcript** works for teammates who manage the show's YouTube channel; the transcript is then shared with the team. Updating the YouTube video from Publish is for Producers who manage the channel.
- **Save to Drive goes to your own Drive**, in your Poditor Studio folder, whoever on the team clicks it. Existing Drive folders stay linked to the person who made them.
- **Delete my data** now erases only the shows where you are the only Producer. Shows that have another Producer stay with their team.

## Deploying

- **Worker and database update (needed).** This release adds database migration `0002_teams.sql` (roles become Producer, Talent and Guest; existing owners become Producers; new tables for invites and per-person Drive links) and new Worker routes. The **Deploy Worker and database** workflow runs it on merge, since `worker/` changed. No new secrets: the TMDB token is still the Worker's only secret.
- **Order.** Merge, let **Deploy Worker and database** finish, then let the app's Pages deploy finish. The old app keeps working against the new Worker in between.
- **Teammates and Google sign-in.** Poditor's Google consent screen is in Testing, so each teammate's Google account must be added as a test user before they can sign in.

# Poditor Studio v0.3.0 (alpha): update YouTube from the Publish tab

## Update an existing YouTube video
- **New YouTube card on the Publish tab.** Click **Load from YouTube** to see the linked video's current title, description and tags next to what Digital Producer wrote. Tick the fields you want to change, edit the proposed text if you like, then **Review changes**.
- **Chapters go in the description.** YouTube reads chapters from timestamps in the description, so Poditor adds your chapters under the Digital Producer description and checks YouTube's rules first: start at 00:00, at least three, each at least 10 seconds.
- **Nothing is sent without your approval.** Fields start unticked. The review step lists exactly what changes on which video and channel, and only **Update YouTube** sends it. Poditor never changes a video's visibility, thumbnail or anything else.
- **Safe updates.** Right before sending, Poditor reads the video again. If anything changed on YouTube since you loaded it, Poditor stops and shows you the new values. Fields you did not tick are sent back exactly as YouTube had them, and afterwards Poditor reads the video once more and reports each field as updated or not.
- **Restore for 30 days.** Before each update Poditor saves the video's previous title, description and tags. **Restore previous** puts them back, with the same review step. YouTube's rules only let Poditor keep that copy for 30 days, so it is deleted after that.
- **Same Google permission.** The YouTube permission Poditor already asks for when you request transcripts also covers these updates, so there is nothing new to approve at Google.
- **Quota.** Each update uses about 52 of the project's 10,000 daily YouTube units.

## Stays connected better
- **Poditor remembers your account and channel** on this device (your email and channel name only, never a Google token). After a reload, the sign-in page offers **Continue as** your account, and the next YouTube action reconnects to the same channel without the channel chooser. Google may still show its window for a moment. Staying signed in across days needs the Worker-held tokens from the integration plan, which are not in this release.

## Your data
- **Terms and Privacy.** The sign-in page now says that signing in means you agree to the Terms of Service and Privacy Policy, with links to both. Settings links to them too.
- **Deletes are real.** Deleting a show or episode removes it from Poditor right away, and it is erased from the database for good after 7 days.
- **Delete my data.** Settings has a button that erases your shows, episodes and account record from Poditor's database right away, removes Poditor's old data file from your Drive if there is one, clears this browser, and signs you out of Google. Exported transcripts and show notes in your Drive stay yours.
- **Disconnect YouTube.** Settings has a button that revokes Poditor's YouTube access at Google and removes the transcripts and video snapshots Poditor got from YouTube. Digital Producer text stays.
- **Transcripts follow YouTube's 30-day rule.** YouTube lets apps keep caption text for 30 days. The transcript card shows when it expires; **Request again** refreshes it for another 30 days. After that the transcript is removed from Poditor (in the browser and, by a daily job, in the database). Titles, descriptions and chapters you already made stay.

## Other changes
- **Alpha, not beta.** Poditor Studio is now labeled alpha.
- **Show names.** The empty Shows page no longer names Lock Stock & Talk.
- **Daily cleanup job.** The Worker now runs once a day (Cloudflare Cron Trigger, free plan) to erase deleted items after 7 days and expired transcripts and snapshots after 30 days.

## Not in this release
- Worker-held Google refresh tokens, Buzzsprout and other hosts, thumbnails, playlists, visibility and category editing. These wait for separate approval.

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

# Poditor Studio v0.1.0 (alpha)

First alpha of the studio app at studio.poditor.app.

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
