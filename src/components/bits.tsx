import type { EpisodeStatus } from '../lib/types.ts';
import { POST_STATUSES } from '../lib/types.ts';

export function StatusBadge({ status }: { status: EpisodeStatus }) {
  const cls = status === 'Published' ? 'badge success' : POST_STATUSES.includes(status) ? 'badge accent' : 'badge';
  return <span className={cls}>{status}</span>;
}

export function CharCounter({ value, max }: { value: string; max: number }) {
  const n = value.length;
  return (
    <div className={`counter${n > max ? ' over' : ''}`}>
      {n.toLocaleString()} / {max.toLocaleString()} characters
    </div>
  );
}

export function ErrorNote({ error }: { error: string }) {
  return error ? <p className="notice error">{error}</p> : null;
}

export function formatDate(value: string): string {
  if (!value) return '';
  const d = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
