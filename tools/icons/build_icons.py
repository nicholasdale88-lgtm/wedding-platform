"""
The Yes List's own line icons (gfx-01 section 4): 24 px grid, 1.5 px round stroke, 2 px padding, currentColor.
Drawn here as path data (our own geometry: no icon set copied). Writes one SVG per icon and the Icon component:
  python tools/icons/build_icons.py
    -> apps/web/src/assets/svg/icons/<name>.svg
    -> apps/web/src/assets/svg/icons/index.tsx
"""
import os

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'apps', 'web', 'src', 'assets', 'svg', 'icons')

# Each icon: a list of SVG elements (strings) inside a 24x24 box, drawn between 2 and 22.
ICONS = {
    # A small card with a tick.
    'rsvp': ['<rect x="4" y="3.5" width="16" height="17" rx="2"/>', '<path d="M8 12.5l2.6 2.6L16 9.5"/>'],
    # A calendar with a dot on a day.
    'calendar': ['<rect x="3.5" y="5" width="17" height="15.5" rx="2"/>', '<path d="M3.5 9.5h17M8 3v4M16 3v4"/>', '<circle cx="15.5" cy="15" r="1.25" fill="currentColor" stroke="none"/>'],
    # A map pin over a simple fold.
    'map': ['<path d="M4 18.5l4.5-2 7 2.5 4.5-2"/>', '<path d="M12 3.5a4.5 4.5 0 0 1 4.5 4.5c0 3.2-4.5 7.5-4.5 7.5S7.5 11.2 7.5 8A4.5 4.5 0 0 1 12 3.5z"/>', '<circle cx="12" cy="8" r="1.5"/>'],
    # A wrapped box and ribbon.
    'gift': ['<rect x="4" y="9" width="16" height="11.5" rx="1.5"/>', '<path d="M3 9h18M12 9v11.5"/>', '<path d="M12 9c-1.5-3.5-5.5-4-5.5-1.5S10 9 12 9zM12 9c1.5-3.5 5.5-4 5.5-1.5S14 9 12 9z"/>'],
    # Two beamed notes.
    'music': ['<path d="M9 17.5V6l10-2v11.5"/>', '<path d="M9 9l10-2"/>', '<ellipse cx="6.5" cy="17.5" rx="2.5" ry="2"/>', '<ellipse cx="16.5" cy="15.5" rx="2.5" ry="2"/>'],
    # A camera body and lens.
    'camera': ['<path d="M3.5 8.5a2 2 0 0 1 2-2h2.2l1.5-2h5.6l1.5 2h2.2a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>', '<circle cx="12" cy="13" r="3.75"/>'],
    # A round table and two chairs, from above.
    'seating': ['<circle cx="12" cy="12" r="4.5"/>', '<path d="M5.5 5.5a3 3 0 0 1 2.6-1.2M18.5 18.5a3 3 0 0 1-2.6 1.2"/>', '<circle cx="5" cy="9" r="1.5"/>', '<circle cx="19" cy="15" r="1.5"/>'],
    # A closed envelope.
    'envelope': ['<rect x="3" y="5.5" width="18" height="13" rx="1.5"/>', '<path d="M3.5 6.5L12 13l8.5-6.5"/>'],
    # A wax seal: a disc and ribbon tails.
    'seal': ['<path d="M9.5 15.5L7.5 21l2.5-1.2L11.5 21M14.5 15.5l2 5.5-2.5-1.2L12.5 21"/>', '<path d="M12 3.2l1.6 1.2 2-.3.8 1.8 1.8.8-.3 2 1.2 1.6-1.2 1.6.3 2-1.8.8-.8 1.8-2-.3L12 17.2l-1.6-1.2-2 .3-.8-1.8-1.8-.8.3-2L4.9 10.2l1.2-1.6-.3-2 1.8-.8.8-1.8 2 .3z"/>', '<circle cx="12" cy="10.2" r="2.6"/>'],
    # Two figures.
    'guests': ['<circle cx="9" cy="8" r="3"/>', '<path d="M3.5 19.5c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5"/>', '<circle cx="16.5" cy="9" r="2.5"/>', '<path d="M15.5 14.6c2.5-.3 4.4 1.2 5 4.4"/>'],
    # A plate and a leaf.
    'dietary': ['<circle cx="11" cy="13" r="7.5"/>', '<circle cx="11" cy="13" r="4.5"/>', '<path d="M15.5 3.5c3.5 0 5 1.5 5 4.5-3 0-5-1.5-5-4.5zM15.5 3.5l2.5 2.5"/>'],
    # A small case.
    'travel': ['<rect x="3.5" y="7.5" width="17" height="12" rx="2"/>', '<path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2M3.5 12.5h17M10.5 12.5v1.5h3v-1.5"/>'],
    # A garment on a hanger.
    'dress': ['<path d="M12 6.5V5.2a1.6 1.6 0 1 1 1.6 1.6"/>', '<path d="M12 6.5l-8 5h16z"/>', '<path d="M8.5 11.5L6 20.5h12l-2.5-9"/>'],
    # A vertical list of dots.
    'timeline': ['<path d="M7 4v16"/>', '<circle cx="7" cy="6" r="1.75" fill="currentColor"/>', '<circle cx="7" cy="12" r="1.75" fill="currentColor"/>', '<circle cx="7" cy="18" r="1.75" fill="currentColor"/>', '<path d="M11 6h9M11 12h7M11 18h8"/>'],
    # A phone.
    'phone': ['<rect x="7" y="2.75" width="10" height="18.5" rx="2.25"/>', '<path d="M10.5 5.5h3M11 18.25h2"/>'],
    # A letter (a sheet with lines, folded corner).
    'email': ['<path d="M6 3.5h8.5l3.5 3.5v13.5H6z"/>', '<path d="M14.5 3.5V7H18M9 11h6M9 14h6M9 17h4"/>'],
    # An outline heart.
    'heart': ['<path d="M12 19.5s-7.5-4.4-7.5-9.6A4 4 0 0 1 12 7.6a4 4 0 0 1 7.5 2.3c0 5.2-7.5 9.6-7.5 9.6z"/>'],
    # A padlock.
    'lock': ['<rect x="5" y="10.5" width="14" height="10" rx="2"/>', '<path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', '<path d="M12 14.5v2.5"/>'],
    # Two figures with a small plus.
    'partner': ['<circle cx="8.5" cy="8" r="2.75"/>', '<path d="M3.5 19c.5-3.1 2.5-4.7 5-4.7s4.5 1.6 5 4.7"/>', '<circle cx="15" cy="9.5" r="2.25"/>', '<path d="M14.5 14.4c1.9 0 3.3.9 4 2.6M19 4v4M17 6h4"/>'],
    # Stacked cards.
    'events': ['<rect x="3.5" y="8.5" width="13" height="12" rx="1.5"/>', '<path d="M7.5 5.5h11a2 2 0 0 1 2 2v9"/>', '<path d="M7 13h6M7 16.5h4"/>'],
    # A share node: three dots, two lines.
    'share': ['<circle cx="6" cy="12" r="2.5"/>', '<circle cx="17.5" cy="6" r="2.5"/>', '<circle cx="17.5" cy="18" r="2.5"/>', '<path d="M8.3 10.8l6.9-3.6M8.3 13.2l6.9 3.6"/>'],
    # A bell.
    'reminder': ['<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/>', '<path d="M10 20.5a2 2 0 0 0 4 0"/>'],
    # A circle and a question mark.
    'faq': ['<circle cx="12" cy="12" r="8.75"/>', '<path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.6"/>', '<circle cx="12" cy="16.9" r=".9" fill="currentColor" stroke="none"/>'],
    # Two glasses.
    'cheers': ['<path d="M4.5 4.5h5l-.4 4.2a2.2 2.2 0 0 1-4.2 0z"/>', '<path d="M7 11v7.5M5 19h4"/>', '<path d="M14.5 4.5h5l-.4 4.2a2.2 2.2 0 0 1-4.2 0z"/>', '<path d="M17 11v7.5M15 19h4"/>', '<path d="M10.5 3.5l1.5-1M13.5 3.5L12 2.5"/>'],
}

HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, parts in ICONS.items():
        with open(os.path.join(OUT, f'{name}.svg'), 'w', encoding='utf-8', newline='\n') as fh:
            fh.write(HEAD + ''.join(parts) + '</svg>\n')
    # The component: the same drawings inline (so they take currentColor and need no request).
    def jsx(el: str) -> str:
        return (el.replace('stroke-width', 'strokeWidth').replace('stroke-linecap', 'strokeLinecap').replace('stroke-linejoin', 'strokeLinejoin')
                .replace('fill-rule', 'fillRule'))
    lines = [
        '/**',
        ' * The Yes List\'s own line icons (gfx-01): 24 px grid, 1.5 px round stroke, currentColor. Generated by',
        ' * tools/icons/build_icons.py from the same drawings as the .svg files beside it; edit there, not here.',
        ' */',
        "import type { ReactElement } from 'react';",
        '',
        f"export const ICON_NAMES = [{', '.join(repr(n) for n in ICONS)}] as const;",
        'export type IconName = (typeof ICON_NAMES)[number];',
        '',
        'const DRAWN: Record<IconName, ReactElement> = {',
    ]
    for name, parts in ICONS.items():
        lines.append(f"  {name}: (\n    <>\n      {''.join(jsx(p).replace('/>', ' />') for p in parts)}\n    </>\n  ),")
    lines += [
        '};',
        '',
        '/** One icon, `size` px square (24 by default), in the text colour. Hidden from screen readers unless it has a title. */',
        'export function Icon({ name, size = 24, title, className }: { name: IconName; size?: number; title?: string; className?: string }) {',
        '  return (',
        '    <svg',
        '      viewBox="0 0 24 24"',
        '      width={size}',
        '      height={size}',
        '      fill="none"',
        '      stroke="currentColor"',
        '      strokeWidth={1.5}',
        '      strokeLinecap="round"',
        '      strokeLinejoin="round"',
        '      className={className}',
        '      {...(title ? { role: \'img\', \'aria-label\': title } : { \'aria-hidden\': true })}',
        '    >',
        '      {title && <title>{title}</title>}',
        '      {DRAWN[name]}',
        '    </svg>',
        '  );',
        '}',
        '',
    ]
    with open(os.path.join(OUT, 'index.tsx'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('\n'.join(lines))
    print(f'{len(ICONS)} icons')


if __name__ == '__main__':
    main()
