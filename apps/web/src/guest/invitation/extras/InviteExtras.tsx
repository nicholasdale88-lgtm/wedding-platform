import { extraOn } from '@wp/shared';
import type { InvitePayload } from '../api';
import { extrasTheme, extrasVars } from './theme';
import { QuickMenu, type MenuKey } from './QuickMenu';
import './invite-extras.css';

/**
 * The guest extras (Iris's Jobs 54-57), each off unless the couple switched it on. With every one off this
 * renders nothing at all: no element, style or listener is added to the invitation.
 */

/** The words of the quick menu: the couple can change them in "Every word guests read" (inv.ie.*). */
const WORDS: Record<string, string> = {
  'inv.ie.menu': 'Invitation sections',
  'inv.ie.venue': 'Venue',
  'inv.ie.day': 'The day',
  'inv.ie.stay': 'Stay',
  'inv.ie.stayWide': 'Our stay',
  'inv.ie.questions': 'Questions',
  'inv.ie.rsvp': 'RSVP',
};

/** top: where the page's own top ends (the sample's bar), so the row sits under it on a computer; 0 on a real invitation. */
export function InviteExtras({ data, phase, solo, t, top = '0px' }: { data: InvitePayload; phase: number; solo: boolean; t: (k: string) => string; top?: string }) {
  const c = data.content;
  if (!extraOn(c, 'quickMenu')) return null;
  const word = (k: string) => {
    const v = t(k);
    return v && v !== k ? v : (WORDS[k] ?? '');
  };
  const vars = extrasVars(extrasTheme(data.wedding.theme, c.custom));
  const first = (n: string) => n.trim().split(/\s+/)[0] ?? '';
  const label = (k: MenuKey | 'nav', wide: boolean) => word(k === 'nav' ? 'inv.ie.menu' : k === 'stay' && wide ? 'inv.ie.stayWide' : `inv.ie.${k}`);
  return <QuickMenu label={label} names={`${first(data.wedding.name1)} & ${first(data.wedding.name2)}`} phase={phase} solo={solo} vars={{ ...vars, '--ie-qm-top': top }} />;
}
