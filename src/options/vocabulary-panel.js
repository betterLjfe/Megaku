import { normalizeWord, vocabularyIndex, vocabularyLabels as labels } from '../shared/vocabulary.js';

const formatCount = new Intl.NumberFormat('vi-VN');
const pageSize = 48;

export function setupVocabularyPanel(stored, request) {
  const input = document.getElementById('words');
  const exportButton = document.getElementById('exportWords');
  const status = document.getElementById('wordStatus');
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

  search.oninput = () => { page = 0; renderList(); };
  previous.onclick = () => { page--; renderList(); };
  next.onclick = () => { page++; renderList(); };
  exportButton.onclick = async () => {
    exportButton.disabled = true;
    try {
      const { fileSaved, fileError } = await request('export-vocabulary-file');
      status.textContent = fileSaved
        ? `Đã ghi megaku-word.json vào thư mục đã chọn.`
        : `Chưa xuất được JSON. ${fileError}`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      exportButton.disabled = false;
    }
  };

  const dateInput = document.getElementById('journalDate');
  const journalStatus = document.getElementById('journalStatus');
  const statesByLabel = new Map();
  for (const [state, label] of Object.entries(labels)) {
    statesByLabel.set(label, state);
    journalStatus.add(new Option(label, state));
  }
  const dayFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full' });
  const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  let logEntries = stored.vocabularyLog ?? [];
  function localDay(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map(value => String(value).padStart(2, '0')).join('-');
  }
  function renderLog() {
    if (!dateInput.value) dateInput.value = localDay(new Date());
    const selectedDay = dateInput.value;
    document.getElementById('journalDay').textContent = dayFormat.format(new Date(selectedDay + 'T12:00:00'));
    const body = document.getElementById('vocabularyLog');
    const rows = document.createDocumentFragment();
    for (let index = logEntries.length - 1; index >= 0; index--) {
      const entry = logEntries[index];
      const separator = entry.indexOf('  ');
      const date = new Date(entry.slice(0, separator));
      if (localDay(date) !== selectedDay) continue;
      const detail = entry.slice(separator + 2);
      const parts = /^(.*) · ([^.]+)\. (.*)$/u.exec(detail);
      const state = statesByLabel.get(parts?.[2]);
      if (journalStatus.value && journalStatus.value !== state) continue;
      const row = document.createElement('tr');
      if (state) row.className = state;
      for (const value of [dateTimeFormat.format(date), parts?.[1] ?? detail, parts?.[2] ?? '', parts?.[3] ?? '']) {
        row.insertCell().textContent = value;
      }
      rows.append(row);
    }
    if (!rows.childElementCount) {
      const row = document.createElement('tr');
      const cell = row.insertCell();
      cell.colSpan = 4;
      cell.textContent = journalStatus.value
        ? 'Không có mục nhật ký với trạng thái này trong ngày đã chọn.'
        : 'Không có mục nhật ký cho ngày này.';
      rows.append(row);
    }
    body.replaceChildren(rows);
  }
  dateInput.onchange = renderLog;
  journalStatus.onchange = renderLog;

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.vocabularyLog) {
      logEntries = changes.vocabularyLog.newValue ?? [];
      renderLog();
    }
    if (area === 'local' && (changes.vocabulary || changes.vocabularyRows)) {
      void chrome.storage.local.get(['vocabulary', 'vocabularyRows']).then(render);
    }
  });
  renderLog();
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
