import { savePreferences, saveSettings } from '../shared/settings.js';
import { anki, ankiConfiguration, sendNote } from './anki-client.js';
import { downloadSubtitles } from './subtitle-download.js';
import { importVocabulary, initializeLocalData, registerVocabularySync, setVocabularyStatus, syncVocabularyFile } from './local-data.js';
import { recorder, useOffscreen } from './offscreen.js';
import { captureRange, defaults, draftKey, recordingMode } from '../shared/mining.js';
import { miningTarget, normalizeWord, subtitleWords, vocabularyIndex, yomitanWords } from '../shared/vocabulary.js';

const optionsUrl = chrome.runtime.getURL(chrome.runtime.getManifest().options_ui.page);
const folderSetupUrl = chrome.runtime.getURL('src/options/folder-setup.html');
const videoPage = /^https:\/\/(?:www\.youtube\.com|www\.netflix\.com|video\.unext\.jp)\/|^https:\/\/(?:[\w.-]+\.)?primevideo\.com\/|^https:\/\/www\.amazon\.(?:co\.jp|com)\//;

let recording = false;
let dialogue;
let activeDraft;
const sending = new Set();

async function player(tabId, type, data = {}) {
  let reply;
  try {
    reply = await chrome.tabs.sendMessage(tabId, { destination: 'player', type, ...data }, { frameId: 0 });
  } catch {
    throw new Error('Mở hoặc tải lại tab video rồi thử lại.');
  }
  if (reply?.error) throw new Error(reply.error);
  return reply?.value;
}

async function tokenizeSubtitles(texts) {
  if (!Array.isArray(texts) || texts.length > 40 || texts.some(text => typeof text !== 'string' || text.length > 4000)) {
    throw new Error('Dữ liệu phụ đề không hợp lệ.');
  }
  let response;
  try {
    response = await fetch('http://127.0.0.1:19633/tokenize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: texts, scanLength: 10, parser: 'scanning-parser' }),
      signal: AbortSignal.timeout(45000)
    });
  } catch {
    throw new Error('Không kết nối được Yomitan API tại 127.0.0.1:19633.');
  }
  if (!response.ok) throw new Error(`Yomitan API trả mã ${response.status}.`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('Yomitan API trả dữ liệu không hợp lệ.');
  return data.map(result => ({
    index: result.index,
    content: result.content?.map(parts => parts.map(part => ({
      text: part.text,
      ...(part.headwords && {
        headwords: part.headwords.flat(Infinity).map(entry => ({
          term: entry.term,
          sources: entry.sources?.map(source => ({ matchSource: source.matchSource }))
        }))
      })
    })))
  }));
}

async function currentEpisodeVocabulary(optionsTab) {
  if (!optionsTab) return null;
  const tabs = await chrome.tabs.query({ windowId: optionsTab.windowId });
  const candidates = tabs.filter(tab => tab.id && tab.id !== optionsTab.id && !tab.discarded &&
    (!tab.url || videoPage.test(tab.url)));
  candidates.sort((left, right) => (right.lastAccessed ?? 0) - (left.lastAccessed ?? 0) ||
    Math.abs(left.index - optionsTab.index) - Math.abs(right.index - optionsTab.index));
  for (const tab of candidates) {
    const episode = await player(tab.id, 'episode-vocabulary').catch(() => null);
    if (episode) return episode.counts;
  }
  return null;
}

async function subtitlePlayer(optionsTab, knownTabId, revision, annotationRevision) {
  if (!optionsTab) return null;
  const tabs = await chrome.tabs.query({});
  const candidates = tabs.filter(tab => tab.id && tab.id !== optionsTab.id && !tab.discarded &&
    (!tab.url || videoPage.test(tab.url)));
  candidates.sort((left, right) => Number(right.windowId === optionsTab.windowId) - Number(left.windowId === optionsTab.windowId) ||
    (right.lastAccessed ?? 0) - (left.lastAccessed ?? 0) ||
    Math.abs(left.index - optionsTab.index) - Math.abs(right.index - optionsTab.index));
  for (const tab of candidates) {
    const state = await player(tab.id, 'subtitle-state', {
      revision: tab.id === knownTabId ? revision : undefined,
      annotationRevision: tab.id === knownTabId ? annotationRevision : undefined
    }).catch(() => null);
    if (state) return { tab, state };
  }
  return null;
}

async function openApp(windowId, view) {
  const url = view ? `${optionsUrl}#${view}` : optionsUrl;
  const tabs = await chrome.tabs.query({ windowId });
  const existing = tabs.find(tab => tab.url?.split('#')[0] === optionsUrl);
  if (existing) await chrome.tabs.update(existing.id, { url, active: true });
  else await chrome.tabs.create({ windowId, url });
}

registerVocabularySync();
chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install') {
    void chrome.tabs.create({ url: folderSetupUrl, active: true }).catch(error => console.error('Megaku: Setup', error));
  }
});

async function record(tabId, snapshot, session) {
  const { start, duration } = captureRange(snapshot.time, snapshot.cue, snapshot.rate);
  const attachments = {};
  const errors = [];
  async function prepare(withImage) {
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    await recorder('prepare', { streamId, withImage });
  }
  try {
    let withImage = true;
    try {
      await prepare(true);
    } catch (error) {
      errors.push(`Ảnh: ${error.message}`);
      withImage = false;
      await prepare(false);
    }
    await player(tabId, 'seek', { start: session ? snapshot.cues[0].start : start, url: snapshot.url });
    if (withImage) {
      try {
        attachments.image = await recorder('still', { crop: snapshot.frame });
      } catch (error) {
        errors.push(`Ảnh: ${error.message}`);
      }
    }
    const clock = () => player(tabId, 'dialogue-clock', { revision: snapshot.revision });
    const initial = session && await clock();
    if (session && Math.abs(initial.time - snapshot.cues[0].start) > 0.3) throw new Error('Không tua được tới đầu câu.');
    await recorder('start', session ? {} : { duration });
    await player(tabId, 'play');
    if (session) {
      let end = Math.min(snapshot.limit ?? Infinity, Math.max(...snapshot.cues.map(cue => cue.end)));
      while (true) {
        const current = await clock();
        if (current.seekRevision !== initial.seekRevision) throw new Error('Đã tua phim trong lúc ghi.');
        const time = Math.min(current.time, end);
        session.lines = snapshot.cues.filter(cue => cue.start <= time && cue.start < end);
        if (session.stop && session.lines.length) end = Math.min(end, Math.max(...session.lines.map(cue => cue.end)));
        if (current.ended || current.time >= end || (session.stop && current.paused)) break;
        if (current.paused) throw new Error('Đã tạm dừng phim trong lúc ghi.');
        await new Promise(resolve => setTimeout(resolve, 80));
      }
      await recorder('stop');
    }
    attachments.media = await recorder('finish');
    if (!attachments.media) throw new Error('Trình duyệt không cung cấp âm thanh có nội dung.');
  } catch (error) {
    errors.push(`Âm thanh: ${error.message}`);
  } finally {
    await recorder('release').catch(() => { });
    await player(tabId, 'restore').catch(() => { });
  }
  if (errors.length) attachments.mediaError = errors.join(' · ');
  return attachments;
}

async function save(draft) {
  await chrome.storage.local.set({ [draftKey(draft.id)]: draft });
}

async function deliver(draft, settings) {
  try {
    delete draft.error;
    await save(draft);
    const id = await sendNote(draft, settings);
    await chrome.storage.local.remove(draftKey(draft.id));
    return id;
  } catch (error) {
    draft.error = error.message;
    await save(draft);
    throw error;
  }
}

function timestamp(seconds) {
  const time = Math.floor(seconds);
  return [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

async function dialogueTargets(lines, language, vocabulary) {
  const japanese = language.split('-')[0] === 'ja';
  const segmenter = new Intl.Segmenter(language, { granularity: 'word' });
  const missing = japanese ? lines.filter(line => !line.parsed) : [];
  if (missing.length) {
    for (const result of await tokenizeSubtitles(missing.map(line => line.text))) missing[result.index].parsed = result.content;
    if (missing.some(line => !line.parsed)) throw new Error('Yomitan trả thiếu kết quả cho đoạn thoại.');
  }
  const targets = new Map();
  const sentenceParts = [];
  for (const line of lines) {
    if (sentenceParts.length) sentenceParts.push({ segment: '\n' });
    const parts = japanese ? yomitanWords(line.parsed, vocabulary) : subtitleWords(line.text, vocabulary, segmenter);
    for (const part of parts) {
      sentenceParts.push({ segment: part.segment, status: part.status, forms: part.forms });
      if (part.status !== 'new' && part.status !== 'learning') continue;
      const word = part.forms?.find(form => vocabulary.words.has(normalizeWord(form))) ?? part.forms?.[0] ?? part.segment;
      targets.set(normalizeWord(word), word);
    }
  }
  return { target: [...targets.values()].join('\n'), sentenceParts };
}

async function capture(tab, session) {
  if (!tab.id || recording) return;
  const tabId = tab.id;
  recording = true;
  let draft;
  let message = '';
  let badge = '!';
  try {
    if (!videoPage.test(tab.url || '')) {
      await chrome.runtime.openOptionsPage();
      return;
    }
    const snapshot = await player(tabId, session ? 'dialogue-snapshot' : 'snapshot');
    await initializeLocalData();
    const { settings = defaults, vocabulary } = await chrome.storage.local.get(['settings', 'vocabulary']);
    const target = snapshot.target ?? ((snapshot.language || settings.language).split('-')[0] === 'ja'
      ? '' : miningTarget(snapshot.sentence, vocabularyIndex([], vocabulary), snapshot.language || settings.language));
    draft = {
      id: crypto.randomUUID(), created: Date.now(), sentence: snapshot.sentence, target,
      sentenceParts: snapshot.sentenceParts,
      title: snapshot.title, url: snapshot.url, timestamp: timestamp(snapshot.time)
    };
    activeDraft = draft.id;
    await save(draft);
    if (session || recordingMode(settings.mode) !== 'text') {
      await chrome.action.setBadgeText({ tabId, text: 'REC' });
      try {
        Object.assign(draft, await useOffscreen('USER_MEDIA', 'Ghi đoạn người dùng chọn trên tab video.',
          () => record(tabId, snapshot, session)));
      } catch (error) {
        draft.mediaError = error.message;
      }
    }
    if (session) {
      const lines = session.lines?.length ? session.lines : snapshot.cues.slice(0, 1);
      draft.sentence = lines.map(line => line.text).join('\n');
      draft.sentenceParts = lines.flatMap((line, index) => [
        ...(index ? [{ segment: '\n' }] : []), ...(line.sentenceParts ?? [{ segment: line.text }])
      ]);
      draft.target = '';
      await save(draft);
      const dialogue = await dialogueTargets(lines, snapshot.language, vocabularyIndex([], vocabulary));
      draft.target = dialogue.target;
      draft.sentenceParts = dialogue.sentenceParts;
      await save(draft);
      if (!draft.media || !draft.image) throw new Error(draft.mediaError || 'Thiếu âm thanh hoặc ảnh của đoạn thoại.');
      if (draft.target && !settings.fields.target) throw new Error('Chọn trường Từ cần học trong cài đặt Megaku rồi gửi lại bản nháp.');
    }
    await deliver(draft, settings);
    badge = draft.mediaError ? '!' : 'OK';
    message = draft.mediaError ? `Đã gửi thẻ sang Anki · ${draft.mediaError}` : 'Đã gửi thẻ sang Anki.';
  } catch (error) {
    if (session && draft) { draft.error = error.message; await save(draft); }
    message = draft ? `Bản nháp trong cài đặt Megaku · ${error.message}` : error.message;
    if (draft && !draft.sentence) {
      await openApp(tab.windowId, 'drafts').catch(() => { });
    }
  } finally {
    if (message) {
      await Promise.allSettled([
        chrome.action.setBadgeText({ tabId, text: badge }),
        chrome.action.setTitle({ tabId, title: `Megaku · ${message}` }),
        player(tabId, 'notice', { text: message, duration: 5500 })
      ]);
    }
    activeDraft = undefined;
    recording = false;
    if (session) dialogue = undefined;
  }
}

chrome.action.onClicked.addListener(tab => { void capture(tab); });
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'record-dialogue') return;
  tab ??= (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!tab?.id) return;
  if (dialogue?.tabId === tab.id) dialogue.stop = true;
  else if (!recording) {
    dialogue = { tabId: tab.id, stop: false };
    await capture(tab, dialogue);
  }
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id === chrome.runtime.id && sender.tab && sender.frameId === 0 && videoPage.test(sender.url || '') &&
    message.destination === 'background') {
    const operation = message.type === 'save-caption-preferences'
      ? savePreferences(Object.fromEntries(['captionStyle', 'captionPlacement', 'captionPosition']
        .filter(key => Object.hasOwn(message, key)).map(key => [key, message[key]])))
      : message.type === 'download-subtitles' && /(^|\.)(primevideo\.com|amazon\.com|amazon\.co\.jp)$/.test(new URL(sender.url).hostname) ? downloadSubtitles(message.url)
        : message.type === 'tokenize-subtitles' ? tokenizeSubtitles(message.texts)
          : message.type === 'open-megaku' ? openApp(sender.tab.windowId)
            : message.type === 'initialize-local-data' ? syncVocabularyFile()
              : message.type === 'set-vocabulary-status' ? setVocabularyStatus(message) : null;
    if (operation) {
      operation.then(value => respond({ value }), error => respond({ error: error.message }));
      return true;
    }
  }
  if (sender.id === chrome.runtime.id && sender.url?.split('#')[0] === folderSetupUrl &&
    message.destination === 'background' &&
    ['sync-vocabulary-file', 'sync-preferences-file'].includes(message.type)) {
    const operation = message.type === 'sync-vocabulary-file' ? syncVocabularyFile() : savePreferences({});
    operation.then(value => respond({ value }), error => respond({ error: error.message }));
    return true;
  }
  if (sender.id !== chrome.runtime.id || sender.url?.split('#')[0] !== optionsUrl || message.destination !== 'background') return;
  (async () => {
    if (message.type === 'initialize-local-data') return syncVocabularyFile();
    if (message.type === 'sync-vocabulary-file') return syncVocabularyFile();
    if (message.type === 'export-vocabulary-file') return syncVocabularyFile('megaku-word.json');
    if (message.type === 'import-vocabulary') return importVocabulary(message.rows);
    if (message.type === 'episode-vocabulary') return currentEpisodeVocabulary(sender.tab);
    if (message.type === 'subtitle-state') {
      const optionsTab = sender.tab || await chrome.tabs.get(message.optionsTabId).catch(() => null);
      if (!optionsTab || (optionsTab.url && optionsTab.url.split('#')[0] !== optionsUrl)) {
        throw new Error('Không xác định được cửa sổ Megaku.');
      }
      const current = await subtitlePlayer(optionsTab, message.tabId, message.revision, message.annotationRevision);
      if (!current) return null;
      if (message.tabId === current.tab.id && message.revision === current.state.revision &&
        message.annotationRevision === current.state.annotationRevision) delete current.state.cues;
      return { ...current.state, tabId: current.tab.id };
    }
    if (message.type === 'subtitle-jump') {
      const optionsTab = sender.tab || await chrome.tabs.get(message.optionsTabId).catch(() => null);
      if (!optionsTab || (optionsTab.url && optionsTab.url.split('#')[0] !== optionsUrl)) {
        throw new Error('Không xác định được cửa sổ Megaku.');
      }
      return player(message.tabId, 'subtitle-jump', { revision: message.revision, index: message.index });
    }
    if (message.type === 'sync-preferences-file') return savePreferences({});
    if (message.type === 'save-caption-preferences') return savePreferences({ captionStyle: message.captionStyle });
    if (message.type === 'save-settings') return saveSettings(message.settings);
    if (message.type === 'connect') return ankiConfiguration({ apiKey: message.apiKey });
    if (message.type === 'fields') return anki('modelFieldNames', { modelName: message.model }, { apiKey: message.apiKey });
    const key = draftKey(message.id);
    if (activeDraft === message.id || sending.has(message.id)) throw new Error('Bản nháp đang được xử lý.');
    sending.add(message.id);
    try {
      if (message.type === 'discard') return await chrome.storage.local.remove(key);
      const stored = await chrome.storage.local.get([key, 'settings']);
      const draft = stored[key];
      if (!draft) throw new Error('Bản nháp này đã được xử lý.');
      draft.sentence = message.sentence.trim();
      draft.target = message.target.trim();
      return await deliver(draft, stored.settings || defaults);
    } finally {
      sending.delete(message.id);
    }
  })().then(value => respond({ value }), error => respond({ error: error.message }));
  return true;
});
