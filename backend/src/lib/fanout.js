// After a write commits: tell the affected accounts' open apps to sync, and
// push the new notifications to their other devices.

const hub = require('./hub');
const { sendNotification } = require('./webPush');
const { sendNative } = require('./push');

function fanout(effects) {
  if (!effects) return;
  if (effects.affected.size) hub.notify([...effects.affected]);
  for (const n of effects.notifications) {
    sendNotification(n);
    sendNative(n);
  }
}

module.exports = { fanout };
