"""
The venue seed (send-12, build-specs-02 Jobs 10 and 14): turns the researched venue list (a CSV) into a D1
migration of UNCLAIMED public venues.

    python tools/venues/build_seed.py vendors/venues-seed-au.csv apps/api/migrations/0061_venues_seed.sql 2026-11-30

Columns read: venue_name, type, street_address, suburb, state, postcode, region, latitude, longitude, website,
enquiry_email, email_source_url, source_url, claimed.

- The same place listed twice (the same name in the same state, with the same suburb, one suburb blank, or the
  same website) becomes one row; the first row's details win and blanks are filled from the others.
- Idempotent: every row is INSERT OR IGNORE against the venues table's unique name + suburb + state key, and
  each row's id is derived from that key, so running the output again (or a later file with the same venues)
  adds nothing twice. A later list goes in a NEW migration (0061 has run once already), built the same way.
- The source CSV is never committed (the repository is public; vendors/*.csv is ignored). The output keeps no
  email address: only its SHA-256, which is enough to match a venue that signs up with that address (a basic
  claim). Nothing is emailed by this.
- Each row records where it came from (source: the site it was found on, source_url) and the date (source_date).
- latitude / longitude: kept if given; otherwise empty, and the venue's region centre stands in (approximate).
"""
import csv
import hashlib
import re
import sys
from urllib.parse import urlparse

# The source's area names -> the directory's regions (packages/shared/src/directory.ts REGIONS). An area with
# no region of its own stays without one (its state and area name still show, and search still finds it).
REGION_OF = {
    ('ACT', '*'): 'canberra',
    ('NSW', 'Sydney'): 'sydney', ('NSW', 'Central Coast'): 'central-coast', ('NSW', 'Hunter Valley'): 'hunter-valley',
    ('NSW', 'Newcastle'): 'newcastle', ('NSW', 'Blue Mountains'): 'blue-mountains', ('NSW', 'Southern Highlands'): 'southern-highlands',
    ('NSW', 'South Coast'): 'south-coast', ('NSW', 'Northern Rivers'): 'byron-bay',
    ('VIC', 'Melbourne'): 'melbourne', ('VIC', 'Dandenong Ranges'): 'melbourne', ('VIC', 'Yarra Valley'): 'yarra-valley',
    ('VIC', 'Mornington Peninsula'): 'mornington', ('VIC', 'Geelong and Bellarine'): 'geelong', ('VIC', 'Great Ocean Road'): 'geelong',
    ('QLD', 'Brisbane'): 'brisbane', ('QLD', 'Ipswich'): 'brisbane', ('QLD', 'Moreton Bay and Redlands'): 'brisbane',
    ('QLD', 'Gold Coast'): 'gold-coast', ('QLD', 'Gold Coast Hinterland'): 'gold-coast', ('QLD', 'Sunshine Coast'): 'sunshine-coast',
    ('QLD', 'Tropical North'): 'cairns',
    ('SA', 'Adelaide'): 'adelaide', ('SA', 'Adelaide Hills'): 'adelaide', ('SA', 'Barossa'): 'barossa', ('SA', 'McLaren Vale and Fleurieu'): 'mclaren-vale',
    ('WA', 'Perth'): 'perth', ('WA', 'Swan Valley'): 'perth', ('WA', 'Peel and Mandurah'): 'perth', ('WA', 'Margaret River and South West'): 'margaret-river',
    ('TAS', 'Hobart'): 'hobart', ('TAS', 'Huon and Channel'): 'hobart', ('TAS', 'South East'): 'hobart', ('TAS', 'Launceston and Tamar'): 'launceston',
    ('NT', 'Darwin'): 'darwin',
}


def key(s):
    """Same as apps/api/src/lib/venues.ts keyOf: lower case, & -> and, punctuation out, no leading "the"."""
    s = (s or '').lower().replace('’', "'").replace('‘', "'").replace('&', ' and ')
    s = re.sub(r"[^a-z0-9 ]+", ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return re.sub(r'^the ', '', s)


def web_key(url):
    """Same as venues.ts webKeyOf: the site's host, without www."""
    u = (url or '').strip()
    if not u:
        return ''
    host = urlparse(u if '://' in u else f'https://{u}').hostname or ''
    return re.sub(r'^www\.', '', host.lower())


def email_hash(e):
    e = (e or '').strip().lower()
    return hashlib.sha256(e.encode()).hexdigest() if '@' in e else ''


def slug_part(s):
    return re.sub(r'-+', '-', re.sub(r'[^a-z0-9]+', '-', key(s))).strip('-')[:60] or 'venue'


def q(v):
    if v is None:
        return 'NULL'
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def build(rows, date):
    groups = {}
    order = []
    dupes = 0
    for r in rows:
        name = (r.get('venue_name') or '').strip()
        state = (r.get('state') or '').strip().upper()
        if not name or not state:
            continue
        v = {
            'name': name, 'name_key': key(name), 'suburb': (r.get('suburb') or '').strip(), 'state': state,
            'postcode': (r.get('postcode') or '').strip(), 'address': (r.get('street_address') or '').strip(),
            'area': (r.get('region') or '').strip(), 'kind': (r.get('type') or '').strip().lower(),
            'website': (r.get('website') or '').strip(), 'email_hash': email_hash(r.get('enquiry_email')),
            'source_url': (r.get('source_url') or '').strip(),
            'lat': float(r['latitude']) if (r.get('latitude') or '').strip() else None,
            'lon': float(r['longitude']) if (r.get('longitude') or '').strip() else None,
        }
        v['suburb_key'] = key(v['suburb'])
        v['web_key'] = web_key(v['website'])
        same = None
        for g in groups.get((v['name_key'], state), []):
            if g['suburb_key'] == v['suburb_key'] or not g['suburb_key'] or not v['suburb_key'] or (g['web_key'] and g['web_key'] == v['web_key']):
                same = g
                break
        if same:
            dupes += 1
            for k, x in v.items():
                if not same.get(k) and x:
                    same[k] = x
            same['suburb_key'] = key(same['suburb'])
            continue
        groups.setdefault((v['name_key'], state), []).append(v)
        order.append(v)
    slugs = set()
    out = []
    for v in order:
        v['region'] = REGION_OF.get((v['state'], v['area'])) or REGION_OF.get((v['state'], '*')) or ''
        base = slug_part(f"{v['name']} {v['suburb'] or v['area'] or v['state']}")
        slug, n = base, 2
        while slug in slugs:
            slug, n = f'{base}-{n}', n + 1
        slugs.add(slug)
        v['slug'] = slug
        v['id'] = 'vs_' + hashlib.sha256(f"{v['name_key']}|{v['suburb_key']}|{v['state']}".encode()).hexdigest()[:20]
        v['source'] = 'seed:' + (web_key(v['source_url']) or 'research')
        v['approx'] = 0 if v['lat'] is not None else 1
        out.append(v)
    return out, dupes


COLS = ['id', 'name', 'name_key', 'suburb', 'suburb_key', 'state', 'postcode', 'address', 'region', 'area', 'kind', 'lat', 'lon', 'approx',
        'website', 'web_key', 'email_hash', 'visibility', 'slug', 'source', 'source_url', 'source_date', 'created_at', 'updated_at']


def sql(venues, date, rows, dupes):
    at = f'{date}T00:00:00.000Z'
    lines = [
        f'-- The venue seed: {len(venues)} unclaimed public venues from {rows} researched rows ({dupes} listed twice, kept once),',
        f'-- found {date}. Built by tools/venues/build_seed.py from vendors/venues-seed-au.csv (not committed). No email',
        '-- addresses: only their SHA-256, to match a venue that signs up with it. INSERT OR IGNORE: never twice.',
    ]
    for i in range(0, len(venues), 40):
        chunk = venues[i:i + 40]
        vals = ',\n'.join('(' + ', '.join(q(x) for x in [v['id'], v['name'], v['name_key'], v['suburb'], v['suburb_key'], v['state'], v['postcode'], v['address'], v['region'], v['area'],
                                                         v['kind'], v['lat'], v['lon'], v['approx'], v['website'], v['web_key'], v['email_hash'], 'public', v['slug'], v['source'],
                                                         v['source_url'], date, at, at]) + ')' for v in chunk)
        lines.append(f"INSERT OR IGNORE INTO venues ({', '.join(COLS)}) VALUES\n{vals};")
    return '\n'.join(lines) + '\n'


if __name__ == '__main__':
    src, dst, date = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else '2026-11-30')
    rows = list(csv.DictReader(open(src, encoding='utf-8-sig', newline='')))
    venues, dupes = build(rows, date)
    open(dst, 'w', encoding='utf-8', newline='\n').write(sql(venues, date, len(rows), dupes))
    regioned = sum(1 for v in venues if v['region'])
    print(f'{len(rows)} rows -> {len(venues)} venues ({dupes} listed twice); {regioned} in a directory region; {sum(1 for v in venues if v["email_hash"])} with an email (hashed); wrote {dst}')
