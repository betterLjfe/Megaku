import { backupFolder, isVocabularyFolder, vocabularyFolderPath } from '../shared/backup-folder.js';

export function setupFolderAccess(request) {
  const folderButton = document.getElementById('backupFolder');
  const renewButton = document.getElementById('renewBackupAccess');
  const backupStatus = document.getElementById('backupStatus');
  const folderSetup = document.getElementById('folderSetup');
  const setupStatus = document.getElementById('folderSetupStatus');
  document.getElementById('folderSetupPath').textContent = vocabularyFolderPath;
  async function refreshFolderSetup() {
    try {
      const folder = await backupFolder();
      folderSetup.hidden = Boolean(folder &&
        await folder.queryPermission({ mode: 'readwrite' }) === 'granted' &&
        await isVocabularyFolder(folder));
    } catch {
      folderSetup.hidden = false;
    }
  }
  void refreshFolderSetup();
  window.addEventListener('focus', () => { void refreshFolderSetup(); });

  backupStatus.textContent = `Thư mục gợi ý: ${vocabularyFolderPath}.`;
  async function syncFolder(folder) {
    const vocabularyResult = await request('sync-vocabulary-file');
    const preferencesResult = await request('sync-preferences-file');
    const fileSaved = vocabularyResult.fileSaved && preferencesResult.fileSaved;
    const fileError = [vocabularyResult.fileError, preferencesResult.fileError].filter(Boolean).join(' ');
    backupStatus.textContent = fileSaved
      ? `Đã đồng bộ với JSON trong ${folder.name}.`
      : `Chưa ghi được JSON. ${fileError}`;
    renewButton.hidden = await folder.queryPermission({ mode: 'readwrite' }) === 'granted';
    setupStatus.textContent = backupStatus.textContent;
    await refreshFolderSetup();
  }

  folderButton.hidden = typeof window.showDirectoryPicker !== 'function';
  if (folderButton.hidden) {
    document.getElementById('grantFolderAccess').disabled = true;
    setupStatus.textContent = 'This browser does not support folder access. Open this page in Chrome.';
  }
  if (!folderButton.hidden) {
    let selectedFolder;
    void backupFolder().then(async folder => {
      if (!folder) return;
      selectedFolder = folder;
      const writable = await folder.queryPermission({ mode: 'readwrite' }) === 'granted';
      renewButton.hidden = writable;
      if (!writable) {
        backupStatus.textContent = `Cấp lại quyền ghi cho ${folder.name}.`;
        return;
      }
      backupStatus.textContent = await isVocabularyFolder(folder)
        ? `Megaku ghi JSON vào ${folder.name}.`
        : `Chọn đúng thư mục ${folder.name}.`;
    }).catch(error => { backupStatus.textContent = error.message; });
    const chooseFolder = async () => {
      setupStatus.textContent = 'Opening folder picker...';
      try {
        const folder = await window.showDirectoryPicker({ mode: 'readwrite', id: 'megaku-vocabulary', startIn: 'desktop' });
        if (!await isVocabularyFolder(folder)) throw new Error(`Chọn đúng thư mục ${folder.name}.`);
        await backupFolder(folder);
        selectedFolder = folder;
        await syncFolder(folder);
      } catch (error) {
        if (error.name !== 'AbortError') {
          backupStatus.textContent = error.message;
          setupStatus.textContent = `${error.name}: ${error.message}`;
          console.error('Megaku: Folder access', error);
        }
      }
    };
    folderButton.onclick = chooseFolder;
    document.getElementById('grantFolderAccess').onclick = chooseFolder;
    renewButton.onclick = async () => {
      const folder = selectedFolder;
      if (!folder) return;
      try {
        const permission = await folder.requestPermission({ mode: 'readwrite' });
        if (permission === 'granted') await syncFolder(folder);
        else backupStatus.textContent = `Chrome chưa cấp quyền ghi vào ${folder.name}.`;
      } catch (error) {
        backupStatus.textContent = error.message;
        setupStatus.textContent = error.message;
      }
    };
  }

}
