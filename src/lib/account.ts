/** "Disconnect YouTube" and "Delete my data" from Settings. */
import { backendAvailable, deleteMyData } from './cloud.ts';
import { trashAppDataFile } from './drive.ts';
import { disconnectYouTube, forgetLastAccount, isSignedIn, signOut } from './google.ts';
import { clearDevice, removeYouTubeData } from './store.ts';
import { flushNow, startSync, stopSync } from './sync.ts';

/**
 * Removes transcripts and video snapshots that came from YouTube, saves that,
 * then revokes Poditor's YouTube access at Google. Returns false when Google
 * also ended the sign-in (same Google account for both).
 */
export async function disconnectYouTubeAndRemoveData(): Promise<boolean> {
  removeYouTubeData();
  try {
    await flushNow();
  } catch {
    /* the next save retries; the daily cleanup also removes old transcripts */
  }
  return disconnectYouTube();
}

/**
 * Erases the user's data: Poditor's old data file in Drive (moved to trash),
 * everything in the database, and everything in this browser. Then signs out.
 * Exports in Drive stay, since they are the user's own files.
 */
export async function deleteAllMyData(): Promise<{ shows: number; episodes: number; driveFile: boolean }> {
  const signedIn = isSignedIn();
  stopSync();
  let result = { shows: 0, episodes: 0, driveFile: false };
  if (signedIn) {
    try {
      try {
        result.driveFile = await trashAppDataFile();
      } catch {
        result.driveFile = false;
      }
      if (await backendAvailable()) result = { ...result, ...(await deleteMyData()) };
    } catch (err) {
      void startSync();
      throw err;
    }
  }
  clearDevice();
  forgetLastAccount();
  signOut();
  return result;
}
