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
  if (typeof value === 'string' && signatures.some(pattern => pattern.test(value))) fail();
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (sensitive.test(key.replace(/[_-]/g, '')) && child && !/^=\{\{ \$vars\.\w+ \}\}$/.test(String(child))) fail();
    if (signatures.some(pattern => pattern.test(key))) fail();
    scan(child, location + '.' + key);
  }
}

export function validate(flow: Workflow, expected: Workflow) {
  scan(flow);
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
