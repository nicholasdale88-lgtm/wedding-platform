import { D1SmsStore } from './db/smsStore';
import type { EngineDeps } from './sms/engine';
import { mobileMessage } from './sms/provider';
import { texto } from './sms/texto';
import { smsAccountFor } from './lib/smsAccount';

/** Bindings and secrets (wrangler.toml + `wrangler secret put`). See docs/SETUP_ACCOUNTS.md. */
export interface Env {
  DB: D1Database;
  MEDIA?: R2Bucket;
  PUBLIC_BASE_URL: string;
  MM_USER?: string;
  MM_PASS?: string;
  /** Random string in the webhook URLs (?k=). */
  MM_HOOK_SECRET?: string;
  /** Optional HMAC secret from Mobile Message Settings > API. When set, signatures are required. */
  MM_SIGNING_SECRET?: string;
  /** 32+ random bytes; sessions are stored as HMAC(SESSION_SECRET, token). */
  /** "1" on the staging copy only: sign-ups get every feature to test with. */
  STAGING?: string;
  SESSION_SECRET?: string;
  /** Comma-separated emails of platform super-admins. */
  SUPER_ADMINS?: string;
  /** The owner's own invitation, which never gets guest extras (lib/inviteExtras.ts): wedding ids, and slugs. */
  PROTECTED_INVITE_WEDDING_IDS?: string;
  PROTECTED_INVITE_SLUGS?: string;
  /** Which SMS provider sends: 'mobilemessage' (default) or 'texto'. */
  SMS_PROVIDER?: string;
  /** Texto API key (txt_…), from app.texto.com.au → settings. */
  TEXTO_API_KEY?: string;
  /** Texto webhook secret; when set, X-Texto-Signature is required on its webhooks. */
  TEXTO_WEBHOOK_SECRET?: string;
  /** Linked photo storage (docs/SETUP_ACCOUNTS.md → "Photo storage links"): each provider's app keys. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DROPBOX_APP_KEY?: string;
  DROPBOX_APP_SECRET?: string;
  MS_CLIENT_ID?: string;
  MS_CLIENT_SECRET?: string;
  /** The Dropbox app's name (its folder is Apps/<name>/), for the Open in Dropbox link. Default "The Yes List". */
  DROPBOX_APP_FOLDER?: string;
  /** Email through Resend (lib/email.ts): the API key, and who it's from ("Name <hello@your-domain>"). */
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  /** Who sends email: 'resend' (default) or 'ses' (Amazon SES, docs/GROWTH_PLAN.md → Email). */
  EMAIL_PROVIDER?: string;
  /** 'paid' once Resend is on a paid plan: no shared daily limit, so each wedding can send more a day. */
  EMAIL_PLAN?: string;
  /** Amazon SES (EMAIL_PROVIDER=ses): an IAM user's keys allowed ses:SendEmail, and the region (e.g. ap-southeast-2). */
  AWS_SES_ACCESS_KEY_ID?: string;
  AWS_SES_SECRET_ACCESS_KEY?: string;
  AWS_SES_REGION?: string;
  /**
   * The domain couples' own addresses are on (e.g. "theyeslist.com.au"): each wedding gets <its address>@ it,
   * and copies' replies come back to reply+…@ it. Cloudflare Email Routing (catch-all → this Worker) and a
   * domain verified in Resend. Unset: couples type their own address, as before.
   */
  INBOX_DOMAIN?: string;
  /**
   * Stripe secret key (sk_live_… or sk_test_…), for paying by card (routes/billing.ts). Card payment is on
   * only when this and STRIPE_WEBHOOK_SECRET are both set; otherwise couples ask for a payment link.
   */
  STRIPE_SECRET_KEY?: string;
  /** Signing secret (whsec_…) of the Stripe webhook pointed at /api/hooks/stripe: it switches plans on once paid. */
  STRIPE_WEBHOOK_SECRET?: string;
  /** The Ads bot (Promote → Ads): a Meta system user token with ads_management, the ad account (act_…), the Facebook Page and, optionally, the Instagram account. Pasted in Connections. */
  META_ADS_TOKEN?: string;
  META_AD_ACCOUNT_ID?: string;
  META_PAGE_ID?: string;
  META_IG_USER_ID?: string;
  /** Workers AI, for the planning assistant (bound by the deploy only when the account allows it). */
  AI?: {
    run(model: string, input: unknown): Promise<unknown>;
    /** Documents (PDF, images) to Markdown text (used to read vendors' quotes). */
    toMarkdown?(files: { name: string; blob: Blob }[]): Promise<{ name: string; data: string; format?: string }[]>;
  };
}

/** Real dependencies for the SMS engine. Tests build their own. */
export function engineDeps(env: Env): EngineDeps {
  return {
    store: new D1SmsStore(env.DB, env.PUBLIC_BASE_URL),
    // Without credentials every send fails as 'auth': nothing goes out, and the admin is told why.
    provider: env.SMS_PROVIDER === 'texto' ? texto({ apiKey: env.TEXTO_API_KEY ?? '' }) : mobileMessage({ user: env.MM_USER ?? '', pass: env.MM_PASS ?? '' }),
    // Only while the couple has text credits they bought (lib/smsAccount.ts): the site never pays for their texts.
    ...(env.SMS_PROVIDER === 'texto'
      ? {}
      : {
          providerFor: async (weddingId: string) => {
            const a = await smsAccountFor(env, weddingId);
            return a ? mobileMessage({ user: a.user, pass: a.pass }) : null;
          },
        }),
    now: () => new Date(),
    uuid: () => crypto.randomUUID(),
  };
}
