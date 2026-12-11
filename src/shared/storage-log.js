import { writableVocabularyFolder } from './backup-folder.js';

export async function logStorageError(error) {
  const { storageWriteLog = [] } = await chrome.storage.local.get(['storageWriteLog']);
  storageWriteLog.push(`${new Date().toISOString()} ${error.message}`);
  const lines = storageWriteLog.slice(-200);
  await chrome.storage.local.set({ storageWriteLog: lines });
  console.warn('Megaku: JSON', error.message);
  try {
    const folder = await writableVocabularyFolder();
    const file = await folder.getFileHandle('megaku-storage.log', { create: true });
    const writer = await file.createWritable();
    try {
      await writer.write(lines.join('\n') + '\n');
      await writer.close();
    } catch (writeError) {
      await writer.abort().catch(() => {});
      throw writeError;
    }
  } catch {
    // Keep the log in Chrome when the directory itself is unavailable.
  }
}
