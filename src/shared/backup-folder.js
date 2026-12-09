export const vocabularyFolderPath = 'C:\\Users\\Vanni\\Desktop\\source\\Megaku\\localstorage';
export const captionDefaultsFile = 'megaku-caption-defaults.json';

export async function isVocabularyFolder(folder) {
  if (folder?.name.toLowerCase() !== 'localstorage') return false;
  try {
    await folder.getFileHandle(captionDefaultsFile);
    return true;
  } catch (error) {
    if (error.name === 'NotFoundError') return false;
    throw error;
  }
}

export function backupFolder(folder) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('megaku-backup', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('preferences');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction('preferences', folder ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('preferences');
      const operation = folder ? store.put(folder, 'directory') : store.get('directory');
      transaction.oncomplete = () => {
        database.close();
        resolve(folder || operation.result);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    };
  });
}

export async function writableVocabularyFolder() {
  const folder = await backupFolder();
  if (!folder) throw new Error(`Chọn thư mục ${vocabularyFolderPath} trong Từ vựng.`);
  if (await folder.queryPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error('Bấm Cấp lại quyền ghi trong mục Từ vựng.');
  }
  if (!await isVocabularyFolder(folder)) throw new Error(`Chọn đúng thư mục ${vocabularyFolderPath}.`);
  return folder;
}
