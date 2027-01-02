import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { workflows } from './build-workflows.ts';

type Workflow = (typeof workflows)['blog-to-social'];
const signatures = [
  /\b(?:sk-(?:ant-|proj-)?|rk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza|ya29\.|AKIA|ASIA)[\w.-]{8,}/i,
  /\b\d{5,}:[\w-]{20,}/,
  /https?:\/\/(?:hooks?\.|[^\s"']*\/(?:api\/(?:v\d+\/)?)?(?:webhooks?|hooks?)\/|[^/\s]+:[^/\s]+@)/i,
  /\b(?:bearer|basic)\s+[a-z0-9+._~/-]{8,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\beyJ[\w-]+\.[\w-]+\.[\w-]+/,
  /(?:api[_-]?key|secret|password|token|authorization)["']?\s*[:=]\s*["']?[\w+./-]{6,}/i,
  /(?:^|[\s"'])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[a-z])[A-Za-z0-9_-]{40,}(?:$|[\s"'])/,
];
const sensitive = /^(?:credentials|apiKey|accessToken|refreshToken|token|botToken|password|authorization|clientSecret|secret|webhookUrl|privateKey)$/i;

export function scan(value: unknown, location = 'workflow') {
  const fail = () => { throw new Error('Possible credential or webhook at ' + location); };
  if (typeof value === 'string') {
    if (/\$vars\b/.test(value)) throw new Error('Use Config instead of project variables at ' + location);
    if (signatures.some(pattern => pattern.test(value))) fail();
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (sensitive.test(key.replace(/[_-]/g, '')) && child) fail();
    if (signatures.some(pattern => pattern.test(key))) fail();
    scan(child, location + '.' + key);
  }
}

function validateDraftRoutes(flow: Workflow) {
  const providers = ['Gemini', 'Groq', 'OpenRouter', 'OpenAI', 'Anthropic'];
  const schema = flow.nodes.find(n => n.name === 'Gemini schema')?.parameters.inputSchema;
  if (!schema) throw new Error('Missing shared output schema');
  for (const [index, name] of providers.entries()) {
    const label = name + ' drafts';
    const chain = flow.nodes.find(n => n.name === label);
    const routes = flow.connections[label]?.main.map(edges => edges.map(edge => edge.node));
    const next = index < 2 ? providers[index + 1] : undefined;
    const failure = next ? next + ' input' : 'Drafting failed';
    if ((next && !isDeepStrictEqual(flow.connections[failure]?.main.map(edges => edges.map(e => e.node)), [[next + ' drafts']])) ||
        !isDeepStrictEqual(routes, [['Quality check'], [failure]]) ||
        !chain || !('onError' in chain && chain.onError === 'continueErrorOutput') ||
        !('retryOnFail' in chain && chain.retryOnFail === true) ||
        !('maxTries' in chain && chain.maxTries === 2) ||
        !('waitBetweenTries' in chain && chain.waitBetweenTries === 2000)) {
      throw new Error('Invalid retry or fallback route for ' + label);
    }
    const parser = flow.nodes.find(n => n.name === name + ' schema');
    if (parser?.parameters.inputSchema !== schema ||
        flow.connections[name + ' schema']?.ai_outputParser?.[0]?.[0]?.node !== label ||
        flow.connections[name + ' chat']?.ai_languageModel?.[0]?.[0]?.node !== label) {
      throw new Error('Check model and parser for ' + label);
    }
  }
  const review = flow.nodes.find(n => n.name === 'Send review link');
  if (!review || !('retryOnFail' in review && review.retryOnFail === true) ||
      !('maxTries' in review && review.maxTries === 3) ||
      !('waitBetweenTries' in review && review.waitBetweenTries === 1000)) {
    throw new Error('Check the retry settings for Send review link');
  }
  const router = flow.nodes.find(n => n.name === 'OpenRouter chat');
  const options = router?.parameters.options as { baseURL?: string } | undefined;
  if (options?.baseURL !== 'https://openrouter.ai/api/v1' ||
      router?.parameters.model !== "={{ $('Config').first().json.OPENROUTER_MODEL }}") {
    throw new Error('Check the OpenRouter endpoint and Config model reference');
  }
}

export function validate(flow: Workflow, expected: Workflow) {
  scan(flow);
  if (expected.id === workflows['blog-to-social'].id) {
    const config = flow.nodes.find(node => node.name === 'Config');
    const fields = config?.parameters.assignments as { assignments: { name: string; value: string }[] } | undefined;
    const settings = fields?.assignments.map(({ name, value }) => [name, value]);
    if (config?.type !== 'n8n-nodes-base.set' || config.parameters.includeOtherFields !== true ||
        !isDeepStrictEqual(settings, [['LLM_PROVIDER', 'free_fallback'], ['OPENROUTER_MODEL', 'openrouter/free'],
          ['TELEGRAM_CHAT_ID', ''], ['SHEET_ID', ''], ['TELEGRAM_CHANNEL_ID', ''], ['WEBHOOK_BASE_URL', ''],
          ['DASHBOARD_TOKEN', ''], ['DISCORD_SERVER_ID', ''], ['LINKEDIN_PERSON_ID', ''], ['X_ACCOUNT', ''], ['COVER_FOLDER_ID', '']])) {
      throw new Error('Config must preserve input and export the free route, free model and empty private fields');
    }
    validateDraftRoutes(flow);
    for (const [label, method, path] of [
      ['Open review', 'GET', 'sprout/review'], ['Submit review', 'POST', 'sprout/review'],
      ['Open drafts', 'GET', 'sprout/drafts'],
    ]) {
      const hook = flow.nodes.find(n => n.name === label);
      if (hook?.type !== 'n8n-nodes-base.webhook' || hook.parameters.path !== path ||
          hook.parameters.httpMethod !== method || hook.parameters.responseMode !== 'responseNode' ||
          flow.connections[label]?.main[0][0].node !== 'Config') throw new Error('Invalid review entry at ' + label);
    }
    const random = flow.nodes.find(n => n.name === 'Private key for draft');
    if (random?.type !== 'n8n-nodes-base.crypto' || random.parameters.action !== 'generate' ||
        random.parameters.stringLength !== 64 || random.parameters.encodingType !== 'hex' ||
        random.parameters.dataPropertyName !== 'review_token') throw new Error('Missing private review key');
    for (const name of ['Keep cover', 'Open saved cover', 'Download blog cover', 'Upload X cover',
      'Post Discord cover', 'Send Telegram photo', 'Post to Telegram', 'Post to Discord', 'Post to LinkedIn', 'Post to X', 'Reply on X', 'Append Publish Queue']) {
      const step = flow.nodes.find(n => n.name === name);
      if (!step || !('onError' in step && step.onError === 'continueRegularOutput') ||
          'retryOnFail' in step) throw new Error('Check how delivery failures are handled at ' + name);
    }
    const update = flow.nodes.find(n => n.name === 'Save channel result');
    if (update?.parameters.operation !== 'update' ||
        !isDeepStrictEqual((update.parameters.columns as { matchingColumns: string[] }).matchingColumns, ['draft_id'])) {
      throw new Error('Channel updates must match the draft ID');
    }
    const cover = flow.nodes.find(n => n.name === 'Download blog cover');
    const uploads = flow.nodes.filter(n => n.type === 'n8n-nodes-base.httpRequest' &&
      n.parameters.url === 'https://api.x.com/2/media/upload');
    if (cover?.parameters.url !== '={{ $json.image_url }}' || uploads.length !== 1 ||
        uploads[0].parameters.genericAuthType !== 'oAuth2Api' ||
        flow.nodes.find(n => n.name === 'Send Telegram photo')?.parameters.operation !== 'sendPhoto' ||
        flow.nodes.find(n => n.name === 'Post Discord cover')?.parameters.authentication !== 'webhook') {
      throw new Error('Check cover storage and posting settings');
    }
    const discord = flow.nodes.find(node => node.name === 'Post to Discord');
    if (discord?.type !== 'n8n-nodes-base.discord' || discord.parameters.authentication !== 'webhook' ||
        discord.parameters.operation !== 'sendLegacy' || 'url' in discord.parameters) {
      throw new Error('Post to Discord needs the native Discord Webhook credential');
    }
  }
  const names = new Set(flow.nodes.map(n => n.name));
  const ids = new Set(flow.nodes.map(n => n.id));
  if (!flow.name || names.size !== flow.nodes.length || ids.size !== names.size) throw new Error('Missing name or duplicate nodes');
  for (const node of flow.nodes) {
    const spec = expected.nodes.find(n => n.name === node.name);
    if (!node.id || !spec || node.type !== spec.type || node.typeVersion !== spec.typeVersion ||
        node.position.length !== 2 || !node.position.every(Number.isFinite)) {
      throw new Error('Invalid node, version or position at ' + node.name);
    }
    if (node.type.endsWith('.code')) new Function(String(node.parameters.jsCode)); // parse only
    for (const [,ref] of JSON.stringify(node.parameters).matchAll(/\$\('([^']+)'\)/g)) {
      if (!names.has(ref)) throw new Error('Broken expression reference at ' + node.name);
    }
  }
  const linked = new Set<string>();
  for (const [source, ports] of Object.entries(flow.connections)) {
    if (!names.has(source)) throw new Error('Unknown connection source');
    for (const [port, branches] of Object.entries(ports)) {
      if (!['main','ai_languageModel','ai_outputParser'].includes(port)) throw new Error('Unknown connection port');
      for (const edges of branches) for (const edge of edges) {
        if (!names.has(edge.node) || edge.type !== port || edge.index !== 0) {
          throw new Error('Invalid connection from ' + source);
        }
        linked.add(source).add(edge.node);
      }
    }
  }
  for (const node of flow.nodes) {
    if (!node.type.endsWith('.stickyNote') && !linked.has(node.name)) throw new Error('Disconnected node ' + node.name);
  }
  // Compare the entire graph, including branch order, prompts, timeout and JS.
  if (!isDeepStrictEqual(flow, expected)) throw new Error('Export differs from source. Run npm run build and inspect the diff.');
}

if (import.meta.main) {
  for (const [file, expected] of Object.entries(workflows)) {
    const flow = JSON.parse(readFileSync('workflows/' + file + '.json', 'utf8'));
    validate(flow, expected);
    console.log(file + ' validated (' + flow.nodes.length + ' nodes)');
  }
}
