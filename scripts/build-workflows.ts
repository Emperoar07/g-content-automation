import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { qualityCheck } from './quality-check.ts';
import * as code from './node-code.ts';

const prompt = (name: string) => readFileSync('prompts/' + name + '.md', 'utf8').replaceAll('\r\n', '\n').trim();
const sample = readFileSync('samples/input-article.md', 'utf8').split(/\r?\n/)[2];
const handlerId = 'GrassErrors00001';
const chatId = "={{ $('Config').first().json.TELEGRAM_CHAT_ID }}";
const base = 'n8n-nodes-base.';
const ai = '@n8n/n8n-nodes-langchain.';
const versions = {
  rssFeedReadTrigger: 1, manualTrigger: 1, set: 3.5, splitInBatches: 3, code: 2,
  httpRequest: 4.5, html: 1.3, googleSheets: 4.7, if: 2.4, telegram: 1.2,
  stickyNote: 1, errorTrigger: 1, executeWorkflow: 1.4, executeWorkflowTrigger: 1.3, discord: 2,
  chainLlm: 1.9, lmChatOpenAi: 1.3, lmChatGoogleGemini: 1.2, lmChatGroq: 1,
  lmChatAnthropic: 1.6, outputParserStructured: 1.3,
};
type Kind = keyof typeof versions;
type Fields = Record<string, unknown>;
type Step = { id: string; name: string; type: string; typeVersion: number; position: number[]; parameters: Fields };
type Edge = { node: string; type: string; index: number };

// Rebuilding a changed prompt must not churn unrelated IDs or canvas positions.
function id(label: string) {
  const hex = createHash('sha256').update(label).digest('hex');
  return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
}
const locator = (value: string, mode = 'id') => ({ __rl: true, mode, value });
function graph(name: string, workflowId: string) {
  const nodes: Step[] = [];
  const connections: Record<string, Record<string, Edge[][]>> = {};
  function add(label: string, kind: Kind, x: number, y: number, parameters: Fields = {}, extra: Fields = {}) {
    const prefix = kind.startsWith('lmChat') || kind === 'chainLlm' || kind === 'outputParserStructured' ? ai : base;
    nodes.push({ id: id(workflowId + label), name: label, type: prefix + kind,
      typeVersion: versions[kind], position: [x,y], parameters, ...extra });
    return label;
  }
  function connect(source: string, target: string, branch = 0, type = 'main') {
    const ports = (connections[source] ??= {});
    const outputs = (ports[type] ??= []);
    while (outputs.length <= branch) outputs.push([]);
    outputs[branch].push({ node: target, type, index: 0 });
  }
  function path(...labels: string[]) {
    labels.slice(1).forEach((target, i) => connect(labels[i], target));
  }
  function js(label: string, x: number, y: number, source: string) {
    return add(label, 'code', x, y, { mode: 'runOnceForAllItems', jsCode: source.trim() });
  }
  function note(title: string, x: number, width: number, text: string, color: number, y = -540) {
    add(title, 'stickyNote', x, y, { width, height: 180, color, content: '## ' + title + '\n' + text });
  }
  function test(label: string, x: number, y: number, expression: string) {
    return add(label, 'if', x, y, { conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 4 },
      conditions: [{ id: id(label), leftValue: '={{ ' + expression + ' }}', rightValue: '',
        operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      combinator: 'and',
    }, options: {} });
  }
  function sheet(label: string, tab: string, x: number, y: number, lookup?: string) {
    const params = { resource: 'sheet', documentId: locator("={{ $('Config').first().json.SHEET_ID }}"), sheetName: locator(tab, 'name') };
    if (lookup) return add(label, 'googleSheets', x, y, {
      ...params, operation: 'read', filtersUI: { values: [{ lookupColumn: 'article_url', lookupValue: lookup }] },
      options: { returnFirstMatch: false },
    }, { alwaysOutputData: true });
    return add(label, 'googleSheets', x, y, {
      ...params, operation: 'append', columns: {
        mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: [],
        attemptToConvertTypes: false, convertFieldsToString: false,
      }, options: { cellFormat: 'RAW', useAppend: true },
    });
  }
  function send(label: string, x: number, y: number, parse_mode: string, destination = chatId) {
    return add(label, 'telegram', x, y, {
      resource: 'message', operation: 'sendMessage', chatId: destination, text: '={{ $json.text }}',
      additionalFields: { parse_mode, appendAttribution: false, disable_web_page_preview: true },
    });
  }
  const workflow = { id: workflowId, name, active: false, nodes, connections,
    settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', timezone: 'UTC',
      ...(workflowId === handlerId ? {} : { errorWorkflow: handlerId }) }, pinData: {}, tags: [] };
  return { workflow, add, js, test, sheet, send, path, connect, note };
}

function main() {
  const { workflow, add, js, test, sheet, send, path, connect, note } =
    graph('Grass | Blog to reviewed social drafts', 'GrassSocial00001');
  note('01 · Intake', -560, 1080, 'Config holds the provider route, free OpenRouter model, Telegram chat ID and spreadsheet ID. Keep keys in Credentials. The error workflow requests only the chat ID.', 4);
  add('Grass Learn hourly', 'rssFeedReadTrigger', -260, 0, {
    pollTimes: { item: [{ mode: 'everyHour', minute: 0 }] }, feedUrl: 'https://www.grass.io/feed.xml',
  });
  add('Manual test', 'manualTrigger', -500, 220);
  add('Paste article URL', 'set', -260, 220, {
    assignments: { assignments: [{ id: id('link'), name: 'link', type: 'string', value: sample }] }, options: {},
  });
  add('Alert settings request', 'executeWorkflowTrigger', -260, -220, { inputSource: 'passthrough' });
  const settings = { LLM_PROVIDER: 'free_fallback', OPENROUTER_MODEL: 'openrouter/free', TELEGRAM_CHAT_ID: '', SHEET_ID: '' };
  add('Config', 'set', 0, 0, {
    assignments: { assignments: Object.entries(settings).map(([name, value]) =>
      ({ id: id(name), name, type: 'string', value })) },
    includeOtherFields: true, options: {},
  });
  path('Manual test', 'Paste article URL', 'Config');
  connect('Grass Learn hourly', 'Config');
  connect('Alert settings request', 'Config');
  test('Only need chat ID?', 220, 0, "$('Alert settings request').isExecuted");
  js('Return chat ID', 440, -220, 'return [{ json: { TELEGRAM_CHAT_ID: $input.first().json.TELEGRAM_CHAT_ID } }];');
  path('Config', 'Only need chat ID?', 'Return chat ID');
  const loop = add('One article', 'splitInBatches', 440, 40, { batchSize: 1, options: {} });
  connect('Only need chat ID?', loop, 1);

  note('02 · Read and deduplicate', 600, 1200, 'Use up to 12,000 characters of article text. Skip a URL with a completed review. A failed draft run alone still allows a manual retry.', 5);
  js('Start article', 660, 0, code.start);
  connect(loop, 'Start article', 1);
  add('Fetch article', 'httpRequest', 880, 0, { method: 'GET', url: '={{ $json.url }}',
    options: { timeout: 30000, response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } },
  { retryOnFail: true, maxTries: 4, waitBetweenTries: 2000 });
  const text = (key: string, cssSelector: string) => ({ key, cssSelector, returnValue: 'text',
    skipSelectors: 'script,style,noscript,nav,footer,aside,button,svg,form,figure,.ins-article-foot' });
  const attr = (key: string, cssSelector: string, attribute: string) => ({ key, cssSelector, returnValue: 'attribute', attribute });
  add('Extract HTML', 'html', 1100, 0, { operation: 'extractHtmlContent', sourceData: 'json',
    dataPropertyName: 'data', extractionValues: { values: [
      text('headline', 'h1'), attr('ogTitle', 'meta[property="og:title"]', 'content'), text('pageTitle', 'title'),
      attr('canonical', 'link[rel="canonical"]', 'href'), attr('published', 'meta[property="article:published_time"]', 'content'),
      attr('time', 'time[datetime]', 'datetime'), text('grassDate', '.ins-meta span:first-child'),
      text('grassBody', '.article-body'), text('articleBody', 'article'), text('mainBody', 'main'),
    ] }, options: { trimValues: true, cleanUpText: false } });
  js('Clean article', 1320, 0, code.article);
  sheet('Find prior run', 'Run Log', 1540, 0, '={{ $json.article.url }}');
  js('Check prior decisions', 1640, 240, code.completed);
  test('Already logged?', 1760, 0, '!!$json.article_url');
  path('Start article', 'Fetch article', 'Extract HTML', 'Clean article', 'Find prior run', 'Check prior decisions', 'Already logged?', loop);

  note('03 · Draft and check', 1860, 2300, 'Try Gemini, Groq and OpenRouter in order. Each gets a second attempt after 2 seconds. Paid routes run only when selected in Config. Each provider uses the same four fields. A quality issue gets one separate rewrite.', 6);
  js('Draft input', 1980, 0, code.prepare);
  connect('Already logged?', 'Draft input', 1);
  test('Free fallback?', 2200, 0, "$('Config').first().json.LLM_PROVIDER === 'free_fallback'");
  test('Use OpenAI?', 2420, 460, "$('Config').first().json.LLM_PROVIDER === 'openai'");
  path('Draft input', 'Free fallback?', 'Gemini drafts');
  connect('Free fallback?', 'Use OpenAI?', 1);
  connect('Use OpenAI?', 'OpenAI drafts');
  connect('Use OpenAI?', 'Anthropic drafts', 1);
  const properties = {
    x_thread: { type: 'array', items: { type: 'string' } }, discord_announcement: { type: 'string' },
    linkedin_post: { type: 'string' }, summary_for_reviewer: { type: 'string' },
  };
  const inputSchema = JSON.stringify({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties }, null, 2);
  // Basic LLM Chain has a single fallback input and does not expose the winning model.
  // Separate error outputs cover parser errors too and keep the paid paths isolated.
  function provider(name: string, x: number, y: number, kind: Kind, parameters: Fields,
    next = 'Drafting failed', version = versions[kind]) {
    const chain = add(name + ' drafts', 'chainLlm', x, y, {
      promptType: 'define', text: '=' + prompt('repurpose-prompt'), hasOutputParser: true,
      messages: { messageValues: [{ type: 'SystemMessagePromptTemplate', message: prompt('brand-voice') }] },
      batching: {},
    }, { retryOnFail: true, maxTries: 2, waitBetweenTries: 2000, onError: 'continueErrorOutput' });
    const model = add(name + ' chat', kind, x, y+200, parameters, { typeVersion: version });
    const parser = add(name + ' schema', 'outputParserStructured', x+190, y+200,
      { schemaType: 'manual', inputSchema, autoFix: false });
    connect(model, chain, 0, 'ai_languageModel');
    connect(parser, chain, 0, 'ai_outputParser');
    connect(chain, 'Quality check');
    connect(chain, next, 1);
  }
  provider('Gemini', 2420, -300, 'lmChatGoogleGemini',
    { modelName: 'models/gemini-2.5-flash', options: { maxOutputTokens: 4096 } }, 'Groq drafts');
  provider('Groq', 2860, -160, 'lmChatGroq',
    { model: 'llama-3.3-70b-versatile', options: {} }, 'OpenRouter drafts');
  // OpenAI Chat Model v1 exposes Base URL on the node. Also pin it in its own credential.
  provider('OpenRouter', 3300, 0, 'lmChatOpenAi', {
    model: "={{ $('Config').first().json.OPENROUTER_MODEL }}",
    options: { baseURL: 'https://openrouter.ai/api/v1', maxRetries: 0 },
  }, 'Drafting failed', 1);
  provider('OpenAI', 2700, 400, 'lmChatOpenAi', { model: locator('gpt-4.1-mini'), options: { maxRetries: 0 } });
  provider('Anthropic', 3180, 520, 'lmChatAnthropic', { model: locator('claude-sonnet-4-6'), options: {} });
  js('Drafting failed', 3800, 540, code.failed);
  connect('Drafting failed', 'Append Run Log');
  js('Quality check', 3800, 0, qualityCheck.toString().replace(/[ \t]+$/gm, '') + '\n' + code.check);
  test('Needs first repair?', 4020, 0, '!$json.passed && $json.llm_retries === 0');
  path('Quality check', 'Needs first repair?', 'Draft input');

  note('04 · Private review', 4220, 1350, 'Short drafts fit in one approval. Longer drafts arrive in numbered parts with one decision. Missing response after 24 hours means expired. Never forward approval links.', 3);
  js('Review packet', 4240, 0, code.packet);
  connect('Needs first repair?', 'Review packet', 1);
  test('Multiple parts?', 4460, 0, '$json.pages.length > 0');
  js('Numbered parts', 4680, -220, 'return $input.first().json.pages.map(text => ({ json: { text } }));');
  send('Send review parts', 4900, -220, 'Markdown');
  js('One decision request', 5120, 0, "return [{ json: { message: $('Review packet').last(0, -1).json.message } }];");
  path('Review packet', 'Multiple parts?', 'Numbered parts', 'Send review parts', 'One decision request');
  connect('Multiple parts?', 'One decision request', 1);
  add('Approve or reject', 'telegram', 5340, 0, {
    resource: 'message', operation: 'sendAndWait', chatId, message: '={{ $json.message }}', responseType: 'approval',
    approvalOptions: { values: { approvalType: 'double', approveLabel: 'Approve', disapproveLabel: 'Reject' } },
    options: { appendAttribution: false, limitWaitTime: { values: {
      limitType: 'afterTimeInterval', resumeAmount: 24, resumeUnit: 'hours',
    } } },
  }, { webhookId: id('private approval') });
  js('Read decision', 5560, 0, code.decision);
  path('One decision request', 'Approve or reject', 'Read decision');

  note('05 · Deliver and record', 5680, 1580, 'Recheck Run Log after the wait. Only explicit approval sends to Discord and queues two rows. Rejects go to Rejected. Log one completed decision before continuing the feed.', 4);
  sheet('Recheck after wait', 'Run Log', 5780, 0, '={{ $json.article_url }}');
  test('Handled during wait?', 6000, 0, '!!$json.article_url');
  js('Check other decisions', 5880, 240, code.completed);
  path('Read decision', 'Recheck after wait', 'Check other decisions', 'Handled during wait?', loop);
  // A Sheets miss emits an empty item. Restore the reviewed payload for the IFs and webhook.
  js('Restore review', 6220, -220, "return [{ json: $('Read decision').last(0, -1).json }];");
  connect('Handled during wait?', 'Restore review', 1);
  test('Approved?', 6220, 40, "$json.decision === 'approved'");
  connect('Restore review', 'Approved?');
  add('Post to Discord', 'discord', 6440, -240, {
    authentication: 'webhook', operation: 'sendLegacy',
    content: '={{ $json.drafts.discord_announcement }}', options: { wait: true },
  });
  js('Two queue rows', 6660, -240, code.queue);
  sheet('Append Publish Queue', 'Publish Queue', 6880, -240);
  path('Approved?', 'Post to Discord', 'Two queue rows', 'Append Publish Queue', 'One run row');
  test('Rejected?', 6440, 200, "$json.decision === 'rejected'");
  connect('Approved?', 'Rejected?', 1);
  js('Rejection row', 6660, 160, `const { article_url, reason } = $('Read decision').last(0, -1).json;
return [{ json: { date: new Date().toISOString(), article_url, reason } }];`);
  sheet('Append Rejected', 'Rejected', 6880, 160);
  path('Rejected?', 'Rejection row', 'Append Rejected', 'One run row');
  connect('Rejected?', 'One run row', 1);
  js('One run row', 7100, 0, code.log);
  sheet('Append Run Log', 'Run Log', 7320, 0);
  test('No drafts?', 7540, 0, "$json.decision === 'llm_failed'");
  js('Failure notice', 7760, -220, code.notice);
  send('Alert drafting failure', 7980, -220, 'HTML');
  path('One run row', 'Append Run Log', 'No drafts?', 'Failure notice', 'Alert drafting failure', loop);
  connect('No drafts?', loop, 1);
  note('06 · No drafts', 7480, 760, 'After the last failure, log llm_failed and send an alert without drafts. A manual retry can use the same URL.', 3);
  return workflow;
}

function errors() {
  const { workflow, add, js, send, path, note } = graph('Grass | Error alerts', handlerId);
  note('Automatic failures', -80, 960, 'Assign this handler only to the Grass workflow. It asks that workflow for the chat ID from Config, then sends the error and execution link to Telegram.', 3, -260);
  add('Workflow failed', 'errorTrigger', 0, 0);
  add('Get alert destination', 'executeWorkflow', 240, 0, {
    source: 'database', workflowId: locator('={{ $json.workflow.id }}'),
    mode: 'once', options: { waitForSubWorkflow: true },
  });
  js('Format incident', 480, 0, code.failure);
  send('Alert reviewer', 720, 0, 'HTML', '={{ $json.TELEGRAM_CHAT_ID }}');
  path('Workflow failed', 'Get alert destination', 'Format incident', 'Alert reviewer');
  return workflow;
}

export const workflows = { 'blog-to-social': main(), 'error-handler': errors() };
if (import.meta.main) {
  mkdirSync('workflows', { recursive: true });
  for (const [file, workflow] of Object.entries(workflows)) {
    writeFileSync('workflows/' + file + '.json', JSON.stringify(workflow, null, 2) + '\n');
  }
}
