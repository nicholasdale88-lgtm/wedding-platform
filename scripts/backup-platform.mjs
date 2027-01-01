#!/usr/bin/env node
/* global process, Buffer, console, fetch */
/**
 * The platform's own backup and restore (Keeper's brief, 31 Dec: fixes 1, 4, 6, 7; docs/BACKUPS_AND_SECURITY.md).
 *
 *   node scripts/backup-platform.mjs backup  <out-dir>              the whole database, encrypted (Nightly, every 12 hours)
 *   node scripts/backup-platform.mjs restore <backup-dir> [ledger]   into a scratch database, checked (the restore drill)
 *   node scripts/backup-platform.mjs selftest                        both, on a made-up database (the gate's check job)
 *
 * backup: `wrangler d1 export wedding-db --remote` (every table, every column, BLOBs included), then the snapshot
 * itself is opened (sqlite3) to list every table (from sqlite_master; only sqlite_* and _cf_* left out, no list kept
 * here) with its row count and a SHA-256 of its rows. Fails if the tables can't be listed. Everything leaves this
 * machine encrypted (AES-256-GCM, a key from BACKUP_PASSPHRASE by scrypt; tampering is caught on decrypt):
 * wedding-db-<stamp>.sql.gz.enc, its manifest-<stamp>.json.enc, and deletion-ledger-<stamp>.json.enc (the weddings
 * deleted so far: opaque ids and dates only). Any secret missing: it stops before exporting, writes nothing and exits 2.
 * Plaintext is removed on every exit.
 *
 * restore: never a live database: only a new scratch file in a temporary folder (a production name or --remote is
 * refused). Decrypts (this format, or the older OpenSSL one), loads, compares every table's rows and checksum with
 * the manifest (the planner's words checked on their own too), takes out again every wedding in the deletion ledger
 * (so restoring an old backup never brings deleted data back), checks they've gone, and deletes the scratch copy.
 * Photos (R2) aren't copied off Cloudflare yet (the brief's fix 3 waits for Nick): it says so.
 *
 * It never prints a secret or anyone's data: table names, counts and checksums only.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync, writeFileSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const API = join(ROOT, 'apps', 'api');
const DB_NAME = 'wedding-db';
const MAGIC = Buffer.from('YLB1');
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// ---- plaintext clean-up, whatever happens --------------------------------------------------------------------
const scratch = new Set();
const cleanUp = () => {
  for (const p of scratch) rmSync(p, { recursive: true, force: true });
  scratch.clear();
};
process.on('exit', cleanUp);
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(130));
/** One working folder removed (the others, a caller's included, stay). */
const drop = (d) => {
  if (!d) return;
  rmSync(d, { recursive: true, force: true });
  scratch.delete(d);
};
const tempDir = (tag) => {
  const d = mkdtempSync(join(tmpdir(), `yl-${tag}-`));
  scratch.add(d);
  return d;
};
const fail = (code, msg) => {
  console.error(`::error::${msg}`);
  process.exit(code);
};

// ---- encryption: YLB1 | salt 16 | iv 12 | ciphertext | tag 16 ------------------------------------------------
const keyOf = (pass, salt) => scryptSync(pass, salt, 32, SCRYPT);
export async function encryptFile(src, dest, pass) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(pass, salt), iv);
  const out = createWriteStream(dest);
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(src), c, out, { end: false }).catch(async (e) => {
    out.destroy();
    throw e;
  });
  await new Promise((ok, no) => out.end(c.getAuthTag(), (e) => (e ? no(e) : ok())));
}
export async function decryptFile(src, dest, pass) {
  const fd = openSync(src, 'r');
  const head = Buffer.alloc(32);
  readSync(fd, head, 0, 32, 0);
  const size = statSync(src).size;
  if (head.subarray(0, 8).toString('latin1') === 'Salted__') {
    closeSync(fd);
    // The older nightly copies (OpenSSL, AES-256-CBC, PBKDF2 200,000): readable until they expire.
    const r = spawnSync('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-pass', 'env:YL_PASS', '-in', src, '-out', dest], { env: { ...process.env, YL_PASS: pass }, stdio: ['ignore', 'ignore', 'pipe'] });
    if (r.status !== 0) throw new Error('could not decrypt the older backup (wrong passphrase?)');
    return;
  }
  if (!head.subarray(0, 4).equals(MAGIC)) {
    closeSync(fd);
    throw new Error('not a backup file');
  }
  const tag = Buffer.alloc(16);
  readSync(fd, tag, 0, 16, size - 16);
  closeSync(fd);
  const d = createDecipheriv('aes-256-gcm', keyOf(pass, head.subarray(4, 20)), head.subarray(20, 32));
  d.setAuthTag(tag);
  await pipeline(createReadStream(src, { start: 32, end: size - 17 }), d, createWriteStream(dest));
}
const gzip = (src, dest) => pipeline(createReadStream(src), createGzip({ level: 9 }), createWriteStream(dest));
const gunzip = (src, dest) => pipeline(createReadStream(src), createGunzip(), createWriteStream(dest));

// ---- the snapshot, opened ---------------------------------------------------------------------------------
const sqlite = (db, ...args) => {
  const r = spawnSync('sqlite3', ['-bail', db, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`sqlite3: ${(r.stderr || '').split('\n')[0]}`);
  return r.stdout;
};
const loadSql = (sqlFile, db) => {
  const r = spawnSync('sh', ['-c', 'sqlite3 -bail "$1" < "$2"', 'load', db, sqlFile], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  if (r.status !== 0) throw new Error(`loading the snapshot failed: ${(r.stderr || '').split('\n')[0]}`);
};
const q = (name) => `"${name.replace(/"/g, '""')}"`;
/** Every table (only sqlite_* and _cf_* left out), from the snapshot itself. */
function tablesOf(db) {
  const names = sqlite(db, `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name`)
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!names.length) throw new Error('the snapshot has no tables');
  return names;
}
/** A table's rows, in a fixed order (every column), as SQL literals (BLOBs as X'..'), hashed. */
async function checksumOf(db, table) {
  const cols = sqlite(db, `SELECT name FROM pragma_table_info('${table.replace(/'/g, "''")}')`).split('\n').map((s) => s.trim()).filter(Boolean);
  const h = createHash('sha256');
  const p = spawn('sqlite3', ['-bail', '-quote', db, `SELECT * FROM ${q(table)} ORDER BY ${cols.map((_, i) => i + 1).join(', ')}`]);
  p.stdout.on('data', (d) => h.update(d));
  const code = await new Promise((ok) => p.on('close', ok));
  if (code !== 0) throw new Error(`could not read ${table}`);
  return h.digest('hex');
}
export async function manifestOf(db, at) {
  const tables = [];
  for (const name of tablesOf(db)) tables.push({ name, rows: Number(sqlite(db, `SELECT COUNT(*) FROM ${q(name)}`).trim()), sha256: await checksumOf(db, name) });
  return { format: 'yes-list-platform-backup', version: 1, at, tables };
}
/** The weddings or vendors deleted so far (lib/retention.ts notes each as audit 'wedding.erased' / 'vendor.erased'): ids and dates only. */
function ledgerOf(db, action = 'wedding.erased') {
  if (!tablesOf(db).includes('audit')) return [];
  const out = sqlite(db, '-json', `SELECT target AS id, at FROM audit WHERE action = '${action}' ORDER BY at`).trim();
  return out ? JSON.parse(out) : [];
}

// ---- backup ---------------------------------------------------------------------------------------------
const stampOf = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
function needEnv(names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) fail(2, `Backup stopped before exporting: add the ${missing.join(', ')} secret${missing.length > 1 ? 's' : ''} (docs/BACKUPS_AND_SECURITY.md). Nothing was uploaded.`);
}
async function cloudflare(path) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}${path}`, { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(`Cloudflare ${path.split('?')[0]}: ${r.status}`);
  return j.result;
}
/** The account, read from the token when there's no CLOUDFLARE_ACCOUNT_ID secret, as the deploy does (scripts/deploy.sh). */
async function findTheAccount() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return;
  const r = await fetch('https://api.cloudflare.com/client/v4/accounts', { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } });
  const id = (await r.json().catch(() => ({})))?.result?.[0]?.id;
  if (!id) throw new Error('could not read the account from the token: add a CLOUDFLARE_ACCOUNT_ID secret');
  process.env.CLOUDFLARE_ACCOUNT_ID = id; // wrangler reads it too
}
/** wrangler.toml carries a placeholder id (the deploy fills it in): the backup finds the real one the same way. */
async function pointAtTheDatabase() {
  const found = (await cloudflare(`/d1/database?name=${DB_NAME}`)).find((d) => d.name === DB_NAME);
  if (!found?.uuid) throw new Error(`no database called ${DB_NAME}`);
  const toml = join(API, 'wrangler.toml');
  writeFileSync(toml, readFileSync(toml, 'utf8').replace(/database_id = "[^"]*"/, `database_id = "${found.uuid}"`));
}
const wrangler = (...args) => {
  const r = spawnSync('pnpm', ['exec', 'wrangler', ...args], { cwd: API, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr || '').split('\n').filter(Boolean).slice(-1)[0] || '' };
};

export async function backup(outDir, opts = {}) {
  needEnv(opts.sqlFile ? ['BACKUP_PASSPHRASE'] : ['BACKUP_PASSPHRASE', 'CLOUDFLARE_API_TOKEN']);
  const pass = process.env.BACKUP_PASSPHRASE;
  const at = new Date();
  const stamp = stampOf(at);
  const work = tempDir('backup');
  let sqlFile = opts.sqlFile;
  let restorePoint = null;
  if (!sqlFile) {
    await findTheAccount();
    await pointAtTheDatabase();
    const tt = wrangler('d1', 'time-travel', 'info', DB_NAME, '--json');
    if (tt.ok) restorePoint = JSON.parse(tt.out).bookmark ?? null;
    else console.log(`::warning::Couldn't read the restore point (${tt.err}).`);
    sqlFile = join(work, 'db.sql');
    const ex = wrangler('d1', 'export', DB_NAME, '--remote', '--output', sqlFile);
    if (!ex.ok || !existsSync(sqlFile) || !statSync(sqlFile).size) throw new Error(`the export failed (${ex.err})`);
  }
  const db = join(work, 'snapshot.db');
  loadSql(sqlFile, db);
  const manifest = { ...(await manifestOf(db, at.toISOString())), restorePoint, sqlSha256: createHash('sha256').update(readFileSync(sqlFile)).digest('hex'), sqlBytes: statSync(sqlFile).size };
  const ledger = { format: 'yes-list-deletion-ledger', at: at.toISOString(), weddings: ledgerOf(db), vendors: ledgerOf(db, 'vendor.erased') };
  mkdirSync(outDir, { recursive: true });
  const gz = join(work, 'db.sql.gz');
  await gzip(sqlFile, gz);
  await encryptFile(gz, join(outDir, `wedding-db-${stamp}.sql.gz.enc`), pass);
  for (const [name, body] of [[`manifest-${stamp}.json`, manifest], [`deletion-ledger-${stamp}.json`, ledger]]) {
    const plain = join(work, name);
    writeFileSync(plain, JSON.stringify(body, null, 1));
    await encryptFile(plain, join(outDir, `${name}.enc`), pass);
  }
  drop(work);
  const rows = manifest.tables.reduce((n, t) => n + t.rows, 0);
  console.log(`Backed up ${manifest.tables.length} tables, ${rows} rows, encrypted (${stamp}). Weddings deleted so far: ${ledger.weddings.length}.`);
  return { stamp, manifest };
}

// ---- restore --------------------------------------------------------------------------------------------
/** What a deletion starts from, as in lib/retention.ts: a wedding (wedding_id) or a vendor's listing (listing_id). */
const ROOTS = {
  wedding: { col: 'wedding_id', skip: ['wedding', 'audit', 'user'] },
  vendor: { col: 'listing_id', skip: ['vendor_listing', 'audit', 'user', 'venues', 'wedding'] },
};
/** Rows joined through another table with no foreign key declared (lib/retention.ts CHILDREN). */
const CHILDREN = [
  ['person', 'invitation_id', 'invitation', 'id'],
  ['invite_event', 'invitation_id', 'invitation', 'id'],
  ['rsvp', 'invitation_id', 'invitation', 'id'],
  ['campaign_slot', 'campaign_id', 'campaign', 'id'],
  ['seat', 'event_id', 'event', 'id'],
  ['seat_plan', 'event_id', 'event', 'id'],
  ['seat_publish', 'event_id', 'event', 'id'],
  ['meal_choice', 'person_id', 'person', 'id'],
  ['vendor_enquiry_messages', 'enquiry_id', 'vendor_enquiry', 'id'],
  ['tender_reply_token', 'enquiry_id', 'vendor_enquiry', 'id'],
  ['vendor_special_audit', 'special_id', 'vendor_specials', 'id'],
  ['vendor_suggestion_sightings', 'suggestion_id', 'vendor_suggestions', 'id'],
  ['board_like', 'post_id', 'board_post', 'id'],
  ['board_like', 'invitation_id', 'invitation', 'id'],
  ['photo_copy', 'media_id', 'media', 'id'],
  ['photo_copy', 'link_id', 'photo_link', 'id'],
  ['weather_cache', 'event_id', 'event', 'id'],
];
/** Every row of one wedding (or vendor), in a scratch database: the same walk as lib/retention.ts. */
function eraseIn(db, wid, kind = 'wedding') {
  const root = ROOTS[kind];
  const lit = `'${wid.replace(/'/g, "''")}'`;
  const tables = tablesOf(db);
  const cols = Object.fromEntries(tables.map((t) => [t, sqlite(db, `SELECT name FROM pragma_table_info('${t}')`).split('\n').map((s) => s.trim()).filter(Boolean)]));
  const fks = Object.fromEntries(tables.map((t) => [t, JSON.parse(sqlite(db, '-json', `SELECT "table" AS parent, "from" AS col, "to" AS ref FROM pragma_foreign_key_list('${t}')`).trim() || '[]')]));
  for (const [t, col, parent, ref] of CHILDREN) if (cols[t]?.includes(col) && cols[parent]?.includes(ref) && !fks[t].some((f) => f.col === col)) fks[t].push({ parent, col, ref });
  const owned = new Map();
  for (const t of tables) if (!root.skip.includes(t) && cols[t].includes(root.col)) owned.set(t, { where: `${root.col} = ${lit}`, depth: 1 });
  // A table under more than one of them (a guest: an invitation and, once seated, a table): rows under any go.
  const under = new Map();
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of tables) {
      if (owned.has(t) || root.skip.includes(t)) continue;
      const via = fks[t].filter((k) => owned.has(k.parent) || under.has(k.parent));
      if (via.length > (under.get(t)?.length ?? 0)) {
        under.set(t, via);
        grew = true;
      }
    }
  }
  const build = (t, seen) => {
    if (owned.has(t)) return owned.get(t);
    if (seen.has(t)) return null;
    const parts = under.get(t).map((f) => ({ f, p: build(f.parent, new Set([...seen, t])) })).filter((x) => x.p);
    if (!parts.length) return null;
    const where = parts.map(({ f, p }) => `${q(f.col)} IN (SELECT ${q(f.ref ?? 'id')} FROM ${q(f.parent)} WHERE ${p.where})`).join(' OR ');
    return { where: parts.length > 1 ? `(${where})` : where, depth: 1 + Math.max(...parts.map((x) => x.p.depth)) };
  };
  const built = [...under.keys()].map((t) => [t, build(t, new Set())]);
  for (const [t, s] of built) if (s) owned.set(t, s);
  const order = [...owned.entries()].sort((a, b) => b[1].depth - a[1].depth);
  const has = (t) => tables.includes(t);
  const extra =
    kind === 'wedding'
      ? [has('audit') ? `DELETE FROM audit WHERE wedding_id = ${lit} AND action NOT IN ('plan.paid','plan.refund','texts.paid','texts.refund','wedding.erased');` : '']
      : [
          has('vendor_use') ? `DELETE FROM vendor_use WHERE dir_id = 'v:' || ${lit};` : '',
          has('vendor_directory') ? `DELETE FROM vendor_directory WHERE id = 'v:' || ${lit};` : '',
          has('venues') ? `UPDATE venues SET listing_id = NULL, claimed_at = NULL, claimed_by = '' WHERE listing_id = ${lit};` : '',
          has('vendor_listing') ? `DELETE FROM vendor_listing WHERE id = ${lit};` : '',
        ];
  sqlite(db, ['PRAGMA defer_foreign_keys = ON;', 'BEGIN;', ...order.map(([t, s]) => `DELETE FROM ${q(t)} WHERE ${s.where};`), ...extra.filter(Boolean), 'COMMIT;'].join('\n'));
  const left = order.map(([t, s]) => Number(sqlite(db, `SELECT COUNT(*) FROM ${q(t)} WHERE ${s.where}`).trim())).reduce((a, b) => a + b, 0);
  return left + (kind === 'vendor' && has('vendor_listing') ? Number(sqlite(db, `SELECT COUNT(*) FROM vendor_listing WHERE id = ${lit}`).trim()) : 0);
}
const newest = (dir, re) =>
  readdirSync(dir)
    .filter((f) => re.test(f))
    .sort()
    .pop();

export async function restore(dir, ledgerFile, opts = {}) {
  if (process.argv.includes('--remote') || /wedding-db|production/i.test(opts.target ?? '')) fail(3, 'A restore only ever goes into a new scratch database, never the live one.');
  needEnv(['BACKUP_PASSPHRASE']);
  const pass = process.env.BACKUP_PASSPHRASE;
  const work = tempDir('restore');
  const sqlEnc = newest(dir, /^wedding-db-.*\.sql\.gz\.enc$/);
  if (!sqlEnc) throw new Error('no backup file there');
  const stamp = sqlEnc.replace(/^wedding-db-|\.sql\.gz\.enc$/g, '');
  const manEnc = existsSync(join(dir, `manifest-${stamp}.json.enc`)) ? `manifest-${stamp}.json.enc` : null;
  const gz = join(work, 'db.sql.gz');
  const sql = join(work, 'db.sql');
  await decryptFile(join(dir, sqlEnc), gz, pass);
  await gunzip(gz, sql);
  const db = join(work, `scratch-${stamp}.db`);
  loadSql(sql, db);
  const problems = [];
  const have = await manifestOf(db, '');
  if (manEnc) {
    const m = join(work, 'manifest.json');
    await decryptFile(join(dir, manEnc), m, pass);
    const want = JSON.parse(readFileSync(m, 'utf8'));
    const got = new Map(have.tables.map((t) => [t.name, t]));
    for (const t of want.tables) {
      const g = got.get(t.name);
      if (!g) problems.push(`${t.name}: missing`);
      else if (g.rows !== t.rows) problems.push(`${t.name}: ${g.rows} rows, the backup had ${t.rows}`);
      else if (g.sha256 !== t.sha256) problems.push(`${t.name}: its rows differ from the backup`);
    }
    for (const t of have.tables) if (!want.tables.some((w) => w.name === t.name)) problems.push(`${t.name}: not in the manifest`);
    const pd = want.tables.find((t) => t.name === 'planner_doc');
    if (pd && got.get('planner_doc')?.sha256 !== pd.sha256) problems.push('planner_doc: the planner’s words differ');
  } else problems.push('no manifest for this backup (an older one): row counts not compared');
  // Deletions since: taken out again before anything is used.
  let erased = 0;
  if (ledgerFile) {
    const l = join(work, 'ledger.json');
    await decryptFile(ledgerFile, l, pass);
    const led = JSON.parse(readFileSync(l, 'utf8'));
    for (const [kind, list] of [['wedding', led.weddings ?? []], ['vendor', led.vendors ?? []]]) {
      for (const w of list) {
        const left = eraseIn(db, w.id, kind);
        if (left) problems.push(`a deleted ${kind} still has ${left} rows after the restore`);
        erased++;
      }
    }
  }
  const rows = have.tables.reduce((n, t) => n + t.rows, 0);
  console.log(`Restored ${have.tables.length} tables, ${rows} rows into a scratch database; ${erased} deleted wedding(s) and vendor(s) taken out again.`);
  console.log('Photos (R2): not copied off Cloudflare yet (Keeper’s fix 3 waits for Nick), so not checked here.');
  if (!opts.keep) drop(work);
  if (problems.length) {
    for (const p of problems) console.error(`::error::${p}`);
    if (!opts.soft) process.exit(1);
  }
  return { problems, tables: have.tables, db: opts.keep ? db : null, work };
}

// ---- self-test (the gate) ---------------------------------------------------------------------------------
async function selftest() {
  const assert = (ok, what) => {
    if (!ok) fail(1, `self-test: ${what}`);
    console.log(`ok - ${what}`);
  };
  const home = tempDir('selftest');
  const sql = join(home, 'export.sql');
  // A small database shaped like ours: a wedding, invitations, people under them, the planner's words, a planning
  // file (a BLOB), payments and a deleted wedding's note; and a second wedding that's later deleted.
  writeFileSync(
    sql,
    `PRAGMA foreign_keys = ON;
CREATE TABLE wedding (id TEXT PRIMARY KEY, slug TEXT, name1 TEXT);
CREATE TABLE invitation (id TEXT PRIMARY KEY, wedding_id TEXT NOT NULL REFERENCES wedding(id), token TEXT);
CREATE TABLE person (id TEXT PRIMARY KEY, invitation_id TEXT NOT NULL REFERENCES invitation(id), name TEXT);
CREATE TABLE planner_doc (wedding_id TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL DEFAULT '', data TEXT NOT NULL, PRIMARY KEY (wedding_id, kind, scope)) WITHOUT ROWID;
CREATE TABLE planner_file (id TEXT PRIMARY KEY, wedding_id TEXT NOT NULL, data BLOB NOT NULL);
CREATE TABLE audit (id TEXT PRIMARY KEY, wedding_id TEXT, action TEXT, target TEXT, at TEXT);
CREATE TABLE newly_added_table (id INTEGER PRIMARY KEY, note TEXT);
CREATE TABLE vendor_listing (id TEXT PRIMARY KEY, name TEXT);
CREATE TABLE vendor_enquiry (id TEXT PRIMARY KEY, listing_id TEXT, wedding_id TEXT);
CREATE TABLE vendor_enquiry_messages (id TEXT PRIMARY KEY, enquiry_id TEXT, body TEXT);
CREATE TABLE venues (id TEXT PRIMARY KEY, name TEXT, listing_id TEXT, claimed_at TEXT, claimed_by TEXT);
INSERT INTO vendor_listing VALUES ('l1', 'Gone Florals'), ('l2', 'Staying Florals');
INSERT INTO vendor_enquiry VALUES ('e1', 'l1', 'w1'), ('e2', 'l2', 'w1');
INSERT INTO vendor_enquiry_messages VALUES ('m1', 'e1', 'hello'), ('m2', 'e2', 'hi');
INSERT INTO venues VALUES ('v1', 'Larkwood', 'l1', '2026-01-01', 'x');
INSERT INTO wedding VALUES ('w1', 'a-and-b', 'A'), ('w2', 'c-and-d', 'C');
INSERT INTO invitation VALUES ('i1', 'w1', 't1'), ('i2', 'w2', 't2');
INSERT INTO person VALUES ('p1', 'i1', 'Robin'), ('p2', 'i2', 'Sam');
INSERT INTO planner_doc VALUES ('w1', 'budget', '', '{"total":32000}'), ('w2', 'ceremony', '', '{"vows":"words"}');
INSERT INTO planner_file VALUES ('f1', 'w1', X'255044462D0102FA00');
INSERT INTO audit VALUES ('a1', 'w1', 'plan.paid', 'cs_1', '2026-01-01'), ('a2', 'w2', 'guest.edit', 'x', '2026-01-02');
INSERT INTO newly_added_table VALUES (1, 'a table no list knows');
`,
  );
  const out = join(home, 'out');
  process.env.BACKUP_PASSPHRASE = 'self-test passphrase, not a real one';
  const first = await backup(out, { sqlFile: sql });
  assert(first.manifest.tables.length === 11, 'every table found from sqlite_master, a new one included');
  assert(first.manifest.tables.find((t) => t.name === 'planner_file')?.rows === 1, 'the BLOB table is counted');
  const files = readdirSync(out);
  assert(files.length === 3 && files.every((f) => f.endsWith('.enc')), 'only encrypted files are written');
  const raw = readFileSync(join(out, files.find((f) => f.startsWith('wedding-db-'))));
  assert(!raw.includes(Buffer.from('Robin')) && raw.subarray(0, 4).equals(MAGIC), 'the backup is encrypted (no plaintext in it)');
  // A restore matches every table, planner words and BLOB included.
  const r = await restore(out, null, { keep: true, soft: true });
  assert(r.problems.length === 0, 'a restore matches every table’s rows and checksum');
  assert(sqlite(r.db, `SELECT hex(data) FROM planner_file`).trim() === '255044462D0102FA00', 'the planning file’s bytes come back exactly');
  assert(sqlite(r.db, `SELECT data FROM planner_doc WHERE kind = 'budget'`).trim() === '{"total":32000}', 'the planner’s words come back exactly');
  drop(r.work);
  // w2 deleted after the backup: a restore with the newer ledger leaves nothing of it.
  const later = join(home, 'later');
  mkdirSync(later);
  const ledgerPlain = join(later, 'ledger.json');
  writeFileSync(ledgerPlain, JSON.stringify({ format: 'yes-list-deletion-ledger', weddings: [{ id: 'w2', at: '2026-12-31' }], vendors: [{ id: 'l1', at: '2026-12-31' }] }));
  await encryptFile(ledgerPlain, join(later, 'deletion-ledger.json.enc'), process.env.BACKUP_PASSPHRASE);
  const r2 = await restore(out, join(later, 'deletion-ledger.json.enc'), { keep: true, soft: true });
  assert(r2.problems.length === 0, 'the deletion ledger is applied cleanly');
  assert(sqlite(r2.db, `SELECT (SELECT COUNT(*) FROM invitation WHERE wedding_id = 'w2') + (SELECT COUNT(*) FROM person WHERE id = 'p2') + (SELECT COUNT(*) FROM planner_doc WHERE wedding_id = 'w2') + (SELECT COUNT(*) FROM audit WHERE id = 'a2')`).trim() === '0', 'a restored old backup doesn’t bring a deleted wedding back');
  assert(sqlite(r2.db, `SELECT COUNT(*) FROM person WHERE id = 'p1'`).trim() === '1', 'the other wedding is untouched');
  // A deleted vendor (Keeper's fix 5) stays deleted too: its listing, threads and messages; its venue stays, unclaimed.
  assert(sqlite(r2.db, `SELECT (SELECT COUNT(*) FROM vendor_listing WHERE id = 'l1') + (SELECT COUNT(*) FROM vendor_enquiry WHERE listing_id = 'l1') + (SELECT COUNT(*) FROM vendor_enquiry_messages WHERE id = 'm1')`).trim() === '0', 'a restored old backup doesn’t bring a deleted vendor back');
  assert(sqlite(r2.db, `SELECT COUNT(*) FROM venues WHERE id = 'v1' AND listing_id IS NULL`).trim() === '1', 'a venue the vendor claimed stays on the list, unclaimed');
  assert(sqlite(r2.db, `SELECT COUNT(*) FROM vendor_enquiry_messages WHERE id = 'm2'`).trim() === '1', 'the other vendor is untouched');
  drop(r2.work);
  // Tampering is caught; a wrong passphrase is caught.
  const tampered = join(home, 'tampered');
  mkdirSync(tampered);
  const bad = Buffer.from(raw);
  bad[bad.length - 40] ^= 1;
  writeFileSync(join(tampered, files.find((f) => f.startsWith('wedding-db-'))), bad);
  let caught = false;
  try {
    await restore(tampered, null, { soft: true });
  } catch {
    caught = true;
  }
  assert(caught, 'a changed backup file is refused');
  // A missing passphrase: stops before anything, writes nothing, exits non-zero.
  const empty = join(home, 'empty');
  const run = spawnSync(process.execPath, [import.meta.filename, 'backup', empty], { env: { ...process.env, BACKUP_PASSPHRASE: '', CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '' }, encoding: 'utf8' });
  assert(run.status === 2 && !existsSync(empty), 'with a secret missing it exits non-zero before exporting and uploads nothing');
  assert(!/self-test passphrase/.test(run.stdout + run.stderr), 'no secret is printed');
  // Never a live database.
  const live = spawnSync(process.execPath, [import.meta.filename, 'restore', out, '--remote'], { env: process.env, encoding: 'utf8' });
  assert(live.status === 3, 'a restore to the live database is refused');
  // The older OpenSSL copies still open.
  const legacyPlain = join(home, 'legacy.txt');
  writeFileSync(legacyPlain, 'older backup');
  const legacy = join(home, 'legacy.enc');
  spawnSync('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-salt', '-pass', 'env:YL_PASS', '-in', legacyPlain, '-out', legacy], { env: { ...process.env, YL_PASS: process.env.BACKUP_PASSPHRASE } });
  await decryptFile(legacy, join(home, 'legacy.out'), process.env.BACKUP_PASSPHRASE);
  assert(readFileSync(join(home, 'legacy.out'), 'utf8') === 'older backup', 'an older OpenSSL backup still decrypts');
  console.log('Backup self-test passed.');
}

const [cmd, a, b] = process.argv.slice(2);
const main = { backup: () => backup(a ?? 'backup-out'), restore: () => restore(a ?? '.', b && b !== '--remote' ? b : null), selftest };
if (!main[cmd]) fail(64, 'Use: backup <out-dir> | restore <backup-dir> [ledger] | selftest');
main[cmd]().catch((e) => fail(1, String(e?.message ?? e)));
