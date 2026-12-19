import { normalizeWord } from './vocabulary.js';

export const defaults = {
  deck: 'Default', model: 'Basic', apiKey: '', mode: 'audio', language: 'ja',
  fields: { sentence: 'Front', target: '', source: 'Back', media: 'Back', image: '' }
};

export const draftKey = id => `draft:${id}`;
export const recordingMode = mode => mode === 'text' ? 'text' : 'audio';

export const html = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char])).replace(/\r?\n/g, '<br>');

const wordColors = new Map([
  ['new', '#ff646b'],
  ['learning', '#ffd75b'],
  ['remembered', '#247446']
]);

function sentenceHtml({ sentence, sentenceParts }) {
  if (!Array.isArray(sentenceParts) || sentenceParts.map(part => part.segment).join('') !== sentence) return html(sentence);
  return sentenceParts.map(({ segment, status }) => {
    const color = wordColors.get(status);
    if (!color) return html(segment);
    const style = `color:${color};text-decoration:underline;text-decoration-thickness:.1em;text-underline-offset:.15em`;
    return `<span data-status="${status}" style="${style}">${html(segment)}</span>`;
  }).join('');
}

export function unknownTerms(names, mapping, draft) {
  const partsFromSentence = draft.sentenceParts;
  if (names.includes('UnknownWords') && !Object.values(mapping).includes('UnknownWords') &&
      Array.isArray(partsFromSentence) && partsFromSentence.map(part => part.segment).join('') === draft.sentence) {
    const words = new Map();
    for (const { segment, status, forms } of partsFromSentence) {
      if (status !== 'new' || !Array.isArray(forms)) continue;
      const word = forms[0] || segment;
      const key = normalizeWord(word);
      if (key && !words.has(key)) words.set(key, word);
    }
    return [...words.values()];
  }
  return [];
}

export function buildFields(names, mapping, draft, { audio, image }, glossary) {
  const fields = Object.fromEntries(names.map(name => [name, '']));
  const terms = unknownTerms(names, mapping, draft);
  if (terms.length) fields.UnknownWords = glossary || html(terms.join('\n'));
  const parts = {
    sentence: sentenceHtml(draft),
    target: html(draft.target || ''),
    media: audio ? `[sound:${html(audio)}]<span hidden data-recording="${html(audio)}"></span>` : '',
    image: image ? `<img src="${html(image)}">` : '',
    source: `<a href="${html(draft.url)}">${html(draft.title)}</a> · ${html(draft.timestamp)}`
  };
  for (const [role, value] of Object.entries(parts)) {
    const field = role === 'image' ? mapping.image || mapping.media : mapping[role];
    if (field && value) fields[field] = fields[field] ? `${fields[field]}<br>${value}` : value;
  }
  return fields;
}

export function captureRange(time, cue, rate) {
  const playbackRate = Math.max(0.25, rate || 1);
  const cueStart = Number.isFinite(cue?.start) ? cue.start - 0.25 : time - 1.5;
  const desiredEnd = Number.isFinite(cue?.end) ? cue.end + 0.25 : time + 2.5;
  const end = Math.min(desiredEnd, Math.max(time + 2.5, Math.max(0, cueStart) + 12 * playbackRate));
  const start = Math.max(0, cueStart, end - 12 * playbackRate);
  return { start, duration: Math.round(Math.min(12, Math.max(1, (end - start) / playbackRate)) * 1000) };
}
