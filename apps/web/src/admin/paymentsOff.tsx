import { ApiError } from '../lib/api';

/**
 * While paying by card isn't switched on (Stripe not set up on the live site), every Pay, Go live, Upgrade and
 * Buy or Top up button says so, calmly, instead of opening a checkout that can't work or showing an error.
 */
export const PAYMENTS_OFF = 'Payments aren’t switched on yet. Everything else works, and you can keep setting up.';

/** A refused payment as the couple should read it: the calm words when payments are off, else the server's. */
export const payProblem = (e: unknown) => (e instanceof ApiError && e.code === 'card_off' ? PAYMENTS_OFF : (e as Error).message);

/** The calm note in place of a pay button (a status, not an alert: nothing is wrong). */
export function PaymentsOff({ more = '' }: { more?: string }) {
  return (
    <p role="status" data-payments-off className="m-0 p-3 rounded-[12px] border border-[var(--adm-line,#d3c6a4)] bg-white text-[14px] leading-snug text-[var(--adm-text,#33402f)]">
      {PAYMENTS_OFF}
      {more ? ` ${more}` : ''}
    </p>
  );
}
