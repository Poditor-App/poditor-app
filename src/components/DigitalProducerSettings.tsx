import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { DescBlock, Episode, GuestCredit, Show, ShowProfile, Voice } from '../lib/types.ts';
import { updateShow, useData } from '../lib/store.ts';
import { useRole } from '../lib/team.ts';
import { canEditShow } from '../lib/permissions.ts';
import { BLOCK_LABELS, DEFAULT_TITLE_PATTERNS, PLACEHOLDERS, filledProfile, rulesOf } from '../lib/dpRules.ts';
import { contextDescription, contextSummary, contextTitles } from '../lib/contextWriter.ts';
import { suggestRules, type RuleSuggestion } from '../lib/learnRules.ts';
import { withNameFixes } from '../lib/nameFix.ts';

const GUEST_CREDITS: [GuestCredit, string][] = [
  ['description', 'Description only'],
  ['end', 'End of title ("with Name")'],
  ['featuring', 'Featuring ("ft. Name")'],
  ['never', 'Never'],
];

const VOICES: [Voice, string][] = [
  ['show', 'The show name'],
  ['we', 'We'],
  ['hosts', 'The hosts'],
];

function move<T>(list: T[], i: number, by: number): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

function same(a: ShowProfile, b: ShowProfile): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function BlockList({ blocks, onChange, disabled }: { blocks: DescBlock[]; onChange: (b: DescBlock[]) => void; disabled: boolean }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      {blocks.map((b, i) => (
        <div key={b.id} className="dp-block">
          <label className="checkbox small" style={{ flex: 1 }}>
            <input type="checkbox" checked={b.on} disabled={disabled} onChange={(e) => onChange(blocks.map((x) => (x.id === b.id ? { ...x, on: e.target.checked } : x)))} />
            {BLOCK_LABELS[b.id]}
          </label>
          <button className="btn sm ghost" aria-label={`Move ${BLOCK_LABELS[b.id]} up`} disabled={disabled || i === 0} onClick={() => onChange(move(blocks, i, -1))}>↑</button>
          <button className="btn sm ghost" aria-label={`Move ${BLOCK_LABELS[b.id]} down`} disabled={disabled || i === blocks.length - 1} onClick={() => onChange(move(blocks, i, 1))}>↓</button>
        </div>
      ))}
    </div>
  );
}

function Preview({ show, profile, episodes }: { show: Show; profile: ShowProfile; episodes: Episode[] }) {
  const [episodeId, setEpisodeId] = useState('');
  const episode = episodes.find((e) => e.id === episodeId) ?? episodes[0];
  const result = useMemo(() => {
    if (!episode) return null;
    const draft = { ...show, profile };
    const rules = rulesOf(draft);
    const ep = withNameFixes(episode);
    const run = <T,>(f: () => T): T | string => {
      try {
        return f();
      } catch (e) {
        return (e as Error).message;
      }
    };
    return {
      titles: run(() => contextTitles(draft, ep, rules)),
      summary: run(() => contextSummary(draft, ep, rules)),
      description: run(() => contextDescription(draft, ep, rules)),
    };
  }, [show, profile, episode]);

  if (!episode) return <p className="small muted">Add an episode to {show.name} to preview the rules.</p>;
  return (
    <div className="stack">
      <label className="field">
        Preview with
        <select value={episode.id} onChange={(e) => setEpisodeId(e.target.value)}>
          {episodes.map((e) => (
            <option key={e.id} value={e.id}>
              {e.ai.chosenTitle || e.workingTitle || 'Untitled episode'}
            </option>
          ))}
        </select>
      </label>
      {result && (
        <div className="dp-preview stack">
          <div>
            <b className="small">Title options</b>
            {typeof result.titles === 'string' ? (
              <p className="small muted">{result.titles}</p>
            ) : (
              <ol className="small">{result.titles.map((t) => <li key={t}>{t}</li>)}</ol>
            )}
          </div>
          <div>
            <b className="small">Spotify summary</b>
            <p className="small pre">{result.summary}</p>
          </div>
          <div>
            <b className="small">YouTube description</b>
            <p className="small pre">{result.description}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Learn({ profile, showName, onAdd, disabled }: { profile: ShowProfile; showName: string; onAdd: (s: RuleSuggestion) => void; disabled: boolean }) {
  const [titles, setTitles] = useState('');
  const [descs, setDescs] = useState('');
  const [suggestions, setSuggestions] = useState<RuleSuggestion[] | null>(null);
  return (
    <div className="stack">
      <p className="small muted">
        Paste past titles and descriptions and Digital Producer suggests rules from them. The pasted text is not kept and is never copied into new titles.
      </p>
      <label className="field">
        Past titles
        <textarea rows={4} placeholder="One title per line" value={titles} disabled={disabled} onChange={(e) => setTitles(e.target.value)} />
      </label>
      <label className="field">
        Past descriptions
        <textarea rows={5} placeholder="Put a line with --- between descriptions" value={descs} disabled={disabled} onChange={(e) => setDescs(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn sm" disabled={disabled || (!titles.trim() && !descs.trim())} onClick={() => setSuggestions(suggestRules(profile, showName, titles, descs))}>
          Suggest rules
        </button>
        {suggestions && (
          <button className="btn sm ghost" onClick={() => { setTitles(''); setDescs(''); setSuggestions(null); }}>
            Clear
          </button>
        )}
      </div>
      {suggestions && !suggestions.length && <p className="small muted">No rules to suggest from these. More examples help.</p>}
      {suggestions?.map((s) => (
        <div key={s.id} className="dp-suggestion stack" style={{ gap: 6 }}>
          <b className="small">{s.label}</b>
          <span className="small muted">{s.detail}</span>
          {s.examples.map((x) => (
            <span key={x} className="small dp-example">{x}</span>
          ))}
          <div className="row">
            <button className="btn sm primary" onClick={() => { onAdd(s); setSuggestions((l) => l?.filter((x) => x.id !== s.id) ?? null); }}>
              Add
            </button>
            <button className="btn sm ghost" onClick={() => setSuggestions((l) => l?.filter((x) => x.id !== s.id) ?? null)}>
              Skip
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function DigitalProducerSettings() {
  const data = useData();
  const [params, setParams] = useSearchParams();
  const shows = data.shows;
  const show = shows.find((s) => s.id === params.get('show')) ?? shows[0];
  const role = useRole(show?.id);
  const editable = !!show && canEditShow(role);
  const saved = useMemo(() => (show ? filledProfile(show.profile) : null), [show]);
  const [draft, setDraft] = useState<ShowProfile | null>(saved);
  const [note, setNote] = useState('');
  const [copyFrom, setCopyFrom] = useState('');

  // A different show, or a save from elsewhere, resets the draft.
  useEffect(() => {
    setDraft(saved);
    setNote('');
  }, [show?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!show || !draft || !saved) {
    return (
      <div className="card stack" id="digital-producer">
        <h2>Digital Producer</h2>
        <p className="small muted">Add a show first. Each show keeps its own Digital Producer rules.</p>
      </div>
    );
  }

  const set = (patch: Partial<ShowProfile>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setNote('');
  };
  const dirty = !same(draft, saved);
  const patterns = draft.titlePatterns ?? [];
  const episodes = data.episodes.filter((e) => e.showId === show.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const others = shows.filter((s) => s.id !== show.id);

  const pickShow = (id: string) => {
    if (dirty && !confirm('Leave without saving your changes to these rules?')) return;
    const next = new URLSearchParams(params);
    next.set('show', id);
    setParams(next, { replace: true });
  };

  const save = () => {
    const clean = { ...draft, titlePatterns: patterns.map((p) => p.trim()).filter(Boolean) };
    updateShow(show.id, { profile: clean });
    setDraft(filledProfile(clean));
    setNote('Rules saved.');
  };

  return (
    <div className="card stack" id="digital-producer">
      <h2>Digital Producer</h2>
      <p className="small muted">
        The rules Digital Producer follows when it writes titles, summaries, descriptions, chapters and keywords. No AI needed. With Use AI on, your AI follows the same rules.
      </p>

      <label className="field">
        Show
        <select value={show.id} onChange={(e) => pickShow(e.target.value)}>
          {shows.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      {!editable && <p className="notice small">Only a Producer of {show.name} can change these rules.</p>}

      <fieldset disabled={!editable} className="stack" style={{ gap: 16 }}>
        {others.length > 0 && (
          <div className="row">
            <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} style={{ flex: 1, minWidth: 160 }} aria-label="Copy rules from">
              <option value="">Copy rules from…</option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <button
              className="btn sm"
              disabled={!copyFrom}
              onClick={() => {
                const from = shows.find((s) => s.id === copyFrom);
                if (from) set(filledProfile(from.profile));
                setCopyFrom('');
              }}
            >
              Copy rules
            </button>
          </div>
        )}

        <section className="stack">
          <h3>Title patterns</h3>
          <p className="small muted">
            Filled in order. A pattern is skipped when the episode is missing one of its pieces. The first one that fits is preselected. Pieces: {PLACEHOLDERS.join(' ')}
          </p>
          {patterns.map((p, i) => (
            <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="text" value={p} aria-label={`Title pattern ${i + 1}`} onChange={(e) => set({ titlePatterns: patterns.map((x, k) => (k === i ? e.target.value : x)) })} />
              <button className="btn sm ghost" aria-label="Move up" disabled={i === 0} onClick={() => set({ titlePatterns: move(patterns, i, -1) })}>↑</button>
              <button className="btn sm ghost" aria-label="Move down" disabled={i === patterns.length - 1} onClick={() => set({ titlePatterns: move(patterns, i, 1) })}>↓</button>
              <button className="btn sm ghost danger" aria-label="Remove pattern" onClick={() => set({ titlePatterns: patterns.filter((_, k) => k !== i) })}>×</button>
            </div>
          ))}
          <div className="row">
            <button className="btn sm" onClick={() => set({ titlePatterns: [...patterns, ''] })}>Add pattern</button>
            <button className="btn sm ghost" onClick={() => set({ titlePatterns: [...DEFAULT_TITLE_PATTERNS] })}>Reset to defaults</button>
          </div>
          <label className="field">
            Guest credit
            <select value={draft.guestCredit} onChange={(e) => set({ guestCredit: e.target.value as GuestCredit })}>
              {GUEST_CREDITS.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
        </section>

        <section className="stack">
          <h3>Words</h3>
          <label className="field">
            Always use
            <textarea rows={2} placeholder="One per line, e.g. #PopcornTribunal" value={draft.alwaysUse} onChange={(e) => set({ alwaysUse: e.target.value })} />
            <span className="hint">Added to the Spotify summary and YouTube description when missing.</span>
          </label>
          <label className="field">
            Never use
            <input type="text" placeholder="comma separated" value={draft.avoidWords} onChange={(e) => set({ avoidWords: e.target.value })} />
            <span className="hint">Titles and keywords with these are dropped, and so are sentences that contain them.</span>
          </label>
          <label className="field">
            Swap words
            <textarea rows={2} placeholder={'One pair per line, e.g.\nmovie > film'} value={draft.swapWords} onChange={(e) => set({ swapWords: e.target.value })} />
          </label>
        </section>

        <section className="stack">
          <h3>Tone</h3>
          <label className="field">
            Voice
            <select value={draft.voice} onChange={(e) => set({ voice: e.target.value as Voice })}>
              {VOICES.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
          <label className="checkbox small">
            <input type="checkbox" checked={!!draft.allowQuestions} onChange={(e) => set({ allowQuestions: e.target.checked })} />
            Questions in titles
          </label>
          <label className="checkbox small">
            <input type="checkbox" checked={!!draft.allowExclamations} onChange={(e) => set({ allowExclamations: e.target.checked })} />
            Exclamation marks
          </label>
          <label className="field">
            Opening line
            <input type="text" value={draft.openingLine} onChange={(e) => set({ openingLine: e.target.value })} />
            <span className="hint">{'{show}'} becomes the show name. Leave empty to start with the film or topic.</span>
          </label>
          <label className="field">
            Sign-off
            <input type="text" placeholder="e.g. New episodes every Tuesday." value={draft.signOff} onChange={(e) => set({ signOff: e.target.value })} />
          </label>
          <label className="field">
            Tone note
            <textarea rows={2} value={draft.tone} onChange={(e) => set({ tone: e.target.value })} />
            <span className="hint">Passed to AI when Use AI is on. Without AI, the choices above set the tone.</span>
          </label>
        </section>

        <section className="stack">
          <h3>Description structure</h3>
          <div className="grid grid-2">
            <div className="stack" style={{ gap: 6 }}>
              <b className="small">Spotify summary</b>
              <BlockList blocks={draft.summaryBlocks ?? []} disabled={!editable} onChange={(b) => set({ summaryBlocks: b })} />
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <b className="small">YouTube description</b>
              <BlockList blocks={draft.descriptionBlocks ?? []} disabled={!editable} onChange={(b) => set({ descriptionBlocks: b })} />
            </div>
          </div>
          <label className="field">
            Links
            <textarea rows={3} placeholder="Socials, Patreon, website. Used word for word." value={draft.links} onChange={(e) => set({ links: e.target.value })} />
          </label>
        </section>

        <section className="stack">
          <h3>Length limits</h3>
          <div className="grid grid-2">
            <label className="field">
              Title max
              <input type="number" min={20} value={draft.titleMaxChars} onChange={(e) => set({ titleMaxChars: Number(e.target.value) || 70 })} />
            </label>
            <label className="field">
              Summary max
              <input type="number" min={100} max={4000} value={draft.summaryMaxChars} onChange={(e) => set({ summaryMaxChars: Number(e.target.value) || 600 })} />
            </label>
            <label className="field">
              Description max
              <input type="number" min={200} max={5000} value={draft.descriptionMaxChars} onChange={(e) => set({ descriptionMaxChars: Number(e.target.value) || 1500 })} />
            </label>
            <label className="field">
              Chapter title max
              <input type="number" min={15} max={100} value={draft.chapterTitleMax} onChange={(e) => set({ chapterTitleMax: Number(e.target.value) || 50 })} />
            </label>
          </div>
        </section>

        <section className="stack">
          <h3>Names</h3>
          <p className="small muted">
            Used to fix misspelled names in the transcript, along with the cast, characters, director and writers of each film and the episode's guests.
          </p>
          <label className="field">
            Hosts
            <input type="text" placeholder="comma separated" value={draft.hosts} onChange={(e) => set({ hosts: e.target.value })} />
          </label>
          <label className="field">
            Names
            <textarea rows={3} placeholder="One per line: recurring names, places, inside jokes" value={draft.names} onChange={(e) => set({ names: e.target.value })} />
          </label>
        </section>

        <section className="stack">
          <h3>Learn from past episodes</h3>
          <Learn profile={draft} showName={show.name} disabled={!editable} onAdd={(s) => set(s.patch)} />
        </section>
      </fieldset>

      <section className="stack">
        <h3>Preview</h3>
        <Preview show={show} profile={draft} episodes={episodes} />
      </section>

      {editable && (
        <div className="row dp-save">
          <button className="btn primary" disabled={!dirty} onClick={save}>Save rules</button>
          <button className="btn ghost" disabled={!dirty} onClick={() => { setDraft(saved); setNote(''); }}>Discard changes</button>
          {dirty ? <span className="small muted">Unsaved changes</span> : note && <span className="small muted">{note}</span>}
        </div>
      )}
    </div>
  );
}
