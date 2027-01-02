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
const footer = 'Read the full article:\n' + url;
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
  expect(readFileSync('README.md', 'utf8').replaceAll('\r\n', '\n')).toContain(
    '# <img src="assets/SproutStem.svg" alt="Sprout" width="230">\n\n' + pkg.description);
});

// Exercise the checked-in JS with the small subset of the n8n context it consumes.
function run(name: string, data: unknown, refs: Record<string, unknown> = {}, previous = 'Gemini drafts') {
  const source = String(node(name).parameters.jsCode);
  const execute = new Function('$input', '$', '$execution', '$runIndex', '$prevNode', source);
  const prior = (key: string) => ({ isExecuted: key in refs, first: () => ({ json: refs[key] }), last: () => ({ json: refs[key] }) });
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
  TELEGRAM_CHAT_ID: String(12 + 3), SHEET_ID: 'test-sheet', WEBHOOK_BASE_URL: 'https://example.org' };
it('keeps the incoming link and shares one Config across all intake paths', () => {
  expect([...main.nodes, ...errors.nodes].filter(n => n.name === 'Config')).toHaveLength(1);
  expect(node('Config').parameters.includeOtherFields).toBe(true);
  for (const source of ['Paste article URL', 'Keep Grass articles', 'Alert settings request', 'Open drafts', 'Open review', 'Submit review']) {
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
    if (['Reply got it', 'Reply unsupported link'].includes(n.name)) {
      expect(n.parameters.chatId).toBe("={{ $('Telegram Trigger').first().json.message.chat.id }}");
      continue;
    }
    const field = ['Post to Telegram', 'Send Telegram photo'].includes(n.name) ? 'TELEGRAM_CHANNEL_ID' : 'TELEGRAM_CHAT_ID';
    expect(n.parameters.chatId).toBe("={{ $('Config').first().json." + field + " }}");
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

it('requires a successful reply in the original Telegram chat before Config', () => {
  expect(node('Telegram Trigger')).toMatchObject({
    type: 'n8n-nodes-base.telegramTrigger', parameters: { updates: ['message'] },
  });
  expect(route('Telegram Trigger')).toEqual(['Extract first URL']);
  expect(route('Extract first URL')).toEqual(['Grass blog link?']);
  expect(route('Grass blog link?')).toEqual(['Reply got it']);
  expect(route('Reply got it')).toEqual(['Restore URL']);
  expect(route('Restore URL')).toEqual(['Config']);
  expect(node('Reply got it')).not.toHaveProperty('onError');
  expect(node('Reply got it')).toMatchObject({
    type: 'n8n-nodes-base.telegram',
    parameters: { operation: 'sendMessage', text: 'Got it, generating drafts…',
      additionalFields: { appendAttribution: false } },
  });
  const message = { chat: { id: -42 }, text: 'Please draft (' + url + '). Also https://example.org/second' };
  const chat = String(node('Reply got it').parameters.chatId).slice(3,-2);
  expect(new Function('$', 'return ' + chat)((name: string) => {
    expect(name).toBe('Telegram Trigger');
    return { first: () => ({ json: { message } }) };
  })).toBe(message.chat.id);
  const input = run('Extract first URL', { message });
  expect(input).toEqual([{ json: { link: url } }]);
  expect(condition('Grass blog link?', input[0].json)).toBe(true);
  const refs = { 'Telegram Trigger': { message } };
  expect(condition('Only need chat ID?', input[0].json, refs)).toBe(false);
  expect(condition('Web request?', input[0].json, refs)).toBe(false);
  expect(condition('Read feed images?', input[0].json, refs)).toBe(false);
  expect(route('Read feed images?', 1)).toEqual(['Start article']);
});

it.each([
  [url, url],
  ['Read ' + url + '.', url],
  ['Read this\nhttps://www.grass.io/learn/(one)?a=2&b=3#part', 'https://www.grass.io/learn/(one)?a=2&b=3'],
  ['<HTTPS://WWW.GRASS.IO/learn/article>', 'HTTPS://WWW.GRASS.IO/learn/article'],
  ['Read ' + url + '?post=4.', url + '?post=4'],
  ['See (https://www.grass.io/learn/story_(series))', 'https://www.grass.io/learn/story_(series)'],
])('passes Telegram links through the normal article steps for %s', (text, expected) => {
  const message = { text, chat: { id: 42 } };
  const input = run('Extract first URL', { message })[0].json;
  expect(condition('Grass blog link?', input)).toBe(true);
  const receipt = { ok: true, result: { text: 'Got it, generating drafts…' } };
  const restored = run('Restore URL', receipt, { 'Extract first URL': input })[0].json;
  expect(restored).toEqual({ link: input.link });
  const started = run('Start article', { ...restored, ...config })[0].json;
  expect(started.url).toBe(expected);
  expect(started.fetchUrl).toBe(expected.replace(/\/?(\?.*)?$/, '/$1'));
  const cleaned = run('Clean article', { headline: 'Article', articleBody: 'Text '.repeat(30) },
    { 'Start article': started })[0].json;
  expect(cleaned.article.url).toBe(expected);
  expect(render(review({ ...saved, article_url: expected })).html).toContain(
    'href="' + expected.replaceAll('&', '&amp;') + '">Read the article');
});

it.each([
  'https://example.org/learn/post', 'http://www.grass.io/learn/post', 'https://grass.io/learn/post',
  'https://www.grass.io.other.example/learn/post', 'https://www.grass.io@other.example/learn/post',
  'https://www.grass.io:8080/learn/post', 'https://www.grass.io/learn/', 'https://www.grass.io/learn/?page=1',
  'https://www.grass.io/learning/post', 'https://www.grass.io/LEARN/post', 'https://www.grass.io/about/',
  'https://www.grass.io/learn/../about', 'https://www.grass.io/learn/%2e%2e/about',
  'https://www.grass.io/learn/post/..', 'https://www.grass.io/learn/%2Fother',
  'https://www.grass.io/learn/..\\about', 'https://www.grass.io/learn/%zz',
])('rejects %s before fetching an article or confirming a run', link => {
  const message = { text: link + ' then ' + url, chat: { id: 42 } };
  const extracted = run('Extract first URL', { message })[0].json;
  expect(condition('Grass blog link?', extracted)).toBe(false);
  expect(route('Grass blog link?', 1)).toEqual(['Reply unsupported link']);
  expect(node('Reply unsupported link').parameters).toMatchObject({
    operation: 'sendMessage', additionalFields: { appendAttribution: false },
    text: 'Only Grass blog links are supported. Please send a link from grass.io/learn/',
  });
  expect(main.connections['Reply unsupported link']).toBeUndefined();
  expect(() => run('Start article', { link })).toThrow('Only Grass blog links are supported');
  expect(run('Keep Grass articles', { link })).toEqual([]);
});

it('silently skips unsupported feed items and keeps later articles and their images', () => {
  expect(route('Grass Learn hourly')).toEqual(['Keep Grass articles']);
  const valid = { link: url, enclosure: { url: 'https://example.org/cover.jpg' } };
  expect(run('Keep Grass articles', [{}, { link: 'https://example.org/' }, valid])).toEqual([{ json: valid }]);
});

it('does not follow redirects or replace a Grass link with an outside address', () => {
  expect(node('Fetch article').parameters).toMatchObject({
    url: '={{ $json.fetchUrl }}', options: { redirect: { redirect: { followRedirects: false } } },
  });
  for (const canonical of ['https://example.org/story', '/about/', '//example.org/learn/post']) {
    const page = { headline: 'Title', grassBody: 'a'.repeat(100), canonical };
    expect(run('Clean article', page, { 'Start article': { url } })[0].json.article.url).toBe(url);
  }
});

it.each(['', 'hello', '/start', 'www.example.org', 'ftp://example.org/a', 'https://', undefined])(
  'stops without a reply or a draft for Telegram text %s', text => {
    expect(run('Extract first URL', { message: { text, chat: { id: 42 } } })).toEqual([]);
  });

it('ignores Telegram channel posts, messages from bots and messages without a chat', () => {
  const message = { text: url, chat: { id: 42 } };
  expect(run('Extract first URL', { channel_post: message })).toEqual([]);
  expect(run('Extract first URL', { message: { ...message, from: { is_bot: true } } })).toEqual([]);
  expect(run('Extract first URL', { message: { text: url } })).toEqual([]);
});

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
  expect(node('Gemini chat').parameters.modelName).toBe('models/gemini-3.5-flash-lite');
  expect(node('Groq chat').parameters.model).toBe('openai/gpt-oss-120b');
  expect(node('OpenRouter chat').parameters.options).toMatchObject({ baseURL: 'https://openrouter.ai/api/v1' });
  const startWith = (model: string) => run('Start article', { ...config, link: url, OPENROUTER_MODEL: model });
  expect(startWith('provider/model:free')[0].json.url).toBe(url);
  expect(() => startWith('provider/model')).toThrow(/OPENROUTER_MODEL/);
  expect(() => startWith('provider/model:free,paid')).toThrow(/OPENROUTER_MODEL/);
});

const promptFile = (file: string) => readFileSync('prompts/' + file + '.md', 'utf8').replaceAll('\r\n', '\n').trim();

it.each(['Gemini', 'Groq', 'OpenRouter', 'OpenAI', 'Anthropic'])(
  'passes the current article and rewrite notes to %s across successive articles', provider => {
    const params = node(provider + ' drafts').parameters;
    expect(params.messages).toEqual({ messageValues: [
      { type: 'SystemMessagePromptTemplate', message: promptFile('brand-voice') },
    ] });
    expect(params.text).toBe('=' + promptFile('repurpose-prompt'));
    const expression = String(params.text).split('\nInput\n')[1];
    expect(expression).toBe("{{ JSON.stringify($json.article ? $json : { article: $('Clean article').first().json.article }) }}");
    const evaluate = new Function('$json', '$', 'return ' + expression.slice(2, -2));
    const serviceError = { error: 'Simulated failure' };
    for (const current of [article, { title: 'Another article', url: url + '?story=2', body: 'Different facts' }]) {
      const clean = { ...start, article: current };
      const render = (input: unknown) => JSON.parse(evaluate(input, (name: string) => {
        expect(name).toBe('Clean article');
        return { first: () => ({ json: clean }) };
      }));
      expect(render(serviceError)).toEqual({ article: current });
      const issues = ['Expand the LinkedIn post'];
      for (const rewrite of [false, true]) {
        const previous = rewrite ? { passed: false, issues, drafts } : {};
        const request = run('Draft input', previous, { 'Clean article': clean })[0].json;
        const input = ['Groq', 'OpenRouter'].includes(provider)
          ? run(provider + ' input', serviceError, { 'Draft input': request })[0].json
          : request;
        expect(render(input)).toEqual(rewrite
          ? { article: current, previous_drafts: drafts, issues }
          : { article: current });
      }
    }
  });

it.each([
  ['Gemini', 'Groq input'], ['Groq', 'OpenRouter input'], ['OpenRouter', 'Drafting failed'],
  ['OpenAI', 'Drafting failed'], ['Anthropic', 'Drafting failed'],
])('retries %s once, routes only failures onward and records a success', (provider, fallback) => {
  const label = provider + ' drafts';
  expect(node(label)).toMatchObject({
    retryOnFail: true, maxTries: 2, waitBetweenTries: 2000, onError: 'continueErrorOutput',
  });
  expect(route(label)).toEqual(['Quality check']);
  expect(route(label, 1)).toEqual([fallback]);
  if (fallback.endsWith(' input')) expect(route(fallback)).toEqual([fallback.replace(' input', ' drafts')]);
  expect(node(provider + ' schema').parameters).toEqual(node('Gemini schema').parameters);
  const refs = { 'Draft input': { article }, 'Clean article': start };
  const checked = run('Quality check', { output: drafts }, refs, label)[0].json;
  const source = provider.toLowerCase();
  expect(checked.llm_provider).toBe(source);
  expect(checked.drafts).toEqual(drafts);
  const row = save(checked);
  expect(row.llm_provider).toBe(source);
  const message = packet(row);
  expect(message).not.toContain('Written by');
  expect(message.toLowerCase()).not.toContain(source);
  const log = run('Decision row', [], { Config: config, 'Check review': { row, decision: 'approved' } })[0].json;
  expect(log).toMatchObject({ llm_provider: source, decision: 'approved', llm_retries: 0 });
});

it.each([
  { x_thread: [] }, { x_thread: ' ' }, { x_thread: null }, { x_thread: [' \t\n'] },
  { x_thread: [...drafts.x_thread, ''] }, { discord_announcement: '\n  ' },
  { discord_announcement: undefined }, { linkedin_post: '' }, { linkedin_post: null },
])('stops an empty draft before review on both attempts (%#)', change => {
  const output = { ...drafts, ...change };
  for (const request of [{ article }, { article, previous_drafts: drafts }]) {
    expect(() => run('Quality check', { output }, { 'Draft input': request })).toThrow(/blank/);
  }
});

it('corrects every channel before checking, saving and preparing Telegram copy', () => {
  const wrong = 'https://invented.example/other?item=42#top';
  const output = {
    ...drafts,
    x_thread: drafts.x_thread.map((post, i) => i === 0 ?
      'Compare the results. http://wrong.example/a www.wrong.example/b' : post.replace(url, wrong)),
    discord_announcement: drafts.discord_announcement.replace('\n' + url, ' <' + wrong + '>'),
    linkedin_post: drafts.linkedin_post.replace(url, 'HTTPS://wrong.example/post.'),
  };
  const checked = run('Quality check', { output }, { 'Draft input': { article } })[0].json;
  expect(checked.passed).toBe(true);
  expect(checked.drafts.x_thread[0]).toBe('Compare the results.');
  expect(checked.drafts.x_thread.slice(1)).toEqual(drafts.x_thread.slice(1));
  expect(checked.drafts.discord_announcement).toBe(drafts.discord_announcement);
  expect(checked.drafts.linkedin_post).toBe(drafts.linkedin_post);
  const row = save(checked);
  expect(row.telegram_post).toBe(drafts.discord_announcement);
  for (const text of [row.discord_announcement, row.telegram_post, row.linkedin_post, JSON.parse(row.x_thread).at(-1)]) {
    expect(text.endsWith('\n' + footer)).toBe(true);
    expect(text.match(/Read the full article:/g)).toHaveLength(1);
  }
  expect(JSON.stringify(row)).not.toMatch(/wrong\.example|invented\.example/);
});

it('checks the length after a rewrite replaces a short link with the real article link', () => {
  const replacement = url + '?query=$&value=2';
  const request = { article: { ...article, url: replacement }, previous_drafts: drafts };
  const result = run('Quality check', { ...drafts,
    x_thread: [...drafts.x_thread.slice(0, -1), 'a'.repeat(255) + ' https://x.co/a'],
    discord_announcement: 'Title\n• First www.wrong.example\n• Second https://bad.example',
  }, { 'Draft input': request })[0].json;
  const ending = '\nRead the full article:\n' + replacement;
  expect(result.drafts.x_thread.at(-1)).toBe('a'.repeat(255) + ending);
  expect(result.drafts.linkedin_post.endsWith(ending)).toBe(true);
  expect(result.drafts.discord_announcement).toBe('Title\n• First\n• Second' + ending);
  expect(result.issues).toContain('X 6 exceeds 280 characters');
});

it('moves an inline Discord link without losing prose and keeps the LinkedIn ending rule', () => {
  const output = {
    ...drafts,
    discord_announcement: 'Title\n• Read [the study](https://example.org/report) for details.\n• Check the figures.',
    linkedin_post: 'See the study (https://example.org/report) for the results.',
  };
  const result = run('Quality check', output, { 'Draft input': { article } })[0].json;
  expect(result.drafts.discord_announcement).toBe('Title\n• Read the study for details.\n• Check the figures.\n' + footer);
  expect(result.drafts.linkedin_post).toBe('See the study for the results.\n' + footer);
  expect(result.issues).toContainEqual(expect.stringContaining('This post has 11. Expand'));
});

it.each([[119, 'Expand', 120], [181, 'Shorten', 180]] as const)(
  'requires a rewrite for %i LinkedIn words before review', (count, instruction, limit) => {
    const post = (words: number) => ({ ...drafts, linkedin_post: 'word '.repeat(words - 5).trim() + '\n' + footer });
    const first = run('Quality check', post(count), { 'Draft input': { article } })[0].json;
    expect(condition('Needs first repair?', first)).toBe(true);
    const repair = run('Draft input', first, { 'Clean article': start })[0].json;
    expect(repair.article).toEqual(article);
    expect(repair.issues).toContainEqual(expect.stringContaining('This post has ' + count + '. ' + instruction));
    const refs = { 'Draft input': repair };
    expect(() => run('Quality check', post(count), refs)).toThrow(/No drafts were sent for review/);
    const fixed = run('Quality check', post(limit), refs)[0].json;
    expect(fixed.passed).toBe(true);
    expect(condition('Needs first repair?', fixed)).toBe(false);
});

it('credits the final provider when a rewrite changes providers', () => {
  const first = run('Quality check', { ...drafts, x_thread: drafts.x_thread.slice(0, 3) }, { 'Draft input': { article } }, 'Gemini drafts')[0].json;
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
  expect(route('Append Run Log')).toEqual(['Failure notice']);
  expect(route('Failure notice')).toEqual(['Alert drafting failure']);
  expect(node('Alert drafting failure').parameters.operation).toBe('sendMessage');
  expect(route('Alert drafting failure')).toEqual(['One article']);
  const notice = run('Failure notice', row, refs)[0].json.text;
  expect(notice.split('\n')[0]).toBe('Sprout: run failed');
  expect(notice).toContain(url);
  expect(notice).not.toContain('private failure details');
  expect(notice).not.toContain(drafts.x_thread[0]);
});

it.each(['Check prior decisions'])('ignores failure rows in %s without hiding later approvals', label => {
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
    content: '={{ $json.text }}', options: { wait: true } });
  const data = { ...drafts, discord_announcement: '@everyone @here <@123> <@!123> <@&456>' };
  const result = run('Quality check', data, { 'Draft input': { article } })[0].json;
  expect(result.drafts.discord_announcement).not.toContain('@');
});
it('deduplicates by canonical URL and bounds the text', () => {
  const clean = run('Clean article', { headline: ' Title ', canonical: '/learn/post/#section',
    grassBody: 'a'.repeat(20000), grassDate: 'Published October 8, 2026' }, { 'Start article': { url } })[0].json;
  expect(clean.article.body).toHaveLength(12000);
  expect(clean.article.url).toBe('https://www.grass.io/learn/post/');
  expect(clean.article.published).toBe('October 8, 2026');
  for (const label of ['Already logged?']) {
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
  expect(repair).toEqual({ article, previous_drafts: first.drafts, issues: first.issues });
  expect(repair.previous_drafts.x_thread[0]).toBe('[link]\n' + footer);
  for (const copy of [invalid, drafts]) {
    const last = run('Quality check', { output: copy }, { 'Draft input': repair })[0].json;
    expect(last.quality_passed_first_try).toBe(false);
    expect(last.llm_retries).toBe(1);
    expect(condition('Needs first repair?', last)).toBe(false);
    const text = packet(save(last));
    expect(text.split('\n')[0]).toBe('Sprout: drafts ready for review');
    expect(text).toContain(copy === drafts ? 'Checks passed' : 'Please check the notes');
    expect(text).toContain('Review drafts');
  }
});
const key = 'a'.repeat(64);
function save(checked: unknown) {
  return run('Draft row', { review_token: key }, { 'Clean article': start, 'Quality check': checked })[0].json;
}
function packet(row: unknown) {
  return run('Review packet', {}, { Config: config, 'Draft row': row })[0].json.text;
}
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

const saved = save(run('Quality check', drafts, { 'Draft input': { article } })[0].json);
const form = { draft: saved.draft_id, token: key };
function review(row = saved, body?: object, query = form) {
  const entry = body ? { 'Submit review': { body } } : { 'Open review': { query } };
  const request = run('Read request', {}, { Config: config, ...entry })[0].json;
  return request.lookup ? run('Check review', row, { Config: config, 'Read request': request })[0].json : request;
}
const render = (data: unknown, refs: Record<string, unknown> = {}) =>
  run('Show page', data, { Config: config, ...refs })[0].json;
it('shows only the Sprout logo in each header', () => {
  const src = 'https://raw.githubusercontent.com/Emperoar07/sprout/main/assets/SproutStem.svg';
  const refs = { 'Decision row': { decision: 'rejected' } };
  for (const view of [review(), { view: 'dashboard' }, { view: 'denied' }, { view: 'result' }]) {
    const { html } = render(view, refs);
    expect(html.match(/<header>.*?<\/header>/gs)).toEqual([
      '<header><img src="' + src + '" alt="Sprout" width="92" height="28"></header>',
    ]);
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
  }
});
const approval = { ...form, decision: 'approve' };
const submit = (fields: object, row = saved) => review(row, { ...approval, ...fields });

it('tries the private review message up to three times without repeating the save', () => {
  expect(node('Send review link')).toMatchObject({ retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 });
  expect(node('Save draft')).not.toHaveProperty('retryOnFail');
  expect(route('Send review link')).toEqual(['One article']);
});

it('stores all copy before the private message and skips the saved article next time', () => {
  expect(route('Needs first repair?', 1)).toEqual(['Private key for draft']);
  expect(route('Save draft')).toEqual(['Review packet']);
  expect(route('Review packet')).toEqual(['Send review link']);
  expect(route('Already logged?', 1)).toEqual(['Find existing draft']);
  expect(condition('Already saved?', saved)).toBe(true);
  expect(saved).toMatchObject({ review_token: key, article_url: url, article_title: article.title,
    discord_announcement: drafts.discord_announcement, telegram_post: drafts.discord_announcement,
    linkedin_post: drafts.linkedin_post, x_thread: JSON.stringify(drafts.x_thread) });
  expect(saved.telegram_post).toContain(url);
  expect(saved.created_at).toBeTruthy();
  for (const name of ['telegram','linkedin','discord','x']) {
    expect(saved[name + '_status']).toBe('not_posted');
    expect(saved[name + '_link']).toBe('');
  }
  expect(packet(saved)).toContain('Review drafts</a>');
  expect(packet(saved)).toContain(drafts.summary_for_reviewer);
  expect(packet(saved)).not.toContain(drafts.x_thread[0]);
  expect(packet(saved)).toContain('draft=' + saved.draft_id + '&amp;token=' + key);
  expect(packet({...saved, summary_for_reviewer: '<'.repeat(8000)}).length).toBeLessThan(4096);
  const long = save({drafts: {...drafts, discord_announcement: 'word '.repeat(300) + '\n' + footer}, issues:[]});
  expect(long.telegram_post.length).toBeLessThan(1000);
  expect(long.telegram_post.endsWith('\n' + footer)).toBe(true);
  expect(long.telegram_post.match(/Read the full article:/g)).toHaveLength(1);
  expect(long.discord_announcement.length).toBeGreaterThan(1000);
});
it('serves an unticked form with an absolute action and a working approval button', () => {
  const { html } = render(review());
  expect(html.match(/type="checkbox"/g)).toHaveLength(4);
  expect(html).not.toMatch(/<input[^>]*checked/);
  expect(html).toContain('action="https://example.org/sprout/review"');
  expect(html).toContain('value="approve" disabled');
  expect(html).toContain('value="reject">Reject');
  expect(html).toContain('button:disabled{background:#dedfdf');
  expect(html).toContain('button{background:#12643b');
  const button = { disabled: false };
  let count = 0;
  let change = () => {};
  const mockForm = { querySelectorAll: () => ({ length: count }),
    addEventListener: (name: string, fn: () => void) => { if (name === 'change') change = fn; } };
  new Function('document','window',html.match(/<script>(.*?)<\/script>/s)[1])(
    { querySelector: () => mockForm, getElementById: () => button }, { addEventListener: () => {} });
  expect(button.disabled).toBe(true);
  for (count of [1, 3, 0]) {
    change();
    expect(button.disabled).toBe(count === 0);
  }
});
it('escapes copy and titles in all views and the private message', () => {
  const title = '<script>bad()</script>';
  const altered = { ...saved, article_title: title, linkedin_post: title, issues: title, article_url: 'javascript:bad()' };
  for (const text of [packet(altered),render(review(altered)).html,render({...altered,view:'dashboard'}).html]) {
    expect(text).toContain('&lt;script&gt;');
    expect(text).not.toContain(title);
    expect(text).not.toContain('javascript:');
  }
});
it.each(['', 'b'.repeat(64), ['a'.repeat(64)], null])('denies a bad key on both requests (%#)', token => {
  const invalid = { ...form, token } as typeof form;
  for (const data of [review(saved, undefined, invalid), submit({ token, discord: 'yes' }), submit({ token, decision: 'reject' })]) {
    expect(data).toEqual({ view: 'denied', status: 403 });
    expect(render(data).html).not.toContain(article.title);
  }
});
it('requires the draft ID to match and rejects missing or duplicate records', () => {
  for (const row of [{}, { ...saved, draft_id: 'another' }, [saved, saved]]) {
    expect(review(row).status).toBe(403);
    expect(submit({ discord: 'yes' }, row).status).toBe(403);
  }
});
it('requires a separate private key for the drafts page and never includes it in links', () => {
  const secret = 'd'.repeat(40);
  function dashboard(expected: string, token: string) {
    return run('Read request', {}, { Config: { DASHBOARD_TOKEN: expected }, 'Open drafts': { query: { token } } })[0].json;
  }
  expect(dashboard('', '').status).toBe(403);
  expect(dashboard(secret, key).status).toBe(403);
  expect(dashboard(secret, secret).lookup).toBe('dashboard');
  const html = render({...saved, view:'dashboard', discord_status:'posted'}).html;
  expect(html).toContain('Available for LinkedIn, Telegram, X');
  expect(html).toContain('token=' + key);
  expect(html).not.toContain(secret);
});
it('refuses stale or empty approvals and offers failed posts again', () => {
  const changed = { ...saved, discord_status: 'posted', linkedin_status: 'failed', x_status: 'queued' };
  const html = render(review(changed)).html;
  expect(html).not.toContain('name="discord"');
  expect(html).not.toContain('name="x"');
  expect(html).toContain('name="linkedin"');
  for (const fields of [{}, { surprise:'yes' }, { discord:'yes', telegram:'yes' }, { x:'yes' }, { decision:'other' }]) {
    expect(submit(fields, changed)).toMatchObject({ status: 409, view: 'review' });
  }
  const selection = submit({ linkedin:'yes', linkedin_post:'untrusted' }, changed);
  const jobs = run('Selected channels', selection, { Config: config });
  expect(jobs).toHaveLength(1);
  expect(jobs[0].json).toMatchObject({channel:'linkedin', text:drafts.linkedin_post});
});
it('closes completed reviews without offering another form', () => {
  const done = { ...saved, discord_status:'posted', linkedin_status:'posted', x_status:'posted', telegram_status:'posted' };
  for (const data of [review(done), submit({ discord:'yes' }, done)]) {
    expect(render(data).html).toContain('This draft has been posted everywhere');
    expect(render(data).html).not.toContain('<form');
    expect(data.decision).toBeUndefined();
  }
});
it('records a rejection without dispatching the checked channels', () => {
  const decision = submit({ decision: 'reject', discord:'yes', reason:' Check the facts ' });
  expect(decision).toMatchObject({ decision:'rejected', reason:'Check the facts' });
  expect(route('Approved?', 1)).toEqual(['Close review']);
  const closed = run('Close review', decision)[0].json;
  expect(render(review({...saved,...closed})).html).not.toContain('<form');
  expect(run('Decision row', closed, { Config:config, 'Check review':decision })[0].json)
    .toMatchObject({ reason:'Check the facts', channels_posted:'', decision:'rejected' });
});
const result = (channel: string, data: object) => run('Channel result', data, {
  Config: config, 'One channel': { channel, draft_id: saved.draft_id },
})[0].json;
it('isolates a failed post, writes only changed columns and records one decision', () => {
  const discord = result('discord', {guild_id:'1', channel_id:'2', id:'3'});
  expect(discord).toEqual({ draft_id:saved.draft_id, discord_status:'posted', discord_link:'https://discord.com/channels/1/2/3' });
  const linkedin = result('linkedin', {error:'service failed'});
  expect(linkedin.linkedin_status).toBe('failed');
  expect(result('linkedin', {urn:'urn:li:share:12'}).linkedin_link).toContain('feed/update/urn:li:share:12');
  const telegram = result('telegram', {result:{message_id:44, chat:{username:'example'}}});
  expect(telegram.telegram_link).toBe('https://t.me/example/44');
  const decision = submit({discord:'yes', telegram:'yes', linkedin:'yes', x:'yes'});
  const refs = {Config:config, 'Check review':decision};
  expect(condition('X connected?', {}, refs)).toBe(false);
  const queue = run('Queue row', {}, refs)[0].json;
  expect(JSON.parse(queue.content)).toEqual(drafts.x_thread);
  const x = result('x',queue);
  expect(x.x_status).toBe('queued');
  const rows = run('Decision row',[discord,linkedin,telegram,x],refs);
  expect(rows).toHaveLength(1);
  expect(rows[0].json).toMatchObject({decision:'approved',draft_id:saved.draft_id, channels_posted:'Discord, Telegram',
    channels_failed:'LinkedIn',channels_queued:'X',decided_at:decision.decided_at});
  expect(render({view:'result'},{...refs,'Decision row':rows[0].json}).html).toContain('Discord, Telegram');
  expect(route('One channel')).toEqual(['Decision row']);
  expect(route('Confirm save')).toEqual(['One channel']);
});
it('resumes a partial X thread at the last confirmed reply', () => {
  const refs = { 'Check review':submit({x:'yes'}) };
  let next = run('Next X post',{},refs)[0].json;
  expect(next.parent).toBe('');
  let patch;
  for (const [index,text] of drafts.x_thread.entries()) {
    expect(next.text).toBe(text);
    const previous = { 'Next X post':next };
    if (index === 2) {
      const failure = result('x',run('X receipt',{error:'busy'},previous)[0].json);
      expect(failure.x_status).toBe('failed');
      expect(run('Next X post',failure,refs)[0].json).toEqual(next);
    }
    const receipt = run('X receipt',{id:String(index+10)},previous)[0].json;
    if (receipt.more) {
      next = run('Next X post',receipt,refs)[0].json;
      expect(next.parent).toBe(String(index+10));
    } else patch = result('x',receipt);
  }
  expect(patch).toMatchObject({x_status:'posted', x_link:'https://x.com/i/status/10'});
});

function findImage(feed = {}, page = {}) {
  const intake = run('Start article',{...config,link:'https://www.grass.io/learn/post/',...feed})[0].json;
  return run('Clean article',{headline:'Story',articleBody:'a'.repeat(100),...page},
    {'Start article':intake})[0].json.image_url;
}
const pageImages = { ogImage: '/social.jpg', bodyImage: '../cover.webp', articleImage: '/banner.png' };
it('prefers a feed enclosure or media content over page images', () => {
  const image = 'https://example.org/feed.jpg';
  expect(findImage({enclosure:{type:'image/jpeg',url:image}},pageImages)).toBe(image);
  const item = run('Match feed item', [{link:'different'}, {link:url, 'media:content':{$:{medium:'image',url:image}}}],
    {'One article':{link:url}})[0].json;
  expect(findImage(item,pageImages)).toBe(image);
  expect(findImage({enclosure:{type:'audio/mpeg',url:image}},pageImages)).toBe('https://www.grass.io/social.jpg');
});
it('uses the page image, then the first body image and resolves relative paths', () => {
  expect(findImage({},pageImages)).toBe('https://www.grass.io/social.jpg');
  expect(findImage({}, {...pageImages,ogImage:''})).toBe('https://www.grass.io/learn/cover.webp');
  expect(findImage({}, {articleImage:'//static.example.org/img.png'})).toBe('https://static.example.org/img.png');
  expect(findImage({}, {ogImage:'data:image/png,ignored',mainImage:'/post.jpg'})).toBe('https://www.grass.io/post.jpg');
});
it('keeps text when the image is missing, invalid or unavailable', async () => {
  expect(findImage()).toBe('');
  for (const image_url of ['', 'https://example.org/cover.png']) {
    const row = run('Cover details', {error:'missing'}, {'Draft row':{...saved,image_url}})[0].json;
    expect(row.image_file_id).toBe('');
    expect(row.image_note).toContain('Text only');
    expect(row.image_url).toBe(image_url);
    expect(render(review(row)).html).not.toContain('<figure><img');
    expect(submit({discord:'yes'},row).withImage).toEqual([]);
  }
  expect(await run('Check cover file', {error:'offline'})).toEqual([{json:{valid:false}}]);
  expect(await run('Prepare cover', {}, {'Check review':{row:saved}})).toEqual([{json:{row:saved,image_error:true}}]);
  expect(node('Download blog cover')).toMatchObject({onError:'continueRegularOutput'});
  expect(main.nodes.filter(n => n.type.endsWith('.httpRequest') && n.parameters.url === '={{ $json.image_url }}')).toHaveLength(1);
});
it('shows the saved cover above the drafts and lets the reviewer remove it', () => {
  const row = {...saved,image_file_id:'sample'};
  const html = render({...review(row),preview:'data:image/webp;base64,example'}).html;
  expect(html.indexOf('<figure><img')).toBeGreaterThan(0);
  expect(html.indexOf('<figure><img')).toBeLessThan(html.indexOf('class="channel"'));
  expect(html).toContain('Remove image');
  expect(html).toContain('querySelectorAll(".channel:checked")');
  const fields = {preview:'sample',telegram:'yes',linkedin:'yes'};
  expect(submit(fields,row).withImage).toEqual(['linkedin','telegram']);
  expect(submit({...fields,remove_telegram:'yes'},row).withImage).toEqual(['linkedin']);
  expect(submit({...fields,remove_image:'yes'},row).withImage).toEqual([]);
  expect(submit({...fields,preview:'stale'},row).withImage).toEqual([]);
  expect(submit({remove_image:'yes'},row).status).toBe(409);
  const [job] = run('Selected channels',submit({...fields,remove_image:'yes'},row),{Config:config});
  expect(job.binary).toBeUndefined();
  expect(job.json.use_image).toBe(false);
});
it('passes one saved file to each selected destination and keeps the queue choice', () => {
  const row = {...saved,image_file_id:'sample',image_url:'https://example.org/cover.png'};
  const selection = submit({preview:'sample',telegram:'yes',linkedin:'yes',discord:'yes',x:'yes',remove_linkedin:'yes'},row);
  const binary = {cover:{fileName:'cover.png'}};
  const jobs = new Function('$input','$',String(node('Selected channels').parameters.jsCode))(
    {first:()=>({json:selection,binary})},()=>({first:()=>({json:config})}));
  expect(jobs.map((j:{binary: unknown})=>j.binary)).toEqual([binary,undefined,binary,binary]);
  const refs = {'Check review':selection};
  expect(run('Queue row',jobs[3].json,refs)[0].json.image_url).toBe(row.image_url);
  expect(run('Queue row',{use_image:false},refs)[0].json.image_url).toBe('');
  expect(node('Post Discord cover').parameters).toMatchObject({files:{values:[{inputFieldName:'cover'}]}});
  expect(JSON.stringify(node('Post Discord cover').parameters.embeds)).toContain('attachment://');
  expect(node('Post to LinkedIn').parameters.shareMediaCategory).toContain('IMAGE');
  expect(node('Send Telegram photo').parameters).toMatchObject({operation:'sendPhoto',binaryData:true,binaryPropertyName:'cover'});
});
it('sends long Telegram copy separately after the photo', () => {
  const decision = submit({telegram:'yes'}, {...saved,telegram_post:'a'.repeat(1025)});
  const job = run('Selected channels',decision,{Config:config})[0].json;
  expect(job.long_caption).toBe(true);
  const refs = {'One channel':job};
  const conditionSource = node('Send full text?').parameters.conditions as {conditions:{leftValue:string}[]};
  expect(new Function('$json','$','return '+conditionSource.conditions[0].leftValue.slice(3,-2))(
    {result:{message_id:1}},()=>({last:()=>({json:job})}))).toBe(true);
  expect(run('Full announcement',{},refs)[0].json.text).toHaveLength(1025);
  expect(route('Full announcement')).toEqual(['Post to Telegram']);
});
it('attaches media only to the first X post and keeps text on upload failure', () => {
  expect(node('Upload X cover').parameters.url).toBe('https://api.x.com/2/media/upload');
  expect(node('Post to X').parameters.additionalFields).toHaveProperty('attachments');
  expect(node('Reply on X').parameters.additionalFields).not.toHaveProperty('attachments');
  const item = {text:'Hello',use_image:true};
  const refs = {'Next X post':item};
  expect(run('Attach X cover',{data:{id:'42'}},refs)[0].json).toMatchObject({text:item.text,media_id:'42'});
  expect(run('Attach X cover',{error:'busy'},refs)[0].json).toMatchObject({text:item.text,media_id:''});
  const row = {...saved,x_thread:JSON.stringify(['a'.repeat(281)])};
  const post = run('Next X post',{}, {'Check review':{row}})[0].json;
  expect(condition('X text fits?',post)).toBe(false);
  expect(route('X text fits?',1)).toEqual(['Invalid X text']);
});
