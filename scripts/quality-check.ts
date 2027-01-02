export type Drafts = {
  x_thread: string[];
  discord_announcement: string;
  linkedin_post: string;
  summary_for_reviewer: string;
};

// The build embeds these functions in n8n so rewrites use the same ending.
export function articleFooter(url: string) {
  return 'Read the full article:\n' + url;
}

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
  function correct(text: string, includeLink = true) {
    const plain = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1 $2')
      .replace(/<(https?:\/\/[^\s>]+)>/gi, '$1')
      .replace(/\(((?:https?:\/\/|www\.)[^\s)]+)\)/gi, '$1')
      .replace(/\bread the full article[ \t]*:[ \t]*(?:\r?\n)?/gi, '');
    const end = plain.trimEnd().length;
    let removedInlineLink = false;
    const copy = plain.replace(links, (match: string, offset: number) => {
      if (offset + match.length === end) return '';
      removedInlineLink = true;
      if (match === url) return '';
      return match.match(/[.,!?;:)\]’]+$/u)?.[0] ?? '';
    });
    // Leave paragraph breaks and spacing alone when the only link was at the end.
    const cleaned = removedInlineLink
      ? copy.replace(/[ \t]+([.,!?;:])/g, '$1').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/gm, '')
      : copy;
    const body = cleaned.trimEnd();
    if (!includeLink) return body;
    const gap = /\r?\n\r?\n/.test(cleaned.slice(body.length)) ? '\n\n' : '\n';
    return (body ? body + gap : '') + articleFooter(url);
  }

  // Discord webhooks can notify everyone. Neutralize mentions before inserting the real link.
  const announcement = discord_announcement.replace(/@(?=everyone|here|[!&]?\d+>)/gi, '＠');
  const posts = x_thread.map((post, index) => correct(post, index === x_thread.length - 1));
  if (posts.some(blank)) throw new Error('The X thread contains a blank post after removing extra links.');
  return {
    ...drafts,
    x_thread: posts,
    discord_announcement: correct(announcement),
    linkedin_post: correct(linkedin_post),
  };
}

export function qualityCheck(drafts: Drafts, url: string, isRewrite = false) {
  const issues: string[] = [];
  const { x_thread: thread, discord_announcement: discord, linkedin_post: linkedin } = drafts;
  const banned = ['revolutionary', 'game-changer', 'game changer', 'to the moon'];
  const length = (s: string) => Array.from(s).length;
  const footer = articleFooter(url);
  const [label] = footer.split('\n');
  const hasLink = (s: string) => !!url && (s === footer || s.endsWith('\n' + footer)) &&
    s.indexOf(label) === s.length - footer.length;

  if (thread.length < 5 || thread.length > 7) issues.push('X needs 5 to 7 posts');
  thread.forEach((post, i) => {
    if (!post.trim()) issues.push('X ' + (i + 1) + ' is empty');
    if (length(post) > 280) issues.push('X ' + (i + 1) + ' exceeds 280 characters');
  });
  if (!hasLink(thread.at(-1) ?? '')) issues.push('End the last X post with the labelled article link');
  if (!hasLink(discord)) issues.push('End Discord with the labelled article link');
  if (length(discord) > 1500) issues.push('Discord exceeds 1,500 characters');
  const lines = discord.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines[0] || /^[-*•]\s/.test(lines[0]) || lines.length < 5 || lines.length > 6 ||
      !lines.slice(1, -2).every(line => /^[-*•]\s+\S/.test(line))) {
    issues.push('Discord needs a title, 2 or 3 bullet points, then the label and link');
  }
  if (!hasLink(linkedin)) issues.push('End the LinkedIn post with the labelled article link');
  const words = linkedin.match(/\S+/gu)?.length ?? 0;
  if (words < 120 || words > 180) {
    const problem = 'LinkedIn needs 120 to 180 words. This post has ' + words + '.';
    if (isRewrite) throw new Error(problem + ' The rewrite still needs work. No drafts were sent for review.');
    const change = words < 120
      ? 'Expand the post with facts or examples from the article.'
      : 'Shorten the post by cutting repetition and less important details.';
    issues.push(problem + ' ' + change + ' Aim for 150 words including the label and link.');
  }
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
