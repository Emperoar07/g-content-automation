import { readFileSync } from 'node:fs';

// Each snippet runs inside an n8n Code node. Only saved copy can reach a publisher.
const common = String.raw`
const config = $('Config').first().json;
const labels = { discord: 'Discord', linkedin: 'LinkedIn', telegram: 'Telegram', x: 'X' };
const channels = Object.keys(labels);
const available = row => row.rejected_at ? [] : channels.filter(key =>
  ['not_posted', 'failed'].includes(row[key + '_status']));
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const reviewURL = () => config.WEBHOOK_BASE_URL.replace(/\/$/, '') + '/sprout/review';
const privateLink = row => reviewURL() + '?draft=' + encodeURIComponent(row.draft_id) +
  '&token=' + encodeURIComponent(row.review_token);
`;

export const saveDraft = String.raw`
const { article, started_at, image_url = '' } = $('Clean article').last(0, -1).json;
const { drafts, issues, llm_retries, llm_provider, quality_passed_first_try } = $('Quality check').last(0, -1).json;
const { review_token } = $input.first().json;
if (!/^[a-f0-9]{64}$/.test(review_token)) throw new Error('Could not make a private review link');
// Shorten the announcement only. Never cut the label or the article URL.
const announcement = drafts.discord_announcement;
const footer = articleFooter(article.url);
let telegram_post = announcement;
if (Array.from(announcement).length >= 1000 || !announcement.endsWith('\n' + footer)) {
  const space = 999 - Array.from(footer).length - 2;
  if (space < 1) throw new Error('The article link is too long for a Telegram post');
  const copy = Array.from(announcement.replaceAll(footer, '').replaceAll(article.url, '').trim());
  const short = copy.length > space ? copy.slice(0, space - 1).join('').trimEnd() + '…' : copy.join('');
  telegram_post = short + '\n\n' + footer;
}
const row = {
  draft_id: 'd' + $execution.id + '_' + ($runIndex + 1), review_token, article_title: article.title,
  article_url: article.url, image_url, started_at, created_at: new Date().toISOString(),
  ...drafts, x_thread: JSON.stringify(drafts.x_thread), telegram_post,
  issues: issues.join('\n'), llm_retries, llm_provider, quality_passed_first_try, rejected_at: '', x_ids: '[]'
};
for (const key of ['discord', 'linkedin', 'telegram', 'x']) {
  row[key + '_status'] = 'not_posted';
  row[key + '_link'] = '';
}
return [{ json: row }];`;

export const packet = common + String.raw`
const row = $('Draft row').last(0, -1).json;
const text = [
  'Sprout: drafts ready for review', escape(row.article_title),
  escape(Array.from(row.summary_for_reviewer).slice(0, 500).join('')),
  row.issues ? 'Please check the notes before you approve.' : 'Checks passed',
  '<a href="' + escape(privateLink(row)) + '">Review drafts</a>'
].join('\n\n');
return [{ json: { text } }];`;

// Route by the trigger that actually ran. The request cannot choose its own method.
export const request = String.raw`
const config = $('Config').first().json;
const denied = [{ json: { view: 'denied', status: 403 } }];
if ($('Open drafts').isExecuted) {
  const supplied = $('Open drafts').first().json.query?.token;
  const expected = config.DASHBOARD_TOKEN;
  if (typeof expected !== 'string' || expected.trim().length < 32 || supplied !== expected) return denied;
  return [{ json: { lookup: 'dashboard' } }];
}
const submit = $('Submit review').isExecuted;
const form = submit ? $('Submit review').first().json.body : $('Open review').first().json.query;
if (typeof form?.draft !== 'string' || !/^d[\w]+$/.test(form.draft) ||
    typeof form.token !== 'string' || !/^[a-f0-9]{64}$/.test(form.token)) return denied;
return [{ json: { lookup: 'draft', draft_id: form.draft, form, submit } }];`;

export const authorize = common + String.raw`
const { submit, form, draft_id } = $('Read request').first().json;
const rows = $input.all().map(item => item.json).filter(r => r.draft_id === draft_id);
const row = rows[0];
if (rows.length !== 1 || !row.review_token || row.review_token !== form.token) {
  return [{ json: { view: 'denied', status: 403 } }];
}
const remaining = available(row);
if (!submit || !remaining.length) return [{ json: { view: 'review', row } }];
const decided_at = new Date().toISOString();
if (form.decision === 'reject') {
  const reason = typeof form.reason === 'string' ? form.reason.trim().slice(0, 500) : '';
  return [{ json: { row, decision: 'rejected', decided_at, reason } }];
}
const selected = channels.filter(key => form[key] === 'yes');
if (form.decision !== 'approve' || !selected.length || selected.some(key => !remaining.includes(key))) {
  return [{ json: { view: 'review', row, status: 409 } }];
}
// A missing preview must never result in an unseen attachment.
const withImage = selected.filter(key => row.image_file_id && form.preview === row.image_file_id &&
  form.remove_image !== 'yes' && form['remove_' + key] !== 'yes');
const previewMissing = !!row.image_file_id && form.preview !== row.image_file_id;
return [{ json: { row, decision: 'approved', decided_at, selected, withImage, previewMissing } }];`;

export const jobs = common + String.raw`
const { row, selected, withImage = [], image_error, previewMissing } = $input.first().json;
return selected.map(channel => {
  const use = withImage.includes(channel) && !!$input.first().binary?.cover;
  const image_note = !row.image_file_id ? 'Text only' : use ? 'With cover' :
    previewMissing || (image_error && withImage.includes(channel)) ? 'Cover unavailable. Text only.' : 'Text only by request';
  const text = channel === 'telegram' ? escape(row.telegram_post) :
    channel === 'discord' ? row.discord_announcement : channel === 'linkedin' ? row.linkedin_post : row.x_thread;
  return { json: { channel, draft_id: row.draft_id, text, image_note, use_image: use,
    long_caption: channel === 'telegram' && row.telegram_post.length > 1024 },
    ...(use ? {binary: $input.first().binary} : {}) };
});`;

export const queue = String.raw`
const { row } = $('Check review').first().json;
return [{ json: { draft_id: row.draft_id, date: new Date().toISOString(),
  article_url: row.article_url, image_url: $input.first().json.use_image ? row.image_url : '',
  image_file_id: $input.first().json.use_image ? row.image_file_id : '', channel: 'X', content: row.x_thread, status: 'ready' } }];`;

// On a retry, start with the first tweet that has no saved receipt.
export const nextTweet = String.raw`
const { row } = $('Check review').first().json;
const ids = JSON.parse($input.first().json.x_ids || row.x_ids || '[]');
const thread = JSON.parse(row.x_thread);
const job = $input.first();
const use_image = !ids.length && !!job.binary?.cover;
const text = String(thread[ids.length] ?? '');
const valid = !!text.trim() && Array.from(text).length <= 280;
return [{ json: { text, ids, parent: ids.at(-1) || '', total: thread.length, use_image, valid,
  image_note: job.json.image_note || row.x_image_note }, ...(use_image ? {binary:job.binary} : {}) }];`;

export const receipt = String.raw`
const { ids, total, valid, use_image, image_note } = $('Next X post').last(0, -1).json;
const response = $input.first().json;
const id = response.data?.id ?? response.id;
const ok = !response.error && /^\d+$/.test(id);
const saved = ok ? [...ids, String(id)] : ids;
const missed = valid && use_image && !$('Attach X cover').last(0, -1).json.media_id;
return [{ json: { image_note: missed ? 'Upload failed. Text only.' : image_note, x_ids: JSON.stringify(saved), more: ok && saved.length < total,
  complete: ok && saved.length === total, first: saved[0] || '' } }];`;

export const outcome = common + String.raw`
const { channel, draft_id, image_note } = $('One channel').last(1, -1).json;
const result = $input.first().json;
let link = '';
let queued = false;
const patch = { draft_id };
if (!result.error) {
  if (channel === 'discord') {
    const server = result.guild_id || config.DISCORD_SERVER_ID;
    if ([server, result.channel_id, result.id].every(n => /^\d+$/.test(n))) {
      link = 'https://discord.com/channels/' + [server, result.channel_id, result.id].join('/');
    }
  }
  if (channel === 'linkedin' && /^urn:li:(?:share|ugcPost|activity):\d+$/.test(result.urn)) {
    link = 'https://www.linkedin.com/feed/update/' + result.urn;
  }
  if (channel === 'telegram') {
    const msg = result.result ?? result;
    const chat = msg.chat?.id ?? config.TELEGRAM_CHANNEL_ID;
    const username = msg.chat?.username;
    const path = /^[a-z0-9_]+$/i.test(username || '') ? username :
      /^-100\d+$/.test(chat) ? 'c/' + String(chat).slice(4) : '';
    if (path && /^\d+$/.test(msg.message_id)) link = 'https://t.me/' + path + '/' + msg.message_id;
  }
  if (channel === 'x') {
    queued = result.status === 'ready' && result.draft_id === draft_id;
    if (result.x_ids) patch.x_ids = result.x_ids;
    if (result.complete && /^\d+$/.test(result.first)) link = 'https://x.com/i/status/' + result.first;
  }
}
patch[channel + '_status'] = queued ? 'queued' : link ? 'posted' : 'failed';
patch[channel + '_link'] = link;
if (image_note) patch[channel + '_image_note'] = channel === 'x' && result.image_note ? result.image_note : image_note;
return [{ json: patch }];`;

export const log = common + String.raw`
const { row, decision, decided_at, reason = '' } = $('Check review').first().json;
const results = decision === 'approved' ? $input.all().map(i => i.json) : [];
const summary = status => channels.filter(key => results.some(r => r[key + '_status'] === status))
  .map(key => labels[key]).join(', ');
const finished_at = new Date().toISOString();
const { article_url, draft_id, llm_provider, started_at, llm_retries, quality_passed_first_try } = row;
return [{ json: { article_url, draft_id, started_at, finished_at, llm_provider, llm_retries,
  duration_seconds: (Date.parse(finished_at) - Date.parse(started_at)) / 1000,
  quality_passed_first_try, decision, decided_at, reason, channels_posted: summary('posted'),
  channels_failed: summary('failed'), channels_queued: summary('queued'),
  save_warning: results.some(r => r.unsaved) ? 'Check Drafts before trying again' : '' } }];`;

export const page = common + String.raw`
const data = $input.first().json;
const { view, row } = data;
const status = view === 'dashboard' ? 200 : data.status ?? 200;
const reopen = r => '<a class="open" href="' + escape(privateLink(r)) + '">Review drafts</a>';
const hint = text => '<p class="hint">' + escape(text) + '</p>';
let title = 'This link is private';
let body = hint('Open the full link from Sprout or ask the reviewer for access.');
if (view === 'dashboard') {
  title = 'Recent drafts';
  const rows = $input.all().map(i => i.json).filter(r => r.draft_id && r.review_token)
    .sort((a,b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 50);
  body = rows.length ? rows.map(r => {
    const names = available(r).map(key => labels[key]);
    const info = r.rejected_at ? 'Rejected' : names.length ? 'Available for ' + names.join(', ') :
      r.x_status === 'queued' ? 'X is in Publish Queue' : 'Posted everywhere';
    return '<article><small>' + escape(String(r.created_at).slice(0,10).replaceAll('-', '/')) +
      '</small><h2>' + escape(r.article_title) + '</h2>' + hint(info) + reopen(r) + '</article>';
  }).join('') : hint('Your first draft will appear here.');
}
if (view === 'review') {
  title = row.article_title;
  const keys = available(row);
  if (row.rejected_at) body = hint('This draft was rejected. Nothing else will be posted.');
  else if (channels.every(key => row[key + '_status'] === 'posted')) {
    body = hint('This draft has been posted everywhere');
  } else if (!keys.length) {
    body = hint(row.x_status === 'queued' ? 'X is in Publish Queue. All other posts are out.' : 'Check the status in Drafts.');
  } else {
    const copies = { discord: row.discord_announcement, linkedin: row.linkedin_post, telegram: row.telegram_post };
    const hidden = (name, value) => '<input type="hidden" name="' + name + '" value="' + escape(value) + '">';
    body = (status === 409 ? hint('Check the latest drafts and choose at least one available channel.') : '') +
      '<p class="intro">' + escape(row.summary_for_reviewer) + '</p>' +
      (/^https?:\/\//i.test(row.article_url) ? '<a target="_blank" rel="noreferrer" href="' +
        escape(row.article_url) + '">Read the article</a>' : '') +
      (row.issues ? '<aside><strong>Check before you approve</strong><div class="copy">' + escape(row.issues) + '</div></aside>' : '') +
      '<form method="post" action="' + escape(reviewURL()) + '">' +
      hidden('draft', row.draft_id) + hidden('token', row.review_token) +
      (data.preview ? hidden('preview', row.image_file_id) +
        '<figure><img alt="Cover from the article" src="' + escape(data.preview) + '">' +
        '<label><input type="checkbox" name="remove_image" value="yes">Remove image from all selected posts</label></figure>' :
        hint(data.image_error ? 'The cover could not be opened. These posts will use text only.' : row.image_note || 'Text only')) +
      '<h2>Where would you like to share this?</h2>' + hint('Choose what to send now. You can come back for the rest.') +
      keys.map(key => {
        const retry = row[key + '_status'] === 'failed' ? hint('The last attempt failed. Check the channel before trying again.') : '';
        const queue = key === 'x' && !config.X_ACCOUNT?.trim() ? hint('Save this thread in Publish Queue for you to post later.') : '';
        const copy = key === 'x' ? '<ol>' + JSON.parse(row.x_thread).map(post => '<li>' + escape(post) + '</li>').join('') + '</ol>' :
          '<div class="copy">' + escape(copies[key]) + '</div>';
        return '<article><label><input type="checkbox" class="channel" name="' + key + '" value="yes">' + labels[key] +
          '</label>' + retry + queue + copy +
          (data.preview ? '<label class="remove"><input type="checkbox" name="remove_' + key +
            '" value="yes">Remove image for ' + labels[key] + '</label>' : '') + '</article>';
      }).join('') +
      '<div class="actions"><span aria-live="polite" id="count">None selected</span>' +
      '<button id="approve" name="decision" value="approve" disabled>Approve</button></div>' +
      '<section><h2>Reject the remaining drafts</h2>' + hint('This closes the review. Posts already sent will stay up.') +
      '<label for="reason">Reason (optional)</label><textarea name="reason" id="reason" rows="2" maxlength="500"></textarea>' +
      '<button class="reject" name="decision" value="reject">Reject</button></section></form>' +
      '<script>const form=document.querySelector("form"), approve=document.getElementById("approve");' +
      'function update(){const n=form.querySelectorAll(".channel:checked").length;approve.disabled=n===0;' +
      'document.getElementById("count").textContent=n?n+" selected":"None selected"}' +
      'form.addEventListener("change",update);window.addEventListener("pageshow",()=>{busy=false;form.reset();update()});update();' +
      'let busy=false;form.addEventListener("submit",event=>{if(busy)event.preventDefault();busy=true})</script>';
  }
}
if (view === 'result') {
  const log = $('Decision row').first().json;
  title = log.decision === 'rejected' ? 'Review closed' : 'Your results';
  body = log.decision === 'rejected' ? hint('Sprout saved your decision. No new posts went out.') :
    [['Posted', log.channels_posted], ['Saved in Publish Queue', log.channels_queued], ['Failed', log.channels_failed]]
      .filter(([,names]) => names).map(([heading,names]) => '<article><small>' + heading +
        '</small><h2>' + escape(names) + '</h2></article>').join('') +
    (log.save_warning ? hint(log.save_warning) : reopen($('Check review').first().json.row));
}
const css = ${JSON.stringify(readFileSync('scripts/review.css', 'utf8').replaceAll('\r\n', '\n'))};
const logo = '<img src="https://raw.githubusercontent.com/Emperoar07/sprout/main/assets/SproutStem.svg" alt="" width="92" height="28">';
const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="referrer" content="no-referrer"><title>Sprout</title><style>' + css + '</style></head>' +
  '<body><main><header>' + logo + '<span>Sprout</span></header><h1>' + escape(title) + '</h1>' +
  body + '</main></body></html>';
return [{ json: { html, status } }];`;
