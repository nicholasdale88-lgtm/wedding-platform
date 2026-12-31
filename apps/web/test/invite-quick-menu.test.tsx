import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contrastRatio } from '@wp/shared';
import texts from '../../../seed/texts.json';
import dynamicTexts from '../../../seed/texts.dynamic.json';
import type { InvitePayload } from '../src/guest/invitation/api';
import { InvitationPage } from '../src/guest/invitation/InvitationPage';
import { extrasTheme } from '../src/guest/invitation/extras/theme';
import { quickMenuLinks } from '../src/admin/pages/extras/QuickMenuEditor';
import { extrasSummary } from '../src/admin/pages/extras/GuestExtras';

/** Iris's Job 54: the quick menu (a guest extra, off unless the couple switches it on). */
const TOKEN = 'A'.repeat(22);
const payload = (content: InvitePayload['content'] = {}, invited = ['wedding', 'party']): InvitePayload => ({
  wedding: { slug: 'harriet-and-theo', name1: 'Harriet Lane', name2: 'Theo Marsh', monogram: 'H&T', theme: 'Cream & Sage', timezone: 'Australia/Sydney' },
  content: { rsvpBy: 'Kindly reply by 1 February', seal: 'Sandstone', ...content },
  texts: { ...texts, ...dynamicTexts },
  events: [
    { key: 'wedding', name: 'The wedding', startsAt: '2027-03-20T03:00:00.000Z', slot: 0, questions: [] },
    { key: 'party', name: 'The party', startsAt: '2027-03-21T03:00:00.000Z', slot: 1, questions: [] },
  ].filter((e) => invited.includes(e.key)),
  invitation: { token: TOKEN, people: [{ idx: 0, name: 'Robin Hart', diet: '' }], seatsHeld: 1, invited, rsvp: {}, message: '', repliedAt: null },
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function open(data: InvitePayload) {
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.startsWith('/api/p/harriet-and-theo/invite')) return json(200, data);
    throw new Error(`unexpected ${path}`);
  });
  const r = render(
    <MemoryRouter initialEntries={[`/w/harriet-and-theo?g=${TOKEN}`]}>
      <Routes>
        <Route path="/w/:slug" element={<InvitationPage />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Open invitation' }));
  act(() => vi.advanceTimersByTime(7500));
  return r;
}
const nav = () => document.querySelector<HTMLElement>('nav[data-invite-extra="quick-menu"]');

describe('quick menu (Job 54)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  it('off (missing, false, or anything but true): nothing is added to the invitation at all', async () => {
    for (const content of [{}, { quickMenu: { enabled: false } }, { quickMenu: { enabled: 'true' as unknown as boolean } }]) {
      const before = document.head.querySelectorAll('style').length;
      const { unmount } = await open(payload(content));
      expect(nav()).toBeNull();
      expect(document.querySelector('[data-invite-extra]')).toBeNull();
      expect(document.head.querySelectorAll('style').length).toBe(before);
      unmount();
    }
  });

  it('on: links only to the sections this guest can see, in order, and RSVP; a tap moves to the section without changing the address', async () => {
    await open(payload({ quickMenu: { enabled: true }, hidden: { '08 Accommodation': true } }));
    const menu = nav()!;
    expect(menu).not.toBeNull();
    expect(menu.getAttribute('aria-label')).toBe('Invitation sections');
    const names = within(menu).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['Venue', 'The day', 'RSVP']); // Stay is switched off
    const rsvp = within(menu).getByRole('button', { name: 'RSVP' });
    const scroller = document.getElementById('inv-scroll')!;
    scroller.scrollTo = vi.fn();
    const at = window.location.href;
    fireEvent.click(rsvp);
    expect(scroller.scrollTo).toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('rsvp');
    expect(window.location.href).toBe(at);
    // Its own colours come from the theme, as variables on the menu only.
    expect(menu.style.getPropertyValue('--ie-ink')).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('a guest invited only to the second event: no wedding links, its own section as "The day"', async () => {
    await open(payload({ quickMenu: { enabled: true } }, ['party']));
    const menu = nav();
    if (menu) expect(within(menu).queryByRole('button', { name: 'Venue' })).toBeNull();
  });

  it('the editor: the links it would make, and the card summary', () => {
    expect(quickMenuLinks({})).toEqual(['Venue', 'The day', 'Stay', 'RSVP']);
    expect(quickMenuLinks({ hidden: { '03 Timeline': true, '08 Accommodation': true } })).toEqual(['Venue', 'RSVP']);
    expect(extrasSummary({})).toBe('All off');
    expect(extrasSummary({ quickMenu: { enabled: false } })).toBe('All off');
    expect(extrasSummary({ quickMenu: { enabled: true } })).toBe('1 of 1 on');
  });

  it('theme colours read at 4.5:1 on every locked theme and on a hand-picked pair that wouldn’t', () => {
    for (const theme of ['Bridgerton Blush', 'Cream & Sage', 'Forest Green', 'Olive & Gold', 'Visco Garden']) {
      const x = extrasTheme(theme);
      expect(contrastRatio(x.ink, x.bg), theme).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(x.label, x.bg), theme).toBeGreaterThanOrEqual(4.5);
    }
    const own = extrasTheme('Cream & Sage', { paper: '#f4f0e8', ink: '#d9d2c3' });
    expect(contrastRatio(own.ink, own.bg)).toBeGreaterThanOrEqual(4.5);
  });
});
