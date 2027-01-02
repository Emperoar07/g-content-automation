import * as cover from './cover.ts';

// Some n8n Code runners omit URL. Check the exact origin and each path segment here.
const articleLink = String.raw`
function isArticleLink(value) {
  if (typeof value !== 'string' || /[\s\\<>"\x00-\x1f\x60]/.test(value)) return false;
  const path = value.match(/^https:\/\/www\.grass\.io(\/[^?#]*)/i)?.[1];
  if (!path?.startsWith('/learn/')) return false;
  const parts = path.slice('/learn/'.length).replace(/\/$/, '').split('/');
  try {
    return parts.every(part => {
      const slug = decodeURIComponent(part);
      return slug && slug !== '.' && slug !== '..' && !/[\/\\%\x00-\x1f]/.test(slug);
    });
  } catch {
    return false;
  }
}
`;

export const grassFeed = articleLink + 'return $input.all().filter(item => isArticleLink(item.json.link));';

export const telegramLink = articleLink + String.raw`
const message = $input.first().json.message;
if (typeof message?.text !== 'string' || message.chat?.id == null || message.from?.is_bot) return [];
const candidate = message.text.match(/\bhttps?:\/\/[^\s<>"“”]+/i)?.[0];
if (!candidate) return [];
let link = candidate.replace(/[,!?;:'’…\]}]+$/u, '').replace(/(?<!\.)\.$/, '');
// Keep parentheses inside a slug but drop a closing one that wraps the whole link.
if (link.endsWith(')') && link.split(')').length > link.split('(').length) link = link.slice(0, -1);
return [{ json: isArticleLink(link) ? { link } : { unsupported: true } }];`;

export const start = articleLink + cover.find + String.raw`
const { link, LLM_PROVIDER, OPENROUTER_MODEL, TELEGRAM_CHAT_ID, SHEET_ID } = item;
const url = String(link ?? '').trim().split('#')[0];
if (!isArticleLink(url)) {
  throw new Error('Only Grass blog links are supported. Paste an article link starting with https://www.grass.io/learn/');
}
if (!['free_fallback', 'openai', 'anthropic'].includes(LLM_PROVIDER)) {
  throw new Error('Set LLM_PROVIDER in Config to free_fallback, openai or anthropic');
}
if (LLM_PROVIDER === 'free_fallback' && OPENROUTER_MODEL !== 'openrouter/free' &&
    !/^[\w.~\-]+\/[\w.\-]+:free$/.test(OPENROUTER_MODEL)) {
  throw new Error('Set OPENROUTER_MODEL to openrouter/free or a provider/model:free ID');
}
if (!/^-?\d+$/.test(TELEGRAM_CHAT_ID)) throw new Error('Set a numeric TELEGRAM_CHAT_ID in Config');
if (!SHEET_ID || !/^[\w-]+$/.test(SHEET_ID)) throw new Error('Set the spreadsheet ID in Config under SHEET_ID');
if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[\w.-]+)*\/?$/i.test($input.first().json.WEBHOOK_BASE_URL ?? '')) {
  throw new Error('Set WEBHOOK_BASE_URL in Config to the public address before /sprout/review');
}
// Grass redirects article paths to the version with a final slash. Request it directly.
const path = url.split('?')[0];
const fetchUrl = path.endsWith('/') ? url : path + '/' + url.slice(path.length);
return [{ json: { url, fetchUrl, feedImages, started_at: new Date().toISOString() } }];`;

export const article = articleLink + String.raw`
const input = $('Start article').last(0, -1).json;
const page = $input.first().json;
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const title = clean(page.headline || page.ogTitle || page.pageTitle);
const body = clean(page.grassBody || page.articleBody || page.mainBody);
if (!title || body.length < 80) throw new Error('Sprout could not read this article. Check the link and the page layout.');
const origin = input.url.match(/^https?:\/\/[^/?#]+/i)[0];
let canonical = clean(page.canonical).split('#')[0];
if (/^\/(?!\/)/.test(canonical)) canonical = origin + canonical;
const url = isArticleLink(canonical) ? canonical : input.url;
` + cover.resolve + String.raw`
const published = clean(page.published || page.time || page.grassDate).replace(/^Published\s+/i, '');
return [{ json: {
  started_at: input.started_at, image_url,
  article: { url, title: title.slice(0, 350), published: published || null,
    body: Array.from(body).slice(0, 12000).join('') }
} }];`;

// A URL can have several failure rows followed by a completed review.
export const completed = String.raw`
const match = $input.all().find(({ json }) => json.article_url && json.decision !== 'llm_failed');
return [{ json: match?.json ?? {} }];`;

export const prepare = String.raw`
const previous = $input.first().json;
const article = $('Clean article').last(0, -1).json.article;
const request = { article };
if (previous.passed === false) {
  request.previous_drafts = previous.drafts;
  request.issues = previous.issues;
}
return [{ json: request }];`;

export const check = String.raw`
// Use the branch that actually returned the parsed drafts, never a model-supplied field.
const llm_provider = $prevNode.name.replace(/ drafts$/, '').toLowerCase();
if (!['gemini', 'groq', 'openrouter', 'openai', 'anthropic'].includes(llm_provider)) {
  throw new Error('Unknown draft source');
}
const request = $('Draft input').last(0, -1).json;
const result = $input.first().json;
const drafts = prepareDrafts(result.output ?? result, request.article.url);
const llm_retries = request.previous_drafts ? 1 : 0;
const review = qualityCheck(drafts, request.article.url, llm_retries === 1);
return [{ json: { drafts, ...review, llm_retries, llm_provider,
  quality_passed_first_try: llm_retries === 0 && review.passed } }];`;

const finish = String.raw`
const finished_at = new Date().toISOString();
const duration_seconds = (Date.parse(finished_at) - Date.parse(started_at)) / 1000;
return [{ json: { article_url, started_at, finished_at, duration_seconds,
  quality_passed_first_try, llm_retries, decision, llm_provider } }];`;

export const failed = String.raw`
const { article, started_at } = $('Clean article').last(0, -1).json;
const article_url = article.url;
const llm_retries = $('Draft input').last(0, -1).json.previous_drafts ? 1 : 0;
const quality_passed_first_try = false;
const decision = 'llm_failed';
const llm_provider = 'none';
` + finish;

export const notice = String.raw`
const { article_url, llm_retries } = $input.first().json;
const route = $('Config').first().json.LLM_PROVIDER;
const providers = route === 'free_fallback' ? 'Gemini, Groq and OpenRouter' : route;
const text = [
  'Sprout: run failed',
  'Sprout could not finish ' + (llm_retries ? 'the rewrite' : 'the first draft') + '.',
  'Services tried: ' + providers,
  String(article_url).slice(0, 500),
  'No drafts were sent. Check your keys and usage limits, then try the same link again.'
].join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
return [{ json: { text } }];`;

export const failure = String.raw`
const { workflow, execution, trigger } = $('Workflow failed').first().json;
const { TELEGRAM_CHAT_ID } = $input.first().json;
const error = execution?.error ?? trigger?.error;
const text = [
  'Sprout: run failed',
  workflow?.name ?? 'Unknown workflow',
  'Step: ' + (execution?.lastNodeExecuted ?? error?.node?.name ?? 'Start'),
  'Error: ' + (error?.message ?? error?.cause?.message ?? 'Open Executions in n8n for details'),
  execution?.url ?? 'Open Executions in n8n'
].map(s => String(s).slice(0, 600)).join('\n')
  .replace(/https?:\/\/[^\s]*\/(?:api\/)?webhooks?\/\S+/gi, '[webhook removed]')
  .replace(/[a-f0-9]{64}|[?&]token=[^\s&]+/gi, '[private]')
  .replace(/(?:bot)?\d{6,}:[\w-]{20,}|(?:sk-|Bearer\s+)[\w.-]+/gi, '[redacted]')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
return [{ json: { TELEGRAM_CHAT_ID, text } }];`;
