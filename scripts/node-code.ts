// JavaScript for n8n's run-once-for-all-items sandbox. Each loop handles one article.
// Explicit latest-run references also work after a wait, when item links may be lost.
export const start = String.raw`
const { link, LLM_PROVIDER, OPENROUTER_MODEL, TELEGRAM_CHAT_ID, SHEET_ID } = $input.first().json;
if (!['free_fallback', 'openai', 'anthropic'].includes(LLM_PROVIDER)) {
  throw new Error('Set LLM_PROVIDER in Config to free_fallback, openai or anthropic');
}
if (LLM_PROVIDER === 'free_fallback' && OPENROUTER_MODEL !== 'openrouter/free' &&
    !/^[\w.~\-]+\/[\w.\-]+:free$/.test(OPENROUTER_MODEL)) {
  throw new Error('Set OPENROUTER_MODEL to openrouter/free or a provider/model:free ID');
}
if (!/^-?\d+$/.test(TELEGRAM_CHAT_ID)) throw new Error('Set a numeric TELEGRAM_CHAT_ID in Config');
if (!SHEET_ID || !/^[\w-]+$/.test(SHEET_ID)) throw new Error('Set the spreadsheet ID in Config under SHEET_ID');
const url = String(link ?? '').trim().split('#')[0];
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s\\]*)?$/i.test(url)) {
  throw new Error('Use the final HTTPS article URL with a public hostname');
}
return [{ json: { url, started_at: new Date().toISOString() } }];`;

export const article = String.raw`
const input = $('Start article').last(0, -1).json;
const page = $input.first().json;
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const title = clean(page.headline || page.ogTitle || page.pageTitle);
const body = clean(page.grassBody || page.articleBody || page.mainBody);
if (!title || body.length < 80) throw new Error('No readable article. Check the URL and HTML selectors.');
const origin = input.url.match(/^https:\/\/[^/]+/i)[0];
let canonical = clean(page.canonical).split('#')[0];
if (/^\/(?!\/)/.test(canonical)) canonical = origin + canonical;
const url = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s\\]*)?$/i.test(canonical) ? canonical : input.url;
const published = clean(page.published || page.time || page.grassDate).replace(/^Published\s+/i, '');
return [{ json: {
  started_at: input.started_at,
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
const drafts = { ...(result.output ?? result) };
// Discord's webhook node has no allowed_mentions field. Make mentions inert before review.
drafts.discord_announcement = drafts.discord_announcement.replace(/@(?=everyone|here|[!&]?\d+>)/gi, '＠');
const review = qualityCheck(drafts, request.article.url);
const llm_retries = request.previous_drafts ? 1 : 0;
return [{ json: { drafts, ...review, llm_retries, llm_provider,
  quality_passed_first_try: llm_retries === 0 && review.passed } }];`;

export const packet = String.raw`
const { article } = $('Clean article').last(0, -1).json;
const { drafts, issues, passed, llm_retries, llm_provider } = $input.first().json;
const ref = 'Review ' + $execution.id + ' / ' + ($runIndex + 1);
const status = (passed ? 'PASS' : 'CHECK BEFORE APPROVING') + ' · repairs ' + llm_retries +
  '\nProvider: ' + llm_provider;
const raw = [
  ref + '\n' + article.title + '\n' + article.url,
  'Quality: ' + status + (issues.length ? '\n- ' + issues.join('\n- ') : ''),
  drafts.summary_for_reviewer,
  'X\n' + drafts.x_thread.map((s,i) => (i+1) + '. ' + s).join('\n\n'),
  'Discord\n' + drafts.discord_announcement,
  'LinkedIn\n' + drafts.linkedin_post,
  'Approve to post Discord and queue X and LinkedIn. Expires in 24 hours.'
].join('\n\n');
// Telegram sendAndWait uses legacy Markdown. Split before escaping to preserve Unicode.
const escape = text => text.replace(/[_*\x60\[]/g, '\\$&');
if (escape(raw).length <= 3900) return [{ json: { message: escape(raw), pages: [] } }];
const pages = [];
let page = '';
for (const char of raw) {
  const next = escape(char);
  if (page.length + next.length > 3500) {
    pages.push(page);
    page = '';
  }
  page += next;
}
pages.push(page);
return [{ json: {
  pages: pages.map((p,i) => ref + ' · ' + (i+1) + '/' + pages.length + '\n' + p),
  message: escape([ref, article.title, article.url, status,
    'Review all ' + pages.length + ' parts above before deciding.'].join('\n'))
} }];`;

export const decision = String.raw`
const response = $input.first().json.data;
const approved = response?.approved;
const decision = approved === true ? 'approved' : approved === false ? 'rejected' : 'expired';
const reason = typeof response?.reason === 'string' ? response.reason : '';
const { article, started_at } = $('Clean article').last(0, -1).json;
const review = $('Quality check').last(0, -1).json;
return [{ json: { ...review, decision, reason, article_url: article.url, started_at } }];`;

export const queue = String.raw`
const { article_url, drafts } = $('Read decision').last(0, -1).json;
const row = { date: new Date().toISOString(), article_url, status: 'ready' };
return [
  { json: { ...row, channel: 'X', content: JSON.stringify(drafts.x_thread) } },
  { json: { ...row, channel: 'LinkedIn', content: drafts.linkedin_post } }
];`;

const finish = String.raw`
const finished_at = new Date().toISOString();
const duration_seconds = (Date.parse(finished_at) - Date.parse(started_at)) / 1000;
return [{ json: { article_url, started_at, finished_at, duration_seconds,
  quality_passed_first_try, llm_retries, decision, llm_provider } }];`;

export const log = String.raw`
const { article_url, started_at, quality_passed_first_try, llm_retries, decision, llm_provider } =
  $('Read decision').last(0, -1).json;
` + finish;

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
  'Grass drafting failed during ' + (llm_retries ? 'the rewrite' : 'the first draft') + '.',
  'Tried: ' + providers,
  String(article_url).slice(0, 500),
  'No drafts sent. Check provider access and limits in n8n, then retry this URL manually.'
].join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
return [{ json: { text } }];`;

export const failure = String.raw`
const { workflow, execution, trigger } = $('Workflow failed').first().json;
const { TELEGRAM_CHAT_ID } = $input.first().json;
const error = execution?.error ?? trigger?.error;
const text = [
  'Failed: ' + (workflow?.name ?? 'Unknown workflow'),
  'Node: ' + (execution?.lastNodeExecuted ?? error?.node?.name ?? 'Trigger'),
  'Error: ' + (error?.message ?? error?.cause?.message ?? 'See execution history'),
  execution?.url ?? 'Open Executions in n8n'
].map(s => String(s).slice(0, 600)).join('\n')
  .replace(/https?:\/\/[^\s]*\/(?:api\/)?webhooks?\/\S+/gi, '[webhook removed]')
  .replace(/(?:bot)?\d{6,}:[\w-]{20,}|(?:sk-|Bearer\s+)[\w.-]+/gi, '[redacted]')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
return [{ json: { TELEGRAM_CHAT_ID, text } }];`;
