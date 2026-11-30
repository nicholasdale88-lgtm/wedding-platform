import { describe, expect, it } from 'vitest';
import { OwnVenue, parsePin } from '../src/directory';

describe('a pasted map pin (Job 12: a couple’s own venue)', () => {
  it('reads typed numbers and the usual map links', () => {
    expect(parsePin('-32.7912, 151.3601')).toEqual({ lat: -32.7912, lon: 151.3601 });
    expect(parsePin('-32.7912 151.3601')).toEqual({ lat: -32.7912, lon: 151.3601 });
    expect(parsePin('https://maps.example.com/place/Somewhere/@-33.4201,151.3402,15z/data=x')).toEqual({ lat: -33.4201, lon: 151.3402 });
    expect(parsePin('https://maps.example.com/?q=-33.42,151.34')).toEqual({ lat: -33.42, lon: 151.34 });
    expect(parsePin('https://maps.example.com/?ll=-33.42%2C151.34&z=12')).toEqual({ lat: -33.42, lon: 151.34 });
    expect(parsePin('https://maps.example.com/place/x/data=!4m2!3d-33.4201!4d151.3402')).toEqual({ lat: -33.4201, lon: 151.3402 });
  });
  it('nothing for words, half a pin or a place off the world', () => {
    for (const t of ['', 'Larkwood Estate, Lovedale', '-33.42', '95, 151', '-33, 200', '0, 0']) expect(parsePin(t)).toBeNull();
  });
  it('the saved venue: a name, or a listed one; both halves of a pin or neither', () => {
    expect(OwnVenue.safeParse({ name: 'Mum’s place', address: '', lat: -33.4, lon: 151.3 }).success).toBe(true);
    expect(OwnVenue.safeParse({ name: 'Mum’s place' }).success).toBe(true);
    expect(OwnVenue.safeParse({ listedId: 'vs_x' }).success).toBe(true);
    expect(OwnVenue.safeParse({ name: 'M' }).success).toBe(false);
    expect(OwnVenue.safeParse({ name: 'Mum’s place', lat: -33.4 }).success).toBe(false);
    expect(OwnVenue.safeParse({ name: 'Mum’s place', lat: -33.4, lon: 151.3, slug: 'x' }).success).toBe(false);
  });
});
