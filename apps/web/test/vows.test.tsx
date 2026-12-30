import { fireEvent, render, screen } from '@testing-library/react';
import { Ceremony } from '@wp/shared';
import { describe, expect, it, vi } from 'vitest';
import { Vows } from '../src/admin/planner/Ceremony';

/**
 * Private vows isolation (send-24 item 1), on the page: each partner sees and edits only their own private vows.
 * The other's arrive with no words (the API's vowsFor, tested in apps/api/test/ceremony.test.ts), and the page
 * gives no box to type into or untick for them.
 */
const names = { p1: 'Harriet', p2: 'Theo' };
// As the server sends it to each: the other partner's private words already taken out.
const docFor = (me: 'uA' | 'uB') =>
  Ceremony.parse({
    vows: {
      p1: { text: me === 'uA' ? 'Harriet’s secret words' : '', private: true, by: 'uA' },
      p2: { text: me === 'uB' ? 'Theo’s secret words' : '', private: true, by: 'uB' },
    },
  });

describe('private vows on the ceremony page', () => {
  for (const [me, own, other] of [['uA', 'p1', 'p2'], ['uB', 'p2', 'p1']] as const) {
    it(`${me}: their own private vows are editable; the other partner’s show only that they’re private`, () => {
      const put = vi.fn();
      const doc = docFor(me);
      render(<Vows doc={doc} names={names} me={me} put={put} />);
      const mine = screen.getByRole('textbox', { name: `${names[own]}’s vows` });
      expect(mine).toHaveValue(doc.vows[own].text);
      expect(screen.queryByRole('textbox', { name: `${names[other]}’s vows` })).toBeNull();
      expect(screen.getAllByRole('checkbox')).toHaveLength(1); // only their own "Private" tick
      expect(screen.getByText('Kept private by whoever wrote them.')).toBeInTheDocument();
      // Typing changes only their own; the other's stays exactly as it came.
      fireEvent.change(mine, { target: { value: 'New words' } });
      const sent = put.mock.calls[0]![0] as { vows: typeof doc.vows };
      expect(sent.vows[own].text).toBe('New words');
      expect(sent.vows[other]).toEqual(doc.vows[other]);
      expect(JSON.stringify(sent)).not.toMatch(me === 'uA' ? /Theo’s secret/ : /Harriet’s secret/);
    });
  }

  it('until it knows who’s signed in, every private vow is hidden', () => {
    render(<Vows doc={docFor('uA')} names={names} me="" put={vi.fn()} />);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getAllByText('Kept private by whoever wrote them.')).toHaveLength(2);
  });
});
