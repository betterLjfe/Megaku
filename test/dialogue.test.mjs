import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { defaults } from '../src/shared/mining.js';

test('Ctrl+Shift+F gửi một ghi chú khi chốt ở câu 3 hoặc tự kết thúc ở câu 10', async t => {
  const tab = { id: 1, url: 'https://www.primevideo.com/detail/example' };
  const root = new URL('../', import.meta.url);
  const settings = { ...defaults, deck: 'Japanese', model: 'VideoBasic',
    fields: { sentence: 'Sentence', target: 'Word', media: 'Audio', image: 'Image', source: '' } };
  const stored = { vocabularyRows: [], vocabulary: { '猫': 'learning', '家': 'remembered' }, settings };
  const cues = Array.from({ length: 10 }, (_, i) => ({
    start: i, end: i + 1, text: '字幕' + i,
    parsed: ['猫', '家', '犬'].map(term => [{ text: term, headwords: [{ term, sources: [{ matchSource: 'term' }] }] }])
  }));
  const notes = [];
  const uploads = [];
  let command;
  let clocks;
  let stopEarly;
  const event = { addListener() {} };
  globalThis.chrome = {
    storage: { local: {
      async get(keys) { return Object.fromEntries(keys.map(key => [key, stored[key]])); },
      async set(values) { Object.assign(stored, values); },
      async remove(key) { delete stored[key]; }
    } },
    runtime: { id: 'test', getManifest: () => ({ options_ui: { page: 'options.html' } }),
      getURL: path => new URL(path, root), getContexts: async () => [], onStartup: event, onInstalled: event, onMessage: event,
      async sendMessage({ type }) {
        return { value: type === 'still' ? { data: 'Yg==', mimeType: 'image/jpeg' }
          : type === 'finish' ? { data: 'YQ==', mimeType: 'audio/webm' } : undefined };
      } },
    action: { onClicked: event, async setBadgeText() {}, async setTitle() {} },
    alarms: { onAlarm: event }, commands: { onCommand: { addListener(fn) { command = fn; } } },
    offscreen: { async createDocument() {}, async closeDocument() {} },
    tabCapture: { async getMediaStreamId() { return 'test'; } },
    tabs: { async sendMessage(id, { type }) {
      if (type === 'dialogue-snapshot') return { value: { cues, time: 0, language: 'ja', sentence: cues[0].text, url: tab.url } };
      if (type === 'dialogue-clock') {
        assert.ok(clocks.length, 'Đoạn ghi cần kết thúc tại mốc đã chọn');
        const time = clocks.shift();
        if (stopEarly && time === 2.5) await command('record-dialogue', tab);
        return { value: { time, seekRevision: 1 } };
      }
      return { value: true };
    } }
  };
  t.after(() => { delete globalThis.chrome; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url instanceof URL) return new Response(readFileSync(url));
    const { action, params } = JSON.parse(options.body);
    if (action === 'storeMediaFile') uploads.push(params.filename);
    if (action === 'addNote') notes.push(params.note);
    const result = { findNotes: [], modelFieldNames: ['Sentence', 'Word', 'Image', 'Audio'],
      storeMediaFile: params.filename, addNote: 42 }[action];
    return Response.json({ result, error: null });
  });
  await import('../src/background/worker.js');
  for (const count of [3, 10]) {
    stopEarly = count === 3;
    clocks = stopEarly ? [0, 2.5, 3.1] : [0, 10.1];
    await command('record-dialogue', tab);
    const note = notes.at(-1);
    assert.equal(note.deckName, settings.deck);
    assert.equal(note.modelName, settings.model);
    assert.equal(note.fields.Word, '猫<br>犬');
    assert.equal(note.fields.Sentence, cues.slice(0, count).map(c => c.text).join('<br>'));
    assert.match(note.fields.Audio, /\[sound:/);
    assert.match(note.fields.Image, /<img src=/);
  }
  assert.equal(notes.length, 2);
  assert.equal(uploads.length, 4);
});
