import type { Env } from '../env';

/**
 * Whether paying by card is switched on: Stripe's secret key and its webhook's signing secret are both set
 * (taking money without the webhook to switch the plan or credits on would leave a couple paid and waiting).
 */
export const cardOn = (env: Env) => !!env.STRIPE_SECRET_KEY && !!env.STRIPE_WEBHOOK_SECRET;
