const asbplayerStatuses = ['new', 'new', 'learning', 'remembered', 'remembered', 'mature'];
const statuses = new Set([...asbplayerStatuses, 'ignored']);
const exportStatus = { new: 1, learning: 2, remembered: 4, mature: 5, ignored: 0 };
export const vocabularyLabels = {
  new: 'Mới trong kho', learning: 'Đang học', remembered: 'Đã học', mature: 'Nhớ vĩnh viễn', ignored: 'Địa danh, tên riêng'
};

export const normalizeWord = word => word.normalize('NFKC').trim().toLowerCase();

export function validateVocabularyRows(rows) {
  if (!Array.isArray(rows)) throw new Error('Tệp từ vựng cần là một mảng JSON kiểu asbplayer.');
  for (const [index, row] of rows.entries()) {
    if (typeof row?.profile !== 'string' || !row.profile.trim() ||
        typeof row.token !== 'string' || !normalizeWord(row.token) ||
        !Number.isInteger(row.status) || !asbplayerStatuses[row.status] ||
        !Array.isArray(row.lemmas) || row.lemmas.some(lemma => typeof lemma !== 'string') ||
        ('states' in row && (!Array.isArray(row.states) || row.states.some(state => !Number.isInteger(state))))) {
      throw new Error(`Mục ${index + 1} cần có profile, token, status và lemmas đúng mẫu asbplayer.`);
    }
  }
  return rows;
}

export const vocabularyRowKey = row => JSON.stringify([row.profile, row.token]);

export function mergeVocabularyRows(existing, incoming) {
  const rows = new Map(existing.map(row => [vocabularyRowKey(row), row]));
  for (const row of incoming) {
    const id = vocabularyRowKey(row);
    rows.delete(id);
    rows.set(id, row);
  }
  return [...rows.values()];
}

export function updateVocabularyStatus(rows, { surface, lemma, status }) {
  const allowed = ['learning', 'remembered', 'mature', 'ignored'];
  if (typeof surface !== 'string' || !surface.trim() || surface.length > 500 ||
      (lemma !== undefined && (typeof lemma !== 'string' || !lemma.trim() || lemma.length > 500)) ||
      !allowed.includes(status)) {
    throw new Error('Từ hoặc trạng thái từ vựng không hợp lệ.');
  }
  const spelling = surface.trim();
  const headword = lemma?.trim() ?? spelling;
  const spellingKey = normalizeWord(spelling);
  const headwordKey = normalizeWord(headword);
  const row = rows.findLast(entry => normalizeWord(entry.token) === spellingKey) ??
    rows.find(entry => entry.lemmas.some(form => normalizeWord(form) === spellingKey)) ??
    rows.findLast(entry => normalizeWord(entry.token) === headwordKey);
  const { states = [], ...entry } = row ?? { profile: 'Default', token: headword, lemmas: [headword] };
  const ignored = status === 'ignored';
  const lemmas = [...new Set([...entry.lemmas, spelling])];
  if (row && row.status === exportStatus[status] && lemmas.length === row.lemmas.length &&
      lemmas.every((lemma, index) => lemma === row.lemmas[index]) &&
      states.includes(0) === ignored) return rows;
  const nextStates = states.filter(state => state !== 0);
  if (ignored) nextStates.push(0);
  const updated = {
    ...entry,
    status: exportStatus[status],
    lemmas,
    ...(nextStates.length > 0 && { states: nextStates })
  };
  return row ? rows.map(entry => entry === row ? updated : entry) : [...rows, updated];
}

export function yomitanWords(content, index) {
  return content.map(parts => {
    const segment = parts.map(part => part.text).join('');
    const entries = (parts[0]?.headwords || []).flat(Infinity);
    const forms = entries.flatMap(entry => {
      if (!entry || typeof entry.term !== 'string') return [];
      const sources = entry.sources || [];
      return sources.some(source => source.matchSource === 'term') ? [entry.term] : [];
    });
    if (!entries.length) return { segment, status: null };
    const status = index.words.get(normalizeWord(segment)) ??
      forms.map(form => index.words.get(normalizeWord(form))).find(Boolean) ?? 'new';
    return { segment, status, forms };
  });
}

export function yomitanEpisode(parsed, index) {
  const words = new Map();
  for (const content of parsed.values()) {
    for (const part of yomitanWords(content, index)) {
      if (part.status) words.set(normalizeWord(part.segment), part.status);
    }
  }
  const newWords = [...words].filter(([, status]) => status === 'new').map(([word]) => word);
  return { total: words.size, newCount: newWords.length, newWords };
}

export function parseVocabulary(json) {
  const rows = Array.isArray(json) ? json : json?.knownWords ?? json?.words;
  if (!Array.isArray(rows)) throw new Error('JSON cần là một mảng hoặc có mảng knownWords / words.');
  const tokens = new Map();
  const lemmas = new Map();
  for (const [index, row] of rows.entries()) {
    const token = typeof row === 'string' ? row : row?.token ?? row?.word ?? row?.term ?? row?.expression;
    const asbplayer = row && typeof row === 'object' && 'token' in row && (typeof row.status === 'number' || row.status === null);
    const status = row?.ignored === true || (asbplayer && Array.isArray(row.states) && row.states.includes(0))
      ? 'ignored'
      : asbplayer ? asbplayerStatuses[row.status ?? 0] : row?.status ?? 'remembered';
    const forms = row?.lemmas ?? [];
    if (typeof token !== 'string' || !normalizeWord(token) || !statuses.has(status) ||
        !Array.isArray(forms) || forms.some(form => typeof form !== 'string')) {
      throw new Error(`Không đọc được từ hoặc trạng thái ở mục ${index + 1}.`);
    }
    tokens.set(normalizeWord(token), status);
    for (const form of forms) {
      const key = normalizeWord(form);
      if (key && !lemmas.has(key)) lemmas.set(key, status);
    }
  }
  // An explicit entry wins when an inflected form also lists that word as a lemma.
  for (const [token, status] of tokens) lemmas.set(token, status);
  return Object.fromEntries(lemmas);
}

export function vocabularyIndex(knownWords = [], vocabulary = {}) {
  const words = new Map(knownWords.map(word => [normalizeWord(word), 'remembered']));
  for (const [word, status] of Object.entries(vocabulary)) words.set(word, status);
  let maxLength = 0;
  for (const word of words.keys()) maxLength = Math.max(maxLength, word.length);
  return { words, maxLength };
}

export function exportVocabulary(words) {
  return Array.from(words, ([token, status]) => ({
    profile: 'Default', token, status: exportStatus[status], lemmas: [token],
    ...(status === 'ignored' && { states: [0] })
  }));
}

export function* subtitleWords(text, index, segmenter) {
  const segments = Array.from(segmenter.segment(text));
  const isWord = part => part.isWordLike && /\p{L}/u.test(part.segment);
  for (let position = 0; position < segments.length; position++) {
    const part = segments[position];
    if (!isWord(part)) {
      yield { segment: part.segment, status: null };
      continue;
    }
    let match = { segment: part.segment, status: index.words.get(normalizeWord(part.segment)) ?? 'new' };
    let end = position;
    let phrase = part.segment;
    // Imported expressions can span several words according to the browser's segmenter.
    for (let next = position + 1; next < segments.length; next++) {
      if (/[\r\n]/.test(segments[next].segment)) break;
      phrase += segments[next].segment;
      const normalized = normalizeWord(phrase);
      if (normalized.length > index.maxLength) break;
      const status = isWord(segments[next]) && index.words.get(normalized);
      if (status) {
        match = { segment: phrase, status };
        end = next;
      }
    }
    yield match;
    position = end;
  }
}

export function miningTarget(sentence, index, language) {
  const words = subtitleWords(sentence, index, new Intl.Segmenter(language, { granularity: 'word' }));
  for (const { segment, status } of words) {
    if (status === 'new' || status === 'learning') return segment;
  }
  return '';
}

export function episodeVocabulary(cues, index, language) {
  const segmenter = new Intl.Segmenter(language, { granularity: 'word' });
  const words = new Map();
  for (const { text } of cues) {
    for (const { segment, status } of subtitleWords(text, index, segmenter)) {
      if (status) words.set(normalizeWord(segment), status);
    }
  }
  const newWords = [];
  for (const [word, status] of words) {
    if (status === 'new') newWords.push(word);
  }
  return { total: words.size, newCount: newWords.length, newWords };
}
