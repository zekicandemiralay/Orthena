// Display names, resolved on the server when a notification is created so the
// recipient's device can show it without needing any other row.

function providerName(db, id) {
  const p = db.prepare('SELECT title, first_name, last_name FROM provider_profiles WHERE id = ?').get(id);
  const name = p ? [p.title, p.first_name, p.last_name].filter(Boolean).join(' ').trim() : '';
  if (name && (p.first_name || p.last_name)) return name;
  const a = db.prepare('SELECT username FROM accounts WHERE id = ?').get(id);
  return a ? a.username : '?';
}

function clientName(db, id) {
  const p = db.prepare('SELECT first_name, last_name FROM client_profiles WHERE id = ?').get(id);
  const name = p ? [p.first_name, p.last_name].filter(Boolean).join(' ').trim() : '';
  if (name) return name;
  const a = db.prepare('SELECT username FROM accounts WHERE id = ?').get(id);
  return a ? a.username : '?';
}

function nameOf(db, id) {
  const a = db.prepare('SELECT kind FROM accounts WHERE id = ?').get(id);
  return a?.kind === 'provider' ? providerName(db, id) : clientName(db, id);
}

module.exports = { providerName, clientName, nameOf };
