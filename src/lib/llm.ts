/**
 * Bring-your-own LLM. Calls go straight from the browser to the provider
 * with the user's own key. Poditor has no server that sees the key.
 */
import type { LlmProvider, LlmSettings } from './types.ts';
import { getSetting, setSetting } from './store.ts';

export const PROVIDERS: Record<LlmProvider, { label: string; models: string[]; keyHelp: string; keyUrl: string }> = {
  anthropic: {
    label: 'Claude (Anthropic)',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    keyHelp: 'Create a key in the Claude Console.',
    keyUrl: 'https://platform.claude.com/settings/keys',
  },
  openai: {
    label: 'OpenAI',
    models: ['gpt-6-luna', 'gpt-6.3-astra'],
    keyHelp: 'Create a key in the OpenAI dashboard.',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  gemini: {
    label: 'Google Gemini',
    models: ['gemini-3.8-flash', 'gemini-4-argon'],
    keyHelp: 'Create a key in Google AI Studio.',
    keyUrl: 'https://aistudio.google.com/apikey',
  },
};

const KEY_STORAGE = 'poditor.llmKey';

/** Whether Digital Producer writes with the user's AI provider. Off by default: it writes from context. */
export function getUseAi(): boolean {
  return getSetting<boolean>('producerUseAi', false);
}

export function setUseAi(on: boolean) {
  setSetting('producerUseAi', on);
}

export function getLlmSettings(): LlmSettings {
  return getSetting<LlmSettings>('llm', { provider: 'anthropic', model: PROVIDERS.anthropic.models[0] });
}

export function setLlmSettings(s: LlmSettings) {
  setSetting('llm', s);
}

/**
 * The key is kept for this browser tab only (sessionStorage) unless the user
 * ticks "Remember on this device", which uses localStorage.
 */
export function getLlmKey(): string {
  return sessionStorage.getItem(KEY_STORAGE) ?? localStorage.getItem(KEY_STORAGE) ?? '';
}

export function isKeyRemembered(): boolean {
  return localStorage.getItem(KEY_STORAGE) !== null;
}

export function setLlmKey(key: string, remember: boolean) {
  sessionStorage.removeItem(KEY_STORAGE);
  localStorage.removeItem(KEY_STORAGE);
  if (!key) return;
  (remember ? localStorage : sessionStorage).setItem(KEY_STORAGE, key);
}

export class LlmError extends Error {}

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body?.error?.message ?? body?.message ?? `${res.status} ${res.statusText}`;
  } catch {
    return `${res.status} ${res.statusText}`;
  }
}

/** Sends one prompt and returns the text reply. */
export async function complete(system: string, user: string, maxTokens = 4000): Promise<string> {
  const { provider, model } = getLlmSettings();
  const key = getLlmKey();
  if (!key) throw new LlmError('Connect an AI provider in Settings to write with AI, or turn off Use AI.');

  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new LlmError(`Claude: ${await readError(res)}`);
    const data = await res.json();
    if (data.stop_reason === 'refusal') throw new LlmError('Claude declined this request.');
    return (data.content as { type: string; text?: string }[])
      .filter((b) => b.type === 'text')
      .map((b) => b.text ?? '')
      .join('');
  }

  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, instructions: system, input: user, max_output_tokens: maxTokens }),
    });
    if (!res.ok) throw new LlmError(`OpenAI: ${await readError(res)}`);
    const data = await res.json();
    if (typeof data.output_text === 'string') return data.output_text;
    return (data.output ?? [])
      .flatMap((o: { content?: { type: string; text?: string }[] }) => o.content ?? [])
      .filter((c: { type: string }) => c.type === 'output_text')
      .map((c: { text?: string }) => c.text ?? '')
      .join('');
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
      }),
    },
  );
  if (!res.ok) throw new LlmError(`Gemini: ${await readError(res)}`);
  const data = await res.json();
  return (data.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
}

/** Pulls the first JSON object out of a model reply. */
export function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) throw new LlmError('Digital Producer\'s reply was not in the expected format. Try again.');
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    throw new LlmError('Digital Producer\'s reply was not in the expected format. Try again.');
  }
}
