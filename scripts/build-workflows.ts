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
  chainLlm: 1.9, lmChatOpenAi: 1.3,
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
    const prefix = ['chainLlm','lmChatOpenAi','lmChatAnthropic','outputParserStructured'].includes(kind) ? ai : base;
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
      options: { returnFirstMatch: true },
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
  note('01 · Intake', -560, 1080, 'Open Config to set the model provider, Telegram chat ID and spreadsheet ID. Keep secrets in Credentials. The error workflow requests only the chat ID. RSS and manual runs review one article at a time.', 4);
  add('Grass Learn hourly', 'rssFeedReadTrigger', -260, 0, {
    pollTimes: { item: [{ mode: 'everyHour', minute: 0 }] }, feedUrl: 'https://www.grass.io/feed.xml',
  });
  add('Manual test', 'manualTrigger', -500, 220);
  add('Paste article URL', 'set', -260, 220, {
    assignments: { assignments: [{ id: id('link'), name: 'link', type: 'string', value: sample }] }, options: {},
  });
  add('Alert settings request', 'executeWorkflowTrigger', -260, -220, { inputSource: 'passthrough' });
  const settings = { LLM_PROVIDER: 'openai', TELEGRAM_CHAT_ID: '', SHEET_ID: '' };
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

  note('02 · Read and deduplicate', 600, 1200, 'Fetch the article, isolate its text and keep up to 12,000 characters. A matching canonical URL in Run Log skips the model and publication.', 5);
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
  test('Already logged?', 1760, 0, '!!$json.article_url');
  path('Start article', 'Fetch article', 'Extract HTML', 'Clean article', 'Find prior run', 'Already logged?', loop);

  note('03 · Draft and check', 1860, 1320, 'LLM_PROVIDER chooses one chain. Parsers enforce field types. The quality check routes a failed draft back with its issues exactly once. Review any remaining warnings.', 6);
  js('Draft input', 1980, 0, code.prepare);
  connect('Already logged?', 'Draft input', 1);
  test('Use OpenAI?', 2200, 0, "$('Config').first().json.LLM_PROVIDER === 'openai'");
  connect('Draft input', 'Use OpenAI?');
  const properties = {
    x_thread: { type: 'array', items: { type: 'string' } }, discord_announcement: { type: 'string' },
    linkedin_post: { type: 'string' }, summary_for_reviewer: { type: 'string' },
  };
  const inputSchema = JSON.stringify({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties }, null, 2);
  for (const [i, provider] of ['OpenAI','Anthropic'].entries()) {
    const y = i === 0 ? -280 : 200;
    const chain = add(provider + ' drafts', 'chainLlm', 2420, y, {
      promptType: 'define', text: '=' + prompt('repurpose-prompt'), hasOutputParser: true,
      messages: { messageValues: [{ type: 'SystemMessagePromptTemplate', message: prompt('brand-voice') }] },
      batching: {},
    });
    const model = add(provider + ' chat', i === 0 ? 'lmChatOpenAi' : 'lmChatAnthropic', 2420, y+200,
      { model: locator(i === 0 ? 'gpt-4.1-mini' : 'claude-sonnet-4-6'), options: {} });
    const parser = add(provider + ' schema', 'outputParserStructured', 2620, y+200,
      { schemaType: 'manual', inputSchema, autoFix: false });
    connect('Use OpenAI?', chain, i);
    connect(model, chain, 0, 'ai_languageModel');
    connect(parser, chain, 0, 'ai_outputParser');
    connect(chain, 'Quality check');
  }
  js('Quality check', 2820, 0, qualityCheck.toString().replace(/[ \t]+$/gm, '') + '\n' + code.check);
  test('Needs first repair?', 3040, 0, '!$json.passed && $json.llm_retries === 0');
  path('Quality check', 'Needs first repair?', 'Draft input');

  note('04 · Private review', 3240, 1350, 'Short drafts fit in one approval. Longer drafts arrive in numbered parts with one decision. Missing response after 24 hours means expired. Never forward approval links.', 3);
  js('Review packet', 3260, 0, code.packet);
  connect('Needs first repair?', 'Review packet', 1);
  test('Multiple parts?', 3480, 0, '$json.pages.length > 0');
  js('Numbered parts', 3700, -220, 'return $input.first().json.pages.map(text => ({ json: { text } }));');
  send('Send review parts', 3920, -220, 'Markdown');
  js('One decision request', 4140, 0, "return [{ json: { message: $('Review packet').last(0, -1).json.message } }];");
  path('Review packet', 'Multiple parts?', 'Numbered parts', 'Send review parts', 'One decision request');
  connect('Multiple parts?', 'One decision request', 1);
  add('Approve or reject', 'telegram', 4360, 0, {
    resource: 'message', operation: 'sendAndWait', chatId, message: '={{ $json.message }}', responseType: 'approval',
    approvalOptions: { values: { approvalType: 'double', approveLabel: 'Approve', disapproveLabel: 'Reject' } },
    options: { appendAttribution: false, limitWaitTime: { values: {
      limitType: 'afterTimeInterval', resumeAmount: 24, resumeUnit: 'hours',
    } } },
  }, { webhookId: id('private approval') });
  js('Read decision', 4580, 0, code.decision);
  path('One decision request', 'Approve or reject', 'Read decision');

  note('05 · Deliver and record', 4700, 1580, 'Recheck Run Log after the wait. Only explicit approval sends to Discord and queues two rows. Rejects go to Rejected. Log one completed decision before continuing the feed.', 4);
  sheet('Recheck after wait', 'Run Log', 4800, 0, '={{ $json.article_url }}');
  test('Handled during wait?', 5020, 0, '!!$json.article_url');
  path('Read decision', 'Recheck after wait', 'Handled during wait?', loop);
  // A Sheets miss emits an empty item. Restore the reviewed payload for the IFs and webhook.
  js('Restore review', 5240, -220, "return [{ json: $('Read decision').last(0, -1).json }];");
  connect('Handled during wait?', 'Restore review', 1);
  test('Approved?', 5240, 40, "$json.decision === 'approved'");
  connect('Restore review', 'Approved?');
  add('Post to Discord', 'discord', 5460, -240, {
    authentication: 'webhook', operation: 'sendLegacy',
    content: '={{ $json.drafts.discord_announcement }}', options: { wait: true },
  });
  js('Two queue rows', 5680, -240, code.queue);
  sheet('Append Publish Queue', 'Publish Queue', 5900, -240);
  path('Approved?', 'Post to Discord', 'Two queue rows', 'Append Publish Queue', 'One run row');
  test('Rejected?', 5460, 200, "$json.decision === 'rejected'");
  connect('Approved?', 'Rejected?', 1);
  js('Rejection row', 5680, 160, `const { article_url, reason } = $('Read decision').last(0, -1).json;
return [{ json: { date: new Date().toISOString(), article_url, reason } }];`);
  sheet('Append Rejected', 'Rejected', 5900, 160);
  path('Rejected?', 'Rejection row', 'Append Rejected', 'One run row');
  connect('Rejected?', 'One run row', 1);
  js('One run row', 6120, 0, code.log);
  sheet('Append Run Log', 'Run Log', 6340, 0);
  path('One run row', 'Append Run Log', loop);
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
