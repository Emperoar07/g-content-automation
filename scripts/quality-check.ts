export type Drafts = {
  x_thread: string[];
  discord_announcement: string;
  linkedin_post: string;
  summary_for_reviewer: string;
};

// Self-contained so the build can embed this exact function in n8n's JS sandbox.
export function qualityCheck(drafts: Drafts, url: string) {
  const issues: string[] = [];
  const { x_thread: thread, discord_announcement: discord, linkedin_post: linkedin } = drafts;
  const banned = ['revolutionary', 'game-changer', 'game changer', 'to the moon'];
  const length = (s: string) => Array.from(s).length;
  const hasLink = (s: string) => !!url && s.split(/\s+/u).some(word =>
    word === url || ['.', ',', '!', ')'].some(suffix => word === url + suffix));

  if (thread.length < 5 || thread.length > 7) issues.push('X needs 5–7 posts');
  thread.forEach((post, i) => {
    if (!post.trim()) issues.push('X ' + (i + 1) + ' is empty');
    if (length(post) > 280) issues.push('X ' + (i + 1) + ' exceeds 280 characters');
  });
  if (!hasLink(thread.at(-1) ?? '')) issues.push('Last X post needs the exact URL');
  if (!hasLink(discord)) issues.push('Discord needs the exact URL');
  if (length(discord) > 1500) issues.push('Discord exceeds 1,500 characters');
  const lines = discord.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines[0] || /^[-*•]\s/.test(lines[0]) || lines.length < 4 || lines.length > 5 ||
      lines.at(-1) !== url || !lines.slice(1, -1).every(line => /^[-*•]\s+\S/.test(line))) {
    issues.push('Discord needs a title, 2–3 bullets and a final link line');
  }
  if (!hasLink(linkedin) || !linkedin.trimEnd().endsWith(url)) issues.push('LinkedIn must end with the exact URL');
  const words = linkedin.match(/\S+/gu)?.length ?? 0;
  if (words < 120 || words > 180) issues.push('LinkedIn needs 120–180 words, got ' + words);
  const summary = drafts.summary_for_reviewer;
  if ((summary.match(/[.!?]+(?=\s|$)/g)?.length ?? 0) !== 2 || !/[.!?]$/.test(summary.trim())) {
    issues.push('Reviewer summary needs two sentences');
  }
  for (const [name, content] of Object.entries({ X: thread.join('\n'), Discord: discord, LinkedIn: linkedin, Summary: summary })) {
    const copy = content.replace(/https?:\/\/\S+/gi, '').normalize('NFKC')
      .toLowerCase().replace(/[‐‑‒–—]/g, '-').replace(/\s+/g, ' ');
    for (const phrase of banned) {
      if (new RegExp('\\b' + phrase + '\\b').test(copy)) issues.push(name + ' contains "' + phrase + '"');
    }
    if (/\[[^\]]*(?:link|url|insert|placeholder|title|here|cta)[^\]]*\]|\{\{.*?\}\}|<(?:link|url)>|\b(?:tbd|todo|lorem ipsum)\b/i.test(content)) {
      issues.push(name + ' contains a placeholder');
    }
    if ((copy.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 1) issues.push(name + ' has more than one hashtag');
    if ((copy.match(/\p{Extended_Pictographic}/gu)?.length ?? 0) > 1) issues.push(name + ' has multiple emoji');
  }
  return { passed: issues.length === 0, issues };
}
