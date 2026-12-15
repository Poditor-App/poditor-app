/**
 * The shape every publishing integration follows. Each provider lists only the
 * capabilities it really supports, and the UI checks the list before showing a
 * control. YouTube is the only provider in v0.3.0.
 */
export type Capability =
  | 'connect'
  | 'listShows'
  | 'listEpisodes'
  | 'readTranscript'
  | 'uploadMedia'
  | 'createDraft'
  | 'updateMetadata'
  | 'publish'
  | 'schedule'
  | 'status'
  | 'analytics';

export type ProviderId = 'youtube';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  capabilities: ReadonlySet<Capability>;
  /** What the permission lets Poditor do, in plain words, for the Settings screen. */
  permission: string;
}

export const YOUTUBE: ProviderInfo = {
  id: 'youtube',
  label: 'YouTube',
  capabilities: new Set<Capability>(['connect', 'listEpisodes', 'readTranscript', 'updateMetadata', 'status']),
  permission:
    'List your videos, request caption files for transcripts, and change the title, description and tags of a video only when you approve it on the Publish tab.',
};

export const PROVIDERS: Record<ProviderId, ProviderInfo> = { youtube: YOUTUBE };

export function can(provider: ProviderInfo, capability: Capability): boolean {
  return provider.capabilities.has(capability);
}
