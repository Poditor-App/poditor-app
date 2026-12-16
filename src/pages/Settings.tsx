import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import DigitalProducerSettings from '../components/DigitalProducerSettings.tsx';
import { PROVIDERS, complete, getLlmKey, getLlmSettings, isKeyRemembered, setLlmKey, setLlmSettings } from '../lib/llm.ts';
import { getData, getSetting, replaceData, setSetting } from '../lib/store.ts';
import { getTheme, setTheme, type ThemeChoice } from '../lib/theme.ts';
import { tmdbProxyUrl } from '../lib/tmdb.ts';
import { connectYouTube, useAuth } from '../lib/google.ts';
import { deleteAllMyData, disconnectYouTubeAndRemoveData } from '../lib/account.ts';
import { YOUTUBE } from '../lib/providers/types.ts';
import { GOOGLE_PERMISSIONS_URL, PRIVACY_URL, TERMS_URL } from '../lib/legal.ts';
import { useSyncStatus } from '../lib/sync.ts';
import { ROOT_FOLDER_NAME } from '../lib/drive.ts';
import { downloadText } from '../lib/util.ts';
import { ErrorNote } from '../components/bits.tsx';
import type { AppData, LlmProvider } from '../lib/types.ts';

export default function Settings() {
  const auth = useAuth();
  const sync = useSyncStatus();
  const [llm, setLlm] = useState(getLlmSettings());
  const [key, setKey] = useState(getLlmKey());
  const [remember, setRemember] = useState(isKeyRemembered());
  const [keySaved, setKeySaved] = useState(false);
  const [test, setTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'error'; message?: string }>({ state: 'idle' });
  const [tmdb, setTmdb] = useState(getSetting('tmdbProxyUrl', ''));
  const [theme, setThemeState] = useState<ThemeChoice>(getTheme());
  const [importError, setImportError] = useState('');
  const [ytBusy, setYtBusy] = useState(false);
  const [ytNote, setYtNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const { hash } = useLocation();

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash]);

  const saveLlm = (next: typeof llm) => {
    setLlm(next);
    setLlmSettings(next);
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="sub muted">Settings here are saved in this browser only.</p>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="stack" style={{ gap: 16 }}>
        <div className="card stack" id="ai-provider">
          <h2>AI provider</h2>
          <p className="small muted">
            Optional. Digital Producer works without AI. Connect your own AI account here, then turn on Use AI on an episode's Digital Producer tab to have AI write instead. Requests go straight from this browser to the provider; Poditor never sees your key.
          </p>
          <div className="grid grid-2">
            <label className="field">
              Provider
              <select
                value={llm.provider}
                onChange={(e) => {
                  const provider = e.target.value as LlmProvider;
                  saveLlm({ provider, model: PROVIDERS[provider].models[0] });
                }}
              >
                {(Object.keys(PROVIDERS) as LlmProvider[]).map((p) => <option key={p} value={p}>{PROVIDERS[p].label}</option>)}
              </select>
            </label>
            <label className="field">
              Model
              <input type="text" list="models" value={llm.model} onChange={(e) => saveLlm({ ...llm, model: e.target.value })} />
              <datalist id="models">
                {PROVIDERS[llm.provider].models.map((m) => <option key={m} value={m} />)}
              </datalist>
            </label>
          </div>
          <label className="field">
            API key
            <input type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setKeySaved(false); }} />
            <span className="hint">
              {PROVIDERS[llm.provider].keyHelp}{' '}
              <a href={PROVIDERS[llm.provider].keyUrl} target="_blank" rel="noreferrer noopener">Get a key</a>
            </span>
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember on this device
          </label>
          <p className="small muted">
            Off: the key is forgotten when you close this tab. On: it stays in this browser until you clear it. Only turn
            this on for your own computer.
          </p>
          <div className="row">
            <button className="btn primary" onClick={() => { setLlmKey(key.trim(), remember); setKeySaved(true); }}>
              {keySaved ? 'Saved' : 'Save key'}
            </button>
            <button
              className="btn"
              disabled={!getLlmKey() || test.state === 'busy'}
              onClick={async () => {
                setTest({ state: 'busy' });
                try {
                  await complete('Reply with the single word OK.', 'Test', 20);
                  setTest({ state: 'ok' });
                } catch (e) {
                  setTest({ state: 'error', message: (e as Error).message });
                }
              }}
            >
              {test.state === 'busy' ? 'Testing…' : 'Test connection'}
            </button>
            <button className="btn ghost danger" onClick={() => { setLlmKey('', false); setKey(''); setRemember(false); }}>
              Clear key
            </button>
          </div>
          {test.state === 'ok' && <p className="notice small">Connected.</p>}
          {test.state === 'error' && <ErrorNote error={test.message ?? 'Failed'} />}
        </div>
        <DigitalProducerSettings />
        </div>

        <div className="stack" style={{ gap: 16 }}>
          <div className="card stack">
            <h2>Google account</h2>
            {auth.user ? (
              <>
                <p>Signed in as {auth.user.email}.</p>
                <p className="small muted">
                  {sync.mode === 'cloud'
                    ? `Shows and episodes are saved to Poditor's database. Exports (transcripts, show notes) go to a ${ROOT_FOLDER_NAME} folder in your Drive.`
                    : `Data is saved to a ${ROOT_FOLDER_NAME} folder in your Drive.`}{' '}
                  Status: {sync.state}
                  {sync.message ? ` (${sync.message})` : ''}.
                </p>
              </>
            ) : (
              <p className="muted">Not signed in. Your data is only in this browser.</p>
            )}
            <p className="small muted">
              Your Google account is how you sign in, and where transcript and show notes exports are saved in Drive.
            </p>
          </div>

          <div className="card stack">
            <h2>Integrations</h2>
            <div className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>{YOUTUBE.label}</b>
                <span className={`badge${auth.youtube.token ? ' success' : ''}`}>
                  {auth.youtube.token ? 'Connected' : auth.youtube.channel ? 'Reconnects when needed' : 'Not connected'}
                </span>
              </div>
              {(auth.youtube.channel || auth.youtube.token) && (
                <span className="small">Channel: <b>{auth.youtube.channel ?? 'connected'}</b></span>
              )}
              <p className="small muted">What Poditor can do: {YOUTUBE.permission}</p>
              <p className="small muted">
                The channel can be a different one from your sign-in, like a Brand Account. Google asks which channel to use when you connect.
                Poditor remembers the channel name on this device so it can reconnect after a reload, never a Google token.
              </p>
              {auth.user && (
                <div className="row">
                  <button className="btn sm" disabled={ytBusy} onClick={() => connectYouTube().catch(() => undefined)}>
                    {auth.youtube.token || auth.youtube.channel ? 'Change channel' : 'Connect YouTube'}
                  </button>
                  {(auth.youtube.token || auth.youtube.channel) && (
                    <button
                      className="btn sm ghost danger"
                      disabled={ytBusy}
                      onClick={async () => {
                        if (
                          !confirm(
                            'Disconnect YouTube? Poditor revokes its YouTube access at Google and removes the transcripts and saved video values it got from YouTube. Titles, descriptions and chapters you made stay.',
                          )
                        )
                          return;
                        setYtBusy(true);
                        setYtNote('');
                        try {
                          const stillSignedIn = await disconnectYouTubeAndRemoveData();
                          setYtNote(
                            stillSignedIn
                              ? 'YouTube is disconnected and its data is removed from Poditor.'
                              : 'YouTube is disconnected. Google ended your Poditor sign-in too, because the channel is on the same Google account. Sign in again to keep working.',
                          );
                        } catch (e) {
                          setYtNote((e as Error).message);
                        } finally {
                          setYtBusy(false);
                        }
                      }}
                    >
                      Disconnect YouTube
                    </button>
                  )}
                </div>
              )}
              {ytNote && <p className="notice small">{ytNote}</p>}
              <p className="small muted">
                You can also remove Poditor's access from your{' '}
                <a href={GOOGLE_PERMISSIONS_URL} target="_blank" rel="noreferrer noopener">Google Account permissions</a>.
              </p>
            </div>
          </div>

          <div className="card stack">
            <h2>Poditor server</h2>
            <label className="field">
              Poditor Worker URL
              <input type="url" placeholder="https://poditor-tmdb.example.workers.dev" value={tmdb} onChange={(e) => setTmdb(e.target.value)} onBlur={() => setSetting('tmdbProxyUrl', tmdb.trim())} />
              <span className="hint">
                {tmdbProxyUrl() ? `Using ${tmdbProxyUrl()}.` : 'Not set.'} Used for film lookup and saving to Poditor. Leave empty to use the build default.
              </span>
            </label>
          </div>

          <div className="card stack">
            <h2>Appearance</h2>
            <div className="row">
              {(['system', 'light', 'dark'] as ThemeChoice[]).map((t) => (
                <button key={t} className={`btn sm${theme === t ? ' primary' : ''}`} onClick={() => { setTheme(t); setThemeState(t); }}>
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="card stack">
            <h2>Backup</h2>
            <div className="row">
              <button className="btn" onClick={() => downloadText(`poditor-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(getData(), null, 2), 'application/json')}>
                Download backup
              </button>
              <button className="btn" onClick={() => fileRef.current?.click()}>Restore from file</button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                hidden
                onChange={async (e) => {
                  setImportError('');
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const data = JSON.parse(await file.text()) as AppData;
                    if (data.version !== 1 || !Array.isArray(data.shows)) throw new Error('This is not a Poditor backup.');
                    if (confirm('Replace everything in Poditor with this backup?')) replaceData({ ...data, updatedAt: new Date().toISOString() });
                  } catch (err) {
                    setImportError((err as Error).message);
                  }
                  e.target.value = '';
                }}
              />
            </div>
            <ErrorNote error={importError} />
          </div>

          <div className="card stack">
            <h2>Your data</h2>
            <p className="small muted">
              Read the <a href={TERMS_URL} target="_blank" rel="noreferrer noopener">Terms of Service</a> and{' '}
              <a href={PRIVACY_URL} target="_blank" rel="noreferrer noopener">Privacy Policy</a>.
            </p>
            <p className="small muted">
              Delete my data erases, right away, every show where you are the only Producer (with its episodes and team), takes you off every
              other show's team, and erases your account from Poditor's database. It also moves Poditor's old data file in your Drive (if there is
              one) to the trash, clears Poditor from this browser and signs you out. Transcript and show notes exports in your Drive stay yours.
              Shows that have another Producer stay with their team.
            </p>
            <label className="field">
              Type DELETE to confirm
              <input type="text" value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} autoComplete="off" />
            </label>
            <div className="row">
              <button
                className="btn danger"
                disabled={confirmDelete !== 'DELETE' || deleting}
                onClick={async () => {
                  setDeleting(true);
                  setDeleteError('');
                  try {
                    await deleteAllMyData();
                    window.location.assign('/');
                  } catch (e) {
                    setDeleteError(`Poditor's database was not changed: ${(e as Error).message}`);
                    setDeleting(false);
                  }
                }}
              >
                {deleting ? 'Deleting…' : 'Delete my data'}
              </button>
            </div>
            <ErrorNote error={deleteError} />
          </div>
        </div>
      </div>
    </>
  );
}
