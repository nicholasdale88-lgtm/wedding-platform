import { dateIn, dietCategories, InvitationContent, Shuttles, taskTotals } from '@wp/shared';
import { Hono, type Context } from 'hono';
import { servedAt } from '../lib/meals';
import { safeJson } from '../lib/security';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';
import { readDoc } from './planner';
import { loadSeating } from './seating';
import { PLACES, REAL_INVITATION } from '../lib/realGuests';

/**
 * Wedding planner → Insights: the numbers behind the plan. Replies per event (invited, opened, replied,
 * yes, people coming) and how they came in over time; each guest group's replies; what's been sent;
 * what guests are doing (photos, board, songs, emails). The planning documents are read by the page.
 */

type C = Context<AdminEnv>;
const wid = (c: C) => c.req.param('wid')!;

export function insightsRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());

  app.get('/', async (c) => {
    const db = c.env.DB;
    const w = wid(c);
    const [events, perEvent, opened, byDay, groups, sms, photos, board, songs, emails, party, byCampaign] = await db.batch([
      db.prepare(`SELECT id, key, name, starts_at, venue FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort`).bind(w),
      db.prepare(
        `SELECT ie.event_id,
                COUNT(*) AS invited,
                SUM(r.attending = 1) AS yes,
                SUM(r.attending = 0) AS no,
                SUM(CASE WHEN r.attending = 1 THEN MAX(1, COALESCE(r.count, 1)) ELSE 0 END) AS people,
                SUM(${PLACES}) AS seats,
                SUM(CASE WHEN r.attending = 0 THEN ${PLACES} WHEN r.attending = 1 THEN MAX(0, ${PLACES} - MAX(1, COALESCE(r.count, 1))) ELSE 0 END) AS cant,
                SUM(CASE WHEN r.attending IS NULL THEN ${PLACES} ELSE 0 END) AS waiting
           FROM invite_event ie JOIN invitation i ON i.id = ie.invitation_id AND i.deleted_at IS NULL AND ${REAL_INVITATION} AND i.wedding_id = ?
           LEFT JOIN rsvp r ON r.invitation_id = i.id AND r.event_id = ie.event_id
          GROUP BY ie.event_id`,
      ).bind(w),
      db.prepare(`SELECT COUNT(*) AS n, SUM(i.opened_at IS NOT NULL) AS opened FROM invitation i WHERE i.wedding_id = ? AND i.deleted_at IS NULL AND ${REAL_INVITATION}`).bind(w),
      db.prepare(
        `SELECT substr(r.updated_at, 1, 10) AS day, COUNT(*) AS n FROM rsvp r JOIN invitation i ON i.id = r.invitation_id AND i.wedding_id = ?1 AND i.deleted_at IS NULL AND ${REAL_INVITATION}
          WHERE r.attending IS NOT NULL AND r.event_id = (SELECT id FROM event WHERE wedding_id = ?1 AND deleted_at IS NULL ORDER BY sort LIMIT 1) GROUP BY day ORDER BY day`,
      ).bind(w),
      db.prepare(
        // Each group's guests at the wedding (the first event), counted as the overview counts them.
        `SELECT CASE WHEN i.party = '' THEN 'No group' ELSE i.party END AS grp, SUM(${PLACES}) AS invited,
                SUM(CASE WHEN r.attending = 1 THEN MAX(1, COALESCE(r.count, 1)) ELSE 0 END) AS yes,
                SUM(CASE WHEN r.attending = 0 THEN ${PLACES} WHEN r.attending = 1 THEN MAX(0, ${PLACES} - MAX(1, COALESCE(r.count, 1))) ELSE 0 END) AS no
           FROM invitation i JOIN invite_event ie ON ie.invitation_id = i.id AND ie.event_id = (SELECT id FROM event WHERE wedding_id = ?1 AND deleted_at IS NULL ORDER BY sort LIMIT 1)
           LEFT JOIN rsvp r ON r.invitation_id = i.id AND r.event_id = ie.event_id
          WHERE i.wedding_id = ?1 AND i.deleted_at IS NULL AND ${REAL_INVITATION} GROUP BY grp ORDER BY invited DESC LIMIT 30`,
      ).bind(w),
      db.prepare(`SELECT COUNT(*) AS texts, COALESCE(SUM(parts), 0) AS parts, SUM(status = 'failed') AS failed FROM sms_out WHERE wedding_id = ? AND status IN ('sent', 'delivered', 'failed')`).bind(w),
      db.prepare(`SELECT COUNT(*) AS n FROM media WHERE wedding_id = ? AND kind IN ('photo', 'video') AND raw_of IS NULL AND deleted_at IS NULL`).bind(w),
      db.prepare(`SELECT COUNT(*) AS n FROM board_post WHERE wedding_id = ? AND status = 'shown'`).bind(w),
      db.prepare(`SELECT COUNT(*) AS n FROM song_request WHERE wedding_id = ? AND deleted_at IS NULL`).bind(w),
      db.prepare(`SELECT COUNT(*) AS n, SUM(kind = 'vendor') AS vendors, SUM(kind = 'guest') AS guests FROM inbox_email WHERE wedding_id = ? AND direction = 'in'`).bind(w),
      db.prepare(`SELECT COUNT(*) AS n FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE i.wedding_id = ? AND i.deleted_at IS NULL AND p.deleted_at IS NULL AND p.party_role != ''`).bind(w),
      // Each message: how many went, arrived, and how many guests replied within three days of getting it.
      db.prepare(
        `SELECT c.name, COUNT(o.id) AS sent, SUM(o.status = 'delivered') AS delivered, SUM(o.status = 'failed') AS failed,
                SUM(EXISTS (SELECT 1 FROM rsvp r WHERE r.invitation_id = o.invitation_id AND r.attending IS NOT NULL
                              AND r.updated_at >= o.sent_at AND r.updated_at <= strftime('%Y-%m-%dT%H:%M:%fZ', o.sent_at, '+3 days'))) AS replied
           FROM sms_out o JOIN campaign c ON c.id = o.campaign_id
          WHERE o.wedding_id = ? AND o.status IN ('sent', 'delivered', 'failed') GROUP BY c.id ORDER BY MIN(o.sent_at)`,
      ).bind(w),
    ]);
    // The first event (the wedding): catering, seating and shuttles.
    const firstEv = (events!.results as { id: string; key: string }[])[0];
    const extra = firstEv
      ? await db.batch([
          db.prepare(
            // The named people coming: on each yes, the first N named (N = the number it said; shared/counts namedComing).
            `SELECT id, diet FROM (
               SELECT p.id, p.diet, ROW_NUMBER() OVER (PARTITION BY p.invitation_id ORDER BY p.idx) AS rn, MAX(1, COALESCE(r.count, 1)) AS cap
                 FROM person p JOIN invitation i ON i.id = p.invitation_id AND i.wedding_id = ? AND i.deleted_at IS NULL
                 JOIN invite_event ie ON ie.invitation_id = i.id AND ie.event_id = ?2
                 JOIN rsvp r ON r.invitation_id = i.id AND r.event_id = ?2 AND r.attending = 1
                WHERE p.deleted_at IS NULL AND trim(p.name) != '') WHERE rn <= cap`,
          ).bind(w, firstEv.id),
          db.prepare(`SELECT COUNT(*) AS tables, COALESCE(SUM(seats), 0) AS seats FROM seat_table WHERE event_id = ? AND deleted_at IS NULL`).bind(firstEv.id),
          db.prepare(`SELECT COUNT(*) AS n FROM seat WHERE event_id = ?`).bind(firstEv.id),
          db.prepare(`SELECT data FROM planner_doc WHERE wedding_id = ? AND kind = 'shuttles' AND scope = ?`).bind(w, firstEv.key),
          // Booked on the wedding's own runs (the capacity beside it is theirs), by guests still on the list.
          db.prepare(
            `SELECT COALESCE(SUM(b.seats), 0) AS n FROM shuttle_booking b JOIN invitation i ON i.id = b.invitation_id AND i.deleted_at IS NULL
              WHERE b.wedding_id = ?1 AND b.shuttle_id IN (
                SELECT json_extract(j.value, '$.id') FROM planner_doc pd JOIN json_each(pd.data, '$.list') j
                 WHERE pd.wedding_id = ?1 AND pd.kind = 'shuttles' AND pd.scope = ?2)`,
          ).bind(w, firstEv.key),
          db.prepare(`SELECT content FROM wedding WHERE id = ?`).bind(w),
          // Still to reply to the wedding: who's opened their invitation, who hasn't, and whether we can text them.
          db.prepare(
            `SELECT i.id, (SELECT p.name FROM person p WHERE p.invitation_id = i.id AND p.idx = 0 AND p.deleted_at IS NULL) AS name, i.opened_at, i.phone IS NOT NULL AND i.phone != '' AS phone,
                    (SELECT MAX(o.sent_at) FROM sms_out o WHERE o.invitation_id = i.id AND o.status IN ('sent', 'delivered')) AS texted
               FROM invitation i JOIN invite_event ie ON ie.invitation_id = i.id AND ie.event_id = ?
               LEFT JOIN rsvp r ON r.invitation_id = i.id AND r.event_id = ie.event_id
              WHERE i.wedding_id = ? AND i.deleted_at IS NULL AND ${REAL_INVITATION} AND (r.attending IS NULL)
              ORDER BY i.opened_at IS NULL, i.opened_at DESC LIMIT 200`,
          ).bind(firstEv.id, w),
        ])
      : null;
    // Mains by what each person is served at the first event (their menu's main, or one written for them).
    const served = firstEv ? await servedAt(db, w, firstEv) : () => ({ e: '', m: '', d: '', menu: '' });
    // Seated is counted exactly as the Seating page counts it, from the same loader.
    const seatPlan = firstEv ? await loadSeating(db, w, firstEv.key) : null;
    const coming = ((extra?.[0]?.results ?? []) as { id: string; diet: string }[]).map((p) => ({ diet: p.diet, main: served(p.id).m }));
    const dietCounts = new Map<string, number>();
    for (const p of coming) for (const k of dietCategories(p.diet)) dietCounts.set(k, (dietCounts.get(k) ?? 0) + 1);
    const mains = new Map<string, number>();
    for (const p of coming) if (p.diet.trim()) mains.set(p.main.trim() || 'Not set yet', (mains.get(p.main.trim() || 'Not set yet') ?? 0) + 1);
    const runs = Shuttles.safeParse(safeJson(((extra?.[3]?.results[0] ?? {}) as { data?: string }).data, {})).data?.list ?? [];
    const inv = InvitationContent.safeParse(safeJson<Record<string, unknown>>(((extra?.[5]?.results[0] ?? {}) as { content?: string }).content, {}).invitation ?? {});
    type Row = Record<string, number | null>;
    const one = (r: D1Result | undefined) => ((r?.results[0] ?? {}) as Row);
    const n = (x: number | null | undefined) => Number(x ?? 0);
    const stats = new Map((perEvent!.results as (Row & { event_id: string })[]).map((r) => [r.event_id, r]));
    // The plan's tasks: by status, overdue and due soon, by person, done per week, what's next.
    const [wrow, checklist] = await Promise.all([
      db.prepare(`SELECT name1, name2, timezone FROM wedding WHERE id = ?`).bind(w).first<{ name1: string; name2: string; timezone: string }>(),
      readDoc(db, w, 'checklist', ''),
    ]);
    const firstStart = (events!.results as { starts_at: string }[])[0]?.starts_at;
    const tz = wrow?.timezone ?? 'Australia/Sydney';
    const tasks = taskTotals(checklist.data, firstStart ? dateIn(tz, new Date(firstStart)) : '', dateIn(tz), { p1: wrow?.name1.split(' ')[0] ?? 'Partner 1', p2: wrow?.name2.split(' ')[0] ?? 'Partner 2' });
    return c.json({
      tasks,
      events: (events!.results as { id: string; key: string; name: string; starts_at: string; venue: string | null }[]).map((e) => {
        const s = stats.get(e.id);
        const invited = n(s?.invited);
        const yes = n(s?.yes);
        const no = n(s?.no);
        // In guests too, as the overview counts them (shared/counts): coming + can't come + still to reply = guests.
        const counts = { coming: n(s?.people), cantCome: n(s?.cant), awaiting: n(s?.waiting) };
        const guests = Math.max(n(s?.seats), counts.coming + counts.cantCome + counts.awaiting);
        return { key: e.key, name: e.name, startsAt: e.starts_at, venue: e.venue ?? '', invited, yes, no, awaiting: Math.max(0, invited - yes - no), people: n(s?.people), seats: n(s?.seats), guests, ...{ cantCome: counts.cantCome, awaitingGuests: counts.awaiting } };
      }),
      opened: { invitations: n(one(opened).n), opened: n(one(opened).opened) },
      repliesByDay: (byDay!.results as { day: string; n: number }[]).map((r) => ({ day: r.day, n: n(r.n) })),
      groups: (groups!.results as { grp: string; invited: number; yes: number; no: number }[]).map((g) => ({ group: g.grp, invited: n(g.invited), yes: n(g.yes), no: n(g.no) })),
      texts: { sent: n(one(sms).texts), parts: n(one(sms).parts), failed: n(one(sms).failed) },
      byMessage: (byCampaign!.results as { name: string; sent: number; delivered: number | null; failed: number | null; replied: number | null }[]).map((r) => ({
        name: r.name,
        sent: n(r.sent),
        delivered: n(r.delivered),
        failed: n(r.failed),
        replied: n(r.replied),
      })),
      // Coming: the replies' headcount (as every page counts it); the dietary figures are from the named people.
      catering: { people: firstEv ? n(stats.get(firstEv.id)?.people) : coming.length, withNeeds: coming.filter((p) => p.diet.trim()).length, diets: [...dietCounts.entries()].sort((a, b) => b[1] - a[1]), mains: [...mains.entries()].sort((a, b) => b[1] - a[1]) },
      // Guests who can be seated (invited, no "no") and how many of them have a seat at a table that still
      // exists: not the couple, removed guests or seats left on deleted tables.
      seating: {
        tables: n(one(extra?.[1]).tables),
        seats: n(one(extra?.[1]).seats),
        seated: seatPlan ? seatPlan.view.people.filter((p) => seatPlan.draft.seats[p.id]).length : 0,
        people: seatPlan ? seatPlan.view.people.length : 0,
      },
      shuttles: { runs: runs.length, capacity: runs.reduce((a, s) => a + s.seats, 0), booked: n(one(extra?.[4]).n) },
      rsvpClose: inv.success ? (inv.data.rsvpClose ?? '') : '',
      chase: ((extra?.[6]?.results ?? []) as { id: string; name: string | null; opened_at: string | null; phone: number; texted: string | null }[]).map((r) => ({
        id: r.id,
        name: r.name ?? 'A guest',
        opened: r.opened_at,
        phone: !!r.phone,
        texted: r.texted,
      })),
      guests: { photos: n(one(photos).n), board: n(one(board).n), songs: n(one(songs).n), emails: n(one(emails).n), vendorEmails: n(one(emails).vendors), guestEmails: n(one(emails).guests), party: n(one(party).n) },
    });
  });
  return app;
}
