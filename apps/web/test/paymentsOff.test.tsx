import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoLive, Upgrade } from '../src/admin/Upgrade';
import { TextCredits } from '../src/admin/settings/SmsSetup';
import { ToastProvider } from '../src/admin/ui';
import type { SettingsData } from '../src/lib/api';

/**
 * Forge, 1 Jan: while paying by card is off on the live site (Stripe not set up), every Go live, Upgrade and
 * text-credit Buy or Top up says so calmly, and none opens a checkout that can't work, shows the server's
 * raw refusal, an error state or hurry-up words. With Stripe set, each still opens the payment page.
 */
const admin = vi.hoisted(() => ({ wid: 'w-off', plan: 'free' }));
vi.mock('../src/admin/Shell', () => ({ useAdmin: () => ({ wid: admin.wid, overview: { wedding: { plan: admin.plan } }, reload: async () => {} }) }));

const CALM = 'Payments aren’t switched on yet. Everything else works, and you can keep setting up.';
const URGENT = /hurry|today only|limited time|ends soon|last chance|only \d+ left|don’t miss|act now/i;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** The API as the live site answers it: Stripe missing (on: false, checkouts refused card_off) or set. */
function payments(on: boolean) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (path.endsWith('/plan/card')) return json(200, { on });
    if (path.endsWith('/plan/checkout') || path.endsWith('/texts/checkout'))
      return on ? json(200, { url: 'https://checkout.example.test/session' }) : json(404, { error: { code: 'card_off', message: "Paying by card isn't switched on yet. Ask for a payment link instead." } });
    throw new Error(`unexpected ${path}`);
  });
  return calls;
}
const wrap = (ui: ReactElement) => render(<ToastProvider>{ui}</ToastProvider>);
/** No error look: no alert, nothing in the raw refusal's words, no urgency. */
const calm = (root: HTMLElement) => {
  expect(within(root).queryAllByRole('alert')).toHaveLength(0);
  expect(root.textContent).not.toMatch(/payment link|Paying by card isn't|card_off|Not found/);
  expect(root.textContent).not.toMatch(URGENT);
};
const settings = (over: Partial<SettingsData>) => ({ provider: 'Mobile Message', credits: 0, plannedCredits: 0, costNote: '', rate: undefined, ...over }) as unknown as SettingsData;

afterEach(() => vi.unstubAllGlobals());

describe('payments off (Stripe missing on the live site)', () => {
  it('Go live (the A$87 plan): the calm note, no Pay or payment-link button, no checkout opened', async () => {
    admin.wid = 'w-off-1';
    const calls = payments(false);
    const { container } = wrap(<GoLive />);
    const card = screen.getByRole('region', { name: 'Go live' });
    expect(await within(card).findByRole('status')).toHaveTextContent(CALM);
    expect(within(card).queryByRole('button', { name: /Pay|payment link|Ask for/ })).toBeNull();
    expect(within(card).queryByRole('checkbox')).toBeNull(); // nothing to tick before paying: there's no paying yet
    calm(container);
    expect(calls.some((c) => c.includes('checkout'))).toBe(false);
  });

  it('Upgrade (a feature not in the plan, and another event): the calm note, no button to pay or ask', async () => {
    admin.wid = 'w-off-2';
    const calls = payments(false);
    const { container } = wrap(
      <>
        <Upgrade feature="seating" />
        <Upgrade feature="extraEvent" />
      </>,
    );
    const cards = screen.getAllByRole('region', { name: 'Upgrade' });
    for (const card of cards) {
      expect(await within(card).findByRole('status')).toHaveTextContent(CALM);
      expect(within(card).queryByRole('button', { name: /Pay|Upgrade to|Add an event|Asking/ })).toBeNull();
    }
    calm(container);
    expect(calls.some((c) => c.includes('checkout') || c.includes('plan/request'))).toBe(false);
  });

  it('text credits: no Buy or Top up while payments are off, even with the texting service set up', () => {
    const calls = payments(false);
    for (const credits of [0, 40]) {
      const { container, unmount } = wrap(<TextCredits s={settings({ canBuy: true, canPay: false, credits })} wid="w-off-3" />);
      const box = screen.getByRole('region', { name: 'Text credits' });
      expect(within(box).getByRole('status')).toHaveTextContent(CALM);
      expect(within(box).getByRole('status')).toHaveTextContent('Meanwhile, send invitations from your own phone or by email, free.');
      expect(within(box).queryByRole('button', { name: /Buy|Top up/ })).toBeNull();
      calm(container);
      unmount();
    }
    expect(calls).toHaveLength(0);
  });

  it('a payment refused anyway (switched off since the page loaded): the calm words, never the raw refusal', async () => {
    payments(false);
    wrap(<TextCredits s={settings({ canBuy: true, canPay: true })} wid="w-off-4" />);
    await userEvent.type(screen.getByLabelText(/How many guests will you text/), '100');
    await userEvent.click(screen.getByRole('button', { name: /^Buy .* credits/ }));
    expect(await screen.findByText(CALM)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Paying by card isn't|payment link/);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });
});

describe('payments on (Stripe set)', () => {
  it('Go live: tick that texts are separate, then Pay $87 opens the payment page', async () => {
    admin.wid = 'w-on-1';
    const calls = payments(true);
    wrap(<GoLive />);
    const card = screen.getByRole('region', { name: 'Go live' });
    await userEvent.click(await within(card).findByRole('checkbox'));
    await userEvent.click(within(card).getByRole('button', { name: /Pay \$87/ }));
    await waitFor(() => expect(calls).toContain('POST /api/a/w/w-on-1/plan/checkout'));
    expect(within(card).queryByText(CALM)).toBeNull();
  });

  it('Upgrade: Pay by card opens the payment page; no calm note', async () => {
    admin.wid = 'w-on-2';
    const calls = payments(true);
    wrap(<Upgrade feature="seating" />);
    const card = screen.getByRole('region', { name: 'Upgrade' });
    await userEvent.click(await within(card).findByRole('checkbox'));
    await userEvent.click(within(card).getByRole('button', { name: /by card/ }));
    await waitFor(() => expect(calls).toContain('POST /api/a/w/w-on-2/plan/checkout'));
    expect(within(card).queryByRole('status')).toBeNull();
  });

  it('text credits: Buy, then Top up once there are some, each opening the payment page', async () => {
    const calls = payments(true);
    for (const [credits, label] of [
      [0, /^Buy .* credits/],
      [40, /^Top up .* credits/],
    ] as const) {
      const { unmount } = wrap(<TextCredits s={settings({ canBuy: true, canPay: true, credits })} wid="w-on-3" />);
      expect(screen.queryByText(CALM)).toBeNull();
      await userEvent.type(screen.getByLabelText(/How many guests will you text/), '100');
      await userEvent.click(screen.getByRole('button', { name: label }));
      unmount();
    }
    expect(calls.filter((c) => c === 'POST /api/a/w/w-on-3/texts/checkout')).toHaveLength(2);
  });
});
