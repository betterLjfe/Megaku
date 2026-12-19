import { html } from '../shared/mining.js';
import { normalizeWord } from '../shared/vocabulary.js';

// Keep dictionary text and line breaks without importing arbitrary markup into Anki.
function plainText(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(plainText).join('');
  if (!node || typeof node !== 'object') return '';
  if (node.tag === 'br') return '\n';
  const text = plainText(node.content ?? node.text);
  if (['div', 'p', 'li', 'tr'].includes(node.tag)) return '\n' + text + '\n';
  return node.tag === 'td' ? text + ' ' : text;
}

function formatTerm(term, entries) {
  const readings = new Map();
  const key = normalizeWord(term);
  for (const entry of entries) {
    for (const [index, head] of (entry.headwords ?? []).entries()) {
      if (![head.term, head.reading].some(value => value && normalizeWord(value) === key)) continue;
      const label = head.reading && head.reading !== head.term
        ? head.term + '【' + head.reading + '】' : head.term;
      for (const definition of entry.definitions ?? []) {
        if (definition.headwordIndices?.length && !definition.headwordIndices.includes(index)) continue;
        for (const item of definition.entries ?? []) {
          const text = plainText(item).replace(/\n+/g, '\n').trim();
          if (!text) continue;
          if (!readings.has(label)) readings.set(label, new Map());
          const dictionaries = readings.get(label);
          const name = definition.dictionary || '';
          if (!dictionaries.has(name)) dictionaries.set(name, new Set());
          dictionaries.get(name).add(text);
        }
      }
    }
  }
  if (!readings.size) return html(term);
  return Array.from(readings, ([label, dictionaries]) =>
    '<div><strong>' + html(label) + '</strong>' +
    Array.from(dictionaries, ([name, senses]) =>
      '<div><small>' + html(name) + '</small></div>' +
      '<div>' + html([...senses].join('\n')) + '</div>'
    ).join('') + '</div>'
  ).join('<br>');
}

export async function lookupGlossary(terms) {
  if (!terms.length) return '';
  const blocks = terms.map(html);
  for (let start = 0; start < terms.length; start += 10) {
    const batch = terms.slice(start, start + 10);
    try {
      const response = await fetch('http://127.0.0.1:19633/termEntries', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term: batch }), signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error('Yomitan HTTP ' + response.status);
      for (const { index, dictionaryEntries } of await response.json()) {
        if (!Number.isInteger(index) || !batch[index] || !Array.isArray(dictionaryEntries)) continue;
        blocks[start + index] = formatTerm(batch[index], dictionaryEntries);
      }
    } catch (error) {
      console.warn('Không lấy được nghĩa từ Yomitan', error);
      break;
    }
  }
  return blocks.join('<hr>');
}
