import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { ankiConfiguration, sendNote } from '../src/background/anki-client.js';
import { importVocabulary, initializeLocalData, registerVocabularySync, setVocabularyStatus, syncVocabularyFile } from '../src/background/local-data.js';
import { captureRange, defaults, recordingMode } from '../src/shared/mining.js';
import { episodeVocabulary, exportVocabulary, parseVocabulary, subtitleWords, vocabularyIndex } from '../src/shared/vocabulary.js';
import '../src/prime-video/subtitles.js';

test('Các điểm nạp của extension tồn tại', () => {
  const root = new URL('../', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
  const scripts = manifest.content_scripts.flatMap(entry => [...entry.js, ...(entry.css || [])]);
  for (const path of [manifest.background.service_worker, manifest.options_ui.page, ...scripts]) {
    assert.ok(existsSync(new URL(path, root)), path);
  }
});

test('Nhập, xuất và phân loại từ vựng', () => {
  const words = parseVocabulary([
    { token: 'study', status: 2 }, 'remember', { token: 'forever', status: 5 },
    { token: 'ignored', status: 0, states: [0] }
  ]);
  const index = vocabularyIndex([], words);
  assert.deepEqual(parseVocabulary(exportVocabulary(index.words)), words);
  const segmenter = new Intl.Segmenter('en', { granularity: 'word' });
  const parts = [...subtitleWords('new study remember forever ignored', index, segmenter)];
  assert.deepEqual(parts.flatMap(part => part.status ? [part.status] : []), ['new', 'learning', 'remembered', 'mature', 'ignored']);
});

test('Đọc JSON định kỳ và chỉ tạo file theo ngày khi từ vựng thực sự thay đổi', async t => {
  const root = new URL('../', import.meta.url);
  const seed = JSON.parse(readFileSync(new URL('localstorage/megaku-20261209.json', root), 'utf8'));
  const stored = { vocabulary: { legacy: 'remembered' }, captionStyle: { size: 32, color: '#abcdef' } };
  const wake = {};
  const folderFiles = new Map();
  let offscreenOpen = false;
  let offscreenMessage;
  let folder;
  let failWrite = false;
  let failLogWrite = false;
  let editDuringWrite;
  let abortedWrites = 0;
  let alarmReady;
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 9, 12) });
  globalThis.chrome = {
    storage: { local: {
      async get(keys) { return structuredClone(Object.fromEntries([keys].flat().map(key => [key, stored[key]]))); },
      async set(updates) { Object.assign(stored, structuredClone(updates)); }
    } },
    runtime: {
      id: 'megaku-test',
      getURL: path => new URL(path, root),
      async getContexts() { return offscreenOpen ? [{}] : []; },
      sendMessage(message) {
        assert.equal(offscreenOpen, true);
        return new Promise(resolve => offscreenMessage(message, { id: 'megaku-test' }, resolve));
      },
      onMessage: { addListener: listener => { offscreenMessage = listener; } },
      onStartup: { addListener: listener => { wake.startup = listener; } },
      onInstalled: { addListener: listener => { wake.install = listener; } }
    },
    offscreen: {
      async createDocument({ reasons }) {
        assert.deepEqual(reasons, ['BLOBS']);
        offscreenOpen = true;
      },
      async closeDocument() { offscreenOpen = false; }
    },
    alarms: {
      onAlarm: { addListener: listener => { wake.alarm = listener; } },
      async create(name, options) { alarmReady({ name, ...options }); }
    }
  };
  t.mock.method(globalThis, 'fetch', async url => new Response(readFileSync(url)));
  t.mock.method(console, 'warn', () => {});
  const originalIndexedDb = globalThis.indexedDB;
  globalThis.indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {
          close() {},
          transaction() {
            const transaction = { objectStore: () => ({ get: () => ({ result: folder }) }) };
            queueMicrotask(() => transaction.oncomplete());
            return transaction;
          }
        };
        request.onsuccess();
      });
      return request;
    }
  };
  t.after(() => { globalThis.indexedDB = originalIndexedDb; });

  try {
    await import('../src/recorder/offscreen.js');
    await initializeLocalData();
    assert.deepEqual(stored.vocabularyRows.slice(0, seed.length), seed);
    assert.equal(stored.vocabulary.legacy, 'remembered');
    assert.deepEqual(stored.captionStyle, {
      size: 32, color: '#abcdef', font: 'system-ui', backgroundColor: '#111111', background: 85
    });
    await assert.rejects(importVocabulary([{ token: '猫', status: 2 }]), /đúng mẫu asbplayer/);
    const updated = { ...seed[0], status: 3 };
    const incoming = { profile: 'Default', token: '明日', status: 3, lemmas: ['明日', 'あした'] };
    const selection = { surface: '試験語った', lemma: '試験語る' };
    await Promise.all([importVocabulary([updated]), importVocabulary([incoming]), setVocabularyStatus({ ...selection, status: 'learning' })]);
    assert.deepEqual(stored.vocabularyRows.slice(-3), [
      updated, incoming, { profile: 'Default', token: '試験語る', status: 2, lemmas: ['試験語る', '試験語った'] }
    ]);
    for (const [status, code] of [['remembered', 4], ['ignored', 0], ['mature', 5]]) {
      await setVocabularyStatus({ surface: selection.surface, status });
      assert.equal(stored.vocabulary[selection.surface], status);
      assert.equal(stored.vocabulary[selection.lemma], status);
      assert.equal(stored.vocabularyRows.at(-1).status, code);
      assert.deepEqual(stored.vocabularyRows.at(-1).states, status === 'ignored' ? [0] : undefined);
    }
    const count = stored.vocabularyRows.length;
    const withoutFolder = await setVocabularyStatus({ surface: 'れいじ', status: 'ignored' });
    assert.equal(withoutFolder.count, 1);
    assert.equal(withoutFolder.fileSaved, false);
    assert.match(withoutFolder.fileError, /Chọn thư mục .*localstorage/);
    assert.match(stored.vocabularyLog.at(-1), /れいじ · Bỏ qua\. Đã lưu vào kho\. Chọn thư mục/);
    assert.equal(stored.vocabularyLogPending, true);
    assert.equal(stored.vocabularyRows.length, count);
    const ignored = stored.vocabularyRows.find(row => row.token === '0時');
    assert.deepEqual(ignored, { ...updated, status: 0, states: [0] });
    assert.equal(stored.vocabulary['れいじ'], 'ignored');

    registerVocabularySync();
    const nextAlarm = () => new Promise(resolve => { alarmReady = resolve; });
    const firstAlarm = nextAlarm();
    const installed = wake.install();
    wake.startup();
    const scheduled = await firstAlarm;
    await installed;
    assert.equal(new Date(scheduled.when).getMinutes(), 5);
    const repeatAlarm = nextAlarm();
    await wake.alarm(scheduled);
    await repeatAlarm;
    assert.equal(folderFiles.size, 0);
    folder = {
      name: 'localstorage',
      async queryPermission() { return 'granted'; },
      async *keys() { yield* folderFiles.keys(); },
      async getFileHandle(filename, options) {
        if (!folderFiles.has(filename)) {
          if (!options?.create) throw new DOMException('Không tìm thấy tệp.', 'NotFoundError');
          folderFiles.set(filename, '');
        }
        return {
          async getFile() {
            const data = folderFiles.get(filename);
            return new Blob([typeof data === 'string' ? data : JSON.stringify(data)]);
          },
          async createWritable() {
            if (filename === 'megaku-vocabulary.log') {
              const chunks = [];
              return new WritableStream({
                write(chunk) {
                  if (failLogWrite) throw new Error('Không ghi được nhật ký thử nghiệm.');
                  chunks.push(chunk);
                },
                async close() { folderFiles.set(filename, await new Blob(chunks).text()); }
              });
            }
            let pending;
            return {
              async write(blob) {
                if (failWrite) throw new Error('Không ghi được tệp thử nghiệm.');
                pending = JSON.parse(await blob.text());
                editDuringWrite?.();
              },
              async close() { folderFiles.set(filename, pending); },
              async abort() { abortedWrites++; }
            };
          }
        };
      }
    };
    const wrongFolder = await syncVocabularyFile();
    assert.equal(wrongFolder.fileSaved, false);
    assert.match(wrongFolder.fileError, /Chọn đúng thư mục/);
    assert.equal(folderFiles.size, 0);
    const getFileHandle = folder.getFileHandle;
    folder.getFileHandle = function (filename, options) {
      if (filename === 'megaku-caption-defaults.json' && !options?.create) return {};
      return getFileHandle(filename, options);
    };
    const original = 'megaku-20261209.json';
    const editedSeed = seed.map((row, index) => index === 2 ? { ...row, status: 1 } : row);
    folderFiles.set(original, editedSeed);
    const today = 'megaku-word-20261209.json';
    const tomorrow = 'megaku-word-20261210.json';
    assert.deepEqual(await syncVocabularyFile(), { fileSaved: true });
    const logFile = 'megaku-vocabulary.log';
    assert.equal(folderFiles.get(logFile), stored.vocabularyLog.join('\n') + '\n');
    assert.equal(stored.vocabularyLogPending, false);
    assert.deepEqual(folderFiles.get(today), stored.vocabularyRows);
    assert.equal(stored.vocabularyRows.find(row => row.token === seed[2].token).status, 1);
    assert.deepEqual(folderFiles.get(original), editedSeed);

    const added = { profile: 'Default', token: '追加のテスト語', status: 2, lemmas: ['追加のテスト語'] };
    const previousLog = folderFiles.get(logFile);
    failLogWrite = true;
    const synced = await Promise.all([
      importVocabulary([added]),
      setVocabularyStatus({ surface: selection.surface, status: 'remembered' })
    ]);
    assert.deepEqual(synced, [{ count: 1, fileSaved: true }, { count: 1, fileSaved: true }]);
    assert.deepEqual(folderFiles.get(today), stored.vocabularyRows);
    assert.equal(folderFiles.size, 3);
    assert.equal(folderFiles.get(logFile), previousLog);
    assert.match(stored.vocabularyLog.at(-1), /試験語った · Đã học\. Đã đồng bộ JSON\./);
    assert.equal(stored.vocabularyLogPending, true);
    failLogWrite = false;

    const external = { profile: 'Default', token: '外部編集テスト語', status: 5, lemmas: ['外部編集テスト語'] };
    const externalEdit = [...folderFiles.get(today).filter(row => row.token !== 'legacy'), external];
    folderFiles.set(today, externalEdit);
    t.mock.timers.setTime(scheduled.when);
    const poll = nextAlarm();
    await wake.alarm(scheduled);
    await poll;
    assert.equal(folderFiles.get(logFile), stored.vocabularyLog.join('\n') + '\n');
    assert.equal(stored.vocabularyLogPending, false);
    assert.deepEqual(stored.vocabularyRows, externalEdit);
    assert.equal(stored.vocabulary[external.token], 'mature');
    assert.equal(stored.vocabulary.legacy, undefined);

    folderFiles.set(today, '{');
    const invalid = await syncVocabularyFile();
    assert.equal(invalid.fileSaved, false);
    assert.match(invalid.fileError, /Không đọc được .*\.json/);
    assert.equal(folderFiles.get(today), '{');
    assert.deepEqual(stored.vocabularyRows, externalEdit);
    folderFiles.set(today, externalEdit);

    const lastWrite = folderFiles.get(today);
    failWrite = true;
    assert.deepEqual(await setVocabularyStatus({ surface: selection.surface, status: 'ignored' }), {
      count: 1, fileSaved: false, fileError: 'Không ghi được tệp thử nghiệm.'
    });
    assert.equal(stored.vocabulary[selection.surface], 'ignored');
    assert.deepEqual(folderFiles.get(today), lastWrite);
    assert.match(folderFiles.get(logFile), /試験語った · Bỏ qua\. Đã lưu vào kho\. Không ghi được tệp thử nghiệm\./);
    assert.equal(abortedWrites, 1);
    failWrite = false;
    assert.deepEqual(await syncVocabularyFile(), { fileSaved: true });
    assert.deepEqual(folderFiles.get(today), stored.vocabularyRows);

    editDuringWrite = () => {
      folderFiles.set(today, folderFiles.get(today).map(row =>
        row.token === external.token ? { ...row, status: 2 } : row));
    };
    const conflict = await setVocabularyStatus({ surface: selection.surface, status: 'remembered' });
    assert.equal(conflict.fileSaved, false);
    assert.match(conflict.fileError, /vừa thay đổi trên đĩa/);
    assert.equal(abortedWrites, 2);
    assert.equal(stored.vocabularyPending.length, 1);
    editDuringWrite = undefined;
    assert.deepEqual(await syncVocabularyFile(), { fileSaved: true });
    assert.deepEqual(stored.vocabularyPending, []);
    assert.equal(stored.vocabulary[external.token], 'learning');
    assert.equal(stored.vocabulary[selection.surface], 'remembered');

    const archived = folderFiles.get(today);
    t.mock.timers.setTime(new Date(2026, 11, 10).getTime());
    const tomorrowAlarm = nextAlarm();
    await wake.alarm(scheduled);
    await tomorrowAlarm;
    assert.equal(folderFiles.has(tomorrow), false);
    assert.deepEqual(folderFiles.get(today), archived);
    await wake.startup();
    assert.equal(folderFiles.has(tomorrow), false);

    await setVocabularyStatus({ surface: selection.surface, status: 'remembered' });
    const unchanged = archived.find(row => row.token === added.token);
    await importVocabulary([{ lemmas: unchanged.lemmas, status: unchanged.status, token: unchanged.token, profile: unchanged.profile }]);
    assert.equal(folderFiles.has(tomorrow), false);
    assert.deepEqual(await syncVocabularyFile('megaku-word.json'), { fileSaved: true });
    assert.deepEqual(folderFiles.get('megaku-word.json'), archived);
    assert.equal(folderFiles.has(tomorrow), false);

    await setVocabularyStatus({ surface: selection.surface, status: 'learning' });
    assert.deepEqual(folderFiles.get(tomorrow), stored.vocabularyRows);
    assert.deepEqual(folderFiles.get(today), archived);
    assert.notDeepEqual(folderFiles.get(today), folderFiles.get(tomorrow));

    const laterEditDay = 'megaku-word-20261211.json';
    const idleDay = 'megaku-word-20261212.json';
    const previous = folderFiles.get(tomorrow);
    t.mock.timers.setTime(new Date(2026, 11, 11).getTime());
    failWrite = true;
    assert.equal((await setVocabularyStatus({ surface: external.token, status: 'ignored' })).fileSaved, false);
    assert.equal(stored.vocabularyPending[0].date, '20261211');
    t.mock.timers.setTime(new Date(2026, 11, 12).getTime());
    failWrite = false;
    await importVocabulary([unchanged]);
    assert.equal(folderFiles.has(idleDay), false);
    assert.deepEqual(folderFiles.get(tomorrow), previous);
    assert.deepEqual(folderFiles.get(laterEditDay), stored.vocabularyRows);
    assert.equal(stored.vocabulary[external.token], 'ignored');
  } finally {
    delete globalThis.chrome;
  }
});

test('Đếm dạng từ chưa gặp dựa trên toàn bộ track của tập', () => {
  const cues = [{ text: 'New York! Unlisted, unlisted.' }, { text: 'Fresh ＦＲＥＳＨ. Known. 123' }];
  const index = vocabularyIndex(['known'], parseVocabulary([
    { token: 'new york', status: 2 },
    { token: 'fresh', status: 1 },
    { token: 'outside', status: 1 }
  ]));
  assert.deepEqual(episodeVocabulary(cues, index, 'en'), { total: 4, newCount: 2, newWords: ['unlisted', 'fresh'] });

  const updated = vocabularyIndex(['known', 'unlisted'], Object.fromEntries(index.words));
  assert.deepEqual(episodeVocabulary(cues, updated, 'en'), { total: 4, newCount: 1, newWords: ['fresh'] });
  assert.deepEqual(episodeVocabulary([{ text: 'Known.' }], updated, 'en'), { total: 1, newCount: 0, newWords: [] });
  assert.deepEqual(episodeVocabulary([], updated, 'en'), { total: 0, newCount: 0, newWords: [] });
});

test('Đọc SRT/VTT và canh clip cho câu vừa kết thúc', () => {
  const { parse, current, exportSrt } = globalThis.MegakuSubtitles;
  const srt = '1\n00:00:02,000 --> 00:00:04,000\nHello';
  const vtt = 'WEBVTT\n\n00:02.000 --> 00:04.000\nHello';
  assert.deepEqual(parse(srt), parse(vtt));
  const cue = current(parse(srt), 4.5, 0, true);
  assert.equal(cue.text, 'Hello');
  assert.deepEqual(captureRange(4.5, cue, 1), { start: 1.75, duration: 2500 });
  assert.deepEqual(parse(exportSrt(parse(vtt), 0.5)), [{ start: 2.5, end: 4.5, text: 'Hello' }]);
  assert.deepEqual(parse(exportSrt(parse(vtt), -3)), [{ start: 0, end: 1, text: 'Hello' }]);
});

test('Tệp phụ đề dùng mốc video và thay toàn bộ cue khi chỉnh độ trễ', () => {
  const source = readFileSync(new URL('../src/prime-video/subtitles.js', import.meta.url), 'utf8');
  const VTTCue = class {
    constructor(startTime, endTime, text) { Object.assign(this, { startTime, endTime, text }); }
  };
  const { MegakuSubtitles } = runInNewContext(source + '\nglobalThis', { VTTCue });
  const track = new EventTarget();
  const scheduled = new Set();
  track.addCue = cue => scheduled.add(cue);
  track.removeCue = cue => assert.ok(scheduled.delete(cue));
  let changes = 0;
  const clock = MegakuSubtitles.createClock({
    addTextTrack(kind) {
      assert.equal(kind, 'metadata');
      return track;
    }
  }, () => { changes++; });
  const file = MegakuSubtitles.parse('WEBVTT\n\n00:00.000 --> 00:01.000\nFirst\n\n00:02.000 --> 00:04.000\nSecond');
  clock.setCues(file, 0.5);
  assert.equal(track.mode, 'hidden');
  assert.deepEqual([...scheduled], [new VTTCue(0.5, 1.5, 'First'), new VTTCue(2.5, 4.5, 'Second')]);
  track.dispatchEvent(new Event('cuechange'));
  assert.equal(changes, 1);
  assert.equal(MegakuSubtitles.current(file, 2.49, 0.5), null);
  assert.equal(MegakuSubtitles.current(file, 2.5, 0.5).text, 'Second');
  clock.setCues(file, -2.5);
  assert.deepEqual([...scheduled], [new VTTCue(0, 1.5, 'Second')]);
  clock.setCues([]);
  assert.equal(track.mode, 'disabled');
  assert.equal(scheduled.size, 0);
});

test('Tải tệp Prime lúc mở tập và bỏ kết quả tải cũ khi nguồn phim đổi', async () => {
  const document = new EventTarget();
  const nodes = new Map();
  const pending = new Map();
  const page = 'https://www.primevideo.com/detail/series';
  const context = {
    document, Event, MegakuEpisodePage: () => page,
    Option: class { constructor(label, value) { Object.assign(this, { label, value }); } },
    chrome: { runtime: { sendMessage(message) {
      assert.equal(message.type, 'download-subtitles');
      return new Promise(resolve => pending.set(message.url, resolve));
    } } }
  };
  for (const name of ['subtitles', 'track-picker']) {
    runInNewContext(readFileSync(new URL(`../src/prime-video/${name}.js`, import.meta.url), 'utf8'), context);
  }
  const root = {
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, { textContent: '', replaceChildren() {} });
      return nodes.get(selector);
    }
  };
  let track;
  let video = null;
  const picker = context.MegakuTrackPicker.create(root, {
    getVideo: () => video, getLanguage: () => 'ja',
    onTrack: value => { track = value; }, onStatus() {}
  });
  const publish = (episode, number) => {
    const url = `https://example.aiv-cdn.net/${episode}.vtt`;
    document.dispatchEvent(new CustomEvent('megaku:prime-tracks', {
      detail: JSON.stringify({ episode, number, page, tracks: [
        { url: url + '?en', language: 'en', label: 'English' },
        { url, language: 'ja-JP', label: 'Japanese' }
      ] })
    }));
    picker.preload();
    return url;
  };
  picker.start();
  const first = publish('first', 1);
  assert.deepEqual([...pending.keys()], [first]);
  video = {};
  const next = publish('next', 2);
  assert.equal(pending.has(next), false);
  picker.reset(true);
  picker.preload();
  assert.equal(pending.has(next), true);
  const vtt = text => ({ value: `WEBVTT\n\n00:01.000 --> 00:02.000\n${text}` });
  pending.get(next)(vtt('Second episode'));
  await new Promise(resolve => setImmediate(resolve));
  pending.get(first)(vtt('First episode'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(track.cues[0].text, 'Second episode');
});

test('Kết nối và tạo thẻ qua AnkiConnect mô phỏng', async t => {
  const replies = {
    requestPermission: { permission: 'granted', version: 6 }, deckNames: ['Japanese'], modelNames: ['Basic'],
    findNotes: [], modelFieldNames: ['Front', 'Back', 'Image'], addNote: 42
  };
  const requests = t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'http://127.0.0.1:8765');
    const { action, params } = JSON.parse(request.body);
    return Response.json({ result: action === 'storeMediaFile' ? params.filename : replies[action], error: null });
  });

  const settings = { ...defaults, deck: 'Japanese' };
  const { decks, models } = await ankiConfiguration(settings);
  assert.deepEqual([decks, models], [['Japanese'], ['Basic']]);
  const draft = {
    id: 'example', sentence: 'Hello', url: 'https://www.primevideo.com/', title: 'Example', timestamp: '00:00:02',
    media: { data: 'YQ==', mimeType: 'audio/webm' }, image: { data: 'Yg==', mimeType: 'image/jpeg' }
  };
  assert.equal(await sendNote(draft, settings), 42);
  const { action, params: { note } } = JSON.parse(requests.mock.calls.at(-1).arguments[1].body);
  assert.equal(action, 'addNote');
  assert.equal(note.deckName, 'Japanese');
  assert.equal(note.fields.Front, 'Hello');
  assert.match(note.fields.Back, /\[sound:megaku-example\.webm\]/);
  assert.match(note.fields.Back, /<img src="megaku-example\.jpg">/);
  const uploads = requests.mock.calls.map(call => JSON.parse(call.arguments[1].body))
    .filter(call => call.action === 'storeMediaFile');
  assert.deepEqual(uploads.map(call => call.params.filename), ['megaku-example.webm', 'megaku-example.jpg']);

  requests.mock.resetCalls();
  const customSettings = { ...settings, fields: { ...settings.fields, image: 'Image' } };
  const legacyVideo = { ...draft, media: { data: 'Yw==', mimeType: 'video/webm' } };
  assert.equal(await sendNote(legacyVideo, customSettings), 42);
  const legacyCalls = requests.mock.calls.map(call => JSON.parse(call.arguments[1].body));
  assert.deepEqual(legacyCalls.filter(call => call.action === 'storeMediaFile').map(call => call.params.filename), ['megaku-example.jpg']);
  assert.match(legacyCalls.at(-1).params.note.fields.Image, /<img src="megaku-example\.jpg">/);
  assert.doesNotMatch(legacyCalls.at(-1).params.note.fields.Back, /\[sound:/);
  assert.equal(recordingMode('video'), 'audio');
  assert.equal(recordingMode('text'), 'text');
});
