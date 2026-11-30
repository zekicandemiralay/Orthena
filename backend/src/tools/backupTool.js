// Backup command line, run inside the backend container by backup.sh / restore.sh:
//
//   node src/tools/backupTool.js backup              -> /app/backups/manual-YYYYMMDD-HHMMSS.db.enc
//   node src/tools/backupTool.js restore <file>      -> replaces the database (backend must be stopped)
//   node src/tools/backupTool.js decrypt <in> <out>  -> a plain SQLite copy, e.g. to inspect it
//
// restore also accepts an old plain orthena.db (backups made before v1.0.4).

const fs = require('fs');
const path = require('path');
const { backupKey, decrypt, isEncrypted, makeBackup } = require('../lib/backup');

function readBackup(file) {
  const data = fs.readFileSync(file);
  if (!isEncrypted(data)) return data; // a plain SQLite file from an older backup
  const key = backupKey();
  if (!key) throw new Error('BACKUP_KEY is not set in .env — it is needed to open this backup');
  try {
    return decrypt(data, key);
  } catch {
    throw new Error('Could not decrypt: BACKUP_KEY is not the key this backup was made with');
  }
}

async function main() {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'backup') {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    console.log(await makeBackup(`manual-${stamp}.db.enc`));
  } else if (cmd === 'restore' && a) {
    const db = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'orthena.db');
    const plain = readBackup(a);
    if (plain.subarray(0, 16).toString() !== 'SQLite format 3\u0000') throw new Error('not a SQLite database');
    fs.mkdirSync(path.dirname(db), { recursive: true });
    for (const ext of ['-wal', '-shm']) fs.rmSync(db + ext, { force: true });
    fs.writeFileSync(db, plain);
    console.log(`restored ${path.basename(a)} -> ${db}`);
  } else if (cmd === 'decrypt' && a && b) {
    fs.writeFileSync(b, readBackup(a));
    console.log(`decrypted -> ${b}`);
  } else {
    console.log('usage: backupTool.js backup | restore <file> | decrypt <in> <out>');
    process.exit(2);
  }
}

main().catch((e) => {
  console.error(`error: ${e.message}`);
  process.exit(1);
});
