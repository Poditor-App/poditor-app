import type { Cue } from './types.ts';
import { formatTimestamp } from './util.ts';

function srtTime(value: string): number {
  // 00:01:02,345 or 00:01:02.345 or 0:01:02.345
  const m = value.trim().match(/^(\d+):(\d{2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripMarkup(text: string): string {
  return decodeEntities(text.replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parses SRT, WebVTT or SBV caption text into cues. */
export function parseCaptions(raw: string): Cue[] {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  const blocks = text.split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;
    const timeIdx = lines.findIndex((l) => l.includes('-->') || /^\d+:\d{2}:\d{2}\.\d{3},\d+:\d{2}:\d{2}\.\d{3}$/.test(l.trim()));
    if (timeIdx === -1) continue;
    const timeLine = lines[timeIdx].trim();
    let start: number;
    let end: number;
    if (timeLine.includes('-->')) {
      const [a, b] = timeLine.split('-->');
      start = srtTime(a);
      end = srtTime(b.trim().split(/\s+/)[0]);
    } else {
      // SBV: 0:00:01.000,0:00:04.000
      const [a, b] = timeLine.split(',');
      start = srtTime(a);
      end = srtTime(b);
    }
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    const body = stripMarkup(lines.slice(timeIdx + 1).join(' '));
    if (body) cues.push({ start, end, text: body });
  }
  return cues;
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function norm(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
}

/**
 * Cleans auto captions. YouTube's live ASR tracks repeat text across cues
 * (each cue rolls forward with the previous line). This removes the repeated
 * overlap, drops sound tags like [Music], and merges very short cues.
 */
export function cleanCues(cues: Cue[], options: { dropSoundTags?: boolean } = {}): Cue[] {
  const dropSoundTags = options.dropSoundTags ?? true;
  const out: Cue[] = [];
  let tail: string[] = []; // normalized recent words
  for (const cue of [...cues].sort((a, b) => a.start - b.start)) {
    let text = cue.text;
    if (dropSoundTags) text = text.replace(/\[(?:[^\]]{1,30})\]/g, ' ');
    text = text.replace(/>>\s*/g, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    let w = words(text);
    const n = w.map(norm);
    // Longest suffix of tail that equals a prefix of this cue.
    let overlap = 0;
    const maxK = Math.min(tail.length, n.length);
    for (let k = maxK; k > 0; k--) {
      let match = true;
      for (let i = 0; i < k; i++) {
        if (tail[tail.length - k + i] !== n[i]) {
          match = false;
          break;
        }
      }
      if (match) {
        overlap = k;
        break;
      }
    }
    w = w.slice(overlap);
    if (w.length === 0) continue;
    tail = [...tail, ...n.slice(overlap)].slice(-40);
    const prev = out[out.length - 1];
    if (prev && w.length < 3 && cue.start - prev.end < 1.5) {
      prev.text = `${prev.text} ${w.join(' ')}`;
      prev.end = Math.max(prev.end, cue.end);
    } else {
      out.push({ start: cue.start, end: Math.max(cue.end, cue.start + 0.5), text: w.join(' ') });
    }
  }
  // Make sure cues never overlap in the exported SRT.
  for (let i = 0; i < out.length - 1; i++) {
    if (out[i].end > out[i + 1].start) out[i].end = out[i + 1].start;
  }
  return out;
}

/** Groups cues into paragraphs of roughly `seconds` each. */
export function toParagraphs(cues: Cue[], seconds = 45): { start: number; text: string }[] {
  const paras: { start: number; text: string }[] = [];
  let current: { start: number; parts: string[] } | null = null;
  for (const cue of cues) {
    if (!current || cue.start - current.start >= seconds) {
      if (current) paras.push({ start: current.start, text: current.parts.join(' ') });
      current = { start: cue.start, parts: [] };
    }
    current.parts.push(cue.text);
  }
  if (current) paras.push({ start: current.start, text: current.parts.join(' ') });
  return paras;
}

export function toTxt(cues: Cue[], withTimestamps = true): string {
  return toParagraphs(cues)
    .map((p) => (withTimestamps ? `[${formatTimestamp(p.start, true)}] ${p.text}` : p.text))
    .join('\n\n') + '\n';
}

function srtStamp(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

export function toSrt(cues: Cue[]): string {
  return cues
    .map((c, i) => `${i + 1}\n${srtStamp(c.start)} --> ${srtStamp(c.end)}\n${c.text}\n`)
    .join('\n');
}

/** Compact transcript for the LLM prompt. */
export function toPromptTranscript(cues: Cue[]): string {
  return toParagraphs(cues, 30)
    .map((p) => `[${formatTimestamp(p.start)}] ${p.text}`)
    .join('\n');
}

export function wordCount(cues: Cue[]): number {
  return cues.reduce((n, c) => n + words(c.text).length, 0);
}
