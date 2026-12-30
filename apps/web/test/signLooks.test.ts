import { SIGN_BORDERS, SignDesign } from '@wp/shared';
import { describe, expect, it } from 'vitest';
import { BORDERS, TEMPLATES } from '../src/admin/signs/kit';

describe('more elaborate signs (send-24 item 7)', () => {
  it('every frame has a name, including the ornate and deco ones', () => {
    for (const b of SIGN_BORDERS) expect(BORDERS[b], b).toBeTruthy();
    expect(SIGN_BORDERS).toContain('ornate');
    expect(SIGN_BORDERS).toContain('deco');
  });
  it('the new signs are there, each a valid design with its own frame', () => {
    const ids = TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['welcome-grand', 'menu-sign', 'memory', 'farewell']) {
      const t = TEMPLATES.find((x) => x.id === id)!;
      expect(t, id).toBeTruthy();
      expect(SignDesign.safeParse(t.design()).success, id).toBe(true);
    }
    expect(TEMPLATES.find((x) => x.id === 'welcome-grand')!.design().look.border).toBe('ornate');
    expect(TEMPLATES.find((x) => x.id === 'menu-sign')!.design().look.border).toBe('deco');
  });
});
