/** One extra's switch: the whole row is its label, 56px or more. */
export function ExtraSwitch({ id, label, help, on, onChange }: { id: string; label: string; help: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-3 min-h-[56px] py-2 border-b border-[var(--adm-line,#ece3cc)] cursor-pointer">
      <span className="min-w-0">
        <span className="block text-[16px] leading-[1.4]">{label}</span>
        <span id={`${id}-help`} className="block text-[14px] sm:text-[13px] leading-[1.4] text-[var(--adm-muted,#5b6a52)]">
          {help}
        </span>
      </span>
      <input id={id} type="checkbox" role="switch" checked={on} aria-describedby={`${id}-help`} onChange={(e) => onChange(e.target.checked)} className="flex-none w-[22px] h-[22px] accent-[#5d6b47]" />
    </label>
  );
}
