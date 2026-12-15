import { useRef, useState } from 'react';
import { PROVIDERS, complete, getLlmKey, getLlmSettings, isKeyRemembered, setLlmKey, setLlmSettings } from '../lib/llm.ts';
import { getData, getSetting, replaceData, setSetting } from '../lib/store.ts';
import { getTheme, setTheme, type ThemeChoice } from '../lib/theme.ts';
import { tmdbProxyUrl } from '../lib/tmdb.ts';
import { connectYouTube, useAuth } from '../lib/google.ts';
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
  const fileRef = useRef<HTMLInputElement>(null);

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
        <div className="card stack">
          <h2>AI provider</h2>
          <p className="small muted">
            Digital Producer runs on your own AI account. Requests go straight from this browser to the provider; Poditor never sees your key.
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
            {auth.user && (
              <div className="row">
                <span>
                  YouTube channel: <b>{auth.youtube.token ? auth.youtube.channel ?? 'connected' : 'not connected'}</b>
                </span>
                <button className="btn sm" onClick={() => connectYouTube().catch(() => undefined)}>
                  {auth.youtube.token ? 'Change channel' : 'Connect YouTube'}
                </button>
              </div>
            )}
            <p className="small muted">
              Your Google account is how you sign in, and where transcript and show notes exports are saved in Drive. The
              YouTube channel can be a different one, like a Brand Account, and Google asks which channel to use when you
              connect.
            </p>
            <p className="small muted">Poditor uses YouTube to list your videos and request caption files.</p>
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
        </div>
      </div>
    </>
  );
}
