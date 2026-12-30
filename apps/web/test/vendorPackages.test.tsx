import type { Listing } from '@wp/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListingPage, packagePrice } from '../src/sales/Directory';

const listing: Listing = {
  slug: 'wildflower-studio',
  name: 'Wildflower Studio',
  category: 'florist',
  region: 'sydney',
  regions: [],
  about: 'Garden-style wedding flowers.',
  priceFrom: 0,
  photo: '',
  booked: 0,
  contactName: 'Jess Lee',
  phone: '',
  website: '',
  instagram: '',
  photos: [],
  packages: [
    { name: 'Ceremony', price: 1200, unit: 'total', includes: ['Bridal bouquet', 'Aisle flowers'], popular: false },
    { name: 'Ceremony and reception', price: 2400, unit: 'total', includes: ['Long-table centrepieces'], popular: true },
    { name: 'Grazing flowers', price: 85, unit: 'per guest', includes: [], popular: false },
  ],
};

const serve = (l: Listing) => {
  const fetch = vi.fn(async (url: string) =>
    url === `/api/directory/v/${l.slug}`
      ? new Response(JSON.stringify(l), { headers: { 'content-type': 'application/json' } })
      : new Response(JSON.stringify({ error: { code: 'nope', message: 'Not here' } }), { status: 401, headers: { 'content-type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetch);
};
const show = (slug: string) =>
  render(
    <MemoryRouter initialEntries={[`/vendors/${slug}`]}>
      <Routes>
        <Route path="/vendors/:slug" element={<ListingPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('a vendor’s packages', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('prices read the way couples say them', () => {
    expect(packagePrice({ price: 2400, unit: 'total' })).toBe('$2,400');
    expect(packagePrice({ price: 85, unit: 'per guest' })).toBe('$85 per guest');
    expect(packagePrice({ price: 300, unit: 'per hour' })).toBe('$300 per hour');
  });

  it('show on their page as cards, the popular one marked, with what’s included; the enquiry form stays', async () => {
    serve(listing);
    show(listing.slug);
    const section = await screen.findByRole('region', { name: 'Packages' });
    const cards = within(section).getAllByRole('listitem').filter((li) => li.parentElement?.parentElement === section);
    expect(cards).toHaveLength(3);
    expect(within(cards[0]!).getByText('Ceremony')).toBeInTheDocument();
    expect(within(cards[0]!).getByText('$1,200')).toBeInTheDocument();
    expect(within(cards[0]!).getByText('Bridal bouquet')).toBeInTheDocument();
    expect(within(cards[0]!).getByText('Aisle flowers')).toBeInTheDocument();
    expect(within(cards[0]!).queryByText('Most popular')).toBeNull();
    expect(within(cards[1]!).getByText('Most popular')).toBeInTheDocument();
    expect(within(cards[1]!).getByText('$2,400')).toBeInTheDocument();
    expect(within(cards[2]!).getByText('$85 per guest')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send quote request' })).toBeInTheDocument();
  });

  it('nothing shows when they have none', async () => {
    serve({ ...listing, packages: [] });
    show(listing.slug);
    expect(await screen.findByRole('heading', { name: 'Wildflower Studio' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Packages' })).toBeNull();
  });

  it('their page wears their look (send-24 item 9): the gallery cover first, their tagline, their colour', async () => {
    const photos = ['https://example.com/a.jpg', 'https://example.com/b.jpg', 'https://example.com/c.jpg'];
    serve({ ...listing, slug: 'looked', photos, look: { palette: 'plum', tagline: 'Garden flowers', logoShape: 'square', profile: { layout: 'gallery', cover: 2, brand: true, font: 'script' } } });
    show('looked');
    const cover = await screen.findByTestId('profile-cover');
    expect(cover).toHaveAttribute('src', 'https://example.com/c.jpg');
    expect(screen.getByText('Garden flowers')).toBeInTheDocument();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Wildflower Studio' });
    expect(h1).toHaveStyle({ color: '#7a3b4f' });
    expect(h1.style.fontFamily).toContain('Pinyon Script');
    expect(screen.getAllByRole('img', { name: /Wildflower Studio, photo/ }).map((i) => i.getAttribute('src'))).toEqual(['https://example.com/c.jpg', 'https://example.com/a.jpg', 'https://example.com/b.jpg']);
  });

  it('Simple shows only the cover photo; without their colours the name stays in ink', async () => {
    const photos = ['https://example.com/a.jpg', 'https://example.com/b.jpg'];
    serve({ ...listing, slug: 'simple', photos, look: { palette: 'plum', tagline: '', logoShape: 'square', profile: { layout: 'minimal', cover: 1, brand: false, font: 'serif' } } });
    show('simple');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByTestId('profile-cover')).toBeNull();
    expect(screen.getAllByRole('img', { name: /Wildflower Studio, photo/ }).map((i) => i.getAttribute('src'))).toEqual(['https://example.com/b.jpg']);
    expect(screen.getByRole('heading', { level: 1 })).toHaveStyle({ color: '#33402f' });
  });

  it('the page carries schema.org LocalBusiness data (send-24 item 10), only what the page shows, and goes when it does', async () => {
    serve({ ...listing, slug: 'ld', phone: '0400 000 000', priceFrom: 1200, website: 'https://example.com', instagram: '@wild', about: 'Flowers </script><b>x</b>', photos: ['https://example.com/a.jpg'] });
    const { unmount } = show('ld');
    await screen.findByRole('heading', { level: 1 });
    const el = document.head.querySelector('script[type="application/ld+json"][data-listing="ld"]')!;
    expect(el).toBeTruthy();
    expect(el.textContent).not.toContain('</script>');
    const d = JSON.parse(el.textContent!) as Record<string, unknown>;
    expect(d).toMatchObject({ '@context': 'https://schema.org', '@type': 'LocalBusiness', name: 'Wildflower Studio', telephone: '0400 000 000', priceRange: 'From $1,200', image: ['https://example.com/a.jpg'] });
    expect(d.address).toEqual({ '@type': 'PostalAddress', addressLocality: 'Sydney', addressRegion: 'NSW', addressCountry: 'AU' });
    expect(d.sameAs).toEqual(['https://example.com', 'https://instagram.com/wild']);
    expect((d.makesOffer as unknown[]).length).toBe(3);
    expect(d.description).toBe('Flowers </script><b>x</b>');
    expect(d).not.toHaveProperty('aggregateRating');
    unmount();
    expect(document.head.querySelector('script[type="application/ld+json"]')).toBeNull();
  });
});
