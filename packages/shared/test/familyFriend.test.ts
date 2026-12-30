import { describe, expect, it } from 'vitest';
import { isFamily, parseRelation, RELATION_KEYS, RELATIONS, relationLabel, suggestSeating } from '../src';

describe('Family friend (Forge, 14 Dec 2026)', () => {
  it('is a guest category of its own, with the friends', () => {
    expect(RELATION_KEYS).toContain('family_friend');
    expect(relationLabel('family_friend')).toBe('Family friend');
    expect(RELATIONS.find((r) => r.key === 'family_friend')?.kind).toBe('Friend');
    expect(isFamily('family_friend')).toBe(false);
  });
  it('is read from a spreadsheet in the couple’s own words', () => {
    for (const w of ['Family friend', 'family friends', 'Friend of the family', 'friend of mum', 'family_friend']) expect(parseRelation(w)).toBe('family_friend');
    expect(parseRelation('Family')).toBe('family_extended');
    expect(parseRelation('Cousin')).toBe('family_extended');
    expect(parseRelation('Friend')).toBe('friend');
  });
  it('family friends sit together when the plan is suggested', () => {
    const people = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, invitationId: `i${id}`, name: `Guest ${id}`, party: '', side: '', relation: i < 2 ? 'family_friend' : 'work', circles: [], coming: true }));
    const r = suggestSeating(people as never, [{ id: 't1', name: '1', seats: 2 }, { id: 't2', name: '2', seats: 2 }] as never);
    expect(r.seats.a).toBe(r.seats.b);
  });
});
