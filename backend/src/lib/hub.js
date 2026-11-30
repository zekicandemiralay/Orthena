// Live updates over Server-Sent Events. Every open app holds one connection;
// when something it can see changes, it gets a "change" event and syncs at
// once — a client's cancellation shows on the provider's screen within a second.
//
// The event carries no data beyond "sync now": the rows themselves always come
// through the normal, permission-checked pull.

const clients = new Map(); // accountId -> Set<res>
const HEARTBEAT_MS = 25000;

function add(accountId, res) {
  if (!clients.has(accountId)) clients.set(accountId, new Set());
  clients.get(accountId).add(res);
  return () => {
    const set = clients.get(accountId);
    if (!set) return;
    set.delete(res);
    if (!set.size) clients.delete(accountId);
  };
}

function send(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    /* connection already gone; its close handler cleans up */
  }
}

function notify(accountIds, data = {}) {
  for (const id of accountIds) {
    const set = clients.get(id);
    if (!set) continue;
    for (const res of set) send(res, 'change', data);
  }
}

/** Sign-out / disabled account: close that account's live connections. */
function disconnect(accountId) {
  const set = clients.get(accountId);
  if (!set) return;
  for (const res of set) {
    send(res, 'signout', {});
    try {
      res.end();
    } catch {
      /* ignore */
    }
  }
  clients.delete(accountId);
}

const heartbeat = setInterval(() => {
  for (const set of clients.values()) for (const res of set) {
    try {
      res.write(': ping\n\n');
    } catch {
      /* ignore */
    }
  }
}, HEARTBEAT_MS);
heartbeat.unref();

const connectionCount = () => [...clients.values()].reduce((n, s) => n + s.size, 0);

module.exports = { add, notify, disconnect, connectionCount };
