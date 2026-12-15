/** Writes an episode's transcript and show notes into its Drive folder. */
import type { Episode, Show } from './types.ts';
import { ensureFolder, getRootFolderId, upsertFile } from './drive.ts';
import { toSrt, toTxt } from './captions.ts';
import { chaptersToText } from './writing.ts';
import { getDriveLink, setDriveLinkLocally } from './team.ts';
import { putDriveLink } from './cloud.ts';
import { syncMode } from './sync.ts';
import { TMDB_IMAGE } from './tmdb.ts';

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function paras(s: string) {
  return s
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function showNotesHtml(show: Show, ep: Episode): string {
  const title = ep.ai.chosenTitle || ep.workingTitle;
  const parts: string[] = [`<h1>${esc(title)}</h1>`, `<p><b>${esc(show.name)}</b>${ep.airDate ? ` · ${esc(ep.airDate)}` : ''}</p>`];
  if (ep.videoId) parts.push(`<p>Replay: https://www.youtube.com/watch?v=${esc(ep.videoId)}</p>`);
  if (ep.ai.titles.length) parts.push('<h2>Title options</h2><ul>' + ep.ai.titles.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>');
  if (ep.ai.spotifySummary) parts.push('<h2>Spotify summary</h2>' + paras(ep.ai.spotifySummary));
  if (ep.ai.youtubeDescription) parts.push('<h2>YouTube description</h2>' + paras(ep.ai.youtubeDescription));
  if (ep.ai.chapters.length) parts.push('<h2>Chapters</h2>' + paras(chaptersToText(ep.ai.chapters)));
  if (ep.ai.keywords.length) parts.push(`<h2>Keywords</h2><p>${esc(ep.ai.keywords.join(', '))}</p>`);
  parts.push('<h2>Plan</h2>');
  if (ep.topic) parts.push(`<p><b>Topic:</b> ${esc(ep.topic)}</p>`);
  if (ep.guests) parts.push(`<p><b>Guests:</b> ${esc(ep.guests)}</p>`);
  if (ep.rundown.length)
    parts.push('<ol>' + ep.rundown.map((s) => `<li><b>${esc(s.title)}</b> (${s.minutes} min) ${esc(s.points)}</li>`).join('') + '</ol>');
  if (ep.films.length) {
    parts.push('<h2>Films</h2>');
    ep.films.forEach((f) => {
      if (f.posterPath) parts.push(`<p><img src="${TMDB_IMAGE}${esc(f.posterPath)}" width="92"></p>`);
      parts.push(
        `<p><b>${esc(f.title)}</b>${f.year ? ` (${esc(f.year)})` : ''}${f.director ? `<br>Director: ${esc(f.director)}` : ''}${
          f.cast.length ? `<br>Cast: ${esc(f.cast.slice(0, 8).join(', '))}` : ''
        }${f.runtime ? `<br>Runtime: ${f.runtime} min` : ''}</p>`,
      );
      if (f.overview) parts.push(paras(f.overview));
    });
  }
  if (ep.research.length)
    parts.push('<h2>Research</h2><ul>' + ep.research.map((r) => `<li>${esc(r.url)}${r.note ? ` · ${esc(r.note)}` : ''}</li>`).join('') + '</ul>');
  return `<!doctype html><html><body>${parts.join('')}</body></html>`;
}

/**
 * Where my own "Save to Drive" put a show or episode. Each person on a team
 * saves to their own Drive, so folder and doc IDs are kept per person (in the
 * database), never on the shared show or episode. Without the database, older
 * IDs saved on the item itself still count.
 */
export function myDriveLocation(item: { id: string; driveFolderId?: string; driveDocId?: string }) {
  const link = getDriveLink(item.id);
  if (link || syncMode() === 'cloud') return { folderId: link?.folderId, docId: link?.docId };
  return { folderId: item.driveFolderId, docId: item.driveDocId };
}

async function saveLink(itemId: string, folderId: string, docId?: string) {
  const link = { itemId, folderId, docId };
  setDriveLinkLocally(link);
  try {
    await putDriveLink(link);
  } catch {
    /* kept on this device; saved to the database next time */
  }
}

export async function syncEpisodeToDrive(show: Show, ep: Episode): Promise<{ folderId: string; docId: string }> {
  const root = await getRootFolderId();
  let showFolder = myDriveLocation(show).folderId;
  if (!showFolder) {
    showFolder = await ensureFolder(show.name, root);
    await saveLink(show.id, showFolder);
  }
  const name = `${ep.airDate ? `${ep.airDate} ` : ''}${ep.ai.chosenTitle || ep.workingTitle}`.slice(0, 120);
  const mine = myDriveLocation(ep);
  const epFolder = mine?.folderId ?? (await ensureFolder(name, showFolder));

  if (ep.transcript) {
    const cues = ep.transcript.cues;
    await upsertFile({ folderId: epFolder, name: 'transcript.txt', content: toTxt(cues), contentType: 'text/plain' });
    await upsertFile({ folderId: epFolder, name: 'transcript.srt', content: toSrt(cues), contentType: 'text/plain' });
  }
  const doc = await upsertFile({
    folderId: epFolder,
    name: 'Show notes',
    content: showNotesHtml(show, ep),
    contentType: 'text/html',
    googleMimeType: 'application/vnd.google-apps.document',
    existingId: mine?.docId,
  });
  await saveLink(ep.id, epFolder, doc.id);
  return { folderId: epFolder, docId: doc.id };
}
