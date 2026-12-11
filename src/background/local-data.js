import { exportVocabulary, mergeVocabularyRows, parseVocabulary, updateVocabularyStatus, validateVocabularyRows, vocabularyIndex, vocabularyLabels, vocabularyRowKey } from '../shared/vocabulary.js';
import { captionDefaultsFile, writableVocabularyFolder } from '../shared/backup-folder.js';
import { defaults as ankiDefaults } from '../shared/mining.js';
import { recorder, useOffscreen } from './offscreen.js';

const seedFile = 'megaku-20261209.json';
const backupAlarm = 'daily-vocabulary-backup';
const refreshInterval = 5 * 60_000;
const vocabularyLogLimit = 200;
let initialization;
let vocabularyWrites = Promise.resolve();

async function bundledJson(filename) {
  const response = await fetch(chrome.runtime.getURL(`localstorage/${filename}`));
  if (!response.ok) throw new Error(`Không đọc được ${filename}.`);
  return response.json();
}

async function seedLocalData() {
  const stored = await chrome.storage.local.get(['vocabularyRows', 'knownWords', 'vocabulary', 'captionStyle', 'captionPlacement', 'captionPosition', 'settings']);
  const updates = {};
  if (!stored.vocabularyRows) {
    const seed = await bundledJson(seedFile).then(validateVocabularyRows).catch(error => {
      console.warn('Megaku: Chưa nạp được tệp từ vựng ban đầu.', error);
      return [];
    });
    const seedIndex = parseVocabulary(seed);
    const legacy = vocabularyIndex(stored.knownWords, stored.vocabulary).words;
    const changed = new Map([...legacy].filter(([word, status]) => seedIndex[word] !== status));
    const originals = new Map(seed.filter(row => row.profile === 'Default').map(row => [row.token, row]));
    const migrated = exportVocabulary(changed).map(row => {
      const original = originals.get(row.token);
      if (!original) return row;
      const states = [...new Set([...(original.states ?? []).filter(state => state !== 0), ...(row.states ?? [])])];
      return { ...row, lemmas: original.lemmas, ...(states.length && { states }) };
    });
    const rows = mergeVocabularyRows(seed, migrated);
    Object.assign(updates, { vocabularyRows: rows, vocabulary: parseVocabulary(rows) });
  }
  let defaults = await bundledJson(captionDefaultsFile);
  try {
    const folder = await writableVocabularyFolder();
    const file = await folder.getFileHandle(captionDefaultsFile);
    defaults = { ...defaults, ...JSON.parse(await (await file.getFile()).text()) };
  } catch (error) {
    console.warn('Megaku: Dùng cấu hình JSON đi kèm.', error);
  }
  updates.settings = { ...ankiDefaults, ...defaults.settings, ...stored.settings,
    fields: { ...ankiDefaults.fields, ...defaults.settings?.fields, ...stored.settings?.fields } };
  if (Object.keys(defaults.captionStyle).some(key => !Object.hasOwn(stored.captionStyle ?? {}, key))) {
    updates.captionStyle = { ...defaults.captionStyle, ...stored.captionStyle };
  }
  if (stored.captionPlacement === undefined) updates.captionPlacement = defaults.captionPlacement;
  if (stored.captionPosition === undefined && defaults.captionPosition !== undefined) {
    updates.captionPosition = defaults.captionPosition;
  }
  if (Object.keys(updates).length) await chrome.storage.local.set(updates);
}

export function initializeLocalData() {
  return initialization ??= seedLocalData().catch(error => {
    initialization = undefined;
    throw error;
  });
}

async function syncVocabularyLog(selection, message) {
  const { vocabularyLog = [], vocabularyLogPending } = await chrome.storage.local.get(['vocabularyLog', 'vocabularyLogPending']);
  if (!selection && !vocabularyLogPending) return;
  if (selection) {
    const label = vocabularyLabels[selection.status] ?? selection.status;
    const line = `${new Date().toISOString()}  ${selection.surface} · ${label}. ${message}`;
    vocabularyLog.push(line.replace(/[\r\n]+/g, ' '));
    vocabularyLog.splice(0, Math.max(0, vocabularyLog.length - vocabularyLogLimit));
    await chrome.storage.local.set({ vocabularyLog, vocabularyLogPending: true });
  }
  const folder = await writableVocabularyFolder();
  const file = await folder.getFileHandle('megaku-vocabulary.log', { create: true });
  const contents = new Blob([vocabularyLog.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
  await contents.stream().pipeTo(await file.createWritable());
  await chrome.storage.local.set({ vocabularyLogPending: false });
}

function withVocabulary(task, selection) {
  const operation = vocabularyWrites.then(async () => {
    let message;
    try {
      await initializeLocalData();
      const result = await task();
      if (selection) message = result.fileSaved ? 'Đã đồng bộ JSON.' : `Đã lưu vào kho. ${result.fileError}`;
      return result;
    } catch (error) {
      message = `Không lưu được từ vựng. ${error.message}`;
      throw error;
    } finally {
      await syncVocabularyLog(selection, message).catch(error => {
        console.warn('Megaku: Chưa ghi được nhật ký từ vựng.', error.message);
      });
    }
  });
  vocabularyWrites = operation.catch(() => {});
  return operation;
}

function applyVocabularyChange(rows, change) {
  if (!change.rows) return updateVocabularyStatus(rows, change.selection);
  const existing = new Map(rows.map(row => [vocabularyRowKey(row), row]));
  const changed = mergeVocabularyRows([], change.rows).filter(row => {
    const current = existing.get(vocabularyRowKey(row));
    return !current || Object.keys(current).length !== Object.keys(row).length ||
      Object.keys(row).some(key => !Object.hasOwn(current, key) || JSON.stringify(current[key]) !== JSON.stringify(row[key]));
  });
  return changed.length ? mergeVocabularyRows(rows, changed) : rows;
}

function cacheUpdates(previous, rows) {
  return JSON.stringify(previous) === JSON.stringify(rows) ? {} : {
    vocabularyRows: rows, vocabulary: parseVocabulary(rows)
  };
}

function vocabularyState() {
  return chrome.storage.local.get(['vocabularyRows', 'vocabularyPending', 'vocabularySourceReady', 'vocabularyLegacyAdditions']);
}

function updateVocabulary(change, count) {
  const date = localDate(new Date());
  return withVocabulary(async () => {
    if (!count) return { count, fileSaved: false };

    const stored = await vocabularyState();
    const preview = applyVocabularyChange(stored.vocabularyRows, change);
    stored.vocabularyPending = [...(stored.vocabularyPending || []), { ...change, date }];
    await chrome.storage.local.set({ vocabularyPending: stored.vocabularyPending });
    const result = await synchronize(stored);
    if (!result.fileSaved) {
      const updates = cacheUpdates(stored.vocabularyRows, preview);
      if (updates.vocabularyRows) await chrome.storage.local.set(updates);
    }
    return { count, ...result };
  }, change.selection);
}

export async function importVocabulary(rows) {
  return updateVocabulary({ rows: validateVocabularyRows(rows) }, rows.length);
}

export function setVocabularyStatus(selection) {
  return updateVocabulary({ selection }, 1);
}

function localDate(now) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(value => String(value).padStart(2, '0')).join('');
}

function vocabularyFilename(date) {
  return `megaku-${date}.json`;
}

async function synchronize(stored, exportFilename) {
  try {
    const { rows, exportError, legacyAdditions } = await useOffscreen('BLOBS', 'Đọc và ghi JSON từ vựng trong thư mục đã cấp quyền.', async () => {
      const today = vocabularyFilename(localDate(new Date()));
      const source = await recorder('read-vocabulary-file', { filename: today });
      const originalTokens = new Set(source.rows.map(vocabularyRowKey));
      const legacy = !stored.vocabularySourceReady && (!source.filename || source.filename === seedFile)
        ? stored.vocabularyRows : stored.vocabularyLegacyAdditions ?? [];
      const additions = legacy.filter(row => !originalTokens.has(vocabularyRowKey(row)));
      const pending = stored.vocabularyPending ?? [];
      let updated = source.rows;
      const date = localDate(new Date());
      for (const change of pending) {
        const next = applyVocabularyChange(updated, change);
        updated = next;
      }
      const rows = additions.length ? pending.reduce(applyVocabularyChange, [...source.rows, ...additions]) : updated;
      const changed = !source.filename || JSON.stringify(rows) !== JSON.stringify(source.rows);
      if (changed) {
        await recorder('write-vocabulary-file', {
          filename: vocabularyFilename(date), rows, source: source.filename ? { filename: source.filename, revision: source.revision } : undefined
        });
      }
      const legacyAdditions = changed ? [] : additions;
      if (exportFilename) {
        try {
          await recorder('write-vocabulary-file', { filename: exportFilename, rows });
        } catch (error) {
          return { rows, legacyAdditions, exportError: error.message };
        }
      }
      return { rows, legacyAdditions };
    });
    const updates = cacheUpdates(stored.vocabularyRows, rows);
    if (stored.vocabularyPending?.length) updates.vocabularyPending = [];
    if (!stored.vocabularySourceReady) updates.vocabularySourceReady = true;
    if (JSON.stringify(stored.vocabularyLegacyAdditions ?? []) !== JSON.stringify(legacyAdditions)) {
      updates.vocabularyLegacyAdditions = legacyAdditions;
    }
    if (Object.keys(updates).length) await chrome.storage.local.set(updates);
    return exportError ? { fileSaved: false, fileError: exportError } : { fileSaved: true };
  } catch (error) {
    return { fileSaved: false, fileError: error.message };
  }
}

export function syncVocabularyFile(filename) {
  return withVocabulary(async () => synchronize(await vocabularyState(), filename));
}

export function registerVocabularySync() {
  let running;
  function run() {
    running ??= backup().catch(error => {
      console.error('Megaku: Không đặt được lịch đồng bộ từ vựng.', error);
    }).finally(() => { running = undefined; });
    return running;
  }

  async function backup() {
    const next = Date.now() + refreshInterval;
    try {
      const { fileSaved, fileError } = await syncVocabularyFile();
      if (!fileSaved) console.warn('Megaku: Chưa đồng bộ được kho từ.', fileError);
    } catch (error) {
      console.error('Megaku: Không đồng bộ được từ vựng.', error);
    } finally {
      await chrome.alarms.create(backupAlarm, { when: next });
    }
  }

  chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === backupAlarm) return run(); });
  chrome.runtime.onInstalled.addListener(run);
  chrome.runtime.onStartup.addListener(run);
}
