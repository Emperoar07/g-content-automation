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

it('keeps the Sprout workflow names and the error link together', () => {
  expect(main.name).toBe('Sprout: Blog to Social');
  expect(errors.name).toBe('Sprout: Error Alerts');
  expect(main.settings.errorWorkflow).toBe(errors.id);
  const pkg = read('package.json');
  expect(pkg.name).toBe('sproutcontentengine');
  expect(pkg.description).toBe("Turn one blog post into approved posts for every channel, in your brand's voice.");
  expect(readFileSync('README.md', 'utf8').replaceAll('\r\n', '\n')).toMatch('# Sprout\n\n' + pkg.description);
});

// Exercise the checked-in JS with the small subset of the n8n context it consumes.
function run(name: string, data: unknown, refs: Record<string, unknown> = {}, previous = 'Gemini drafts') {
  const source = String(node(name).parameters.jsCode);
  const execute = new Function('$input', '$', '$execution', '$runIndex', '$prevNode', source);
  const prior = (key: string) => ({ first: () => ({ json: refs[key] }), last: () => ({ json: refs[key] }) });
  const input = { first: () => ({ json: data }), all: () => [data].flat().map(json => ({ json })) };
  return execute(input, prior, { id: 42 }, 0, { name: previous });
}
function condition(name: string, data: unknown, refs: Record<string, unknown> = {}) {
  const group = node(name).parameters.conditions as { conditions: { leftValue: string }[] };
  const expr = group.conditions[0].leftValue.slice(3,-2);
  return new Function('$json', '$', 'return ' + expr)(data, (key: string) =>
    ({ first: () => ({ json: refs[key] }), isExecuted: key in refs }));
}
const config = { LLM_PROVIDER: 'free_fallback', OPENROUTER_MODEL: 'openrouter/free',
  TELEGRAM_CHAT_ID: '12345', SHEET_ID: 'test-sheet' };
it('keeps the incoming link and shares one Config across all intake paths', () => {
  expect([...main.nodes, ...errors.nodes].filter(n => n.name === 'Config')).toHaveLength(1);
  expect(node('Config').parameters.includeOtherFields).toBe(true);
  for (const source of ['Paste article URL', 'Grass Learn hourly', 'Alert settings request']) {
    expect(main.connections[source].main[0][0].node).toBe('Config');
  }
  expect(condition('Only need chat ID?', config)).toBe(false);
  expect(run('Start article', { ...config, link: url })[0].json.url).toBe(url);
  for (const key of Object.keys(config)) {
    expect(() => run('Start article', { ...config, link: url, [key]: '' })).toThrow(key);
  }
});
it('keeps all Sheet and Telegram destinations tied to the shared settings', () => {
  for (const n of main.nodes.filter(n => n.type.endsWith('.googleSheets'))) {
    expect(n.parameters.documentId).toMatchObject({ value: "={{ $('Config').first().json.SHEET_ID }}" });
  }
  for (const n of main.nodes.filter(n => n.type.endsWith('.telegram'))) {
    expect(n.parameters.chatId).toBe("={{ $('Config').first().json.TELEGRAM_CHAT_ID }}");
  }
  expect(node('Get alert destination').parameters.workflowId).toMatchObject({ value: '={{ $json.workflow.id }}' });
  expect(node('Alert reviewer').parameters.chatId).toBe('={{ $json.TELEGRAM_CHAT_ID }}');
});
it.each(['openai', 'anthropic'])('selects %s without sending settings to the model', provider => {
  const refs = { Config: { ...config, LLM_PROVIDER: provider }, 'Clean article': start };
  const input = run('Draft input', {}, refs)[0].json;
  expect(input).toEqual({ article });
  expect(condition('Use OpenAI?', input, refs)).toBe(provider === 'openai');
});
const route = (source: string, output = 0) => main.connections[source].main[output].map(edge => edge.node);

it('starts on Gemini and only uses a free OpenRouter model on the default route', () => {
  const fields = node('Config').parameters.assignments as { assignments: {name: string; value: string}[] };
  expect(Object.fromEntries(fields.assignments.map(a => [a.name, a.value]))).toMatchObject({
    LLM_PROVIDER: 'free_fallback', OPENROUTER_MODEL: 'openrouter/free',
  });
  expect(condition('Free fallback?', {}, { Config: config })).toBe(true);
  expect(route('Free fallback?')).toEqual(['Gemini drafts']);
  expect(route('Free fallback?', 1)).toEqual(['Use OpenAI?']);
  expect(route('Use OpenAI?')).toEqual(['OpenAI drafts']);
  expect(route('Use OpenAI?', 1)).toEqual(['Anthropic drafts']);
  expect(node('Gemini chat').parameters.modelName).toBe('models/gemini-2.5-flash');
  expect(node('Groq chat').parameters.model).toBe('llama-3.3-70b-versatile');
  expect(node('OpenRouter chat').parameters.options).toMatchObject({ baseURL: 'https://openrouter.ai/api/v1' });
  const startWith = (model: string) => run('Start article', { ...config, link: url, OPENROUTER_MODEL: model });
  expect(startWith('provider/model:free')[0].json.url).toBe(url);
  expect(() => startWith('provider/model')).toThrow(/OPENROUTER_MODEL/);
  expect(() => startWith('provider/model:free,paid')).toThrow(/OPENROUTER_MODEL/);
});

it.each([
  ['Gemini', 'Groq drafts'], ['Groq', 'OpenRouter drafts'], ['OpenRouter', 'Drafting failed'],
  ['OpenAI', 'Drafting failed'], ['Anthropic', 'Drafting failed'],
])('retries %s once, routes only failures onward and records a success', (provider, fallback) => {
  const label = provider + ' drafts';
  expect(node(label)).toMatchObject({
    retryOnFail: true, maxTries: 2, waitBetweenTries: 2000, onError: 'continueErrorOutput',
  });
  expect(route(label)).toEqual(['Quality check']);
  expect(route(label, 1)).toEqual([fallback]);
  expect(node(provider + ' schema').parameters).toEqual(node('Gemini schema').parameters);
  const prompt = String(node(label).parameters.text);
  expect(prompt).toContain("$('Draft input').last(0, -1).json");
  expect(prompt).not.toContain('$json');
  const refs = { 'Draft input': { article }, 'Clean article': start };
  const checked = run('Quality check', { output: drafts }, refs, label)[0].json;
  const source = provider.toLowerCase();
  expect(checked.llm_provider).toBe(source);
  expect(checked.drafts).toEqual(drafts);
  expect(run('Review packet', checked, refs)[0].json.message).toContain('Provider: ' + source);
  const result = run('Read decision', { data: { approved: true } }, { ...refs, 'Quality check': checked })[0].json;
  const log = run('One run row', {}, { 'Read decision': result })[0].json;
  expect(log).toMatchObject({ llm_provider: source, decision: 'approved', llm_retries: 0 });
  expect(condition('No drafts?', log)).toBe(false);
});

it('credits the final provider when a rewrite changes providers', () => {
  const first = run('Quality check', { ...drafts, x_thread: [] }, { 'Draft input': { article } }, 'Gemini drafts')[0].json;
  const request = run('Draft input', first, { 'Clean article': start })[0].json;
  const fixed = run('Quality check', drafts, { 'Draft input': request }, 'Groq drafts')[0].json;
  expect(fixed).toMatchObject({ passed: true, llm_provider: 'groq', llm_retries: 1, quality_passed_first_try: false });
  expect(condition('Needs first repair?', fixed)).toBe(false);
});

it.each([0, 1])('logs exhaustion with %i rewrites and sends only an alert', retries => {
  const input = retries ? { article, previous_drafts: drafts } : { article };
  const refs = { Config: config, 'Clean article': start, 'Draft input': input };
  const row = run('Drafting failed', { error: 'private failure details' }, refs)[0].json;
  expect(row).toMatchObject({ article_url: url, decision: 'llm_failed', llm_provider: 'none',
    quality_passed_first_try: false, llm_retries: retries });
  expect(row).not.toHaveProperty('drafts');
  expect(route('Drafting failed')).toEqual(['Append Run Log']);
  expect(route('Append Run Log')).toEqual(['No drafts?']);
  expect(condition('No drafts?', row)).toBe(true);
  expect(route('No drafts?')).toEqual(['Failure notice']);
  expect(route('Failure notice')).toEqual(['Alert drafting failure']);
  expect(node('Alert drafting failure').parameters.operation).toBe('sendMessage');
  expect(route('Alert drafting failure')).toEqual(['One article']);
  const notice = run('Failure notice', row, refs)[0].json.text;
  expect(notice.split('\n')[0]).toBe('Sprout: run failed');
  expect(notice).toContain(url);
  expect(notice).not.toContain('private failure details');
  expect(notice).not.toContain(drafts.x_thread[0]);
});

it.each(['Check prior decisions', 'Check other decisions'])('ignores failure rows in %s without hiding later approvals', label => {
  const failed = { article_url: url, decision: 'llm_failed' };
  const done = { article_url: url, decision: 'approved' };
  expect(run(label, [failed, failed])).toEqual([{ json: {} }]);
  expect(run(label, [failed, done, failed])).toEqual([{ json: done }]);
});

it('rejects routing changes that could enter the paid path', () => {
  const broken = structuredClone(main);
  broken.connections['Groq drafts'].main[1][0].node = 'OpenAI drafts';
  expect(() => validate(broken, main)).toThrow(/fallback route/);
});

it('uses the native Discord webhook and neutralizes mentions before review', () => {
  const discord = node('Post to Discord');
  expect(discord.type).toBe('n8n-nodes-base.discord');
  expect(discord.parameters).toEqual({ authentication: 'webhook', operation: 'sendLegacy',
    content: '={{ $json.drafts.discord_announcement }}', options: { wait: true } });
  const data = { ...drafts, discord_announcement: '@everyone @here <@123> <@!123> <@&456>' };
  const result = run('Quality check', data, { 'Draft input': { article } })[0].json;
  expect(result.drafts.discord_announcement).not.toContain('@');
});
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
    expect(packet.message.split('\n')[0]).toBe('Sprout: drafts ready for review');
    expect(packet.message).toContain(copy === drafts ? 'Checks passed' : 'Please check these issues');
    expect(packet.message).toContain('1. ');
    expect(packet.message).toContain(url);
  }
});
it('delivers long reviews without dropping text or exceeding the Telegram limit', () => {
  const long = { ...drafts, linkedin_post: '🌱'.repeat(4200) + url };
  const packet = run('Review packet', { drafts: long, issues: [], passed: true, llm_retries: 0, llm_provider: 'openrouter' },
    { 'Clean article': start })[0].json;
  expect(packet.message).toContain('Provider: openrouter');
  expect(packet.message.split('\n')[0]).toBe('Sprout: drafts ready for review');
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
    expect(logs[0].json).toMatchObject({ decision: expected, article_url: url, llm_retries: 0, llm_provider: 'gemini' });
  });
it('returns only the chat ID to the separate handler and formats an execution error', () => {
  const failure = { workflow: { name: 'Test', id: main.id },
    execution: { lastNodeExecuted: 'Fetch', url: 'local/1', error: { message: '<timeout>' } } };
  expect(condition('Only need chat ID?', config, { 'Alert settings request': failure })).toBe(true);
  expect(main.connections['Only need chat ID?'].main[0][0].node).toBe('Return chat ID');
  expect(main.connections['Return chat ID']).toBeUndefined();
  const dest = run('Return chat ID', { ...failure, ...config })[0].json;
  expect(dest).toEqual({ TELEGRAM_CHAT_ID: config.TELEGRAM_CHAT_ID });
  const alert = run('Format incident', dest, { 'Workflow failed': failure })[0].json;
  expect(alert.text).toBe('Sprout: run failed\nTest\nStep: Fetch\nError: &lt;timeout&gt;\nlocal/1');
  expect(alert.TELEGRAM_CHAT_ID).toBe(config.TELEGRAM_CHAT_ID);
});
it('rejects project variables, extra settings and a webhook in the export', () => {
  expect(() => scan('={{ $' + 'vars.SHEET_ID }}')).toThrow(/Config/);
  const changed = structuredClone(main);
  const fields = changed.nodes.find(n => n.name === 'Config')!.parameters.assignments as { assignments: unknown[] };
  fields.assignments.push({ name: 'DISCORD_WEBHOOK_URL', value: '' });
  expect(() => validate(changed, workflows['blog-to-social'])).toThrow(/Config/);
  const unsafe = structuredClone(main);
  unsafe.nodes.find(n => n.name === 'Post to Discord')!.parameters.url = 'inline';
  expect(() => validate(unsafe, workflows['blog-to-social'])).toThrow(/Webhook/);
});
it('rejects broken edges and suspicious values', () => {
  const broken = structuredClone(main);
  broken.connections['Approved?'].main[0][0].node = 'Missing';
  expect(() => validate(broken, main)).toThrow(/connection/);
  for (const bad of ['sk-' + 'x'.repeat(30), '123456:' + 'a'.repeat(35), 'https://example.org/' + 'webhooks/123/x',
    { api_key: 'example' }, { credentials: { id: 123 } }]) expect(() => scan({ nodes: [bad] })).toThrow();
});
