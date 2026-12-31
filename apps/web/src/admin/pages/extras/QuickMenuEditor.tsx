import type { InvitationContent } from '@wp/shared';
import { ExtraSwitch } from './ExtraSwitch';

/** Job 54: which links the menu would have, from the parts the couple shows (the phone's four). */
export function quickMenuLinks(inv: InvitationContent): string[] {
  const hidden = inv.hidden ?? {};
  return (
    [
      ['02 The Wedding', 'Venue'],
      ['03 Timeline', 'The day'],
      ['08 Accommodation', 'Stay'],
      ['10 RSVP', 'RSVP'],
    ] as const
  )
    .filter(([s]) => !hidden[s])
    .map(([, l]) => l);
}

export function QuickMenuEditor({ inv, setInv }: { inv: InvitationContent; setInv: (p: Partial<InvitationContent>) => void }) {
  const on = inv.quickMenu?.enabled === true;
  const links = quickMenuLinks(inv);
  return (
    <div className="flex flex-col gap-3">
      <ExtraSwitch id="ie-quick-menu" label="Quick menu" help="Lets guests jump between sections. Only the parts they can see are included." on={on} onChange={(v) => setInv({ quickMenu: { enabled: v } })} />
      {on && (
        <p className="m-0 text-[14px] sm:text-[13px] leading-[1.4] text-[var(--adm-text,#33402f)]" role="status">
          {links.length ? `Guests will see: ${links.join(', ')}` : 'There are no sections to link to yet. Show a section under Which parts guests see.'}
        </p>
      )}
    </div>
  );
}
