import { HTTPException } from 'hono/http-exception';
import { recordError } from './lib/stats';
import { Hono } from 'hono';
import { engineDeps, type Env } from './env';
import { hardening, isBusy } from './lib/security';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { accountRoutes, memberRoutes } from './routes/accounts';
import { guestRoutes } from './routes/guest';
import { hookRoutes } from './routes/hooks';
import { pagesRoutes } from './routes/pages';
import { photoRoutes } from './routes/photos';
import { homeBannerRoutes } from './routes/homeBanner';
import { coupleTenderRoutes, tenderTokenRoutes, vendorQuoteRoutes } from './routes/tender';
import { oauthRoutes, photoLinkRoutes } from './routes/photoLinks';
import { partyGuestRoutes, plannerRoutes } from './routes/planner';
import { liveAdminRoutes, liveScreenRoutes } from './routes/live';
import { songAdminRoutes, songGuestRoutes } from './routes/songs';
import { calendarRoutes } from './routes/calendar';
import { shuttleAdminRoutes, shuttleGuestRoutes } from './routes/shuttles';
import { albumAdminRoutes, albumGuestRoutes } from './routes/album';
import { runCopies } from './photos/store';
import { runBackups } from './lib/backup';
import { runDigests } from './lib/digest';
import { runQuoteFollowUps } from './lib/quoteRequests';
import { expireSpecials } from './lib/specials';
import { applyConnections } from './lib/connections';
import { runAdsDaily } from './routes/ads';
import { companyRoutes, feedbackRoutes, siteRoutes, staffJoinRoutes } from './routes/company';
import { rfqRoutes } from './routes/rfq';
import { planRoutes, signupRoutes } from './routes/signup';
import { billingRoutes, stripeHookRoutes } from './routes/billing';
import { partyCalendarRoutes } from './routes/partyCalendar';
import { vendorHubRoutes } from './routes/vendorHub';
import { purgeExpired } from './lib/rateLimit';
import { runRetention, weddingGone } from './lib/retention';
import { eventRoutes } from './routes/events';
import { seatingRoutes } from './routes/seating';
import { settingsRoutes } from './routes/settings';
import { textRoutes } from './routes/texts';
import { messageRoutes } from './routes/messages';
import { inboxRoutes, receiveEmail } from './routes/inbox';
import { insightsRoutes } from './routes/insights';
import { coordinatorAdminRoutes, coordinatorPageRoutes } from './routes/coordinator';
import { plannerCalendarAdminRoutes, plannerCalendarFeed } from './routes/plannerCalendar';
import { paymentReminderRoutes, runPaymentReminders } from './routes/paymentReminders';
import { myTaskRoutes } from './routes/myTasks';
import { helpRoutes } from './routes/help';
import { coupleRequestRoutes, directoryRoutes, vendorAccountRoutes } from './routes/vendorListings';
import { coupleExpoRoutes, expoSearchRoutes, runExpoDigests, vendorExpoRoutes } from './routes/expos';
import { coupleRecRoutes } from './routes/recs';
import { ownVenueRoutes } from './routes/ownVenue';
import { coupleVendorChatRoutes, vendorCoupleRoutes } from './routes/vendorCouples';
import { proposalPublicRoutes, vendorProposalRoutes } from './routes/vendorProposals';
import { manifestRoutes } from './routes/manifest';
import { partyAccountRoutes, partyPortalRoutes } from './routes/partyPortal';
import { boardAdminRoutes, boardGuestRoutes } from './routes/board';
import { runAutopilot, type EngineDeps } from './sms/engine';
import { runEmailCampaigns } from './mail/campaigns';
import { ownPhoneRoutes } from './routes/ownPhone';
import { testSendRoutes } from './routes/testSend';
import { rehearsalRoutes } from './routes/rehearsal';
import { sweepInbound } from './sms/inbound';
import { idempotency } from './lib/idempotency';

/** The app, with dependencies injectable for tests. */
export function createApp(deps: (env: Env) => EngineDeps = engineDeps) {
  const app = new Hono<{ Bindings: Env }>().basePath('/api');
  app.use('*', hardening());
  // A write sent again with the same Idempotency-Key gets the first answer back instead of saving twice (YL-19).
  app.use('*', idempotency());
  // The site's connections pasted in the company portal (Google, Dropbox, Stripe, Resend, texting), over env.
  app.use('*', async (c, next) => {
    await applyConnections(c.env);
    await next();
  });
  app.get('/health', (c) => c.json({ ok: true }));
  // Stripe signs its own requests: before /hooks, whose ?k= key is for the SMS providers.
  app.route('/hooks/stripe', stripeHookRoutes());
  app.route('/hooks', hookRoutes(deps));
  // The vendor directory (public) and a vendor's own listing: before the admin's /a routes.
  app.route('/directory/proposal', proposalPublicRoutes());
  app.route('/directory', directoryRoutes());
  app.route('/a/vendor/couples', vendorCoupleRoutes());
  app.route('/a/vendor/proposals', vendorProposalRoutes());
  app.route('/a/vendor', vendorAccountRoutes());
  app.route('/a/signup', signupRoutes());
  app.route('/a/company', companyRoutes());
  app.route('/a/staff-join', staffJoinRoutes());
  app.route('/site', siteRoutes());
  app.route('/a/help', helpRoutes());
  app.route('/a', planRoutes());
  app.route('/a', billingRoutes());
  app.route('/a', authRoutes());
  app.route('/a', accountRoutes());
  app.route('/a/w/:wid/members', memberRoutes());
  app.route('/a/w/:wid/feedback', feedbackRoutes());
  app.route('/a/w/:wid/pages', pagesRoutes());
  app.route('/a/w/:wid/texts', textRoutes(deps));
  app.route('/a/w/:wid/messages', messageRoutes(deps));
  app.route('/a/w/:wid/inbox', inboxRoutes());
  app.route('/a/w/:wid/requests', coupleRequestRoutes());
  app.route('/a/w/:wid/expos', coupleExpoRoutes());
  app.route('/a/w/:wid/vendor-recs', coupleRecRoutes());
  app.route('/a/w/:wid/own-venue', ownVenueRoutes());
  app.route('/a/vendor/expos', vendorExpoRoutes());
  app.route('/expos', expoSearchRoutes());
  app.route('/a/w/:wid/own-phone', ownPhoneRoutes());
  app.route('/a/w/:wid/test-send', testSendRoutes(deps));
  app.route('/a/w/:wid/rehearsal', rehearsalRoutes(deps));
  app.route('/a/w/:wid/insights', insightsRoutes());
  app.route('/a/w/:wid/vendor-chat', coupleVendorChatRoutes());
  app.route('/a/w/:wid/coordinator', coordinatorAdminRoutes());
  app.route('/a/w/:wid/planner-calendar', plannerCalendarAdminRoutes());
  app.route('/a/w/:wid/pay-reminders', paymentReminderRoutes());
  app.route('/a/w/:wid/party-accounts', partyAccountRoutes());
  app.route('/cal', plannerCalendarFeed());
  app.route('/a/w/:wid/board', boardAdminRoutes());
  app.route('/a/w/:wid/settings', settingsRoutes(deps));
  app.route('/a/w/:wid/seating', seatingRoutes());
  app.route('/a/w/:wid/photos', photoRoutes());
  app.route('/a/w/:wid/home-banner', homeBannerRoutes());
  // send-20: the tender board (behind tenderBoard), its no-login reply page and a vendor's quote.
  app.route('/a/w/:wid/tender', coupleTenderRoutes());
  app.route('/tender', tenderTokenRoutes());
  app.route('/a/vendor/leads', vendorQuoteRoutes());
  app.route('/a/w/:wid/photo-links', photoLinkRoutes());
  app.route('/a/w/:wid/planner', plannerRoutes());
  app.route('/a/w/:wid/live', liveAdminRoutes());
  app.route('/a/w/:wid/songs', songAdminRoutes());
  app.route('/a/w/:wid/shuttles', shuttleAdminRoutes());
  app.route('/a/w/:wid/album', albumAdminRoutes());
  app.route('/oauth', oauthRoutes());
  app.route('/a/w/:wid/events', eventRoutes());
  app.route('/a/w/:wid', adminRoutes(deps));
  app.route('/p/:slug/board', boardGuestRoutes());
  app.route('/p/:slug/party/cal', partyCalendarRoutes());
  app.route('/p/:slug/vendor', vendorHubRoutes());
  app.route('/p/:slug/party', partyGuestRoutes());
  app.route('/p/:slug/portal', partyPortalRoutes());
  app.route('/p/:slug/manifest', manifestRoutes());
  app.route('/p/:slug/coordinator', coordinatorPageRoutes());
  app.route('/p/:slug/tasks', myTaskRoutes());
  app.route('/p/:slug/live', liveScreenRoutes());
  app.route('/p/:slug/songs', songGuestRoutes());
  app.route('/p/:slug/calendar', calendarRoutes());
  app.route('/p/:slug/shuttles', shuttleGuestRoutes());
  app.route('/p/:slug/album', albumGuestRoutes());
  app.route('/p/:slug/rfq', rfqRoutes());
  app.route('/p/:slug', guestRoutes(deps));
  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));
  app.onError(async (err, c) => {
    if (err instanceof HTTPException) return err.getResponse(); // an answer on purpose (e.g. an invitation not live yet)
    // Saving to a wedding deleted a moment ago (Settings → Delete your wedding, while a guest was replying): not
    // found, as it is from then on, rather than a fault.
    if (/FOREIGN KEY constraint failed/i.test(String((err as Error)?.message ?? '')) && (await weddingGone(c.env.DB, new URL(c.req.url).pathname)))
      return c.json({ error: { code: 'not_found', message: 'This wedding has been deleted.' } }, 404);
    console.error(err);
    // Kept for the company portal's Traffic & errors (the path without its query, which can hold a guest's link).
    if (!isBusy(err)) {
      const e = err as Error;
      const keep = recordError(c.env.DB, 'server', `${c.req.method} ${new URL(c.req.url).pathname}`, e.message || String(err), e.stack ?? '').catch(() => undefined);
      try {
        c.executionCtx.waitUntil(keep);
      } catch {
        /* no execution context (tests): it finishes on its own */
      }
    }
    // Briefly busy (a burst of saves at once): ask the page to try again rather than reporting a fault.
    if (isBusy(err)) return c.json({ error: { code: 'busy', message: 'Busy for a moment. Please try again.' } }, 503, { 'Retry-After': '1' });
    // The database's own reason, when it's the database (a limit reached, unavailable): says what's wrong
    // without anything private, so it can be fixed fast.
    const msg = String((err as Error)?.message ?? '');
    const db = /D1_|SQLITE|database|limit/i.test(msg) ? msg.replace(/[^\w .:,()'-]/g, '').slice(0, 160) : undefined;
    return c.json({ error: { code: 'server_error', message: 'Something went wrong. Your changes are safe.', ...(db ? { db } : {}) } }, 500);
  });
  return app;
}

/** Cron, every 15 minutes: finish any unprocessed replies, then run the autopilot. */
/**
 * How the cron's last run went (Company portal → Overview → Capacity): when, how many weddings, and whether
 * Cloudflare's per-run limit stopped any (the sign it's time for Workers Paid, then Queues).
 */
export async function noteCronRun(db: D1Database, now: Date, report: { weddings: number; errors: { error: string }[] }) {
  const limitHit = report.errors.some((e) => /too many (api )?(sub)?requests/i.test(e.error));
  await db
    .prepare(`INSERT INTO platform_setting (key, value, updated_at) VALUES ('cron_health', ?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?1, updated_at = ?2`)
    .bind(JSON.stringify({ at: now.toISOString(), weddings: report.weddings, errors: report.errors.length, limitHit }), now.toISOString())
    .run();
}

export async function scheduled(env: Env, deps: (env: Env) => EngineDeps = engineDeps) {
  await applyConnections(env).catch(() => undefined);
  const d = deps(env);
  const swept = await sweepInbound(d);
  const report = await runAutopilot(d);
  // Photo copies to the couple's linked storage that are still owed (a failure here never stops the texts).
  const photos = await runCopies(env, { limit: 30 }).catch((e) => ({ error: String(e) }));
  // Payment reminders to the couple (only where switched on; never in quiet hours).
  const payReminders = await runPaymentReminders(env, d).catch((e) => ({ error: String(e) }));
  // A daily backup of each wedding to its linked Drive, Dropbox or OneDrive (a couple per run).
  const backups = await runBackups(env).catch((e) => ({ error: String(e) }));
  // The couple's daily summary email, at about 6pm their time (only with news, only once a day).
  const digests = await runDigests(env).catch((e) => ({ error: String(e) }));
  const quoteFollowUps = await runQuoteFollowUps(env).catch((e) => ({ error: String(e) }));
  // Vendors' specials past their end date stop showing (the reads check the dates too; this keeps status true).
  const specials = await expireSpecials(env.DB).catch((e) => ({ error: String(e) }));
  // Wedding expos: past ones marked past; the weekly digest to couples who asked for it.
  const expos = await runExpoDigests(env).catch((e) => ({ error: String(e) }));
  // The same messages by email, for guests who get email (free; today's allowance, the rest tomorrow).
  const emails = await runEmailCampaigns(env, d).catch((e) => ({ error: String(e) }));
  // The Ads bot's daily check (once a Sydney day, after 8am; only when Meta is connected and an ad has run).
  const ads = await runAdsDaily(env).catch((e) => `error: ${String(e)}`);
  await purgeExpired(env.DB, d.now()).catch(() => undefined);
  // A wedding's data, 60 days after the couple's access ended (12 months after the wedding), and a vendor's, 60 days
  // after they asked to be removed; the backups holding it expire 30 days later (90 in all): a few per run.
  const retention = await runRetention(env, d.now()).catch((e) => ({ error: String(e) }));
  console.log(JSON.stringify({ cron: 'sms', swept, ...report, photos, payReminders, backups, digests, quoteFollowUps, specials, expos, emails, ads, retention }));
  await noteCronRun(env.DB, d.now(), report).catch(() => undefined);
  return { swept, ...report };
}

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled: (_event: ScheduledController, env: Env, ctx: ExecutionContext) => ctx.waitUntil(scheduled(env)),
  /** Emails to the event's address (Cloudflare Email Routing → this Worker): kept in Messages → Email. */
  email: async (message: ForwardableEmailMessage, env: Env) => {
    try {
      await applyConnections(env).catch(() => undefined);
      await receiveEmail(message, env);
    } catch (e) {
      console.error('email', e);
    }
  },
} satisfies ExportedHandler<Env>;
