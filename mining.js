export const defaults = {
  deck: 'Default', model: 'Basic', apiKey: '', mode: 'audio', language: 'ja',
  fields: { sentence: 'Front', target: '', source: 'Back', media: 'Back' }
};

export const draftKey = id => `draft:${id}`;
export const normalizeWord = word => word.normalize('NFKC').trim().toLocaleLowerCase();

export function readKnownWords(json) {
  const rows = Array.isArray(json) ? json : json?.knownWords ?? json?.words;
  if (!Array.isArray(rows)) throw new Error('JSON cần là một mảng hoặc có mảng knownWords / words.');
  const words = new Set();
  for (const [index, row] of rows.entries()) {
    if (row && typeof row === 'object' && 'token' in row && 'status' in row) {
      // asbplayer exports 4 for Young and 5 for Mature, the two known-word stages.
      if (row.status !== 4 && row.status !== 5) continue;
      if (typeof row.token !== 'string' || !normalizeWord(row.token) ||
        (row.lemmas !== undefined && (!Array.isArray(row.lemmas) || row.lemmas.some(lemma => typeof lemma !== 'string')))) {
        throw new Error(`Mục từ asbplayer ${index + 1} không hợp lệ.`);
      }
      for (const form of [row.token, ...(row.lemmas || [])]) {
        const word = normalizeWord(form);
        if (word) words.add(word);
      }
      continue;
    }
    const value = typeof row === 'string' ? row : row?.word ?? row?.term ?? row?.expression;
    if (typeof value !== 'string' || !normalizeWord(value)) {
      throw new Error(`Không đọc được từ ở mục ${index + 1}.`);
    }
    words.add(normalizeWord(value));
  }
  return [...words];
}

export function unknownWords(sentence, knownWords, language) {
  const known = new Set(knownWords);
  const segments = new Intl.Segmenter(language, { granularity: 'word' }).segment(sentence);
  const unknown = new Map();
  for (const { segment, isWordLike } of segments) {
    const word = normalizeWord(segment);
    if (isWordLike && /\p{L}/u.test(word) && !known.has(word) && !unknown.has(word)) {
      unknown.set(word, segment);
    }
  }
  return [...unknown.values()];
}

const html = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char])).replace(/\r?\n/g, '<br>');

export function buildFields(names, mapping, draft, filename) {
  const fields = Object.fromEntries(names.map(name => [name, '']));
  const parts = {
    sentence: html(draft.sentence),
    target: html(draft.target || ''),
    media: filename ? `[sound:${filename}]` : '',
    source: `<a href="${html(draft.url)}">${html(draft.title)}</a> · ${html(draft.timestamp)}`
  };
  for (const [role, value] of Object.entries(parts)) {
    const field = mapping[role];
    if (field && value) fields[field] = fields[field] ? `${fields[field]}<br>${value}` : value;
  }
  return fields;
}

export function captureRange(time, cue, rate) {
  const playbackRate = Math.max(0.25, rate || 1);
  const end = Number.isFinite(cue?.end) ? cue.end + 0.25 : time + 2.5;
  const cueStart = Number.isFinite(cue?.start) ? cue.start - 0.25 : time - 1.5;
  const start = Math.max(0, cueStart, end - 12 * playbackRate);
  return { start, duration: Math.round(Math.min(12, Math.max(1, (end - start) / playbackRate)) * 1000) };
}
