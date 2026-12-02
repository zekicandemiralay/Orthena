// Appointment helpers shared by the views.

export const STATUS_TONE = { scheduled: 'accent', cancelled: 'danger', completed: 'ok', no_show: 'warn' };

export const DURATIONS = [15, 20, 30, 45, 60, 90, 120];

/** A client may cancel a scheduled appointment until it starts. */
export const canClientCancel = (a, now = Date.now()) => a?.status === 'scheduled' && Date.parse(a.start) > now;

export const isUpcoming = (a, now = Date.now()) => a.status === 'scheduled' && Date.parse(a.end || a.start) > now;

/** Other non-cancelled appointments of the same provider overlapping [start, end). */
export function conflicts(list, { id, start, end }) {
  const s = Date.parse(start);
  const e = Date.parse(end);
  return list.filter((a) => a.id !== id && !a.is_deleted && a.status !== 'cancelled' && Date.parse(a.start) < e && Date.parse(a.end) > s);
}

/** Minutes between two ISO times. */
export const minutesBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 60000);

/** The colour an appointment is drawn in: its own, else its venue's, else the accent. */
export const apptColor = (a, venues) => a.color || venues?.get?.(a.venue_id)?.color || '#7e22ce';
