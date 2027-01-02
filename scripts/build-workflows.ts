import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { articleFooter, prepareDrafts, qualityCheck } from './quality-check.ts';
import * as cover from './cover.ts';
import * as review from './review.ts';
import * as code from './node-code.ts';

const prompt = (name: string) => readFileSync('prompts/' + name + '.md', 'utf8').replaceAll('\r\n', '\n').trim();
const sample = readFileSync('samples/input-article.md', 'utf8').split(/\r?\n/)[2];
const handlerId = 'GrassErrors00001';
const chatId = "={{ $('Config').first().json.TELEGRAM_CHAT_ID }}";
const base = 'n8n-nodes-base.';
const ai = '@n8n/n8n-nodes-langchain.';
const versions = {
  googleDrive: 3, rssFeedRead: 1.2, webhook: 2.3, respondToWebhook: 1.5, crypto: 2, linkedIn: 1, twitter: 2,
  rssFeedReadTrigger: 1, manualTrigger: 1, set: 3.5, splitInBatches: 3, code: 2,
  httpRequest: 4.5, html: 1.3, googleSheets: 4.7, if: 2.4, telegram: 1.2, telegramTrigger: 1.5,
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
  function sheet(label: string, tab: string, x: number, y: number, operation: 'read' | 'append' | 'update' = 'append',
    column?: string, value?: string, extra: Fields = {}) {
    const params = { resource: 'sheet', documentId: locator("={{ $('Config').first().json.SHEET_ID }}"), sheetName: locator(tab, 'name') };
    if (operation === 'read') return add(label, 'googleSheets', x, y, {
      ...params, operation, filtersUI: { values: column ? [{ lookupColumn: column, lookupValue: value }] : [] },
      options: { returnFirstMatch: false },
    }, { alwaysOutputData: true });
    return add(label, 'googleSheets', x, y, {
      ...params, operation, columns: {
        mappingMode: 'autoMapInputData', value: {}, matchingColumns: operation === 'update' ? ['draft_id'] : [], schema: [],
        attemptToConvertTypes: false, convertFieldsToString: false,
      }, options: { cellFormat: 'RAW', ...(operation === 'append' ? { useAppend: true } : {}) },
    }, extra);
  }
  function send(label: string, x: number, y: number, parse_mode: string, destination = chatId, extra: Fields = {}) {
    return add(label, 'telegram', x, y, {
      resource: 'message', operation: 'sendMessage', chatId: destination, text: '={{ $json.text }}',
      additionalFields: { parse_mode, appendAttribution: false, disable_web_page_preview: true },
    }, extra);
  }
  const workflow = { id: workflowId, name, active: false, nodes, connections,
    settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', timezone: 'UTC',
      ...(workflowId === handlerId ? {} : { errorWorkflow: handlerId }) }, pinData: {}, tags: [] };
  return { workflow, add, js, test, sheet, send, path, connect, note };
}

function main() {
  const { workflow, add, js, test, sheet, send, path, connect, note } =
    graph('Sprout: Blog to Social', 'GrassSocial00001');
  note('01 · Intake', -560, 1080, 'Open Config to choose who writes the drafts and which free OpenRouter model to use. Add your chat ID and spreadsheet ID. Save keys in Credentials.', 4);
  add('Grass Learn hourly', 'rssFeedReadTrigger', -500, 0, {
    pollTimes: { item: [{ mode: 'everyHour', minute: 0 }] }, feedUrl: 'https://www.grass.io/feed.xml',
  });
  add('Manual test', 'manualTrigger', -500, 220);
  add('Paste article URL', 'set', -260, 220, {
    assignments: { assignments: [{ id: id('link'), name: 'link', type: 'string', value: sample }] }, options: {},
  });
  add('Alert settings request', 'executeWorkflowTrigger', -260, -220, { inputSource: 'passthrough' });
  const settings = {
    LLM_PROVIDER: 'free_fallback', OPENROUTER_MODEL: 'openrouter/free', TELEGRAM_CHAT_ID: '', SHEET_ID: '',
    TELEGRAM_CHANNEL_ID: '', WEBHOOK_BASE_URL: '', DASHBOARD_TOKEN: '', DISCORD_SERVER_ID: '',
    LINKEDIN_PERSON_ID: '', X_ACCOUNT: '', COVER_FOLDER_ID: '',
  };
  add('Config', 'set', 0, 0, {
    assignments: { assignments: Object.entries(settings).map(([name, value]) =>
      ({ id: id(name), name, type: 'string', value })) },
    includeOtherFields: true, options: {},
  });
  path('Manual test', 'Paste article URL', 'Config');
  add('Telegram Trigger', 'telegramTrigger', -1380, 0, {
    updates: ['message'], additionalFields: {},
  }, { webhookId: id('Telegram Trigger') });
  js('Extract first URL', -1160, 0, code.telegramLink);
  test('Grass blog link?', -940, 0, '!!$json.link');
  const replyChat = "={{ $('Telegram Trigger').first().json.message.chat.id }}";
  add('Reply got it', 'telegram', -720, -220, {
    resource: 'message', operation: 'sendMessage', chatId: replyChat,
    text: 'Got it, generating drafts…', additionalFields: { appendAttribution: false },
  });
  add('Reply unsupported link', 'telegram', -720, 220, {
    resource: 'message', operation: 'sendMessage', chatId: replyChat,
    text: 'Only Grass blog links are supported. Please send a link from grass.io/learn/',
    additionalFields: { appendAttribution: false, disable_web_page_preview: true },
  });
  js('Restore URL', -500, -220, "return [{ json: { link: $('Extract first URL').first().json.link } }];");
  path('Telegram Trigger', 'Extract first URL', 'Grass blog link?', 'Reply got it', 'Restore URL', 'Config');
  connect('Grass blog link?', 'Reply unsupported link', 1);
  js('Keep Grass articles', -260, 0, code.grassFeed);
  path('Grass Learn hourly', 'Keep Grass articles', 'Config');
  connect('Alert settings request', 'Config');
  test('Only need chat ID?', 220, 0, "$('Alert settings request').isExecuted");
  js('Return chat ID', 440, -220, 'return [{ json: { TELEGRAM_CHAT_ID: $input.first().json.TELEGRAM_CHAT_ID } }];');
  path('Config', 'Only need chat ID?', 'Return chat ID');
  const loop = add('One article', 'splitInBatches', 440, 40, { batchSize: 1, options: {} });
  for (const [name, method, page, y] of [
    ['Open review', 'GET', 'review', 520], ['Submit review', 'POST', 'review', 740],
    ['Open drafts', 'GET', 'drafts', 960],
  ] as const) {
    add(name, 'webhook', -260, y, {
      httpMethod: method, path: 'sprout/' + page, responseMode: 'responseNode', options: {},
    }, { webhookId: id(name) });
    connect(name, 'Config');
  }
  test('Web request?', 220, 300, "$('Open review').isExecuted || $('Submit review').isExecuted || $('Open drafts').isExecuted");
  connect('Only need chat ID?', 'Web request?', 1);
  connect('Web request?', loop, 1);

  note('02 · Read and deduplicate', 600, 1200, 'Use up to 12,000 characters of article text. Skip an article already saved or reviewed. A failed draft run alone still allows a manual retry.', 5);
  js('Start article', 660, 0, code.start);
  const isolate = { onError: 'continueRegularOutput', alwaysOutputData: true };
  test('Read feed images?', 620, 460, "$('Grass Learn hourly').isExecuted && !$json['media:content']");
  connect(loop, 'Read feed images?', 1);
  add('Read feed images', 'rssFeedRead', 880, 460, {
    url: 'https://www.grass.io/feed.xml', options: { customFields: 'media:content' },
  }, isolate);
  js('Match feed item', 1100, 460, cover.feed);
  path('Read feed images?', 'Read feed images', 'Match feed item', 'Start article');
  connect('Read feed images?', 'Start article', 1);
  add('Fetch article', 'httpRequest', 880, 0, { method: 'GET', url: '={{ $json.fetchUrl }}',
    options: { timeout: 30000, redirect: { redirect: { followRedirects: false } },
      response: { response: { responseFormat: 'text', outputPropertyName: 'data' } } } },
  { retryOnFail: true, maxTries: 4, waitBetweenTries: 2000 });
  const text = (key: string, cssSelector: string) => ({ key, cssSelector, returnValue: 'text',
    skipSelectors: 'script,style,noscript,nav,footer,aside,button,svg,form,figure,.ins-article-foot' });
  const attr = (key: string, cssSelector: string, attribute: string) => ({ key, cssSelector, returnValue: 'attribute', attribute });
  add('Extract HTML', 'html', 1100, 0, { operation: 'extractHtmlContent', sourceData: 'json',
    dataPropertyName: 'data', extractionValues: { values: [
      text('headline', 'h1'), attr('ogTitle', 'meta[property="og:title"]', 'content'), text('pageTitle', 'title'),
      attr('ogImage', 'meta[property="og:image"]', 'content'),
      attr('bodyImage', '.article-body img[src]', 'src'), attr('articleImage', 'article img[src]', 'src'),
      attr('mainImage', 'main img[src]', 'src'),
      attr('canonical', 'link[rel="canonical"]', 'href'), attr('published', 'meta[property="article:published_time"]', 'content'),
      attr('time', 'time[datetime]', 'datetime'), text('grassDate', '.ins-meta span:first-child'),
      text('grassBody', '.article-body'), text('articleBody', 'article'), text('mainBody', 'main'),
    ] }, options: { trimValues: true, cleanUpText: false } });
  js('Clean article', 1320, 0, code.article);
  sheet('Find prior run', 'Run Log', 1540, 0, 'read', 'article_url', '={{ $json.article.url }}');
  js('Check prior decisions', 1640, 240, code.completed);
  test('Already logged?', 1760, 0, '!!$json.article_url');
  path('Start article', 'Fetch article', 'Extract HTML', 'Clean article', 'Find prior run', 'Check prior decisions', 'Already logged?', loop);

  note('03 · Draft and check', 1860, 2300, 'Sprout tries Gemini, Groq and OpenRouter in order. Each gets a second try after two seconds. Choose OpenAI or Anthropic in Config if you want to use a paid account. Sprout asks for one rewrite if the copy needs work.', 6);
  js('Draft input', 1980, 0, code.prepare);
  sheet('Find existing draft', 'Drafts', 1760, 480, 'read', 'article_url', "={{ $('Clean article').first().json.article.url }}");
  test('Already saved?', 1980, 480, '!!$json.draft_id');
  connect('Already logged?', 'Find existing draft', 1);
  path('Find existing draft', 'Already saved?', loop);
  connect('Already saved?', 'Draft input', 1);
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
  // Error outputs can contain only an error. Restore the current request, including rewrite notes.
  for (const [name, x, y] of [['Groq', 2640, -300], ['OpenRouter', 3080, -160]] as const) {
    const restore = js(name + ' input', x, y, "return [{ json: $('Draft input').first()?.json ?? {} }];");
    connect(restore, name + ' drafts');
  }
  provider('Gemini', 2420, -300, 'lmChatGoogleGemini',
    { modelName: 'models/gemini-3.5-flash-lite', options: { maxOutputTokens: 4096 } }, 'Groq input');
  provider('Groq', 2860, -160, 'lmChatGroq',
    { model: 'openai/gpt-oss-120b', options: {} }, 'OpenRouter input');
  // OpenAI Chat Model v1 exposes Base URL on the node. Also pin it in its own credential.
  provider('OpenRouter', 3300, 0, 'lmChatOpenAi', {
    model: "={{ $('Config').first().json.OPENROUTER_MODEL }}",
    options: { baseURL: 'https://openrouter.ai/api/v1', maxRetries: 0 },
  }, 'Drafting failed', 1);
  provider('OpenAI', 2700, 400, 'lmChatOpenAi', { model: locator('gpt-4.1-mini'), options: { maxRetries: 0 } });
  provider('Anthropic', 3180, 520, 'lmChatAnthropic', { model: locator('claude-sonnet-4-6'), options: {} });
  js('Drafting failed', 3800, 540, code.failed);
  connect('Drafting failed', 'Append Run Log');
  const checks = [articleFooter, prepareDrafts, qualityCheck].map(fn => fn.toString().replace(/[ \t]+$/gm, ''));
  js('Quality check', 3800, 0, [...checks, code.check].join('\n'));
  test('Needs first repair?', 4020, 0, '!$json.passed && $json.llm_retries === 0');
  path('Quality check', 'Needs first repair?', 'Draft input');

  note('04 · Private review', 4220, 1200, 'Save the drafts before sending the private link. The reviewer can choose channels at any time.', 3);
  add('Private key for draft', 'crypto', 4240, 0, {
    action: 'generate', encodingType: 'hex', stringLength: 64, dataPropertyName: 'review_token',
  });
  js('Draft row', 4460, 0, articleFooter.toString() + '\n' + review.saveDraft);
  sheet('Save draft', 'Drafts', 6000, 0);
  js('Review packet', 6220, 0, review.packet);
  send('Send review link', 6440, 0, 'HTML', chatId, { retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 });
  connect('Needs first repair?', 'Private key for draft', 1);
  note('Save the original cover', 5480, 1180, 'Sprout keeps one private copy in Google Drive. If the picture is missing, Sprout saves the text and a note in Drafts.', 5);
  test('Cover found?', 4680, 0, "!!$json.image_url && !!$('Config').first().json.COVER_FOLDER_ID");
  add('Download blog cover', 'httpRequest', 4900, 240, {
    method: 'GET', url: '={{ $json.image_url }}', options: {
      timeout: 15000, response: { response: { responseFormat: 'file', outputPropertyName: 'cover' } },
    },
  }, isolate);
  js('Check cover file', 5120, 240, cover.inspect);
  test('Usable image?', 5340, 240, '$json.valid');
  add('Keep cover', 'googleDrive', 5560, 240, {
    resource: 'file', operation: 'upload', inputDataFieldName: 'cover',
    name: "={{ $('Draft row').first().json.draft_id + '_' + $binary.cover.fileName }}",
    driveId: locator('My Drive', 'list'), folderId: locator("={{ $('Config').first().json.COVER_FOLDER_ID }}"),
    options: { simplifyOutput: true },
  }, isolate);
  js('Cover details', 5780, 0, cover.saved);
  path('Private key for draft', 'Draft row', 'Cover found?', 'Download blog cover', 'Check cover file',
    'Usable image?', 'Keep cover', 'Cover details', 'Save draft', 'Review packet', 'Send review link', loop);
  connect('Cover found?', 'Cover details', 1);
  connect('Usable image?', 'Cover details', 1);
  sheet('Append Run Log', 'Run Log', 4040, 540);
  js('Failure notice', 4260, 540, code.notice);
  send('Alert drafting failure', 4480, 540, 'HTML');
  path('Append Run Log', 'Failure notice', 'Alert drafting failure', loop);

  note('05 · Check the private link', 400, 1400, 'Read the latest saved copy and check the link again for every decision. The drafts page has its own private key.', 5, 840);
  js('Read request', 440, 1120, review.request);
  test('Valid request?', 660, 1120, '!!$json.lookup');
  test('Drafts page?', 880, 1120, "$json.lookup === 'dashboard'");
  path('Web request?', 'Read request', 'Valid request?', 'Drafts page?');
  connect('Valid request?', 'Show page', 1);
  sheet('List drafts', 'Drafts', 1100, 1460, 'read');
  js('Recent drafts', 1320, 1460, "return $input.all().map(({json}) => ({json: {...json, view: 'dashboard'}}));");
  path('Drafts page?', 'List drafts', 'Recent drafts', 'Show page');
  sheet('Load draft', 'Drafts', 1100, 1120, 'read', 'draft_id', '={{ $json.draft_id }}');
  connect('Drafts page?', 'Load draft', 1);
  js('Check review', 1320, 1120, review.authorize);
  test('New decision?', 1540, 1120, '!!$json.decision');
  test('Approved?', 1760, 1120, "$json.decision === 'approved'");
  test('Need saved cover?', 1540, 1760,
    "!!$json.row?.image_file_id && ($json.view === 'review' || !!$json.withImage?.length)");
  add('Open saved cover', 'googleDrive', 1760, 1760, {
    resource: 'file', operation: 'download', fileId: locator('={{ $json.row.image_file_id }}'),
    options: { binaryPropertyName: 'cover' },
  }, isolate);
  js('Prepare cover', 1980, 1760, cover.restore);
  path('Load draft', 'Check review', 'Need saved cover?', 'Open saved cover', 'Prepare cover', 'New decision?', 'Approved?');
  connect('Need saved cover?', 'New decision?', 1);
  connect('New decision?', 'Show page', 1);
  js('Close review', 1980, 1460, 'const {row, decided_at} = $input.first().json; return [{json:{draft_id:row.draft_id, rejected_at:decided_at}}];');
  sheet('Save rejection', 'Drafts', 2200, 1460, 'update');
  connect('Approved?', 'Close review', 1);
  path('Close review', 'Save rejection', 'Decision row');

  note('06 · Share selected posts', 1980, 2000, 'Try each selected channel once. Save each result separately. Leave X_ACCOUNT empty to save the X thread in Publish Queue.', 4, 840);
  js('Selected channels', 1980, 1120, review.jobs);
  const each = add('One channel', 'splitInBatches', 2200, 1120, { batchSize: 1, options: {} });
  path('Approved?', 'Selected channels', each);
  test('Discord?', 2460, 1380, "$json.channel === 'discord'");
  test('LinkedIn?', 2680, 1600, "$json.channel === 'linkedin'");
  test('Telegram?', 2900, 1820, "$json.channel === 'telegram'");
  test('X connected?', 3120, 2040, "!!$('Config').first().json.X_ACCOUNT?.trim()");
  connect(each, 'Discord?', 1);
  connect('Discord?', 'LinkedIn?', 1);
  connect('LinkedIn?', 'Telegram?', 1);
  connect('Telegram?', 'X connected?', 1);
  add('Post to Discord', 'discord', 3360, 1380, {
    authentication: 'webhook', operation: 'sendLegacy', content: '={{ $json.text }}', options: { wait: true },
  }, isolate);
  test('Discord cover?', 3100, 1380, '$json.use_image');
  add('Post Discord cover', 'discord', 3360, 1160, {
    authentication: 'webhook', operation: 'sendLegacy', content: '={{ $json.text }}', options: { wait: true },
    embeds: { values: [{ inputMethod: 'fields', image: "={{ 'attachment://' + $binary.cover.fileName }}" }] },
    files: { values: [{ inputFieldName: 'cover' }] },
  }, isolate);
  path('Discord?', 'Discord cover?', 'Post Discord cover', 'Channel result');
  connect('Discord cover?', 'Post to Discord', 1);
  connect('Post to Discord', 'Channel result');
  add('Post to LinkedIn', 'linkedIn', 3360, 1600, {
    authentication: 'standard', resource: 'post', operation: 'create', postAs: 'person',
    person: "={{ $('Config').first().json.LINKEDIN_PERSON_ID }}", text: '={{ $json.text }}',
    shareMediaCategory: "={{ $json.use_image ? 'IMAGE' : 'NONE' }}", binaryPropertyName: 'cover', additionalFields: {},
  }, isolate);
  add('Post to Telegram', 'telegram', 3360, 1820, {
    resource: 'message', operation: 'sendMessage', chatId: "={{ $('Config').first().json.TELEGRAM_CHANNEL_ID }}",
    text: '={{ $json.text }}', additionalFields: { parse_mode: 'HTML', appendAttribution: false, disable_web_page_preview: true },
  }, isolate);
  path('LinkedIn?', 'Post to LinkedIn', 'Channel result');
  test('Telegram cover?', 3120, 1820, '$json.use_image');
  add('Send Telegram photo', 'telegram', 3580, 1820, {
    resource: 'message', operation: 'sendPhoto', chatId: "={{ $('Config').first().json.TELEGRAM_CHANNEL_ID }}",
    binaryData: true, binaryPropertyName: 'cover',
    additionalFields: { parse_mode: 'HTML', caption: "={{ $json.long_caption ? 'Read the announcement below.' : $json.text }}" },
  }, isolate);
  test('Send full text?', 3800, 1820, "!$json.error && !!($json.result?.message_id || $json.message_id) && $('One channel').last(1, -1).json.long_caption");
  js('Full announcement', 4020, 1820, "return [{json: {text: $('One channel').last(1, -1).json.text}}];");
  path('Telegram?', 'Telegram cover?', 'Send Telegram photo', 'Send full text?', 'Full announcement', 'Post to Telegram', 'Channel result');
  connect('Telegram cover?', 'Post to Telegram', 1);
  connect('Send full text?', 'Channel result', 1);

  js('Queue row', 3360, 2040, review.queue);
  sheet('Append Publish Queue', 'Publish Queue', 3580, 2040, 'append', undefined, undefined, isolate);
  connect('X connected?', 'Queue row', 1);
  path('Queue row', 'Append Publish Queue', 'Channel result');
  js('Next X post', 3360, 2340, review.nextTweet);
  test('Reply on X?', 3580, 2340, '!!$json.parent');
  test('X text fits?', 3120, 2600, '$json.valid');
  js('Invalid X text', 4000, 2640, "return [{json:{error:'Check the length of this X post'}}];");
  path('X connected?', 'Next X post', 'X text fits?', 'Reply on X?');
  connect('X text fits?', 'Invalid X text', 1);
  connect('Invalid X text', 'X receipt');
  test('X cover?', 3360, 2860, '$json.use_image');
  connect('Reply on X?', 'X cover?', 1);
  js('Read X cover', 3580, 2860, cover.xUpload);
  add('Upload X cover', 'httpRequest', 3800, 2860, {
    method: 'POST', url: 'https://api.x.com/2/media/upload', authentication: 'genericCredentialType',
    genericAuthType: 'oAuth2Api', sendBody: true, contentType: 'json', specifyBody: 'json',
    jsonBody: "={{ { media: $json.media, media_category: 'tweet_image' } }}", options: { timeout: 20000 },
  }, isolate);
  js('Attach X cover', 4020, 2860, cover.attach);
  path('X cover?', 'Read X cover', 'Upload X cover', 'Attach X cover', 'Post to X');
  connect('X cover?', 'Post to X', 1);
  for (const [index, name] of ['Reply on X', 'Post to X'].entries()) {
    add(name, 'twitter', 3800, 2260 + index * 220, {
      resource: 'tweet', operation: 'create', text: '={{ $json.text }}',
      additionalFields: index ? { attachments: "={{ $json.media_id || '' }}" } : { inReplyToStatusId: locator('={{ $json.parent }}') },
    }, isolate);
    if (!index) connect('Reply on X?', name);
    connect(name, 'X receipt');
  }
  js('X receipt', 4020, 2340, review.receipt);
  test('More X posts?', 4240, 2340, '$json.more');
  path('X receipt', 'More X posts?', 'Next X post');
  connect('More X posts?', 'Channel result', 1);

  js('Channel result', 4480, 1600, review.outcome);
  sheet('Save channel result', 'Drafts', 4700, 1600, 'update', undefined, undefined, isolate);
  js('Confirm save', 4920, 1600, `const saved = $input.first().json;
const patch = $('Channel result').first().json;
return [{json: {...patch, unsaved: !!saved.error || saved.draft_id !== patch.draft_id}}];`);
  path('Channel result', 'Save channel result', 'Confirm save', each);
  js('Decision row', 4480, 1120, review.log);
  sheet('Log decision', 'Run Log', 4700, 1120);
  js('Results', 4920, 1120, "return [{json: {view:'result'}}];");
  path(each, 'Decision row', 'Log decision', 'Results', 'Show page');
  js('Show page', 5160, 1120, review.page);
  add('Return page', 'respondToWebhook', 5380, 1120, {
    respondWith: 'text', responseBody: '={{ $json.html }}', options: {
      responseCode: '={{ $json.status }}', responseHeaders: { entries: [
        { name: 'Content-Type', value: 'text/html; charset=utf-8' },
        { name: 'Cache-Control', value: 'no-store' }, { name: 'Referrer-Policy', value: 'no-referrer' },
        { name: 'X-Frame-Options', value: 'DENY' },
      ] },
    },
  });
  connect('Show page', 'Return page');
  return workflow;
}

function errors() {
  const { workflow, add, js, send, path, note } = graph('Sprout: Error Alerts', handlerId);
  note('Automatic failures', -80, 960, 'Use this only with Sprout: Blog to Social. It reads the chat ID from Config, then sends the error and a link to the run to Telegram.', 3, -260);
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
