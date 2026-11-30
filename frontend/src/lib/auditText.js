// One audit-log entry as text: what happened, and (for record changes) which
// part of the record and which fields — never the values.

/** { what, extra } in the app's language. */
export function auditLine(t, e) {
  const what = t(`audit.action.${e.action}`, { defaultValue: e.action });
  const d = e.details || {};
  let extra = '';
  if (e.action === 'record_change' && d.table) {
    extra = `${t(`audit.table.${d.table}`, { defaultValue: d.table })}${d.op && d.op !== 'update' ? ` (${t(`audit.op.${d.op}`)})` : ''}`;
    if (d.fields?.length && d.op === 'update') extra += ` · ${d.fields.map((f) => t(`audit.field.${f}`, { defaultValue: f })).join(', ')}`;
  } else if (e.action === 'record_view') {
    extra = t(`audit.section.${e.target || 'client'}`, { defaultValue: e.target || '' });
  }
  return { what, extra };
}
