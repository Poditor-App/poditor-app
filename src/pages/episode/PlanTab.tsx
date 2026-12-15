import type { Episode } from '../../lib/types.ts';
import { updateEpisode, useData } from '../../lib/store.ts';
import { roleFor, useRole } from '../../lib/team.ts';

export default function PlanTab({ episode }: { episode: Episode }) {
  const data = useData();
  const set = (patch: Partial<Episode>) => updateEpisode(episode.id, patch);
  // Moving an episode to another show takes Producer on both shows.
  const canMove = useRole(episode.showId) === 'producer';
  const shows = data.shows.filter((s) => s.id === episode.showId || (canMove && roleFor(s.id) === 'producer'));
  return (
    <div className="grid grid-2">
      <div className="card stack">
        <h2>Episode plan</h2>
        <label className="field">
          Working title
          <input type="text" value={episode.workingTitle} onChange={(e) => set({ workingTitle: e.target.value })} />
        </label>
        <label className="field">
          Topic
          <textarea rows={3} value={episode.topic} onChange={(e) => set({ topic: e.target.value })} />
        </label>
        <div className="grid grid-2">
          <label className="field">
            Air date
            <input type="date" value={episode.airDate} onChange={(e) => set({ airDate: e.target.value })} />
          </label>
          <label className="field">
            Show
            <select value={episode.showId} disabled={!canMove} onChange={(e) => set({ showId: e.target.value })}>
              {shows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          Guests
          <input type="text" placeholder="Names, comma separated" value={episode.guests} onChange={(e) => set({ guests: e.target.value })} />
          <span className="hint">Spelled the way you want them written. Digital Producer uses these spellings.</span>
        </label>
      </div>
      <div className="card stack">
        <h2>Notes</h2>
        <label className="field">
          <span className="hint">Anything Digital Producer should know when it writes titles and descriptions later: running jokes, segment names, links to mention.</span>
          <textarea rows={14} value={episode.notes} onChange={(e) => set({ notes: e.target.value })} />
        </label>
      </div>
    </div>
  );
}
