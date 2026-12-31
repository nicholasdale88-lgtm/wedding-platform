import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import { hashPasscode } from '../src/lib/auth';
import { weddingBackup } from '../src/lib/backup';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/**
 * Keeper's backup brief (31 Dec), fix 2: a couple's backup holds everything of theirs, the planner's words and the
 * planning files kept in the database included (it had dropped every column named data), and never a credential,
 * a vendor's own notes, the company's notes, or another wedding's rows.
 */
describe('a couple’s backup: all their content, no credentials', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let wid = '';
  const at = '2026-12-31T00:00:00.000Z';
  const FILE = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3, 250, 0]); // "%PDF-" and some bytes

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    wid = (await t.db.prepare(`SELECT id FROM wedding LIMIT 1`).first<{ id: string }>())!.id;
    const person = (await t.db.prepare(`SELECT p.id FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE i.wedding_id = ? LIMIT 1`).bind(wid).first<{ id: string }>())!.id;
    await t.db.batch([
      t.db.prepare(`INSERT INTO planner_doc (wedding_id, kind, scope, data, version, updated_at) VALUES (?, 'budget', '', '{"total":32000,"lines":[{"what":"Florist deposit"}]}', 3, ?)`).bind(wid, at),
      t.db.prepare(`INSERT INTO planner_file (id, wedding_id, name, type, bytes, data, created_at) VALUES ('pf1', ?, 'Venue contract.pdf', 'application/pdf', ?, ?, ?)`).bind(wid, FILE.byteLength, FILE.buffer, at),
      t.db.prepare(`INSERT INTO party_account (id, wedding_id, person_id, email, pass_hash, perms, failed, created_at, updated_at) VALUES ('pa1', ?, ?, 'ella@example.com', 'pbkdf2$600000$secret-hash-value', '{}', 0, ?, ?)`).bind(wid, person, at, at),
      t.db.prepare(`INSERT INTO feedback (id, wedding_id, kind, text, page, status, note, created_at, updated_at) VALUES ('fb1', ?, 'idea', 'Love the seating plan', '/seating', 'new', 'STAFF ONLY: call them back', ?, ?)`).bind(wid, at, at),
      t.db.prepare(`INSERT INTO vendor_couple (listing_id, wedding_id, source, status, created_at) VALUES ('lst1', ?, 'added', 'active', ?)`).bind(wid, at),
    ]);
  });
  afterEach(() => t.dispose());

  it('keeps the planner’s words and the planning files (as base64), and every column of their rows', async () => {
    const b = (await weddingBackup(t.db, wid, ''))!;
    const text = JSON.stringify(b);
    expect(b.version).toBe(3);
    const budget = b.planner.find((d) => d.kind === 'budget') as { data: string } | undefined;
    expect(JSON.parse(budget!.data)).toEqual({ total: 32000, lines: [{ what: 'Florist deposit' }] });
    const files = (b.more.planner_file ?? []) as { id: string; name: string; data: { base64: string } }[];
    expect(files.map((f) => f.name)).toEqual(['Venue contract.pdf']);
    expect(Uint8Array.from(atob(files[0]!.data.base64), (c) => c.charCodeAt(0))).toEqual(FILE);
    // The rows' own columns, user ids included (a restore needs them).
    expect((b.more.membership as { user_id?: string }[])[0]!.user_id).toBeTruthy();
    expect(text).toContain('Love the seating plan');
  });

  it('never a credential, a vendor’s own list or notes, or the company’s notes', async () => {
    const text = JSON.stringify(await weddingBackup(t.db, wid, ''));
    expect(text).not.toContain('secret-hash-value');
    expect(text).not.toMatch(/"(pass_hash|invite_hash|reset_hash|token_hash|refresh_enc)"/);
    expect(text).not.toContain('STAFF ONLY');
    expect(text).not.toContain('lst1');
    expect(text).toContain('ella@example.com'); // the wedding party's sign-in name is theirs to keep
  });
});
