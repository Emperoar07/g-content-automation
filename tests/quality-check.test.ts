import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareDrafts, qualityCheck, type Drafts } from '../scripts/quality-check.ts';

const sample: Drafts = JSON.parse(readFileSync('samples/output-drafts.json', 'utf8'));
const url = readFileSync('samples/input-article.md', 'utf8').split(/\r?\n/)[2];
const footer = 'Read the full article:\n' + url;
const check = (changes: Partial<Drafts> = {}) => qualityCheck({ ...sample, ...changes }, url);

describe('editorial review', () => {
  it('accepts the actual portfolio example', () => {
    expect(check()).toEqual({ passed: true, issues: [] });
  });
  it('only inserts the label in drafts that already end with the correct URL', () => {
    const original = {
      ...sample,
      x_thread: sample.x_thread.map(post => post.replace(footer, url)),
      discord_announcement: sample.discord_announcement.replace(footer, url),
      linkedin_post: sample.linkedin_post.replace(footer, url),
    };
    expect(prepareDrafts(original, url)).toEqual(sample);
  });
  it.each([280, 281])('includes the label in the final X post limit at %i characters', count => {
    const last = 'a'.repeat(count - footer.length - 1) + '\n' + footer;
    expect(check({ x_thread: [...sample.x_thread.slice(0, -1), last] }).passed).toBe(count === 280);
  });
  it.each([4, 5, 6, 7, 8])('checks a %i-part thread', count => {
    expect(check({ x_thread: [...Array(count - 1).fill('A post'), footer] }).passed).toBe(count >= 5 && count <= 7);
  });
  it.each([279, 280, 281])('counts Unicode code points at %i characters', count => {
    expect(check({ x_thread: ['𐐀' + 'a'.repeat(count - 1), ...sample.x_thread.slice(1)] }).passed).toBe(count <= 280);
  });
  it.each([119, 120, 180, 181])('counts %i words across line breaks', count => {
    expect(check({ linkedin_post: 'word \n'.repeat(count - 5) + footer }).passed).toBe(count >= 120 && count <= 180);
  });
  it.each([url, 'Read the full article: ' + url, footer + '\n' + footer, footer + '\nMore'])(
    'requires the exact two line ending in all three generated drafts (%#)', ending => {
      const result = check({
        x_thread: [...sample.x_thread.slice(0, -1), ending],
        discord_announcement: sample.discord_announcement.replace(footer, ending),
        linkedin_post: sample.linkedin_post.replace(footer, ending),
      });
      expect(result.issues.filter(issue => issue.includes('article link'))).toHaveLength(3);
    });
  it('adds missing labels and preserves the exact source URL through a second pass', () => {
    const source = 'https://example.org/blog/One_(two)?q=$&a=%2F#section';
    const prepared = prepareDrafts({
      ...sample,
      discord_announcement: sample.discord_announcement.replace(footer, url),
      linkedin_post: sample.linkedin_post.replace(footer, 'Read the full article:\n' + footer),
      x_thread: sample.x_thread.map(post => post.replace('\n' + footer, '')),
    }, source);
    for (const text of [prepared.x_thread.at(-1)!, prepared.discord_announcement, prepared.linkedin_post]) {
      expect(text.endsWith('\nRead the full article:\n' + source)).toBe(true);
      expect(text.match(/Read the full article:/g)).toHaveLength(1);
    }
    expect(prepareDrafts(prepared, source)).toEqual(prepared);
    expect(qualityCheck(prepared, source).passed).toBe(true);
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
    const tail = '\n• One\n• Two\n' + footer;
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
