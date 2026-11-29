import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/** Shuttle seats: the couple sets up runs; guests book seats, never more than are left. */
describe('shuttles', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let cookie = '';
  let wid = '';
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const admin = (path: string, init: RequestInit = {}) => app.request(`/api/a/w/${wid}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie, ...init.headers } }, env, ctx);
  const guest = (path: string, init: RequestInit = {}) => app.request(`/api/p/sophie-and-nicholas${path}`, { ...init, headers: { 'content-type': 'application/json', ...init.headers } }, env, ctx);
  const tokenOf = async (name: string) =>
    (await t.db.prepare(`SELECT i.token FROM invitation i JOIN person p ON p.invitation_id = i.id AND p.idx = 0 WHERE p.name = ?`).bind(name).first<{ token: string }>())!.token;

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000' };
    const res = await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) }, env, ctx);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    wid = ((await res.json()) as { weddings: { id: string }[] }).weddings[0]!.id;
  });
  afterEach(() => t.dispose());

  it('guests book seats on a run (never beyond what is left), change and cancel; the couple sees who', async () => {
    const run = { id: 's1', time: '1:00pm', from: 'Gosford station', to: 'The ceremony', seats: 3 };
    expect((await admin('/planner/doc/shuttles/wedding', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ list: [run] }) })).status).toBe(200);
    const a = await tokenOf('Margaret Bloor'); // two people
    const b = await tokenOf('Ella Thompson');
    const inv = (await (await guest(`/invite?g=${b}`)).json()) as { events: { key: string; shuttles: boolean }[] };
    expect(inv.events.find((e) => e.key === 'wedding')!.shuttles).toBe(true);
    const booked = (await (await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: a, shuttleId: 's1', seats: 2 }) })).json()) as { events: { runs: { left: number; mine: number }[] }[] };
    expect(booked.events[0]!.runs[0]).toMatchObject({ left: 1, mine: 2 });
    // Ella asks for 1: fits. Asking again for more than is left: refused.
    expect((await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: b, shuttleId: 's1', seats: 1 }) })).status).toBe(200);
    await t.db.prepare(`UPDATE invitation SET seats_held = 4 WHERE token = ?`).bind(b).run();
    expect((await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: b, shuttleId: 's1', seats: 3 }) })).status).toBe(409);
    // Margaret cancels: seats come back.
    const after = (await (await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: a, shuttleId: 's1', seats: 0 }) })).json()) as { events: { runs: { left: number }[] }[] };
    expect(after.events[0]!.runs[0]!.left).toBe(2);
    const who = (await (await admin('/shuttles')).json()) as { bookings: Record<string, { names: string; seats: number }[]> };
    expect(who.bookings.s1).toEqual([{ names: 'Ella Thompson', seats: 1 }]);
  });

  it('saying no to the event gives the seats back, and a guest who said no cannot book', async () => {
    const run = { id: 's1', time: '1:00pm', from: 'Gosford station', to: 'The ceremony', seats: 3 };
    await admin('/planner/doc/shuttles/wedding', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ list: [run] }) });
    const b = await tokenOf('Ella Thompson');
    expect((await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: b, shuttleId: 's1', seats: 1 }) })).status).toBe(200);
    expect((await guest('/rsvp', { method: 'POST', body: JSON.stringify({ token: b, events: { wedding: { attending: false } } }) })).status).toBe(200);
    const left = await t.db.prepare(`SELECT COUNT(*) AS n FROM shuttle_booking WHERE shuttle_id = 's1'`).first<{ n: number }>();
    expect(left!.n).toBe(0);
    expect((await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: b, shuttleId: 's1', seats: 1 }) })).status).toBe(404); // not their event any more
  });
  it('a removed guest gives their seats back; insights count only the wedding’s own runs and guests still on the list', async () => {
    const run = { id: 's1', time: '1:00pm', from: 'Gosford station', to: 'The ceremony', seats: 3 };
    await admin('/planner/doc/shuttles/wedding', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ list: [run] }) });
    await admin('/planner/doc/shuttles/30th', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ list: [{ ...run, id: 'b1', seats: 10 }] }) });
    const a = await tokenOf('Margaret Bloor');
    const b = await tokenOf('Ella Thompson');
    expect((await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: a, shuttleId: 's1', seats: 2 }) })).status).toBe(200);
    // A booking on the 30th's bus: not the wedding's, so not in the wedding's figures.
    const aId = (await t.db.prepare(`SELECT id, wedding_id FROM invitation WHERE token = ?`).bind(a).first<{ id: string; wedding_id: string }>())!;
    await t.db.prepare(`INSERT INTO shuttle_booking (wedding_id, shuttle_id, invitation_id, seats, created_at) VALUES (?, 'b1', ?, 5, '2026-01-01')`).bind(aId.wedding_id, aId.id).run();
    const ins1 = (await (await admin('/insights')).json()) as { shuttles: { capacity: number; booked: number } };
    expect(ins1.shuttles).toMatchObject({ capacity: 3, booked: 2 });
    // Margaret is removed: her seats are free for Ella, and nobody counts them.
    expect((await admin(`/guests/${aId.id}`, { method: 'DELETE' })).status).toBe(200);
    const view = (await (await guest(`/shuttles?g=${b}`)).json()) as { events: { runs: { left: number }[] }[] };
    expect(view.events[0]!.runs[0]!.left).toBe(3);
    const ins2 = (await (await admin('/insights')).json()) as { shuttles: { booked: number } };
    expect(ins2.shuttles.booked).toBe(0);
    // A removed guest's old booking (from before this fix) never holds seats either.
    await t.db.prepare(`INSERT INTO shuttle_booking (wedding_id, shuttle_id, invitation_id, seats, created_at) VALUES (?, 's1', ?, 2, '2026-01-01')`).bind(aId.wedding_id, aId.id).run();
    await t.db.prepare(`UPDATE invitation SET seats_held = 3 WHERE token = ?`).bind(b).run();
    expect((await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: b, shuttleId: 's1', seats: 3 }) })).status).toBe(200);
  });
  it('the couple sees who is on board by name, never " & Sam" when a first name is blank', async () => {
    const run = { id: 's1', time: '1:00pm', from: 'Gosford station', to: 'The ceremony', seats: 6 };
    await admin('/planner/doc/shuttles/wedding', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ list: [run] }) });
    const a = await tokenOf('Margaret Bloor'); // two people
    const second = (await t.db.prepare(`SELECT p.name FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE i.token = ? AND p.idx = 1`).bind(a).first<{ name: string }>())!.name;
    await t.db.prepare(`UPDATE person SET name = '  ' WHERE idx = 0 AND invitation_id = (SELECT id FROM invitation WHERE token = ?)`).bind(a).run();
    expect((await guest('/shuttles', { method: 'POST', body: JSON.stringify({ token: a, shuttleId: 's1', seats: 2 }) })).status).toBe(200);
    const who = (await (await admin('/shuttles')).json()) as { bookings: Record<string, { names: string }[]> };
    expect(who.bookings.s1).toEqual([{ names: second, seats: 2 }]);
  });
});
