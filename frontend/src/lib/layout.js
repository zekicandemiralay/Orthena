import { addDays, startOfDay } from 'date-fns';

// Pure layout maths for the time grid (same approach as Quarc Calendar).

export const SNAP_MINUTES = 15;
export const MIN_BOX_MINUTES = 20; // so short appointments stay tappable

/**
 * Appointments on ONE day -> positioned boxes. Overlapping ones share the
 * width: clusters of transitively-overlapping items, each item in the first
 * free column of its cluster. Returns [{ a, top, height, col, cols }] (minutes).
 */
export function layoutDay(appts, day) {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const items = appts
    .map((a) => ({ a, s: new Date(a.start), e: new Date(a.end) }))
    .filter(({ s, e }) => s < dayEnd && e > dayStart)
    .map(({ a, s, e }) => {
      const top = Math.max(0, Math.round((s - dayStart) / 60000));
      const end = Math.min(24 * 60, Math.round((e - dayStart) / 60000));
      return { a, top, bottom: Math.max(end, top + MIN_BOX_MINUTES) };
    })
    .sort((x, y) => x.top - y.top || y.bottom - x.bottom);

  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds = [];
    for (const it of cluster) {
      let col = colEnds.findIndex((end) => end <= it.top);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(it.bottom);
      } else colEnds[col] = it.bottom;
      it.col = col;
    }
    for (const it of cluster) out.push({ a: it.a, top: it.top, height: it.bottom - it.top, col: it.col, cols: colEnds.length });
    cluster = [];
    clusterEnd = -1;
  };
  for (const it of items) {
    if (cluster.length && it.top >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.bottom);
  }
  if (cluster.length) flush();
  return out;
}

export const snap = (minutes, step = SNAP_MINUTES) => Math.round(minutes / step) * step;
