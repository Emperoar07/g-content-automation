export type Drafts = {
  x_thread: string[];
  discord_announcement: string;
  linkedin_post: string;
  summary_for_reviewer: string;
};

// Both functions run inside the exported Quality check node, including on rewrites.
export function prepareDrafts(drafts: Drafts, url: string): Drafts {
  const blank = (text: unknown) => typeof text !== 'string' || !text.trim();
  const { x_thread, discord_announcement, linkedin_post } = drafts;
  if (!Array.isArray(x_thread) || !x_thread.length || x_thread.some(blank)) {
    throw new Error('The X thread is missing or contains a blank post.');
  }
  if (blank(discord_announcement)) throw new Error('The Discord announcement is blank.');
  if (blank(linkedin_post)) throw new Error('The LinkedIn post is blank.');
  if (blank(url)) throw new Error('The article link is missing.');

  // Treat a link in brackets as a single link. Never interpret $ in the source URL
  // as a replacement instruction. Keep sentence punctuation outside inline links.
  const links = /(?:\bhttps?:\/\/|\/\/|\bwww\.)[^\s<>"“”]+|(?<![\w@.-])(?:[\w-]+\.)+[a-z]{2,}\b(?:[/?#][^\s<>"“”]*)?/gi;
  function correct(text: string, discord = false) {
    let found = false;
    const plain = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1 $2')
      .replace(/<(https?:\/\/[^\s>]+)>/gi, '$1')
      .replace(/\(((?:https?:\/\/|www\.)[^\s)]+)\)/gi, '$1');
    const end = plain.trimEnd().length;
    const copy = plain.replace(links, (match: string, offset: number) => {
      found = true;
      if (match === url || offset + match.length === end) return discord ? '' : url;
      const punctuation = match.match(/[.,!?;:)\]’]+$/u)?.[0] ?? '';
      return discord ? punctuation : url + punctuation;
    });
    if (!discord || !found) return copy;
    const body = copy.replace(/[ \t]+([.,!?;:])/g, '$1').replace(/[ \t]{2,}/g, ' ')
      .split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean).join('\n');
    return body + '\n' + url;
  }

  // Discord webhooks can notify everyone. Neutralize mentions before inserting the real link.
  const announcement = discord_announcement.replace(/@(?=everyone|here|[!&]?\d+>)/gi, '＠');
  return {
    ...drafts,
    x_thread: x_thread.map(post => correct(post)),
    discord_announcement: correct(announcement, true),
    linkedin_post: correct(linkedin_post),
  };
}

export function qualityCheck(drafts: Drafts, url: string) {
  const issues: string[] = [];
  const { x_thread: thread, discord_announcement: discord, linkedin_post: linkedin } = drafts;
  const banned = ['revolutionary', 'game-changer', 'game changer', 'to the moon'];
  const length = (s: string) => Array.from(s).length;
  const hasLink = (s: string) => !!url && s.split(/\s+/u).some(word =>
    word === url || ['.', ',', '!', ')'].some(suffix => word === url + suffix));

  if (thread.length < 5 || thread.length > 7) issues.push('X needs 5 to 7 posts');
  thread.forEach((post, i) => {
    if (!post.trim()) issues.push('X ' + (i + 1) + ' is empty');
    if (length(post) > 280) issues.push('X ' + (i + 1) + ' exceeds 280 characters');
  });
  if (!hasLink(thread.at(-1) ?? '')) issues.push('Add the article link to the last X post');
  if (!hasLink(discord)) issues.push('Add the article link to Discord');
  if (length(discord) > 1500) issues.push('Discord exceeds 1,500 characters');
  const lines = discord.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines[0] || /^[-*•]\s/.test(lines[0]) || lines.length < 4 || lines.length > 5 ||
      lines.at(-1) !== url || !lines.slice(1, -1).every(line => /^[-*•]\s+\S/.test(line))) {
    issues.push('Discord needs a title, 2 or 3 bullet points and the link on its own line');
  }
  if (!hasLink(linkedin) || !linkedin.trimEnd().endsWith(url)) issues.push('End the LinkedIn post with the article link');
  const words = linkedin.match(/\S+/gu)?.length ?? 0;
  if (words < 120 || words > 180) issues.push('LinkedIn needs 120 to 180 words. This post has ' + words);
  const summary = drafts.summary_for_reviewer;
  if ((summary.match(/[.!?]+(?=\s|$)/g)?.length ?? 0) !== 2 || !/[.!?]$/.test(summary.trim())) {
    issues.push('Reviewer summary needs two sentences');
  }
  for (const [name, content] of Object.entries({ X: thread.join('\n'), Discord: discord, LinkedIn: linkedin, Summary: summary })) {
    const copy = content.replace(/https?:\/\/\S+/gi, '').normalize('NFKC')
      .toLowerCase().replace(/[‐‑‒–—]/g, '-').replace(/\s+/g, ' ');
    for (const phrase of banned) {
      if (new RegExp('\\b' + phrase + '\\b').test(copy)) issues.push(name + ' contains "' + phrase.replace('-', ' ') + '"');
    }
    if (/\[[^\]]*(?:link|url|insert|placeholder|title|here|cta)[^\]]*\]|\{\{.*?\}\}|<(?:link|url)>|\b(?:tbd|todo|lorem ipsum)\b/i.test(content)) {
      issues.push(name + ' contains a placeholder');
    }
    if ((copy.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 1) issues.push(name + ' has more than one hashtag');
    const prose = content.replace(/https?:\/\/\S+/gi, '');
    if (/\p{Dash_Punctuation}/u.test(prose)) issues.push('Remove dashes and hyphens from ' + name);
    if (/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(prose)) issues.push('Remove emoji from ' + name);
  }
  return { passed: issues.length === 0, issues };
}
