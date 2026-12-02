import { NavLink } from 'react-router-dom';
import { useAdmin } from './Shell';
import { useOneBar } from './chrome';
import { subNavCls, tabCls } from './ui';

/**
 * Guest planning: the guest list, dietary needs and seating are one piece of work, so they share one
 * menu entry and switch between each other here. All three are always there (a tab that comes and goes
 * is hard to find again): adding tables switches seating on, and Dietary is useful for any meal.
 */
export function GuestPlanningBar() {
  const { path } = useAdmin();
  // The new menu (Job 48): one 48px row of three 44px segments, full width.
  const oneBar = useOneBar();
  const tabs = [
    { key: 'guests', label: 'Guest list' },
    { key: 'dietary', label: 'Meals & allergies' },
    { key: 'seating', label: 'Seating' },
  ];
  return (
    <nav aria-label="Guest planning" className={oneBar ? 'flex w-full gap-1 p-[2px] rounded-[22px] bg-[var(--adm-tint,#efe7d3)]' : subNavCls}>
      {tabs.map((t) => (
        <NavLink
          key={t.key}
          to={path(t.key)}
          className={({ isActive }) => (oneBar ? `${tabCls(isActive)} !flex-1 !min-h-[44px] !inline-flex !items-center !justify-center !px-2 text-center` : tabCls(isActive))}
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
