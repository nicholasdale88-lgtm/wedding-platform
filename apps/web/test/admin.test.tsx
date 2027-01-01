import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AdminRoot } from '../src/admin/AdminRoot';
import { applyFilters } from '../src/admin/guestFilters';
import { detailOf, events, guests, overviewFixture } from './fixtures';

const ME = { user: { id: 'u1', email: 'owner@example.com', superAdmin: false }, weddings: [{ id: 'w1', slug: 'alex-and-blair', name1: 'Alex Smith', name2: 'Blair Jones', role: 'owner' }] };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function mockApi(extra: Record<string, (init?: RequestInit) => Response> = {}) {
  const calls: { path: string; init?: RequestInit }[] = [];
  const routes: Record<string, (init?: RequestInit) => Response> = {
    '/api/a/me': () => json(200, ME),
    '/api/a/w/w1/overview': () => json(200, overviewFixture),
    '/api/a/w/w1/events': () => json(200, { timezone: 'Australia/Sydney', events: [] }),
    '/api/a/w/w1/guests': () => json(200, { events, guests }),
    ...Object.fromEntries(guests.map((g) => [`/api/a/w/w1/guests/${g.id}`, () => json(200, detailOf(g))])),
    ...extra,
  };
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    const key = Object.keys(routes).find((k) => k === path) ?? Object.keys(routes).find((k) => k === path.split('?')[0]) ?? '';
    if (!routes[key]) throw new Error(`unexpected ${path}`);
    return routes[key]!(init);
  });
  return calls;
}

let location = '';
function Where() {
  const l = useLocation();
  location = l.pathname + l.search;
  return null;
}
/** The admin in a memory data router (as in the app, so leaving unsaved work can be guarded); returns the router. */
const renderAt = (path: string) => {
  const router = createMemoryRouter([{ path: '/admin/*', element: <><AdminRoot /><Where /></> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
};

describe('admin shell', () => {
  it('one sign-in, then where to: each wedding, the company portal and a vendor listing; the last choice opens next time', async () => {
    localStorage.clear();
    const me = { ...ME, user: { ...ME.user, superAdmin: true }, vendor: { slug: 'wild-flowers', name: 'Wild Flowers' } };
    mockApi({ '/api/a/me': () => json(200, me) });
    renderAt('/admin');
    expect(await screen.findByRole('heading', { name: /^Where to/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Alex & Blair/ })).toHaveAttribute('href', '/admin/w1');
    expect(screen.getByRole('link', { name: /Company portal/ })).toHaveAttribute('href', '/company');
    expect(screen.getByRole('link', { name: /Wild Flowers/ })).toHaveAttribute('href', '/vendors/me');
    await userEvent.click(screen.getByRole('link', { name: /Alex & Blair/ }));
    expect(localStorage.getItem('wp-place')).toBe('w:w1');
  });

  it('opens straight to the only wedding, with the couple name, nav badges, events and days to go', async () => {
    mockApi();
    renderAt('/admin');
    expect(await screen.findByText('Alex & Blair')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Admin' });
    // One menu of five (launch simplification): Home is the wedding's own overview, not Account's.
    for (const name of [/^Home/, /^Guests/, /^Invitation/, /^Plan/, /^Settings/]) expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: /^Overview/ })).toBeNull();
    expect(screen.queryByText('RSVP admin')).toBeNull();
    // One event switcher (send-11, Job 27): it names the event you're in, and lists both of this wedding's.
    const switcher = screen.getByRole('button', { name: 'Event: The wedding. Change event' });
    expect(screen.queryByRole('combobox', { name: 'Event' })).toBeNull();
    await userEvent.click(switcher);
    const list = await screen.findByRole('dialog', { name: 'Your events' });
    expect(within(list).getByRole('button', { name: /^The wedding/ })).toHaveAttribute('aria-current', 'true');
    expect(within(list).getByRole('button', { name: /^Recovery brunch/ })).toBeInTheDocument();
    expect(screen.getByText('138 days to go')).toBeInTheDocument();
    await waitFor(() => expect(location).toBe('/admin/w1/wedding/overview'));
  });

  it('the wax seal in the top left goes Home (send-24 item 12), not to the Invitation page', async () => {
    mockApi();
    renderAt('/admin/w1/wedding/guests');
    const seal = (await screen.findAllByRole('link', { name: 'Home' })).find((a) => a.querySelector('svg, canvas, img, span'))!;
    expect(seal).toHaveAttribute('href', '/admin/w1/wedding/overview');
    expect(screen.queryByRole('link', { name: 'Your wax seal: change it' })).toBeNull();
  });
});

describe('addresses', () => {
  it('old addresses without a section open the right one, keeping their filters', async () => {
    localStorage.clear();
    mockApi();
    renderAt('/admin/w1/guests?show=all');
    expect(await screen.findByRole('heading', { name: '4 guests on 3 invitations' })).toBeInTheDocument();
    expect(location).toBe('/admin/w1/wedding/guests?show=all');
  });

  it('a removed event (an old link) lands Home', async () => {
    mockApi();
    renderAt('/admin/w1/gone/overview');
    await waitFor(() => expect(location).toBe('/admin/w1/wedding/overview'));
  });

  it('switching section is in the address, so Back returns to the section you were in', async () => {
    mockApi();
    const router = renderAt('/admin/w1/wedding/guests?show=all');
    await screen.findByText('Robin Hart');
    await userEvent.click(screen.getByRole('button', { name: /^Event: / }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Your events' })).getByRole('button', { name: /^Recovery brunch/ }));
    await waitFor(() => expect(location).toBe('/admin/w1/brunch/guests'));
    expect(await screen.findByRole('button', { name: 'Event: Recovery brunch. Change event' })).toBeInTheDocument();
    await act(() => router.navigate(-1));
    await waitFor(() => expect(location).toBe('/admin/w1/wedding/guests?show=all'));
    expect(await screen.findByRole('button', { name: 'Event: The wedding. Change event' })).toBeInTheDocument();
    expect(localStorage.getItem('wp.admin.event.w1')).toBe('wedding'); // only for /admin/w1
  });
});

describe('phone menu (send-11, Jobs 26 and 27)', () => {
  const phone = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: /max-width/.test(q), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  const openMore = async () => {
    await userEvent.click(within(await screen.findByRole('navigation', { name: 'Admin' })).getByRole('button', { name: /^More/ }));
    return screen.getByRole('dialog', { name: 'More' });
  };

  it('one menu, at the bottom: Home, Guests, Invitation, Plan, More; no menu button at the top', async () => {
    phone();
    mockApi();
    renderAt('/admin/w1/wedding/overview');
    const bar = await screen.findByRole('navigation', { name: 'Admin' });
    const tabs = within(bar).getAllByRole('button');
    expect(tabs.map((b) => (b.textContent ?? '').replace(/\d+ waiting$/, ''))).toEqual(['Home', 'Guests', 'Invitation', 'Plan', 'More']);
    expect(within(bar).getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    for (const b of tabs) expect(b.className).toMatch(/h-\[56px\]/);
    expect(screen.getAllByRole('navigation', { name: 'Admin' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^Menu/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Help' })).toBeNull(); // Help is in More now
    // Two events: one compact event chip in the header (no second event control anywhere).
    expect(await screen.findByRole('button', { name: 'Event: The wedding. Change event' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Event' })).toBeNull();
  });

  it('More: the event switcher, the tools in their places, Settings & Account, Help, Feedback, Sign out', async () => {
    phone();
    mockApi();
    renderAt('/admin/w1/wedding/overview');
    const more = await openMore();
    expect(within(more).getByRole('button', { name: /^Event: / })).toBeInTheDocument();
    const tools = within(more).getByRole('navigation', { name: 'Tools' });
    // Switched-on tools (this wedding is from before the switches: everything on).
    for (const name of [/^Messages/, /^Texts/, /^Photos/, /^Wedding party/]) expect(within(tools).getByRole('button', { name })).toBeInTheDocument();
    const account = within(more).getByRole('navigation', { name: 'Account' });
    expect(within(account).getByRole('button', { name: 'Settings & Account' })).toBeInTheDocument();
    expect(within(account).getByRole('link', { name: 'Help' })).toHaveAttribute('href', '/admin/w1/account/help');
    expect(within(account).getByRole('button', { name: 'Feedback & ideas' })).toBeInTheDocument();
    expect(within(more).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    await userEvent.click(within(tools).getByRole('button', { name: 'Texts' }));
    expect(location).toBe('/admin/w1/wedding/texts');
    expect(screen.queryByRole('dialog', { name: 'More' })).toBeNull();
  });

  it('switching event from the header chip keeps the page, and the one switcher names the new event', async () => {
    phone();
    mockApi();
    renderAt('/admin/w1/wedding/guests');
    await userEvent.click(await screen.findByRole('button', { name: 'Event: The wedding. Change event' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Your events' })).getByRole('button', { name: /^Recovery brunch/ }));
    await waitFor(() => expect(location).toBe('/admin/w1/brunch/guests'));
    expect(await screen.findByRole('button', { name: 'Event: Recovery brunch. Change event' })).toBeInTheDocument();
    // More's switcher says the same (before send-11 it named the first event: two event menus that disagreed).
    const more = await openMore();
    expect(within(more).getByRole('button', { name: 'Event: Recovery brunch. Change event' })).toBeInTheDocument();
  });

  it('Add guest sits in the bar above the tabs on a phone, once', async () => {
    phone();
    mockApi();
    renderAt('/admin/w1/wedding/guests');
    await screen.findByText('Robin Hart');
    const add = await screen.findByRole('button', { name: 'Add guest' });
    expect(add.closest('[data-phone-actions]')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: 'Add guest' })).toHaveLength(1);
  });

  it('a tool switched off is not in More, and its page offers to switch it on', async () => {
    phone();
    const off = { texts: false, photos: false, party: false, seating: false, extraEvent: false, nightBefore: false, thankYou: false, saveTheDate: false };
    mockApi({ '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, tools: { chosen: off, on: off, textsBought: false, credits: 0 } }) });
    renderAt('/admin/w1/wedding/photos');
    expect(await screen.findByRole('region', { name: 'Photos and the live wall is switched off' })).toBeInTheDocument();
    const more = await openMore();
    const tools = within(more).getByRole('navigation', { name: 'Tools' });
    for (const name of ['Texts', 'Photos', 'Wedding party']) expect(within(tools).queryByRole('button', { name })).toBeNull();
    expect(within(tools).getByRole('button', { name: /^Messages/ })).toBeInTheDocument();
  });
});

describe('the planner in the menus', () => {
  it('a computer: the sidebar lists "Plan" once, among five', async () => {
    mockApi({ '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, focus: 'wedding' }) });
    renderAt('/admin/w1/wedding/overview');
    const nav = await screen.findByRole('navigation', { name: 'Admin' });
    await waitFor(() => expect(within(nav).getAllByText('Plan')).toHaveLength(1));
    for (const name of ['Home', 'Invitation', 'Settings']) expect(within(nav).getAllByText(name)).toHaveLength(1);
    expect(within(nav).queryByText('Wedding planner')).toBeNull();
  });
});

describe('messages', () => {
  const thread = (id: string, name: string, events: string[], unread: number) => ({
    invitationId: id, name, canText: true, last: { body: `Hi from ${name}`, at: '2026-10-19T00:00:00.000Z', from: 'guest' }, unread, kinds: [], events,
  });
  const threads = [thread('g1', 'Robin Hart', ['wedding', 'brunch'], 1), thread('g2', 'Jo Banks', ['wedding'], 2)];

  it("each event's Messages shows its own guests; Account has an overview of every event", async () => {
    mockApi({ '/api/a/w/w1/messages': () => json(200, { threads }) });
    renderAt('/admin/w1/brunch/messages');
    expect(await screen.findByText('Robin Hart')).toBeInTheDocument();
    expect(screen.queryByText('Jo Banks')).toBeNull(); // not invited to the brunch
    expect(screen.queryByRole('tab', { name: 'Email' })).toBeNull(); // email and the board are in Account
  });

  it('Account → Messages is one inbox for every event, each conversation tagged with its events', async () => {
    mockApi({ '/api/a/w/w1/messages': () => json(200, { threads }) });
    renderAt('/admin/w1/account/messages');
    const robin = (await screen.findByText('Robin Hart')).closest('button')!;
    expect(robin).toHaveTextContent(/The wedding.*Recovery brunch/);
    expect(screen.getByText('Jo Banks').closest('button')).toHaveTextContent('The wedding');
    expect(screen.getByRole('tab', { name: 'Email' })).toBeInTheDocument();
    await userEvent.click(robin);
    expect(location).toBe('/admin/w1/account/messages?c=g1');
  });
});

describe('your account', () => {
  const profile = {
    id: 'u1', email: 'owner@example.com', firstName: '', lastName: '', mobile: '', state: '', postcode: '', heardFrom: '',
    marketing: { optIn: false, at: null }, createdAt: '2026-10-01T00:00:00.000Z', lastLoginAt: '2026-10-19T00:00:00.000Z',
  };

  it('Settings opens on your details; changes wait for Save and only what changed is sent', async () => {
    let body: unknown;
    mockApi({
      '/api/a/me/profile': (init) => {
        if (init?.method === 'PUT') {
          body = JSON.parse(String(init.body));
          return json(200, { profile: { ...profile, firstName: 'Alex', marketing: { optIn: true, at: '2026-10-20T00:00:00.000Z' } } });
        }
        return json(200, { profile, states: ['NSW', 'VIC'], heardFrom: ['Instagram', 'A friend'] });
      },
    });
    renderAt('/admin/w1/account/settings');
    const first = await screen.findByLabelText('First name');
    expect(screen.getByDisplayValue('owner@example.com')).toHaveAttribute('readonly');
    await userEvent.type(first, 'Alex');
    await userEvent.click(screen.getByLabelText(/wedding-planning tips/));
    expect(body).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(body).toEqual({ firstName: 'Alex', marketingOptIn: true }));
    expect(await screen.findByText(/You said yes on/)).toBeInTheDocument();
  });

  it('Delete your wedding (owners): says what goes and stays, offers the backup, needs DELETE typed, then deletes it all', async () => {
    const posted: { path: string; body: unknown }[] = [];
    const members = (role: string) => () => json(200, { you: { id: 'u1', role }, main: 'u1', members: [] });
    mockApi({
      '/api/a/me/profile': () => json(200, { profile, states: ['NSW'], heardFrom: [] }),
      '/api/a/w/w1/members': members('owner'),
      '/api/a/w/w1/settings/delete': (init) => {
        posted.push({ path: 'delete', body: JSON.parse(String(init?.body)) });
        return json(200, { ok: true });
      },
    });
    renderAt('/admin/w1/account/settings');
    const section = await screen.findByRole('region', { name: 'Delete your wedding' });
    expect(section).toHaveTextContent('Deletes Alex Smith & Blair Jones and every event in it');
    await userEvent.click(within(section).getByRole('button', { name: 'Delete wedding…' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete Alex Smith & Blair Jones?' });
    expect(dialog).toHaveTextContent('Payment records stay, as tax law requires.');
    expect(dialog).toHaveTextContent('It can’t be undone');
    expect(within(dialog).getByRole('link', { name: 'Download a backup first' })).toHaveAttribute('href', '/api/a/w/w1/settings/backup');
    const go = within(dialog).getByRole('button', { name: 'Delete wedding for good' });
    expect(go).toBeDisabled();
    const box = within(dialog).getByLabelText('Type DELETE to confirm');
    await userEvent.type(box, 'delete');
    expect(go).toBeDisabled();
    // Cancel closes it and sends nothing.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posted).toEqual([]);
    await userEvent.click(within(section).getByRole('button', { name: 'Delete wedding…' }));
    await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await userEvent.click(screen.getByRole('button', { name: 'Delete wedding for good' }));
    await waitFor(() => expect(posted).toEqual([{ path: 'delete', body: { confirm: 'DELETE' } }]));
  });

  it('Delete your wedding: already gone (deleted in another tab a moment ago) goes on to their weddings, not an error', async () => {
    const members = () => json(200, { you: { id: 'u1', role: 'owner' }, main: 'u1', members: [] });
    const calls = mockApi({
      '/api/a/me/profile': () => json(200, { profile, states: ['NSW'], heardFrom: [] }),
      '/api/a/w/w1/members': members,
      '/api/a/w/w1/settings/delete': () => json(404, { error: { code: 'not_found', message: 'Wedding not found.' } }),
    });
    renderAt('/admin/w1/account/settings');
    const section = await screen.findByRole('region', { name: 'Delete your wedding' });
    await userEvent.click(within(section).getByRole('button', { name: 'Delete wedding…' }));
    await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await userEvent.click(screen.getByRole('button', { name: 'Delete wedding for good' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/a/w/w1/settings/delete')).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Wedding not found.')).toBeNull();
  });

  it('an account with no wedding (after deleting it): says so, with a button to start one', async () => {
    localStorage.clear();
    mockApi({ '/api/a/me': () => json(200, { ...ME, weddings: [] }) });
    renderAt('/admin');
    expect(await screen.findByText(/Nothing on this account yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start a wedding' })).toHaveAttribute('href', '/start');
  });

  it('Delete your wedding: not shown to someone who isn’t an owner', async () => {
    mockApi({ '/api/a/me/profile': () => json(200, { profile, states: ['NSW'], heardFrom: [] }), '/api/a/w/w1/members': () => json(200, { you: { id: 'u1', role: 'editor' }, main: 'u2', members: [] }) });
    renderAt('/admin/w1/account/settings');
    await screen.findByLabelText('First name');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('region', { name: 'Delete your wedding' })).toBeNull();
  });

  it('an invitation link: a new person sets their name and passcode, and lands in the wedding', async () => {
    let accepted: unknown;
    mockApi({
      '/api/a/invite/TOKEN0123456789abcdefghij': (init) => {
        if (init?.method === 'POST') {
          accepted = JSON.parse(String(init.body));
          return json(200, ME);
        }
        return json(200, { email: 'partner@example.com', role: 'owner', couple: 'Alex & Blair', hasAccount: false });
      },
    });
    renderAt('/admin/join?t=TOKEN0123456789abcdefghij');
    expect(await screen.findByText(/partner@example.com/)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText('First name'), 'Sam');
    await userEvent.type(screen.getByPlaceholderText(/Choose a passcode/), 'partner-pass-1');
    await userEvent.click(screen.getByRole('button', { name: 'Create my sign-in' }));
    await waitFor(() => expect(accepted).toEqual({ passcode: 'partner-pass-1', firstName: 'Sam', lastName: '', marketingOptIn: false }));
    await waitFor(() => expect(location).toBe('/admin/w1/wedding/overview')); // Home: the wedding's own overview
  });
});

describe('add your partner', () => {
  it('while only you can sign in, Account → Setting up opens the invite with the email box ready', async () => {
    const members = { you: { id: 'u1', role: 'owner' }, members: [{ id: 'u1', email: 'owner@example.com', name: 'Alex Smith', role: 'owner', lastLoginAt: null }], invites: [] };
    mockApi({ '/api/a/w/w1/members': () => json(200, members) });
    renderAt('/admin/w1/account/overview?all=1');
    const step = (await screen.findByText('Add your partner or a helper')).closest('li')!;
    await waitFor(() => expect(within(step).getByLabelText('To do')).toBeInTheDocument());
    await userEvent.click(within(step).getByRole('button', { name: 'Set up' }));
    expect(location).toBe('/admin/w1/account/settings?view=people&invite=1');
    await waitFor(() => expect(screen.getByLabelText('Their email')).toHaveFocus());
    expect(screen.getByLabelText('They can')).toHaveValue('owner');
  });
});

describe('admin name', () => {
  it('Admin look: the name at the top of the admin saves when you leave the box', async () => {
    let body: unknown;
    mockApi({
      '/api/a/w/w1/admin-name': (init) => {
        body = JSON.parse(String(init!.body));
        return json(200, { ok: true, name: 'Our big day' });
      },
    });
    renderAt('/admin/w1/account/look');
    const box = await screen.findByLabelText('Shown at the top of the admin, on every screen');
    expect(box).toHaveAttribute('placeholder', 'Alex & Blair');
    await userEvent.type(box, 'Our big day');
    expect(body).toBeUndefined();
    await userEvent.tab();
    await waitFor(() => expect(body).toEqual({ name: 'Our big day' }));
  });
});

describe('Overview', () => {
  it('Plan has the planning dashboard (moved from Home): tasks, who has them, payments and budget, each with its chart', async () => {
    const doc = (data: unknown) => () => json(200, { data, version: 1 });
    mockApi({
      '/api/a/w/w1/planner/doc/checklist': doc({
        tasks: [
          { id: 't1', text: 'Book the venue', before: 400, done: true, note: '', legal: false, owner: 'p1' },
          { id: 't2', text: 'Send save the dates', before: 300, done: false, note: '', legal: false, owner: 'p1' },
          { id: 't3', text: 'Final numbers to caterer', before: 14, done: false, note: '', legal: false, owner: '' },
        ],
      }),
      '/api/a/w/w1/planner/doc/budget': doc({ total: 30000, guests: 0, lines: [{ category: 'Venue', item: 'Venue hire', estimate: 10000, quote: 12000, paid: 5000, due: '2027-01-10', vendor: '', note: '', payer: '', perHead: 0 }] }),
      '/api/a/w/w1/planner/doc/vendors': doc({ list: [] }),
      '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, focus: 'wedding' }),
    });
    renderAt('/admin/w1/wedding/planner');
    expect(await screen.findByRole('region', { name: 'Planning dashboard' }, { timeout: 8000 })).toBeInTheDocument();
    const tasks = await screen.findByRole('region', { name: 'Planning tasks' }, { timeout: 8000 });
    expect(within(tasks).getByText('33%')).toBeInTheDocument();
    const glance = screen.getByRole('region', { name: 'Key figures' });
    expect(within(glance).getByText('1/3')).toBeInTheDocument();
    expect(within(glance).getByText('1 overdue')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Tasks by person' })).toHaveTextContent(/Alex.*1\/2/);
    expect(screen.getByRole('region', { name: 'Payments' })).toHaveTextContent('$7,000 still to pay');
    expect(screen.getByRole('region', { name: "Who's doing what" })).toHaveTextContent(/Next up.*Send save the dates.*Alex/);
    expect(screen.getByRole('region', { name: 'Budget' })).toHaveTextContent('$5,000 paid · $12,000 committed · $30,000 budget');
  });

  it('Budget (send-24 item 4): the totals first; the rest folded with a one-line summary; the lines by category, each with its count and total', async () => {
    const doc = (data: unknown) => () => json(200, { data, version: 1 });
    const line = (category: string, item: string, quote: number, paid = 0, due = '') => ({ category, item, estimate: 0, quote, paid, due, vendor: '', note: '', payer: '', perHead: 0 });
    mockApi({
      '/api/a/w/w1/planner/doc/budget': doc({ total: 30000, guests: 80, lines: [line('Venue', 'Venue hire', 12000, 5000, '2099-01-10'), line('Flowers', 'Bouquets', 900), line('Venue', 'Chairs', 600)] }),
      '/api/a/w/w1/planner/doc/vendors': doc({ list: [] }),
      '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, focus: 'wedding' }),
    });
    renderAt('/admin/w1/wedding/planner?view=budget');
    const totals = await screen.findByRole('region', { name: 'Totals' }, { timeout: 8000 });
    expect(within(totals).getByText('$13,500')).toBeInTheDocument(); // committed
    // Folded, each with its summary: nothing overdue, so Still owing is folded too.
    for (const [title, line2] of [['Saving up', /what’s still to pay/], ['Your plan', /\$30,000, split by category/], ['What if', /Priced for 80 guests/], ['Where it’s going', /\$13,500 committed/], ['Still owing', /\$[\d,]+/]] as const) {
      const summary = screen.getByText(title, { selector: 'summary span' }).closest('summary')!;
      expect(summary.textContent).toMatch(line2);
      expect((summary.parentElement as HTMLDetailsElement).open, title).toBe(false);
    }
    // The lines, by category: Venue (2 lines) and Flowers, open while there are only a few.
    const lines = screen.getByRole('region', { name: 'Budget lines' });
    const venue = within(lines).getByText('Venue', { selector: 'summary span' }).closest('details')!;
    expect(venue.open).toBe(true);
    expect(venue.querySelector('summary')!.textContent).toMatch(/2 lines · \$12,600 · \$5,000 paid/);
    expect(within(venue).getAllByLabelText('Remove line')).toHaveLength(2);
    expect(within(lines).getByText('Flowers', { selector: 'summary span' }).closest('summary')!.textContent).toMatch(/1 line · \$900/);
  });

  it('Home: the first screen is Next 3 things and Coming up; the rest is folded under More on Home (remembered)', async () => {
    localStorage.clear();
    mockApi({ '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, focus: 'wedding' }) });
    renderAt('/admin/w1/wedding/overview');
    const next = await screen.findByRole('region', { name: 'Next 3 things' });
    expect(within(next).getAllByRole('listitem').length).toBeLessThanOrEqual(3);
    for (const b of within(next).getAllByRole('button')) expect(b.className).toMatch(/min-h-\[44px\]/);
    expect(within(screen.getByRole('region', { name: 'Coming up' })).getByText('The wedding')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Planning dashboard' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Quick actions' })).toBeNull();
    const more = screen.getByText(/^More on Home/).closest('details')!;
    expect(more.open).toBe(false);
    await userEvent.click(screen.getByText(/^More on Home/));
    await waitFor(() => expect(localStorage.getItem('wp.admin.home.w1')).toBe('open'));
  });

  it('every other page has a way back to its overview', async () => {
    mockApi({ '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, focus: 'wedding' }) });
    renderAt('/admin/w1/wedding/texts');
    // "← Home" (and the menu's Home) both go to the wedding's overview.
    const homes = await screen.findAllByRole('link', { name: 'Home' });
    expect(homes.length).toBeGreaterThanOrEqual(2);
    for (const h of homes) expect(h).toHaveAttribute('href', '/admin/w1/wedding/overview');
  });

  it("an event's overview: replies, its figures, Next 3 things and latest replies", async () => {
    mockApi({ '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, focus: 'wedding' }) });
    renderAt('/admin/w1/wedding/overview');
    // Counted in guests, as the guest list counts them (coming + can't come + still to reply = everyone).
    expect(await screen.findByRole('heading', { name: '3 of 4 guests have replied' })).toBeInTheDocument();
    expect(screen.getByText('4 guests on 3 invitations')).toBeInTheDocument();
    expect(screen.getByText('138 days to the wedding')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Coming\s*2\s*guests/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Still to reply\s*1\s*guests/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Can’t come\s*1\s*guests/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Replies' })).toHaveTextContent('75%');
    // The overview is the main page: no way "back" from it.
    expect(screen.queryByRole('link', { name: 'The wedding overview' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Next 3 things' })).toBeInTheDocument();
    expect(screen.getByText('Casey Lund')).toBeInTheDocument(); // in More on Home
    // Every portal a tap away, as its person sees it.
    expect(await screen.findByText('See what everyone else sees')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /The invitation.*Preview/ })).toHaveAttribute('href', '/w/alex-and-blair/?preview=1');
  });

  it('Account → Overview is the setup home: what to set up, plan, who signs in, backups, and each event as a card', async () => {
    mockApi();
    renderAt('/admin/w1/account/overview?all=1');
    expect(await screen.findByRole('heading', { name: 'Your wedding admin' })).toBeInTheDocument();
    const setup = screen.getByRole('region', { name: 'Setting up' });
    for (const t of ['Your names and the date', 'Your guests', 'Texting', 'Add your partner or a helper', 'Keep it private']) expect(within(setup).getByText(t)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Your plan/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Backups/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /guests have replied/ })).toBeNull(); // figures are in each event
    await userEvent.click(within(screen.getByRole('region', { name: 'Your events' })).getByRole('button', { name: /Recovery brunch/ }));
    expect(location).toBe('/admin/w1/brunch/overview');
  });

  it('adding an event beyond the plan offers the add-on instead of an error', async () => {
    mockApi({
      '/api/a/w/w1/events': (init) =>
        init?.method === 'POST'
          ? json(402, { error: { code: 'upgrade', feature: 'extraEvent', message: 'Your plan includes 2 events.' } })
          : json(200, { timezone: 'Australia/Sydney', events: [] }),
    });
    renderAt('/admin/w1/account/overview?all=1');
    await userEvent.click(await screen.findByRole('button', { name: '+ Add an event' }));
    await userEvent.type(await screen.findByPlaceholderText('Recovery brunch'), 'Welcome drinks');
    await userEvent.click(screen.getByRole('button', { name: 'Add event' }));
    expect(await screen.findByText(/Another event/)).toBeInTheDocument();
    expect(screen.queryByText('Your plan includes 2 events.')).toBeNull(); // the card, not an error message
  });

  it('Needs you buttons go straight to the fix', async () => {
    mockApi();
    renderAt('/admin/w1/account/overview?all=1');
    await userEvent.click(await screen.findByRole('button', { name: 'See who' }));
    expect(location).toBe('/admin/w1/wedding/guests?filter=awaiting');
    expect(await screen.findByText('Jo Banks')).toBeInTheDocument();
    expect(screen.queryByText('Robin Hart')).not.toBeInTheDocument();
  });
});

describe('Guests', () => {
  it('lists invitations with status pills, answers and diet; title counts guests and invitations', async () => {
    mockApi();
    renderAt('/admin/w1/wedding/guests?show=all');
    expect(await screen.findByRole('heading', { name: '4 guests on 3 invitations' })).toBeInTheDocument();
    const row = screen.getByText('Robin Hart').closest('[role=row]') as HTMLElement;
    expect(within(row).getAllByText('Attending')).toHaveLength(2);
    expect(within(row).getByText('Sam is coeliac')).toBeInTheDocument();
    expect(within(row).getByText('2/2 · T2')).toBeInTheDocument();
    expect(within(row).getByText('Yes')).toBeInTheDocument(); // swim answer
    expect(screen.getAllByText('No mobile').length).toBeGreaterThan(0);
  });

  it('save the date cards (send-24 item 3): with the setting on, each invitation has a tick; it saves, and is gone with the setting off', async () => {
    const all = { texts: true, photos: true, party: true, seating: true, extraEvent: true, nightBefore: true, thankYou: true, saveTheDate: true };
    const sent: { path: string; body: unknown }[] = [];
    const received = new Set<string>();
    mockApi({
      '/api/a/w/w1/overview': () => json(200, { ...overviewFixture, tools: { chosen: all, on: all, textsBought: true, credits: 0 } }),
      // The list after a save (the page reloads it): what was saved.
      '/api/a/w/w1/guests': () => json(200, { events, guests: guests.map((g) => ({ ...g, saveTheDateAt: received.has(g.id) ? '2027-01-02T00:00:00.000Z' : null })) }),
      ...Object.fromEntries(guests.map((g) => [`/api/a/w/w1/guests/${g.id}/save-the-date`, (init?: RequestInit) => {
          sent.push({ path: g.id, body: JSON.parse(String(init?.body)) });
          received.add(g.id);
          return json(200, { saveTheDateAt: '2027-01-02T00:00:00.000Z' });
        }])),
    });
    renderAt('/admin/w1/wedding/guests?show=all');
    await screen.findByText('Robin Hart');
    expect(screen.getByRole('columnheader', { name: 'Save the date' })).toBeInTheDocument();
    const tickBox = screen.getByRole('checkbox', { name: 'Save the date received: Robin Hart' });
    expect(tickBox).not.toBeChecked();
    await userEvent.click(tickBox);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Save the date received: Robin Hart' })).toBeChecked());
    expect(sent).toEqual([{ path: guests.find((g) => g.people[0]?.name === 'Robin Hart')!.id, body: { received: true } }]);
  });

  it('save the date cards: no column while the setting is off', async () => {
    mockApi();
    renderAt('/admin/w1/wedding/guests?show=all');
    await screen.findByText('Robin Hart');
    expect(screen.queryByRole('columnheader', { name: 'Save the date' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /^Save the date received/ })).toBeNull();
  });

  it('search and filters combine, show the count, and live in the address bar', async () => {
    mockApi();
    renderAt('/admin/w1/wedding/guests?show=all');
    await screen.findByText('Robin Hart');
    // The secondary filters are folded under one Filters button on a computer too (send-24 item 2).
    expect(screen.queryByLabelText('Mobile')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    await userEvent.selectOptions(screen.getByLabelText('Mobile'), 'has');
    // Invitations shown, and the guests on them (as the overview counts them).
    expect(screen.getByText(/^2 of 3 invitations · \d+ guests$/)).toBeInTheDocument();
    expect(location).toContain('mob=has');
    // Folded again, the button says how many are on.
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.queryByLabelText('Mobile')).toBeNull();
    expect(screen.getByRole('button', { name: /^Filters \(1\)/ })).toHaveAttribute('aria-expanded', 'false');
    await userEvent.type(screen.getByLabelText('Search name or mobile'), 'casey');
    expect(screen.queryByText('Robin Hart')).not.toBeInTheDocument();
    expect(screen.getByText('Casey Lund')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText(/^3 invitations · \d+ guests$/)).toBeInTheDocument();
  });

  it('Select: tick guests and set their side, how they know you and a circle in one go', async () => {
    const calls = mockApi({ '/api/a/w/w1/guests/bulk': () => json(200, { updated: 2 }) });
    renderAt('/admin/w1/wedding/guests?show=all');
    await screen.findByText('Robin Hart');
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));
    await userEvent.click(screen.getByText('Robin Hart'));
    await userEvent.click(screen.getByText('Jo Banks'));
    expect(screen.getByText('2 ticked')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull(); // ticking doesn't open the guest
    await userEvent.selectOptions(screen.getByLabelText('Side for the ticked guests'), 'p1');
    await userEvent.selectOptions(screen.getByLabelText('How the ticked guests know you'), 'friend_uni');
    await userEvent.type(screen.getByLabelText('Add a circle to the ticked guests'), 'Uni crew');
    await userEvent.click(screen.getByRole('button', { name: 'Set for 2 guests' }));
    const post = calls.find((c) => c.path === '/api/a/w/w1/guests/bulk')!;
    expect(JSON.parse(String(post.init!.body))).toEqual({ ids: ['g1', 'g2'], side: 'p1', relation: 'friend_uni', addCircles: ['Uni crew'] });
    expect(await screen.findByRole('status')).toHaveTextContent('Saved for 2 guests');
  });

  it('opens the drawer; editing a reply sends If-Match and shows Saved', async () => {
    const g1 = guests[0]!;
    const calls = mockApi({
      '/api/a/w/w1/guests/g1/rsvp': () => json(200, detailOf({ ...g1, version: 4, rsvp: { ...g1.rsvp, brunch: { ...g1.rsvp.brunch!, attending: false } } })),
    });
    renderAt('/admin/w1/wedding/guests?show=all&g=g1');
    const drawer = await screen.findByRole('dialog', { name: 'Guest: Robin Hart' });
    const brunch = within(drawer).getByRole('group', { name: 'Recovery brunch' });
    await userEvent.click(within(brunch).getByRole('button', { name: 'Declined' }));
    const put = calls.find((c) => c.path === '/api/a/w/w1/guests/g1/rsvp')!;
    expect(new Headers(put.init!.headers).get('If-Match')).toBe('3');
    expect(JSON.parse(String(put.init!.body))).toEqual({ events: { brunch: { attending: false } } });
    expect(await screen.findByRole('status')).toHaveTextContent('Saved');
    expect(within(brunch).getByRole('button', { name: 'Declined' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a clash with another edit says so and reloads', async () => {
    let n = 0;
    mockApi({
      '/api/a/w/w1/guests/g2': () => json(200, detailOf({ ...guests[1]!, version: 1 + n++ })),
      '/api/a/w/w1/guests/g2/rsvp': () => json(409, { error: { code: 'conflict', message: 'Updated elsewhere, reloaded.' } }),
    });
    renderAt('/admin/w1/wedding/guests?show=all&g=g2');
    const drawer = await screen.findByRole('dialog', { name: 'Guest: Jo Banks' });
    await userEvent.click(within(within(drawer).getByRole('group', { name: 'The wedding' })).getByRole('button', { name: 'Attending' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Updated elsewhere, reloaded.');
    await waitFor(() => expect(n).toBeGreaterThanOrEqual(2));
  });

  it('shows the personal link and text history; no mobile is called out', async () => {
    mockApi();
    renderAt('/admin/w1/wedding/guests?show=all&g=g2');
    const drawer = await screen.findByRole('dialog', { name: 'Guest: Jo Banks' });
    expect(within(drawer).getByText(/\/w\/alex-and-blair\/\?g=/)).toBeInTheDocument();
    expect(within(drawer).getByText('No mobile, so this guest will not receive any texts.')).toBeInTheDocument();
    expect(within(drawer).getByText('Nothing sent yet.')).toBeInTheDocument();
  });

  it('previews every page this guest gets, in preview mode', async () => {
    mockApi();
    renderAt('/admin/w1/wedding/guests?show=all&g=g2');
    const drawer = await screen.findByRole('dialog', { name: 'Guest: Jo Banks' });
    const hrefs = within(drawer).getAllByRole('link').map((a) => a.getAttribute('href') ?? '');
    expect(hrefs.some((h) => /^\/w\/alex-and-blair\/\?g=[^&]+&preview=1$/.test(h))).toBe(true);
    expect(hrefs.some((h) => /^\/w\/alex-and-blair\/tomorrow\/\w+\?g=[^&]+&preview=1$/.test(h))).toBe(true);
    expect(hrefs.some((h) => /^\/w\/alex-and-blair\/photos\?g=[^&]+&preview=1$/.test(h))).toBe(true);
  });

  it('Escape closes the drawer and clears it from the address bar', async () => {
    mockApi();
    renderAt('/admin/w1/wedding/guests?show=all&g=g1');
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(location).toBe('/admin/w1/wedding/guests?show=all');
  });
});

describe('guest filters (pure)', () => {
  const run = (s: Record<string, string>) => applyFilters(guests, events, { filter: 'all', q: '', ...s }).map((g) => g.people[0]!.name);
  it('quick filters and dropdowns', () => {
    expect(run({ filter: 'awaiting' })).toEqual(['Jo Banks']);
    expect(run({ filter: 'attending:brunch' })).toEqual(['Robin Hart']);
    expect(run({ filter: 'declined' })).toEqual(['Casey Lund']);
    expect(run({ filter: 'answer:brunch:swim' })).toEqual(['Robin Hart']);
    expect(run({ inv: 'wedding' })).toEqual(['Jo Banks']);
    expect(run({ inv: 'all' })).toEqual(['Casey Lund', 'Robin Hart']);
    expect(run({ diet: 'serious' })).toEqual(['Robin Hart']);
    expect(run({ diet: 'none' })).toEqual(['Casey Lund', 'Jo Banks']);
    expect(run({ seat: 'no' })).toEqual(['Casey Lund', 'Jo Banks']);
    expect(run({ size: '2' })).toEqual(['Robin Hart']);
    expect(run({ sort: 'za' })).toEqual(['Robin Hart', 'Jo Banks', 'Casey Lund']);
    expect(run({ side: 'none' })).toEqual(['Casey Lund', 'Jo Banks', 'Robin Hart']);
    expect(run({ side: 'p1' })).toEqual([]);
    expect(applyFilters(guests.map((g) => (g.id === 'g2' ? { ...g, side: 'p1' as const, relation: 'work', circles: ['Acme work'] } : g)), events, { filter: 'all', q: '', circle: 'acme WORK', rel: 'work', side: 'p1' }).map((g) => g.id)).toEqual(['g2']);
  });
  it('searches names and mobile digits in any format', () => {
    expect(run({ q: 'sam' })).toEqual(['Robin Hart']);
    expect(run({ q: '0412 000 003' })).toEqual(['Casey Lund']);
    expect(run({ q: '412000001' })).toEqual(['Robin Hart']);
  });
});

describe('guest pages tab', () => {
  const pages = {
    version: 5,
    slug: 'alex-and-blair',
    theme: 'Cream & Sage',
    events: [{ key: 'wedding', name: 'The wedding' }, { key: 'brunch', name: 'Recovery brunch' }],
    invitation: { rsvpBy: 'Kindly reply by 1 May', seal: 'Sandstone' },
    guides: {
      wedding: { style: 'reception', date: 'Saturday 6 March', runsheet: [{ t: '4:00pm', what: 'Ceremony', where: 'Garden' }], contacts: [], menu: [], faq: [] },
      brunch: { style: 'dayout', date: 'Sunday 7 March', bring: ['Hat'], runsheet: [], contacts: [] },
    },
    texts: { 'inv.dyn.greetAnon': 'Dear Guest' },
    samples: [
      { token: 'T'.repeat(22), label: 'Robin Hart & Sam Hart', invited: ['wedding', 'brunch'] },
      { token: 'U'.repeat(22), label: 'Jo Banks', invited: ['wedding'] },
    ],
  };

  it('Setup: the invitation lives in the first event; every event has its details, timeline, night-before and photo pages', async () => {
    mockApi({ '/api/a/w/w1/pages': () => json(200, pages) });
    renderAt('/admin/w1/wedding/pages');
    expect(await screen.findByRole('heading', { name: 'Your invitation' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Event: The wedding. Change event' })).toBeInTheDocument();
    for (const name of ['Invitation', 'Details', 'Timeline', 'Night-before page', 'Photo page']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    // On a phone (and in tests) the preview opens full screen from its own button.
    await userEvent.click(screen.getByRole('button', { name: /^Preview/ }));
    expect(screen.getByTitle('Guest page preview')).toHaveAttribute('src', '/w/alex-and-blair/?preview=1');
    // The preview can be seen as guests will on a laptop or desktop too.
    await userEvent.click(screen.getByRole('radio', { name: 'Laptop' }));
    expect(screen.getByRole('radio', { name: 'Laptop' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Photo page' }));
    expect(screen.getByTitle('Guest page preview')).toHaveAttribute('src', '/w/alex-and-blair/photos/wedding?preview=1');
    await userEvent.click(screen.getByRole('button', { name: /^Event: / }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Your events' })).getByRole('button', { name: /^Recovery brunch/ }));
    expect(await screen.findByRole('button', { name: 'Event: Recovery brunch. Change event' })).toBeInTheDocument();
    expect(await screen.findByText('Recovery brunch · Invitation')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Invitation' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Night-before page' }));
    // Another event's page starts fresh: its preview opens from its own button.
    await userEvent.click(screen.getByRole('button', { name: /^Preview/ }));
    // A stand-in guest by default; only guests invited to the brunch can be picked for its guide.
    expect(screen.getByTitle('Guest page preview')).toHaveAttribute('src', '/w/alex-and-blair/tomorrow/brunch?preview=1');
    expect(screen.getByRole('option', { name: 'A sample guest' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Jo Banks' })).toBeNull();
    // Set up like the invitation: the essentials first, then each part as a card with what's in it; tapping opens it.
    expect(screen.getByRole('heading', { name: 'The essentials' })).toBeInTheDocument();
    expect(screen.getByLabelText('Date line')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Extras' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /What to bring\s*Hat/ }));
    expect(screen.getByDisplayValue('Hat')).toBeInTheDocument();
  });

  it('saves by itself after typing, with the version, and says so', async () => {
    let body: unknown;
    let ifMatch = '';
    const calls = mockApi({
      '/api/a/w/w1/pages': (init) => {
        if (init?.method === 'PUT') {
          body = JSON.parse(String(init.body));
          ifMatch = new Headers(init.headers).get('If-Match') ?? '';
          return json(200, { ...pages, version: 6, invitation: { ...pages.invitation, rsvpBy: 'Reply by 2 May' } });
        }
        return json(200, pages);
      },
    });
    renderAt('/admin/w1/wedding/pages');
    await userEvent.click(await screen.findByRole('button', { name: /^2\s*The essentials/ }));
    const field = await screen.findByLabelText('Reply-by line');
    await userEvent.clear(field);
    await userEvent.type(field, 'Reply by 2 May');
    await waitFor(() => expect(calls.filter((c) => c.init?.method === 'PUT')).toHaveLength(1), { timeout: 3000 });
    expect(ifMatch).toBe('5');
    expect(body).toEqual({ invitation: { rsvpBy: 'Reply by 2 May', seal: 'Sandstone' } });
    expect(await screen.findByText('All changes saved')).toBeInTheDocument();
  });

  it('the invitation: rolled up into steps that say what’s set; each opens on a tap, and each extra opens on Change', async () => {
    mockApi({ '/api/a/w/w1/pages': () => json(200, pages) });
    renderAt('/admin/w1/wedding/pages');
    // Rolled up: each step's title and what's set now, nothing open.
    const essentials = await screen.findByRole('button', { name: /^2\s*The essentials/ });
    expect(essentials).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /^1\s*Design it your way/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Reply-by line')).toBeNull();
    await userEvent.click(essentials);
    expect(screen.getByLabelText('Reply-by line')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^3\s*Extras/ }));
    const music = screen.getByRole('button', { name: /^Music\s*No music/ });
    expect(screen.queryByLabelText(/^Music link/)).toBeNull(); // folded away until wanted
    await userEvent.click(music);
    expect(screen.getByLabelText(/^Music link/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Envelope and seal\s*Sandstone seal/ })).toBeInTheDocument();
  });

  it('every word: grouped by section; a changed sentence shows what it was, and Reset brings it back', async () => {
    mockApi({ '/api/a/w/w1/pages': () => json(200, { ...pages, texts: { 'inv.dyn.greetAnon': 'Hello friend' } }) });
    renderAt('/admin/w1/wedding/pages');
    // Rolled up, it says what's changed; opened, the wording reads as guests see it.
    const everyWord = await screen.findByRole('button', { name: /Every word guests read\s*1 changed · [1-9]\d* sentences.*Open$/ });
    await userEvent.click(everyWord);
    expect(everyWord).toHaveTextContent(/Close$/);
    await userEvent.click(screen.getByLabelText(/Changed only \(1\)/));
    expect(await screen.findByText('Hello friend')).toBeInTheDocument();
    expect(screen.getByText(/^Was: /)).toBeInTheDocument(); // the original shows only once changed
    // Tap the sentence to change it.
    await userEvent.click(screen.getByRole('button', { name: 'Change: Hello friend' }));
    expect(screen.getByDisplayValue('Hello friend')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Hello friend')).toBeNull();
  });
});

describe('SMS messages tab', () => {
  const camp = (over: Record<string, unknown>) => ({
    key: 'k', body: 'Hi {first}', mode: 'auto', enabled: true, trigger: 'invitation_created', audience: { all: true }, audienceLabel: 'Everyone with a mobile',
    excluded: [], custom: false, version: 2, count: 3, slots: [], ...over,
  });
  const texts = {
    live: true, sender: '+61400000999', paused: false, adminMobile: '+61400000001', timezone: 'Australia/Sydney', quiet: { start: 8, end: 20 },
    events: [{ key: 'wedding', name: 'The wedding' }],
    audiences: [{ key: '{"all":true}', label: 'Everyone with a mobile', audience: { all: true } }],
    presets: [],
    people: [{ id: 'g1', name: 'Robin Hart', phone: true, optOut: false }, { id: 'g2', name: 'Jo Banks', phone: false, optOut: false }],
    campaigns: [
      camp({ id: 'c1', name: 'Invitation' }),
      camp({ id: 'c2', name: 'Reminder', mode: 'dates', trigger: null, slots: [{ id: 's1', sendAt: '2027-06-18T00:00:00.000Z', status: 'pending', error: null }] }),
    ],
    inbox: [{ id: 'i1', at: '2026-10-02T08:00:00.000Z', name: 'Robin Hart', body: 'Yes!', action: 'Marked attending', handled: true }],
    history: [],
  };
  const estimate = { count: 1, ids: ['g1'], parts: 1, costCents: 2, sample: 'Hi Robin', quiet: false };

  it('shows autopilot count, the next send and replies', async () => {
    mockApi({ '/api/a/w/w1/texts': () => json(200, texts) });
    renderAt('/admin/w1/wedding/texts');
    expect(await screen.findByRole('heading', { name: '2 texts sending themselves' })).toBeInTheDocument();
    expect(screen.getByText(/Next: Reminder, 18 Jun/)).toBeInTheDocument();
    expect(screen.getByText('“Yes!”')).toBeInTheDocument();
    expect(screen.getByText('Marked attending')).toBeInTheDocument();
  });

  it("groups messages by stage; + Add a reminder creates one for this event's guests still to reply", async () => {
    let created: { name: string; audience: unknown; body?: string } | null = null;
    const withReplyGroup = { ...texts, audiences: [...texts.audiences, { key: 'r', label: 'Still to reply', audience: { awaitingAny: true, invitedBefore: true } }] };
    mockApi({
      '/api/a/w/w1/texts': (init) => {
        if (init?.method === 'POST') {
          created = JSON.parse(String(init.body));
          return json(200, { id: 'c9' });
        }
        return json(200, withReplyGroup);
      },
      '/api/a/w/w1/texts/c9/estimate': () => json(200, estimate),
    });
    renderAt('/admin/w1/wedding/texts');
    expect(await screen.findByRole('heading', { name: 'Invitations & reminders' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Add a reminder' }));
    // Inside the wedding's section: a reminder for the wedding's guests still to reply.
    await waitFor(() => expect(created).toMatchObject({ name: 'Reminder 1 · The wedding', audience: { awaitingAny: true, invitedBefore: true, invitedTo: 'wedding' } }));
    expect(created!.body).toMatch(/{link}/);
  });

  it('the autopilot switch saves with the version', async () => {
    let patch: { body: unknown; ifMatch: string | null } | null = null;
    mockApi({
      '/api/a/w/w1/texts': () => json(200, texts),
      '/api/a/w/w1/texts/c1': (init) => {
        patch = { body: JSON.parse(String(init!.body)), ifMatch: new Headers(init!.headers).get('If-Match') };
        return json(200, { ok: true, version: 3 });
      },
    });
    renderAt('/admin/w1/wedding/texts');
    await userEvent.click(await screen.findByRole('switch', { name: 'Send automatically: Invitation' }));
    await waitFor(() => expect(patch).toEqual({ body: { enabled: false }, ifMatch: '2' }));
  });

  it('opening a message shows the live phone preview; Send now needs a second tap', async () => {
    const calls = mockApi({
      '/api/a/w/w1/texts': () => json(200, texts),
      '/api/a/w/w1/texts/c1/estimate': () => json(200, estimate),
      '/api/a/w/w1/texts/c1/send': () => json(200, { queued: 1, sent: 1, failed: 0 }),
    });
    renderAt('/admin/w1/wedding/texts');
    await userEvent.click(await screen.findByRole('button', { name: /^When invited/ }));
    expect(await screen.findByText('Hi Robin')).toBeInTheDocument();
    expect(screen.getByText('About $0.02')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(calls.some((c) => c.path.endsWith('/send'))).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Tap again to send to 1 now' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/a/w/w1/texts/c1/send')).toBe(true));
    expect(await screen.findByText('Sent to 1 guest')).toBeInTheDocument();
  });

  it('Send now from the couple’s own phone says how many are ready (it said “Nobody to send to”; nightly 31 Dec 2026)', async () => {
    mockApi({
      '/api/a/w/w1/texts': () => json(200, texts),
      '/api/a/w/w1/texts/c1/estimate': () => json(200, estimate),
      '/api/a/w/w1/texts/c1/send': () => json(200, { queued: 0, sent: 0, failed: 0, email: { queued: 0, sent: 0, failed: 0, waiting: 0 }, phone: 3 }),
    });
    renderAt('/admin/w1/wedding/texts');
    await userEvent.click(await screen.findByRole('button', { name: /^When invited/ }));
    expect(await screen.findByText('About $0.02')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Tap again to send to 1 now' }));
    expect(await screen.findByText('3 ready to send from your phone')).toBeInTheDocument();
    expect(screen.queryByText('Nobody to send to')).toBeNull();
  });
});

describe('SMS setup tab', () => {
  const settings = {
    version: 7, live: true, sender: '0400 000 999', adminMobile: '0400 000 001', paused: false, dailyCap: 500, quietStart: 8, quietEnd: 20,
    optOutFooter: 'Reply STOP to opt out', replies: { yes: 'Yay {first}', no: 'Sad {first}', multi: 'Both {first}' }, rateX100: 176, timezone: 'Australia/Sydney',
    plan: [{ name: 'Invitation', detail: '20 guests · 40 credits', costCents: 70, auto: true }], planTotalCents: 70,
  };

  it('shows live status and cost; Pause all texts saves straight away with the version', async () => {
    let put: unknown;
    mockApi({
      '/api/a/w/w1/settings': (init) => {
        if (init?.method === 'PUT') {
          put = { body: JSON.parse(String(init.body)), v: new Headers(init.headers).get('If-Match') };
          return json(200, { ...settings, version: 8, paused: true });
        }
        return json(200, settings);
      },
    });
    renderAt('/admin/w1/account/texts');
    expect(await screen.findByText('Texts are live')).toBeInTheDocument();
    expect(screen.getByText(/about \$0\.70 for everything planned/)).toBeInTheDocument(); // each step says what's set
    await userEvent.click(screen.getByRole('button', { name: 'Pause all texts' }));
    await waitFor(() => expect(put).toEqual({ body: { paused: true }, v: '7' }));
    expect(await screen.findByText('All texts are paused')).toBeInTheDocument();
  });

  it('other edits wait for Save, and only changed fields are sent', async () => {
    let body: unknown;
    mockApi({
      '/api/a/w/w1/settings': (init) => {
        if (init?.method === 'PUT') body = JSON.parse(String(init.body));
        return json(200, settings);
      },
    });
    renderAt('/admin/w1/account/texts');
    await userEvent.click(await screen.findByRole('button', { name: /Automatic replies/ })); // the step opens on Change
    const yes = screen.getByLabelText('When they reply YES');
    await userEvent.clear(yes);
    await userEvent.type(yes, 'Hooray');
    expect(body).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(body).toEqual({ replies: { yes: 'Hooray' } }));
  });
});

describe('seating tab', () => {
  const T1 = '11111111-1111-4111-8111-111111111111';
  const seating = {
    version: 4, published: null, event: { key: 'wedding', name: 'The wedding' }, events: [{ key: 'wedding', name: 'The wedding' }], aspect: '4 / 3', planImg: '',
    tables: [{ id: T1, name: '1', shape: 'round', dir: 'h', len: 40, x: 30, y: 30, seats: 4 }],
    areas: [{ label: 'Dance floor', x: 50, y: 50, w: 20, h: 15 }],
    people: [
      { id: 'p1', invitationId: 'g1', name: 'Robin Hart', party: '', diet: 'Nut allergy', meal: { e: '', m: '', d: '' }, tableId: T1, coming: true },
      { id: 'p2', invitationId: 'g1', name: 'Sam Hart', party: '', diet: '', meal: { e: '', m: '', d: '' }, tableId: null, coming: true },
      { id: 'p3', invitationId: 'g2', name: 'Jo Banks', party: '', diet: '', meal: { e: '', m: '', d: '' }, tableId: null, coming: false },
    ],
  };

  it('shows who is seated; tapping a table then a guest seats them; Save sends it with the version', async () => {
    let saved: { body: { seats: Record<string, string | null> }; v: string | null } | null = null;
    mockApi({
      '/api/a/w/w1/seating': (init) => {
        if (init?.method === 'PUT') {
          saved = { body: JSON.parse(String(init.body)), v: new Headers(init.headers).get('If-Match') };
          return json(200, { ...seating, version: 5, people: seating.people.map((p) => (p.id === 'p2' ? { ...p, tableId: T1 } : p)) });
        }
        return json(200, seating);
      },
    });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' })); // the plan opens to look at; Edit seating to change it
    expect(await screen.findByRole('heading', { name: '1 of 3 guests seated' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Table 1, 1 of 4' }));
    expect(screen.getAllByText('Nut allergy').length).toBeGreaterThan(0); // who sits there, with their diet (and on the caterer's printout)
    await userEvent.click(screen.getByRole('button', { name: 'Sam Hart' }));
    expect(screen.getByRole('heading', { name: '2 of 3 guests seated' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save seating' }));
    await waitFor(() => expect(saved?.v).toBe('4'));
    expect(saved!.body.seats).toEqual({ p1: T1, p2: T1, p3: null });
    expect(await screen.findByText('Saved. Publish when you want guests to see it.')).toBeInTheDocument();
  });

  it('each guest can be put in exactly the seat you choose (swapping with whoever sat there); Save sends the chairs', async () => {
    let body: { seats: Record<string, string | null>; chairs: Record<string, number> } | null = null;
    mockApi({
      '/api/a/w/w1/seating': (init) => {
        if (init?.method === 'PUT') body = JSON.parse(String(init.body));
        return json(200, seating);
      },
    });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' }));
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Table 1, 1 of 4' }));
    // Robin starts in seat 1; move them to seat 3, then put Sam in the empty seat 1.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Seat for Robin Hart' }), '3');
    expect(screen.getByRole('combobox', { name: 'Seat for Robin Hart' })).toHaveValue('3');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Seat someone in seat 1' }), 'p2');
    expect(screen.getByRole('button', { name: 'Table 1, 2 of 4' })).toBeInTheDocument();
    // Robin takes Sam's seat: they swap.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Seat for Robin Hart' }), '1');
    expect(screen.getByRole('combobox', { name: 'Seat for Sam Hart' })).toHaveValue('3');
    await userEvent.click(screen.getByRole('button', { name: 'Save seating' }));
    await waitFor(() => expect(body?.chairs).toEqual({ p1: 1, p2: 3 }));
    expect(body!.seats).toMatchObject({ p1: T1, p2: T1 });
  });

  it('tapping a table opens it big, seat by seat: choose who sits in each seat, shuffle with up and down, then back to the room', async () => {
    mockApi({ '/api/a/w/w1/seating': () => json(200, seating) });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Table 1, 1 of 4' }));
    const big = screen.getByRole('dialog', { name: 'Table 1, seat by seat' });
    expect(within(big).getByRole('button', { name: 'Seat 1: Robin Hart' })).toBeInTheDocument();
    await userEvent.click(within(big).getByRole('button', { name: 'Change who sits where' }));
    await userEvent.click(within(big).getByRole('button', { name: 'Seat 3: empty' }));
    await userEvent.selectOptions(within(big).getByRole('combobox', { name: 'Who sits in seat 3' }), 'p2');
    expect(within(big).getByRole('button', { name: 'Seat 3: Sam Hart' })).toBeInTheDocument();
    await userEvent.click(within(big).getByRole('button', { name: 'Move Sam Hart up a seat' }));
    expect(within(big).getByRole('button', { name: 'Seat 2: Sam Hart' })).toBeInTheDocument();
    // The chair arrangement can change here too: one more seat.
    await userEvent.click(within(big).getByRole('button', { name: 'One seat more' }));
    expect(within(big).getByRole('button', { name: 'Seat 5: empty' })).toBeInTheDocument();
    await userEvent.click(within(big).getByRole('button', { name: 'Back to the room' }));
    expect(screen.queryByRole('dialog', { name: 'Table 1, seat by seat' })).toBeNull();
    expect(screen.getByRole('heading', { name: '2 of 3 guests seated' })).toBeInTheDocument();
  });

  it('a table can be given its size in metres, and the room its real size', async () => {
    let body: { aspect: string; tables: { size: number | null }[] } | null = null;
    mockApi({
      '/api/a/w/w1/seating': (init) => {
        if (init?.method === 'PUT') body = JSON.parse(String(init.body));
        return json(200, seating);
      },
    });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Table settings' }));
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Table 1, 1 of 4' }));
    const size = screen.getByLabelText('Diameter (m)');
    await userEvent.type(size, '2.4');
    fireEvent.blur(size);
    await userEvent.click(screen.getByRole('tab', { name: 'Room size & shape' }));
    await userEvent.selectOptions(screen.getByLabelText('Room size'), 'm');
    expect(screen.getByLabelText('Width (m)')).toHaveValue(20);
    await userEvent.click(screen.getByRole('button', { name: 'Save seating' }));
    await waitFor(() => expect(body?.aspect).toBe('20 / 15 m'));
    expect(body!.tables[0]!.size).toBe(2.4);
  });

  it('opens to look at (nothing moves); Edit seating opens the tools, and a bigger room is saved with the plan', async () => {
    let body: { aspect: string } | null = null;
    mockApi({
      '/api/a/w/w1/seating': (init) => {
        if (init?.method === 'PUT') body = JSON.parse(String(init.body));
        return json(200, seating);
      },
    });
    renderAt('/admin/w1/wedding/seating');
    const edit = await screen.findByRole('button', { name: 'Change seat allocation' });
    expect(screen.queryByRole('button', { name: 'Auto-seat the rest' })).toBeNull();
    expect(screen.queryByLabelText('Room size')).toBeNull();
    expect(screen.getByRole('button', { name: 'Seating PDF' })).toBeInTheDocument();
    await userEvent.click(edit);
    await userEvent.click(screen.getByRole('tab', { name: 'Room size & shape' })); // the tools come in three tabs
    await userEvent.selectOptions(screen.getByLabelText('Room size'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Save seating' }));
    await waitFor(() => expect(body?.aspect).toBe('4 / 3 x2'));
    await userEvent.click(screen.getByRole('button', { name: 'Done editing' }));
    expect(screen.getByRole('button', { name: 'Change seat allocation' })).toBeInTheDocument();
  });

  it('concept plan: before replies, Auto-seat places everyone on the list (pencilled in); Only those who said yes leaves the rest waiting', async () => {
    mockApi({ '/api/a/w/w1/seating': () => json(200, seating) });
    renderAt('/admin/w1/wedding/seating');
    expect(await screen.findByRole('region', { name: 'Seating stage' })).toHaveTextContent('Concept plan');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' }));
    expect(screen.getByRole('radio', { name: 'Everyone invited (concept plan)' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Auto-seat the rest' }));
    expect(screen.getByRole('heading', { name: '3 of 3 guests seated' })).toBeInTheDocument(); // Jo hasn't replied: pencilled in
    expect(screen.getByText(/1 pencilled in/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Only those who said yes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Auto-seat the rest' }));
    expect(screen.getByRole('heading', { name: '2 of 3 guests seated' })).toBeInTheDocument();
    expect(screen.getByText('Waiting for a reply (1)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Jo Banks' })).toBeNull(); // waits until she says yes
  });

  it('as replies come in: says what changed since the last save, fills gaps without moving anyone, and can be marked seen', async () => {
    let seen = false;
    const replies = {
      ...seating,
      stage: { auto: 'replies', chosen: null, sent: true, invited: 4, replied: 3, closed: false, published: false },
      sinceSave: { at: '2026-11-01T00:00:00Z', saidYes: ['Sam Hart'], cantCome: [{ name: 'Lee Park', table: '1' }], newGuests: ['Jo Banks'] },
    };
    mockApi({
      '/api/a/w/w1/seating': () => json(200, replies),
      '/api/a/w/w1/seating/seen': () => {
        seen = true;
        return json(200, { ...replies, sinceSave: null });
      },
    });
    renderAt('/admin/w1/wedding/seating');
    const since = await screen.findByRole('status', { name: 'Since your last save' });
    expect(since).toHaveTextContent('1 said yes (pencilled in → confirmed) · 1 can’t come (seat freed at Table 1) · 1 new guest to place');
    expect(screen.getByRole('region', { name: 'Seating stage' })).toHaveTextContent('Replies coming in');
    await userEvent.click(within(since).getByRole('button', { name: 'Fill gaps with auto-seat' }));
    expect(screen.getByRole('heading', { name: '3 of 3 guests seated' })).toBeInTheDocument(); // Robin stays at Table 1; Sam and Jo join
    await userEvent.click(within(since).getByRole('button', { name: 'Mark as seen' }));
    await waitFor(() => expect(seen).toBe(true));
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Since your last save' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Save seating' })).toBeEnabled(); // the filled-in plan is still there to save
  });

  it('preset rules are on, can be turned off (saved), and auto-seat keeps people kept apart at different tables', async () => {
    let saved: unknown = null;
    const T2 = '22222222-2222-4222-8222-222222222222';
    const two = { ...seating, tables: [...seating.tables, { ...seating.tables[0]!, id: T2, name: '2', x: 60 }], people: seating.people.map((p) => ({ ...p, tableId: null, coming: true, invitationId: p.id })) };
    mockApi({
      '/api/a/w/w1/seating': () => json(200, two),
      '/api/a/w/w1/planner/doc/seat-rules/wedding': (init) => {
        if (init?.method === 'PUT') {
          saved = JSON.parse(String(init.body));
          return json(200, { data: saved, version: 2 });
        }
        return json(200, { data: { pairs: [{ a: 'p1', b: 'p2', kind: 'apart' }] }, version: 1 });
      },
    });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' })); // the plan opens to look at; Edit seating to change it
    await userEvent.click(await screen.findByRole('button', { name: /^The rules \(7 on, 1 of your own\)/ }));
    const invite = screen.getByRole('checkbox', { name: /People invited together sit together/ });
    expect(invite).toBeChecked();
    await waitFor(() => expect(invite).toBeEnabled());
    await userEvent.click(screen.getByRole('checkbox', { name: /Wedding party at the head table/ }));
    await waitFor(() => expect(saved).toMatchObject({ presets: { invite: true, head: false }, pairs: [{ a: 'p1', b: 'p2', kind: 'apart' }] }));
    await userEvent.click(screen.getByRole('button', { name: 'Auto-seat the rest' }));
    expect(screen.getByRole('heading', { name: '3 of 3 guests seated' })).toBeInTheDocument();
    expect(screen.getByText('All good ✓')).toBeInTheDocument(); // Robin and Sam ended up apart
  });

  it('moves someone, or their whole household, to another table; finds a guest by name; numbers the tables', async () => {
    const T2 = '22222222-2222-4222-8222-222222222222';
    const two = {
      ...seating,
      tables: [{ ...seating.tables[0]!, name: '7', y: 60 }, { ...seating.tables[0]!, id: T2, name: '9', x: 60, y: 20 }],
      people: seating.people.map((p) => (p.id === 'p2' ? { ...p, tableId: T1 } : p)),
    };
    mockApi({ '/api/a/w/w1/seating': () => json(200, two) });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' }));
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Table 7, 2 of 4' }));
    // Robin and Sam (one invitation) move together.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Move Robin Hart to another table' }), `all:${T2}`);
    expect(screen.getByRole('button', { name: 'Table 9, 2 of 4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table 7, 0 of 4' })).toBeInTheDocument();
    // Find a guest: where they sit, or that they haven't said yes.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a guest' }), 'sam');
    expect(screen.getByText('Table 9')).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Find a guest' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a guest' }), 'jo');
    expect(screen.getByText('Not seated · not replied yet')).toBeInTheDocument();
    // Numbered row by row: the top table (9) becomes 1.
    await userEvent.click(screen.getByRole('tab', { name: 'Move tables' }));
    await userEvent.click(screen.getByRole('button', { name: 'Number tables 1, 2, 3…' }));
    expect(screen.getByRole('button', { name: 'Table 1, 2 of 4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table 2, 0 of 4' })).toBeInTheDocument();
  });

  it('unsaved seating: leaving asks first, and staying keeps the changes', async () => {
    mockApi({ '/api/a/w/w1/seating': () => json(200, seating) });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' })); // the plan opens to look at; Edit seating to change it
    await userEvent.click(await screen.findByRole('button', { name: 'Auto-seat the rest' }));
    await userEvent.click(screen.getByRole('link', { name: 'Guest list' }));
    expect(ask).toHaveBeenCalledWith('You have seating changes that are not saved. Leave without saving them?');
    expect(location).toBe('/admin/w1/wedding/seating');
    // A concept plan (nothing sent yet): Jo, not replied, is pencilled in too.
    expect(screen.getByRole('heading', { name: '3 of 3 guests seated' })).toBeInTheDocument();
    ask.mockReturnValue(true);
    await userEvent.click(screen.getByRole('link', { name: 'Guest list' }));
    await waitFor(() => expect(location).toBe('/admin/w1/wedding/guests'));
    ask.mockRestore();
  });

  it('undo and redo every change', async () => {
    mockApi({ '/api/a/w/w1/seating': () => json(200, seating) });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' })); // the plan opens to look at; Edit seating to change it
    await userEvent.click(await screen.findByRole('button', { name: 'Auto-seat the rest' }));
    expect(screen.getByRole('heading', { name: '3 of 3 guests seated' })).toBeInTheDocument(); // the concept plan pencils in Jo too
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('heading', { name: '1 of 3 guests seated' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('heading', { name: '3 of 3 guests seated' })).toBeInTheDocument();
  });

  it('undo puts back a room size change, with the tables it moved, and Save sends the room as it was', async () => {
    let body: { aspect: string; tables: { x: number }[] } | null = null;
    // A very large room with a table near the right wall: back to Standard size, it has to move in.
    const big = { ...seating, aspect: '4 / 3 x2', tables: [{ ...seating.tables[0]!, x: 96.5 }] };
    mockApi({
      '/api/a/w/w1/seating': (init) => {
        if (init?.method === 'PUT') body = JSON.parse(String(init.body));
        return json(200, big);
      },
    });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Room size & shape' }));
    expect(screen.getByLabelText('Room size')).toHaveValue('2');
    await userEvent.selectOptions(screen.getByLabelText('Room size'), '1');
    expect(screen.getByLabelText('Room size')).toHaveValue('1');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Room size')).toHaveValue('2');
    await userEvent.click(screen.getByRole('button', { name: 'Save seating' }));
    await waitFor(() => expect(body?.aspect).toBe('4 / 3 x2'));
    expect(body!.tables[0]!.x).toBe(96.5); // the table went back where it was, too
  });

  it('a slider drag is one undo step', async () => {
    mockApi({ '/api/a/w/w1/seating': () => json(200, seating) });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' }));
    fireEvent.pointerDown(await screen.findByText('Dance floor', { selector: 'div' })); // the area on the plan (not the Add area menu)
    const width = screen.getByLabelText('Width · 20%');
    fireEvent.pointerDown(width);
    for (const w of [24, 30, 41]) fireEvent.change(width, { target: { value: String(w) } });
    expect(screen.getByLabelText('Width · 41%')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Width · 20%')).toBeInTheDocument();
  });

  it('dragging a name onto a table seats them (pointer events, so a finger works as well as a mouse)', async () => {
    mockApi({ '/api/a/w/w1/seating': () => json(200, seating) });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' }));
    const table = await screen.findByRole('button', { name: 'Table 1, 1 of 4' });
    const sam = screen.getByRole('button', { name: 'Sam Hart' });
    // jsdom does no layout, so say what's under the pointer: table 1. MouseEvents named pointer* reach
    // React's pointer handlers whether or not this jsdom has PointerEvent.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => table });
    const ptr = (type: string, x: number, y: number) => new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    try {
      fireEvent(sam, ptr('pointerdown', 10, 10));
      fireEvent(sam, ptr('pointermove', 12, 11)); // a wobble: still a tap
      expect(document.querySelector('[data-drag-label]')).toBeNull();
      fireEvent(sam, ptr('pointermove', 80, 60));
      expect(document.querySelector('[data-drag-label]')).toHaveTextContent('Sam Hart'); // the label follows the pointer
      fireEvent(sam, ptr('pointerup', 80, 60));
    } finally {
      delete (document as { elementFromPoint?: unknown }).elementFromPoint;
    }
    expect(screen.getByRole('heading', { name: '2 of 3 guests seated' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table 1, 2 of 4' })).toBeInTheDocument();
    expect(document.querySelector('[data-drag-label]')).toBeNull();
  });

  it('the table type menu changes the selected table (and its usual seats); Save sends every table', async () => {
    let body: { tables: { id: string; shape: string; seats: number }[] } | null = null;
    mockApi({
      '/api/a/w/w1/seating': (init) => {
        if (init?.method === 'PUT') body = JSON.parse(String(init.body));
        return json(200, seating);
      },
    });
    renderAt('/admin/w1/wedding/seating');
    await userEvent.click(await screen.findByRole('button', { name: 'Change seat allocation' })); // the plan opens to look at; Edit seating to change it
    await userEvent.click(screen.getByRole('tab', { name: 'Table settings' }));
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Table 1, 1 of 4' }));
    await userEvent.selectOptions(screen.getByLabelText('Table 1 type'), 'long');
    await userEvent.click(screen.getByRole('button', { name: 'Save seating' }));
    await waitFor(() => expect(body?.tables[0]).toMatchObject({ id: T1, shape: 'long', seats: 4 })); // 4 was set by hand, so kept
  });
});

describe('photos tab', () => {
  it('shows the album with who took each photo, and filters by guest', async () => {
    const items = [
      { id: 'a1', by: 'Ivy', at: '2026-10-01T00:00:00.000Z', bytes: 10, type: 'image/jpeg', url: '/api/a/w/w1/photos/a1' },
      { id: 'a2', by: 'Robin', at: '2026-10-01T00:00:00.000Z', bytes: 10, type: 'image/jpeg', url: '/api/a/w/w1/photos/a2' },
      { id: 'a3', by: 'Ivy', at: '2026-10-01T00:00:00.000Z', bytes: 10, type: 'image/jpeg', url: '/api/a/w/w1/photos/a3' },
    ];
    mockApi({ '/api/a/w/w1/photos': () => json(200, { enabled: true, items }) });
    renderAt('/admin/w1/wedding/photos');
    expect(await screen.findByRole('heading', { name: '3 photos from 2 guests' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Robin · 1' }));
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img')).toHaveAttribute('alt', 'Photo by Robin');
  });

  it('says how to switch storage on when it is off', async () => {
    mockApi({ '/api/a/w/w1/photos': () => json(200, { enabled: false, items: [] }) });
    renderAt('/admin/w1/wedding/photos');
    expect(await screen.findByText("Guests can't add photos yet.")).toBeInTheDocument();
  });
});

describe('seating publish', () => {
  const T1 = '11111111-1111-4111-8111-111111111111';
  const base = {
    version: 4, event: { key: 'wedding', name: 'The wedding' }, events: [{ key: 'wedding', name: 'The wedding' }], aspect: '4 / 3', planImg: '',
    tables: [{ id: T1, name: '1', shape: 'round', dir: 'h', len: 40, x: 30, y: 30, seats: 4 }], areas: [],
    people: [{ id: 'p1', invitationId: 'g1', name: 'Robin Hart', party: '', diet: '', meal: { e: '', m: '', d: '' }, tableId: T1, coming: true }],
  };

  it('not published: says so, and Publish sends the version; afterwards it reads Published', async () => {
    let v: string | null = null;
    mockApi({
      '/api/a/w/w1/seating': () => json(200, { ...base, published: null }),
      '/api/a/w/w1/seating/publish': (init) => {
        v = new Headers(init!.headers).get('If-Match');
        return json(200, { ...base, version: 5, published: { at: '2026-10-19T05:00:00.000Z', changes: 0 } });
      },
    });
    renderAt('/admin/w1/wedding/seating');
    expect(await screen.findByText(/Not published yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Publish to guests' }));
    await waitFor(() => expect(v).toBe('4'));
    expect(await screen.findByRole('button', { name: 'Published' })).toBeDisabled();
    expect(screen.getByText(/Guests see exactly this plan/)).toBeInTheDocument();
  });

  it('saved changes since publishing are counted; publishing waits for unsaved edits to be saved', async () => {
    mockApi({ '/api/a/w/w1/seating': () => json(200, { ...base, published: { at: '2026-10-19T05:00:00.000Z', changes: 2 } }) });
    renderAt('/admin/w1/wedding/seating');
    expect(await screen.findByText(/2 saved changes are not live yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish 2 changes' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Change seat allocation' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Move tables' }));
    await userEvent.click(screen.getByRole('button', { name: 'Line up tables' })); // an unsaved edit
    expect(screen.getByRole('button', { name: 'Publish 2 changes' })).toBeDisabled();
  });
});

describe('send without SMS', () => {
  it('steps through guests texts cannot reach, with their personal link, and remembers who is done', async () => {
    localStorage.clear();
    const links = Object.fromEntries(guests.map((g) => [g.id, `https://example.com/w/alex-and-blair/?g=${g.id}`]));
    mockApi({ '/api/a/w/w1/guests': () => json(200, { events, guests, links }) });
    const opened: string[] = [];
    vi.spyOn(window, 'open').mockImplementation((u) => (opened.push(String(u)), null));
    renderAt('/admin/w1/wedding/guests?show=all');
    await userEvent.click(await screen.findByRole('button', { name: 'Share invitation links yourself' }));
    expect(screen.getByText(/1 guest can't get texts/)).toBeInTheDocument();
    expect(screen.getByText(/g=g2/)).toBeInTheDocument(); // Jo Banks has no mobile
    await userEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
    expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=.*g%3Dg2/);
    await userEvent.click(screen.getByRole('button', { name: 'Sent, next guest' }));
    expect(screen.getByText('All done. Everyone has their invitation.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('wp-manual-sent-w1')!)).toEqual(['g2']);
  });
});
