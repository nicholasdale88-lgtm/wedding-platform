/**
 * What a vendor on the sales page's waitlist does (send-22): the directory's categories (VENDOR_SEARCH, checked to
 * match in test/waitlist.test.ts), and "Something else". Its own small file, so the front page needn't load the
 * planner's schemas to show the list.
 */
export const WAITLIST_CATEGORIES: { key: string; label: string }[] = [
  { key: 'venue', label: 'Venues' },
  { key: 'celebrant', label: 'Celebrants' },
  { key: 'florist', label: 'Florists' },
  { key: 'videographer', label: 'Videographers' },
  { key: 'photographer', label: 'Photographers' },
  { key: 'caterer', label: 'Caterers' },
  { key: 'cake', label: 'Cakes and bakeries' },
  { key: 'hair', label: 'Hairdressers' },
  { key: 'makeup', label: 'Makeup and beauty' },
  { key: 'bridal', label: 'Bridal wear' },
  { key: 'suits', label: 'Suits and tailors' },
  { key: 'jewellery', label: 'Jewellers and rings' },
  { key: 'accommodation', label: 'Accommodation' },
  { key: 'transport', label: 'Cars, buses and taxis' },
  { key: 'hire', label: 'Party hire and styling' },
  { key: 'print', label: 'Printing and stationery' },
  { key: 'music', label: 'Bands, DJs and music' },
  { key: 'other', label: 'Something else' },
];
