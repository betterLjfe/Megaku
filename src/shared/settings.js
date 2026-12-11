import { captionDefaultsFile, writableVocabularyFolder } from './backup-folder.js';

import { logStorageError } from './storage-log.js';

let writes = Promise.resolve();

export const preferenceKeys = ['settings', 'captionStyle', 'captionPlacement', 'captionPosition'];

export function saveSettings(settings) {
  return savePreferences({ settings });
}

export function savePreferences(preferences) {
  const snapshot = structuredClone(Object.fromEntries(
    preferenceKeys.filter(key => Object.hasOwn(preferences, key)).map(key => [key, preferences[key]])
  ));
  const operation = writes.then(async () => {
    await chrome.storage.local.set(snapshot);
    try {
      const folder = await writableVocabularyFolder();
      let data;
      try {
        const existing = await folder.getFileHandle(captionDefaultsFile);
        data = JSON.parse(await (await existing.getFile()).text());
      } catch (error) {
        if (error.name !== 'NotFoundError') throw error;
        const response = await fetch(chrome.runtime.getURL(`localstorage/${captionDefaultsFile}`));
        if (!response.ok) throw new Error('Cannot read bundled defaults');
        data = await response.json();
      }
      const file = await folder.getFileHandle(captionDefaultsFile, { create: true });
      const saved = await chrome.storage.local.get(preferenceKeys);
      const writer = await file.createWritable();
      try {
        await writer.write(JSON.stringify({ ...data, ...saved }, null, 2) + '\n');
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
      return { fileSaved: true };
    } catch (error) {
      await logStorageError(error).catch(() => {});
      return { fileSaved: false, fileError: error.message };
    }
  });
  writes = operation.catch(() => {});
  return operation;
}
