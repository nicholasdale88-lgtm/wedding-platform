import { extraOn, INVITE_EXTRAS, type InvitationContent } from '@wp/shared';
import { QuickMenuEditor } from './QuickMenuEditor';

/**
 * Invitation → Guest extras (Iris's Jobs 54-57): one row for each extra, off until the couple switches it on.
 * Each saves only its own object (the server merges invitation keys), so one never overwrites another.
 */
export const extrasSummary = (inv: InvitationContent) => {
  const on = INVITE_EXTRAS.filter((k) => extraOn(inv, k)).length;
  return on ? `${on} of ${INVITE_EXTRAS.length} on` : 'All off';
};

export function GuestExtras({ inv, setInv, disabled }: { inv: InvitationContent; setInv: (p: Partial<InvitationContent>) => void; disabled: boolean }) {
  return (
    <fieldset disabled={disabled} className="m-0 p-0 border-0 min-w-0 flex flex-col gap-3">
      <legend className="sr-only">Guest extras</legend>
      {disabled && <p className="m-0 text-[14px] sm:text-[13px] leading-[1.4] text-[var(--adm-muted,#5b6a52)]">You can look, but not change these.</p>}
      <QuickMenuEditor inv={inv} setInv={setInv} />
    </fieldset>
  );
}
