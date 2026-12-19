import { buildFields, unknownTerms } from '../shared/mining.js';
import { lookupGlossary } from './glossary.js';

export async function anki(action, params = {}, settings = {}) {
  let response;
  try {
    response = await fetch('http://127.0.0.1:8765', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, params, version: 6, ...(settings.apiKey && { key: settings.apiKey }) }),
      signal: AbortSignal.timeout(action === 'requestPermission' ? 25_000 : 8_000)
    });
  } catch {
    throw new Error('Không kết nối được AnkiConnect. Kiểm tra Anki Desktop đang mở và addon đã chạy.');
  }
  if (response.status === 403) throw new Error('AnkiConnect chưa cấp quyền. Mở cài đặt Megaku và bấm Kết nối Anki.');
  if (!response.ok) throw new Error(`AnkiConnect trả mã HTTP ${response.status}.`);
  const payload = await response.json();
  if (payload?.error) throw new Error(`Anki · ${payload.error}`);
  if (!payload || !Object.hasOwn(payload, 'result')) throw new Error('Phản hồi AnkiConnect không hợp lệ.');
  return payload.result;
}

export async function ankiConfiguration(settings) {
  const permission = await anki('requestPermission', {}, settings);
  if (permission?.permission !== 'granted') throw new Error('AnkiConnect chưa cấp quyền cho Megaku.');
  if (permission.requireApikey && !settings.apiKey) throw new Error('Nhập API key đã cấu hình trong AnkiConnect.');
  const [decks, models] = await Promise.all([anki('deckNames', {}, settings), anki('modelNames', {}, settings)]);
  return { decks, models, version: permission.version };
}

export async function sendNote(draft, settings) {
  if (!draft.sentence.trim()) throw new Error('Nhập câu phụ đề trước khi gửi.');
  const tag = `megaku_${draft.id.replaceAll('-', '')}`;
  const existing = await anki('findNotes', { query: `tag:${tag}` }, settings);
  if (existing.length) return existing[0];

  const names = await anki('modelFieldNames', { modelName: settings.model }, settings);
  const mapping = settings.fields;
  if (!mapping.sentence || Object.values(mapping).some(name => name && !names.includes(name))) {
    throw new Error('Chọn lại các trường của note type trong cài đặt Megaku.');
  }
  const audio = draft.media?.data && !draft.media.mimeType?.startsWith('video/') ? draft.media : null;
  if (audio && !mapping.media) throw new Error('Chọn trường Âm thanh trong cài đặt Megaku.');
  if (draft.image && !mapping.image && !mapping.media) throw new Error('Chọn trường Ảnh trong cài đặt Megaku.');
  if (mapping.target === names[0] && mapping.sentence !== names[0] && !draft.target?.trim()) {
    throw new Error('Nhập từ cần học để điền trường đầu tiên của note type.');
  }
  const filenames = {
    audio: audio ? `megaku-${draft.id}.webm` : null,
    image: draft.image ? `megaku-${draft.id}.jpg` : null
  };
  const glossary = await lookupGlossary(unknownTerms(names, mapping, draft));
  const note = {
    deckName: settings.deck, modelName: settings.model,
    fields: buildFields(names, mapping, draft, filenames, glossary),
    tags: ['megaku', tag], options: { allowDuplicate: true }
  };
  if (!note.fields[names[0]]) throw new Error(`Trường đầu tiên (${names[0]}) cần có nội dung.`);
  for (const [type, attachment] of [['audio', audio], ['image', draft.image]]) {
    if (attachment) filenames[type] = await anki('storeMediaFile', {
      filename: filenames[type], data: attachment.data
    }, settings) || filenames[type];
  }
  note.fields = buildFields(names, mapping, draft, filenames, glossary);
  const id = await anki('addNote', { note }, settings);
  if (!id) throw new Error('Anki chưa trả mã thẻ. Thử gửi lại từ bản nháp.');
  return id;
}
