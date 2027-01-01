import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { qualityCheck, type Drafts } from '../scripts/quality-check.ts';

const sample: Drafts = JSON.parse(readFileSync('samples/output-drafts.json', 'utf8'));
const url = readFileSync('samples/input-article.md', 'utf8').split(/\r?\n/)[2];
const check = (changes: Partial<Drafts> = {}) => qualityCheck({ ...sample, ...changes }, url);

describe('editorial review', () => {
  it('accepts the actual portfolio example', () => {
    expect(check()).toEqual({ passed: true, issues: [] });
  });
  it.each([4, 5, 6, 7, 8])('checks a %i-part thread', count => {
    expect(check({ x_thread: [...Array(count - 1).fill('A post'), url] }).passed).toBe(count >= 5 && count <= 7);
  });
  it.each([279, 280, 281])('counts Unicode code points at %i characters', count => {
    expect(check({ x_thread: ['𐐀' + 'a'.repeat(count - 1), ...sample.x_thread.slice(1)] }).passed).toBe(count <= 280);
  });
  it.each([119, 120, 180, 181])('counts %i words across line breaks', count => {
    expect(check({ linkedin_post: 'word \n'.repeat(count - 1) + url }).passed).toBe(count >= 120 && count <= 180);
  });
  it.each(['x_thread', 'discord_announcement', 'linkedin_post'] as const)('requires the canonical link in %s', key => {
    const copy = structuredClone(sample);
    if (key === 'x_thread') copy.x_thread.reverse();
    else copy[key] = copy[key].replace(url, url + 'wrong');
    expect(check(copy).issues.join(' ')).toContain('article link');
  });
  it.each(['ReVoLuTiOnArY', 'Game‑changer', 'game changer', 'TO  THE MOON', '[link]', '{{url}}', '🚀', 'on-brand', 'a—b', '#Grass #AI'])('flags %s', text => {
    expect(check({ x_thread: [text, ...sample.x_thread.slice(1)] }).passed).toBe(false);
  });
  it('enforces Discord length and bullet count', () => {
    const tail = '\n• One\n• Two\n' + url;
    const ok = tail.padStart(1500, 'a');
    expect(check({ discord_announcement: ok }).passed).toBe(true);
    expect(check({ discord_announcement: 'a' + ok }).passed).toBe(false);
    expect(check({ discord_announcement: ok.replace('• Two', '') }).passed).toBe(false);
  });
  it('returns multiple actionable issues together', () => {
    const result = check({ x_thread: [], summary_for_reviewer: 'TBD' });
    expect(result.passed).toBe(false);
    expect(result.issues.length).toBeGreaterThanOrEqual(4);
  });
});
