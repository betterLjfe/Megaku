import { normalizeWord, vocabularyIndex, vocabularyLabels as labels } from '../shared/vocabulary.js';
import { backupFolder, isVocabularyFolder, vocabularyFolderPath } from '../shared/backup-folder.js';

const formatCount = new Intl.NumberFormat('vi-VN');
const pageSize = 48;

export function setupVocabularyPanel(stored, request) {
  const input = document.getElementById('words');
  const exportButton = document.getElementById('exportWords');
  const status = document.getElementById('wordStatus');
  const folderButton = document.getElementById('backupFolder');
  const renewButton = document.getElementById('renewBackupAccess');
  const backupStatus = document.getElementById('backupStatus');
  backupStatus.textContent = `Thư mục ghi JSON của Megaku là ${vocabularyFolderPath}.`;
  const chart = document.getElementById('wordChart');
  const total = document.getElementById('wordTotal');
  const episodeNote = document.getElementById('episodeWordStatus');
  const listTitle = document.getElementById('wordListTitle');
  const search = document.getElementById('wordSearch');
  const list = document.getElementById('wordList');
  const pagination = document.getElementById('wordPagination');
  const pageLabel = document.getElementById('wordPage');
  const previous = document.getElementById('previousWords');
  const next = document.getElementById('nextWords');
  let words;
  let groups;
  let episode;
  let episodeRequest = 0;
  let selected = 'new';
  let page = 0;

  const rows = Object.entries(labels).map(([state, label]) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    const name = document.createElement('span');
    const meter = document.createElement('meter');
    const value = document.createElement('span');
    name.textContent = label;
    button.type = 'button';
    meter.className = state;
    meter.setAttribute('aria-hidden', 'true');
    button.onclick = () => {
      if (selected === state) return;
      selected = state;
      page = 0;
      renderChart();
    };
    button.append(name, meter, value);
    row.append(button);
    chart.append(row);
    return { state, button, meter, value };
  });

  function render(data) {
    words = vocabularyIndex([], data.vocabulary).words;
    groups = new Map(Object.keys(labels).map(key => [key, []]));
    for (const [word, state] of words) groups.get(state)?.push(word);
    total.textContent = `${formatCount.format(words.size)} dạng từ đã lưu`;
    exportButton.disabled = !data.vocabularyRows?.length;
    renderChart();
  }

  function renderChart() {
    for (const { state, button, meter, value } of rows) {
      const isEpisode = state === 'new';
      const count = isEpisode ? episode?.newCount : groups.get(state).length;
      const maximum = isEpisode ? episode?.total : words.size;
      button.setAttribute('aria-pressed', String(selected === state));
      meter.max = maximum || 1;
      meter.value = count ?? 0;
      meter.hidden = count === undefined;
      value.textContent = count === undefined ? '—' : isEpisode
        ? `${formatCount.format(count)}/${formatCount.format(maximum)}`
        : formatCount.format(count);
    }
    renderList();
  }

  function renderList() {
    const isEpisode = selected === 'new';
    const source = isEpisode ? episode?.newWords || [] : groups.get(selected);
    const term = normalizeWord(search.value);
    const matches = term ? source.filter(word => word.includes(term)) : source;
    const pages = Math.max(1, Math.ceil(matches.length / pageSize));
    page = Math.min(page, pages - 1);
    listTitle.textContent = isEpisode ? 'Chưa gặp trong tập' : labels[selected];
    if (isEpisode && !episode) episodeNote.textContent = 'Mở tập phim trên Prime Video và chờ tệp phụ đề để xem từ chưa gặp.';
    else if (!matches.length) episodeNote.textContent = term ? 'Không tìm thấy từ phù hợp.' : 'Danh sách này chưa có từ.';
    else episodeNote.textContent = isEpisode && episode.title
      ? `${formatCount.format(matches.length)} dạng từ · ${episode.title}`
      : `${formatCount.format(matches.length)} dạng từ`;
    list.replaceChildren(...matches.slice(page * pageSize, (page + 1) * pageSize).map(word => {
      const item = document.createElement('li');
      item.textContent = word;
      return item;
    }));
    pagination.hidden = pages === 1;
    previous.disabled = page === 0;
    next.disabled = page + 1 === pages;
    pageLabel.textContent = `${formatCount.format(page + 1)}/${formatCount.format(pages)}`;
  }

  async function refreshEpisode() {
    const current = ++episodeRequest;
    const latest = await request('episode-vocabulary').catch(() => null);
    if (current !== episodeRequest) return;
    if (selected === 'new' && (latest?.page !== episode?.page || latest?.track !== episode?.track)) page = 0;
    episode = latest;
    renderChart();
  }

  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.disabled = true;
    try {
      if (file.size > 15_000_000) throw new Error('Tệp JSON lớn hơn 15 MB.');
      const { count, fileSaved, fileError } = await request('import-vocabulary', { rows: JSON.parse(await file.text()) });
      status.textContent = `Đã nhập ${formatCount.format(count)} mục từ vựng.`;
      if (count) status.textContent += fileSaved ? ' Đã đồng bộ JSON.' : ` Chưa ghi được JSON. ${fileError}`;
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? 'Tệp JSON không hợp lệ.' : error.message;
    } finally {
      input.disabled = false;
      input.value = '';
    }
  };

  async function syncFolder(folder) {
    const { fileSaved, fileError } = await request('sync-vocabulary-file');
    backupStatus.textContent = fileSaved
      ? `Đã đồng bộ với JSON trong ${vocabularyFolderPath}.`
      : `Chưa ghi được JSON. ${fileError}`;
    renewButton.hidden = await folder.queryPermission({ mode: 'readwrite' }) === 'granted';
  }

  folderButton.hidden = typeof window.showDirectoryPicker !== 'function';
  if (!folderButton.hidden) {
    let selectedFolder;
    void backupFolder().then(async folder => {
      if (!folder) return;
      selectedFolder = folder;
      const writable = await folder.queryPermission({ mode: 'readwrite' }) === 'granted';
      renewButton.hidden = writable;
      if (!writable) {
        backupStatus.textContent = `Cấp lại quyền ghi cho ${vocabularyFolderPath}.`;
        return;
      }
      backupStatus.textContent = await isVocabularyFolder(folder)
        ? `Megaku ghi JSON vào ${vocabularyFolderPath}.`
        : `Chọn đúng thư mục ${vocabularyFolderPath}.`;
    }).catch(error => { backupStatus.textContent = error.message; });
    folderButton.onclick = async () => {
      try {
        const folder = await window.showDirectoryPicker({ mode: 'readwrite', id: 'megaku-vocabulary', startIn: 'desktop' });
        if (!await isVocabularyFolder(folder)) throw new Error(`Chọn đúng thư mục ${vocabularyFolderPath}.`);
        await backupFolder(folder);
        selectedFolder = folder;
        await syncFolder(folder);
      } catch (error) {
        if (error.name !== 'AbortError') backupStatus.textContent = error.message;
      }
    };
    renewButton.onclick = async () => {
      const folder = selectedFolder;
      if (!folder) return;
      try {
        const permission = await folder.requestPermission({ mode: 'readwrite' });
        if (permission === 'granted') await syncFolder(folder);
        else backupStatus.textContent = `Chrome chưa cấp quyền ghi vào ${folder.name}.`;
      } catch (error) {
        backupStatus.textContent = error.message;
      }
    };
  }

  search.oninput = () => { page = 0; renderList(); };
  previous.onclick = () => { page--; renderList(); };
  next.onclick = () => { page++; renderList(); };
  exportButton.onclick = async () => {
    exportButton.disabled = true;
    try {
      const { fileSaved, fileError } = await request('export-vocabulary-file');
      status.textContent = fileSaved
        ? `Đã ghi megaku-word.json vào ${vocabularyFolderPath}.`
        : `Chưa xuất được JSON. ${fileError}`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      exportButton.disabled = false;
    }
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.vocabulary || changes.vocabularyRows)) {
      void chrome.storage.local.get(['vocabulary', 'vocabularyRows']).then(render);
    }
  });
  render(stored);
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id === chrome.runtime.id && message.destination === 'options' &&
        message.type === 'episode-vocabulary-changed') void refreshEpisode();
  });
  chrome.tabs.onActivated.addListener(() => { void refreshEpisode(); });
  chrome.tabs.onRemoved.addListener(() => { void refreshEpisode(); });
  chrome.tabs.onUpdated.addListener((_id, change) => {
    if (change.status || change.discarded) void refreshEpisode();
  });
  window.addEventListener('focus', refreshEpisode);
  void refreshEpisode();
}
