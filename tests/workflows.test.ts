import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { scan, validate } from '../scripts/validate-workflows.ts';
import { workflows } from '../scripts/build-workflows.ts';
import type { Drafts } from '../scripts/quality-check.ts';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const main: typeof workflows['blog-to-social'] = read('workflows/blog-to-social.json');
const errors: typeof main = read('workflows/error-handler.json');
const drafts: Drafts = read('samples/output-drafts.json');
const url = drafts.linkedin_post.split('\n').at(-1)!;
const article = { title: 'API [test] *example*', url, body: 'Public URL retrieval' };
const start = { article, started_at: new Date(0).toISOString() };
const node = (name: string) => [...main.nodes, ...errors.nodes].find(n => n.name === name)!;

// Exercise the checked-in JS with the small subset of the n8n context it consumes.
function run(name: string, data: unknown, refs: Record<string, unknown> = {}) {
  const source = String(node(name).parameters.jsCode);
  const execute = new Function('$input', '$', '$vars', '$execution', '$runIndex', source);
  const prior = (key: string) => ({ last: () => ({ json: refs[key] }) });
  return execute({ first: () => ({ json: data }) }, prior, { LLM_PROVIDER: 'openai' }, { id: 42 }, 0);
}
function condition(name: string, data: unknown) {
  const group = node(name).parameters.conditions as { conditions: { leftValue: string }[] };
  const expr = group.conditions[0].leftValue.slice(3,-2);
  return new Function('$json', 'return ' + expr)(data);
}
it('deduplicates by canonical URL and bounds the text', () => {
  const clean = run('Clean article', { headline: ' Title ', canonical: '/post/#section',
    grassBody: 'a'.repeat(20000), grassDate: 'Published October 8, 2026' }, { 'Start article': { url } })[0].json;
  expect(clean.article.body).toHaveLength(12000);
  expect(clean.article.url).toBe('https://www.grass.io/post/');
  expect(clean.article.published).toBe('October 8, 2026');
  for (const label of ['Already logged?', 'Handled during wait?']) {
    expect(condition(label, {})).toBe(false);
    expect(condition(label, { article_url: url })).toBe(true);
  }
});
it('sends all issues back once and preserves warnings on a second failure', () => {
  const refs = { 'Clean article': start };
  const input = run('Draft input', {}, refs)[0].json;
  const invalid = { ...drafts, x_thread: ['[link]'] };
  const first = run('Quality check', invalid, { 'Draft input': input })[0].json;
  expect(condition('Needs first repair?', first)).toBe(true);
  const repair = run('Draft input', first, refs)[0].json;
  expect(repair).toEqual({ article, previous_drafts: invalid, issues: first.issues });
  for (const copy of [invalid, drafts]) {
    const last = run('Quality check', { output: copy }, { 'Draft input': repair })[0].json;
    expect(last.quality_passed_first_try).toBe(false);
    expect(last.llm_retries).toBe(1);
    expect(condition('Needs first repair?', last)).toBe(false);
    const packet = run('Review packet', last, refs)[0].json;
    expect(packet.message).toContain(copy === drafts ? 'PASS' : 'CHECK BEFORE APPROVING');
    expect(packet.message).toContain('1. ');
    expect(packet.message).toContain(url);
  }
});
it('delivers long reviews without dropping text or exceeding the Telegram limit', () => {
  const long = { ...drafts, linkedin_post: '🌱'.repeat(4200) + url };
  const packet = run('Review packet', { drafts: long, issues: [], passed: true, llm_retries: 0 },
    { 'Clean article': start })[0].json;
  expect(packet.pages.length).toBeGreaterThan(1);
  for (const page of [...packet.pages, packet.message]) expect(page.length).toBeLessThan(4096);
  expect(packet.pages.join('').match(/🌱/gu)).toHaveLength(4200);
});
it.each([[true, 'approved'], [false, 'rejected'], [undefined, 'expired'], ['true', 'expired']] as const)
  ('routes %s safely and creates a single log row', (approved, expected) => {
    const review = run('Quality check', drafts, { 'Draft input': { article } })[0].json;
    expect(review.quality_passed_first_try).toBe(true);
    const response = approved === undefined ? { message: 'waiting' } : { data: { approved, reason: 'Check wording' } };
    const result = run('Read decision', response, { 'Clean article': start, 'Quality check': review })[0].json;
    expect(result.decision).toBe(expected);
    const refs = { 'Read decision': result };
    const restored = run('Restore review', {}, refs)[0].json;
    expect(condition('Approved?', restored)).toBe(expected === 'approved');
    expect(condition('Rejected?', restored)).toBe(expected === 'rejected');
    expect(restored.drafts.discord_announcement).toBe(drafts.discord_announcement);
    if (expected === 'approved') {
      const rows = run('Two queue rows', {}, refs);
      expect(rows).toHaveLength(2);
      expect(JSON.parse(rows[0].json.content)).toEqual(drafts.x_thread);
      expect(rows[1].json.content).toBe(drafts.linkedin_post);
    }
    if (expected === 'rejected') expect(run('Rejection row', {}, refs)[0].json.reason).toBe('Check wording');
    const logs = run('One run row', {}, refs);
    expect(logs).toHaveLength(1);
    expect(logs[0].json).toMatchObject({ decision: expected, article_url: url, llm_retries: 0 });
  });
it('formats an execution error for Telegram', () => {
  const text = run('Format incident', { workflow: { name: 'Test' },
    execution: { lastNodeExecuted: 'Fetch', url: 'local/1', error: { message: '<timeout>' } } })[0].json.text;
  expect(text).toContain('Test\nNode: Fetch\nError: &lt;timeout&gt;\nlocal/1');
});
it('rejects broken edges and suspicious values', () => {
  const broken = structuredClone(main);
  broken.connections['Approved?'].main[0][0].node = 'Missing';
  expect(() => validate(broken, main)).toThrow(/connection/);
  for (const bad of ['sk-' + 'x'.repeat(30), '123456:' + 'a'.repeat(35), 'https://example.org/' + 'webhooks/123/x',
    { api_key: 'example' }, { credentials: { id: 123 } }]) expect(() => scan({ nodes: [bad] })).toThrow();
});
