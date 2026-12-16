import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { AiOutput, Episode, Show } from '../../lib/types.ts';
import { getEpisodeById, updateEpisode } from '../../lib/store.ts';
import { generateSection, chaptersToText, textToChapters, SECTION_LABELS, type Section } from '../../lib/writing.ts';
import { getLlmKey, getLlmSettings, getUseAi, setUseAi, PROVIDERS } from '../../lib/llm.ts';
import { CharCounter, ErrorNote } from '../../components/bits.tsx';
import { isDateOnly } from '../../lib/dpRules.ts';

const ORDER: Section[] = ['titles', 'spotifySummary', 'youtubeDescription', 'chapters', 'keywords'];

export default function WritingTab({ episode, show }: { episode: Episode; show: Show }) {
  const [busy, setBusy] = useState<Set<Section>>(new Set());
  const [errors, setErrors] = useState<Partial<Record<Section, string>>>({});
  const [chapterDraft, setChapterDraft] = useState<string | null>(null);
  const hasKey = !!getLlmKey();
  const [useAiChoice, setUseAiChoice] = useState(getUseAi());
  const useAi = hasKey && useAiChoice;
  const llm = getLlmSettings();
  const ai = episode.ai;
  const setAi = (patch: Partial<AiOutput>) => updateEpisode(episode.id, (e) => ({ ai: { ...e.ai, ...patch } }));

  async function run(section: Section) {
    setBusy((b) => new Set(b).add(section));
    setErrors((e) => ({ ...e, [section]: '' }));
    try {
      // Read the latest copy so parallel runs and edits are not lost.
      const fresh = getEpisodeById(episode.id) ?? episode;
      const r = await generateSection(section, show, fresh, useAi);
      if (r.section === 'titles') {
        const kept = ai.chosenTitle && !isDateOnly(ai.chosenTitle, show.name) ? ai.chosenTitle : '';
        setAi({ titles: r.titles, chosenTitle: kept || r.titles[0] || '' });
      }
      else if (r.section === 'chapters') {
        setAi({ chapters: r.chapters });
        setChapterDraft(null);
      } else if (r.section === 'keywords') setAi({ keywords: r.keywords });
      else setAi({ [r.section]: r.text });
    } catch (e) {
      setErrors((x) => ({ ...x, [section]: (e as Error).message }));
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(section);
        return n;
      });
    }
  }

  const runAll = () => Promise.all(ORDER.map(run)).then(() => {
    const e = getEpisodeById(episode.id);
    if (e && ['Transcribed', 'Streamed'].includes(e.status)) updateEpisode(e.id, { status: 'Ready' });
  });

  const header = (section: Section, extra?: ReactNode) => (
    <div className="card-header">
      <h2>{SECTION_LABELS[section]}</h2>
      <div className="row">
        {extra}
        <button className="btn sm" disabled={busy.has(section)} onClick={() => run(section)}>
          {busy.has(section) ? 'Writing…' : 'Regenerate'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card row">
        <div style={{ flex: 1, minWidth: 240 }}>
          <h2>Digital Producer</h2>
          <p className="small muted">
            {useAi
              ? `Writes with AI (${PROVIDERS[llm.provider].label}, ${llm.model}) from the transcript, your plan, rundown, film details and ${show.name}'s Digital Producer rules.`
              : `Writes from this episode's context: the plan, rundown, film details and transcript, shaped by ${show.name}'s Digital Producer rules. No AI needed.`}
          </p>
          {hasKey ? (
            <label className="checkbox small">
              <input
                type="checkbox"
                checked={useAiChoice}
                onChange={(e) => {
                  setUseAi(e.target.checked);
                  setUseAiChoice(e.target.checked);
                }}
              />
              Use AI
            </label>
          ) : (
            <p className="small muted">
              Optional: <Link to="/settings">connect an AI provider in Settings</Link> to have AI write it instead.
            </p>
          )}
        </div>
        <button className="btn primary" onClick={runAll} disabled={busy.size > 0}>
          {busy.size > 0 ? 'Writing…' : 'Write everything'}
        </button>
      </div>
      {!episode.transcript && (
        <p className="notice">
          No transcript yet. Digital Producer can still write from the plan and rundown, and chapter times come from the rundown minutes until the transcript is in.
        </p>
      )}

      <div className="card">
        {header('titles')}
        <ErrorNote error={errors.titles ?? ''} />
        <div className="stack" style={{ gap: 8 }}>
          {ai.titles.map((t, i) => (
            <label key={i} className={`title-option${ai.chosenTitle === t ? ' selected' : ''}`}>
              <input type="radio" name="title" checked={ai.chosenTitle === t} onChange={() => setAi({ chosenTitle: t })} />
              <span style={{ flex: 1 }}>{t}</span>
              <span className="small muted">{t.length}</span>
            </label>
          ))}
          <label className="field">
            Final title
            <input type="text" value={ai.chosenTitle} onChange={(e) => setAi({ chosenTitle: e.target.value })} />
          </label>
          <CharCounter value={ai.chosenTitle} max={show.profile.titleMaxChars} />
          {ai.titles.length > 0 && !useAi && (
            <p className="small muted">
              Written from your <Link to={`/settings?show=${show.id}#digital-producer`}>Digital Producer rules</Link>.{' '}
              {hasKey ? 'Use AI writes fresher phrasing.' : <>Use AI writes fresher phrasing: <Link to="/settings#ai-provider">connect an AI provider</Link>.</>}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card stack">
          {header('spotifySummary')}
          <ErrorNote error={errors.spotifySummary ?? ''} />
          <textarea rows={10} value={ai.spotifySummary} onChange={(e) => setAi({ spotifySummary: e.target.value })} />
          <CharCounter value={ai.spotifySummary} max={show.profile.summaryMaxChars} />
          <CopyButton text={ai.spotifySummary} />
        </div>
        <div className="card stack">
          {header('youtubeDescription')}
          <ErrorNote error={errors.youtubeDescription ?? ''} />
          <textarea rows={10} value={ai.youtubeDescription} onChange={(e) => setAi({ youtubeDescription: e.target.value })} />
          <CharCounter value={ai.youtubeDescription} max={show.profile.descriptionMaxChars} />
          <CopyButton
            label="Copy with chapters"
            text={[ai.youtubeDescription, ai.chapters.length ? `Chapters\n${chaptersToText(ai.chapters)}` : ''].filter(Boolean).join('\n\n')}
          />
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card stack">
          {header('chapters')}
          <ErrorNote error={errors.chapters ?? ''} />
          <textarea
            rows={10}
            className="mono"
            placeholder="00:00 Intro"
            value={chapterDraft ?? chaptersToText(ai.chapters)}
            onChange={(e) => setChapterDraft(e.target.value)}
            onBlur={() => {
              if (chapterDraft !== null) setAi({ chapters: textToChapters(chapterDraft) });
              setChapterDraft(null);
            }}
          />
          <p className="small muted">One per line: time, then title. YouTube needs the first one at 00:00 and at least three chapters.</p>
          <CopyButton text={chaptersToText(ai.chapters)} />
        </div>
        <div className="card stack">
          {header('keywords')}
          <ErrorNote error={errors.keywords ?? ''} />
          <textarea
            rows={6}
            value={ai.keywords.join(', ')}
            onChange={(e) => setAi({ keywords: e.target.value.split(',').map((k) => k.trimStart()) })}
            onBlur={(e) => setAi({ keywords: e.target.value.split(',').map((k) => k.trim()).filter(Boolean) })}
          />
          <CopyButton text={ai.keywords.join(', ')} />
        </div>
      </div>
    </div>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <button
        className="btn sm"
        disabled={!text}
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? 'Copied' : label}
      </button>
    </div>
  );
}
