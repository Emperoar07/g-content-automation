// The trigger reads enclosures but omits media:content. The RSS reader keeps that field.
export const feed = String.raw`
const item = $('One article').last(1, -1).json;
const match = $input.all().find(i => i.json.link === item.link)?.json;
return [{ json: { ...item, 'media:content': match?.['media:content'] ?? item['media:content'] } }];`;

export const find = String.raw`
const item = $input.first().json;
const media = [item.enclosure, item['media:content'], item.media?.content, item.mediaContent].flat();
const feedImages = media.map(value => {
  const meta = value?.$ ?? value;
  if (!meta || (meta.type && !/^image\//i.test(meta.type)) || (meta.medium && meta.medium !== 'image')) return '';
  return typeof meta === 'string' ? meta : meta.url;
}).filter(Boolean);
`;

export const resolve = String.raw`
// The n8n sandbox may omit URL. Resolve relative image paths against the fetched page.
function source(value) {
  if (typeof value !== 'string') return '';
  let path = value.trim().replaceAll('&amp;', '&');
  if (!path || /[\s\\<>"\x00-\x1f]/.test(path) || /^[?#]/.test(path)) return '';
  if (path.startsWith('//')) path = 'https:' + path;
  if (!/^[a-z][\w+.-]*:/i.test(path)) {
    const base = input.url.split('?')[0];
    path = path.startsWith('/') ? origin + path : (base === origin ? origin + '/' : base.slice(0, base.lastIndexOf('/') + 1)) + path;
  }
  const match = path.match(/^https:\/\/([a-z0-9.-]+\.[a-z]{2,})(\/[^#]*)?/i);
  if (!match || match[0] !== path.split('#')[0] || /\.(?:local|internal|localhost)$/i.test(match[1])) return '';
  const [file, ...query] = (match[2] || '/').split('?');
  const parts = [];
  for (const part of file.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return 'https://' + match[1] + '/' + parts.join('/') + (query.length ? '?' + query.join('?') : '');
}
const image_url = [...(input.feedImages ?? []), page.ogImage, page.bodyImage, page.articleImage, page.mainImage]
  .flat().map(source).find(Boolean) ?? '';
`;

// Read file bytes through n8n so this also works when binary files live outside the execution.
const image = String.raw`
async function readImage() {
  try {
    if (!$input.first().binary?.cover) return null;
    const bytes = await this.helpers.getBinaryDataBuffer(0, 'cover');
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) return null;
    const magic = bytes.subarray(0, 12).toString('hex');
    const ext = magic.startsWith('ffd8ff') ? 'jpg' : magic.startsWith('89504e470d0a1a0a') ? 'png' :
      /^52494646.{8}57454250/.test(magic) ? 'webp' : /^47494638(37|39)61/.test(magic) ? 'gif' : '';
    if (!ext) return null;
    const mimeType = 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
    return { bytes, binary: { cover: { ...$input.first().binary.cover, mimeType, fileName: 'cover.' + ext } } };
  } catch { return null; }
}
`;

export const inspect = image + String.raw`
return readImage.call(this).then(file => file ?
  [{ json: { valid: true }, binary: file.binary }] : [{ json: { valid: false } }]);`;

export const saved = String.raw`
const draft = $('Draft row').last(0, -1).json;
const result = $input.first().json;
const image_file_id = !result.error && result.id && /^[\w-]+$/.test(result.id) ? result.id : '';
const image_note = image_file_id ? 'Cover saved' : !draft.image_url ? 'No image found. Text only.' :
  'Could not save the cover. Text only.';
return [{ json: { ...draft, image_file_id, image_note } }];`;

export const restore = image + String.raw`
const checked = $('Check review').first().json;
return readImage.call(this).then(file => {
  if (!file) return [{ json: { ...checked, image_error: true } }];
  if (checked.view === 'review') {
    const preview = 'data:' + file.binary.cover.mimeType + ';base64,' + file.bytes.toString('base64');
    return [{ json: { ...checked, preview } }];
  }
  return [{ json: checked, binary: file.binary }];
});`;

export const xUpload = image + String.raw`
return readImage.call(this).then(file => [{json: { media: file?.bytes.toString('base64') || '' }}]);`;

export const attach = String.raw`
const item = $('Next X post').last(0, -1).json;
const answer = $input.first().json;
const id = answer.data?.id;
return [{ json: { ...item, media_id: !answer.error && /^\d+$/.test(id) ? String(id) : '' } }];`;
