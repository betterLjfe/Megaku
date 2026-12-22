import { populateCaptionFonts } from '../shared/caption-fonts.js';
import { defaults, recordingMode } from '../shared/mining.js';
import { setupVocabularyPanel } from './vocabulary-panel.js';

const get = id => document.getElementById(id);
const roles = Object.keys(defaults.fields);
const connectionStatus = get('connectionStatus');
const renderedDrafts = new Map();
const views = [...document.querySelectorAll('[data-view]')];
const links = [...document.querySelectorAll('.sidebar nav a')];

function showView() {
  const hash = location.hash.slice(1);
  const view = views.find(section => section.dataset.view === hash) ||
    views.find(section => section.dataset.view === 'vocabulary');
  for (const section of views) section.hidden = section !== view;
  for (const link of links) {
    if (link.hash === `#${view.dataset.view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = `Megaku · ${view.querySelector('h2').textContent}`;
}
window.addEventListener('hashchange', showView);
showView();

const subtitleList = get('subtitleList');
const subtitleStatus = get('subtitleStatus');
const subtitleNow = get('subtitleNow');
const subtitleFollow = get('subtitleFollow');
const subtitleFollowLabel = get('subtitleFollowLabel');
let subtitleState;
let subtitleRows = [];
let subtitleActive = [];
let subtitleLoading = false;
let subtitleUpdatePending = false;

function formatSubtitleTime(seconds) {
  const time = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(time / 3600);
  const minutes = Math.floor(time / 60) % 60;
  const parts = [minutes, time % 60].map(value => String(value).padStart(2, '0'));
  return hours ? `${hours}:${parts.join(':')}` : parts.join(':');
}

function renderSubtitleWords(element, text, parts, state) {
  element.lang = state.language || 'ja';
  if (!parts || state.annotate === false) {
    element.textContent = text;
    return;
  }
  element.replaceChildren(...parts.map(({ segment, status }) => {
    const word = document.createElement('span');
    word.textContent = segment;
    if (['new', 'learning', 'remembered', 'ignored'].includes(status)) word.className = `subtitle-word ${status}`;
    return word;
  }));
}

function showSubtitleTrack(state) {
  subtitleActive = [];
  subtitleRows = state.cues.map((cue, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const time = document.createElement('time');
    const text = document.createElement('span');
    button.type = 'button';
    time.textContent = formatSubtitleTime(cue.start + state.offset);
    renderSubtitleWords(text, cue.text, cue.parts, state);
    button.append(time, text);
    button.onclick = async () => {
      try {
        await request('subtitle-jump', { tabId: state.tabId, revision: state.revision, index });
        subtitleFollow.checked = true;
        void updateSubtitles();
      } catch (error) {
        subtitleStatus.textContent = error.message;
      }
    };
    item.append(button);
    return { cue, item, button, time };
  });
  subtitleList.replaceChildren(...subtitleRows.map(row => row.item));
}

function highlightSubtitles(state, forceFollow = false) {
  const active = [];
  for (let index = 0; index < subtitleRows.length; index++) {
    const cue = subtitleRows[index].cue;
    if (cue.start + state.offset <= state.time && cue.end + state.offset > state.time) active.push(index);
  }
  if (!forceFollow && active.join(',') === subtitleActive.join(',')) return;
  for (const index of subtitleActive) {
    if (!active.includes(index)) subtitleRows[index].button.removeAttribute('aria-current');
  }
  for (const index of active) {
    if (!subtitleActive.includes(index)) subtitleRows[index].button.setAttribute('aria-current', 'true');
  }
  subtitleActive = active;
  if (active.length && subtitleFollow.checked) {
    const item = subtitleRows[active[0]].item;
    const top = item.offsetTop - (subtitleList.clientHeight - item.offsetHeight) / 2;
    const nearby = Math.abs(top - subtitleList.scrollTop) < subtitleList.clientHeight;
    subtitleList.scrollTo({ top, behavior: nearby && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  }
}

function setSubtitleText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function resetSubtitles(message) {
  subtitleState = undefined;
  subtitleRows = [];
  subtitleActive = [];
  subtitleList.replaceChildren();
  subtitleNow.hidden = subtitleFollowLabel.hidden = true;
  setSubtitleText(subtitleNow, '');
  setSubtitleText(subtitleStatus, message);
}

async function updateSubtitles() {
  if (location.hash !== '#subtitles') return;
  if (subtitleLoading) {
    subtitleUpdatePending = true;
    return;
  }
  subtitleLoading = true;
  try {
    const state = await request('subtitle-state', {
      tabId: subtitleState?.tabId, revision: subtitleState?.revision,
      annotationRevision: subtitleState?.annotationRevision
    });
    if (!state) {
      resetSubtitles('Mở hoặc tải lại tab video rồi phát tập phim để xem phụ đề.');
      return;
    }
    if (state.cues) showSubtitleTrack(state);
    else if (subtitleState?.offset !== state.offset) {
      for (const row of subtitleRows) row.time.textContent = formatSubtitleTime(row.cue.start + state.offset);
    }
    const text = state.text || '';
    if (subtitleState?.text !== text || subtitleState?.annotationRevision !== state.annotationRevision ||
        subtitleState?.tabId !== state.tabId || subtitleState?.revision !== state.revision) {
      renderSubtitleWords(subtitleNow, text, state.parts, state);
    }
    subtitleState = state;
    subtitleNow.hidden = !subtitleRows.length && !text;
    subtitleFollowLabel.hidden = !subtitleRows.length;
    setSubtitleText(subtitleStatus, subtitleRows.length
      ? `${state.title} · ${state.label}`
      : state.status || 'Chờ Megaku tải tệp hoặc chọn phụ đề trong bảng CC trên tab video.');
    highlightSubtitles(state);
  } catch (error) {
    setSubtitleText(subtitleStatus, error.message);
  } finally {
    subtitleLoading = false;
    if (subtitleUpdatePending) {
      subtitleUpdatePending = false;
      void updateSubtitles();
    }
  }
}

subtitleFollow.onchange = () => {
  if (subtitleFollow.checked && subtitleState) {
    highlightSubtitles(subtitleState, true);
  }
};
window.addEventListener('hashchange', () => { void updateSubtitles(); });
window.addEventListener('focus', () => { void updateSubtitles(); });
chrome.tabs.onRemoved.addListener(tabId => {
  if (tabId === subtitleState?.tabId) void updateSubtitles();
});
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && message.destination === 'options' &&
      ['subtitle-changed', 'episode-vocabulary-changed'].includes(message.type)) void updateSubtitles();
});
void updateSubtitles();

async function request(type, data = {}) {
  const optionsTab = type.startsWith('subtitle-') ? await chrome.tabs.getCurrent() : null;
  const reply = await chrome.runtime.sendMessage({ destination: 'background', type, ...data, optionsTabId: optionsTab?.id });
  if (reply?.error) throw new Error(reply.error);
  return reply?.value;
}

function fill(select, values, selected, placeholder) {
  const items = values.map(value => new Option(value, value));
  if (placeholder) items.unshift(new Option(placeholder, ''));
  select.replaceChildren(...items);
  if (values.includes(selected) || placeholder) select.value = values.includes(selected) ? selected : '';
}

function mapping() {
  return Object.fromEntries(roles.map(role => [role, get(role).value]));
}

async function loadFields(previous, oldModel) {
  const model = get('model').value;
  const names = await request('fields', { model, apiKey: get('apiKey').value.trim() });
  const choose = (...aliases) => aliases.find(alias => names.includes(alias)) || '';
  const suggested = {
    sentence: choose('Sentence', 'Example Sentence', 'Front', 'Expression') || names[0],
    target: choose('Target Word', 'Vocabulary', 'Word', 'Expression'),
    media: choose('Sentence Audio', 'SentenceAudio', 'Audio', 'Back'),
    image: choose('Sentence Image', 'Image', 'Picture', 'Screenshot'),
    source: choose('Source', 'Notes', 'Back')
  };
  if (suggested.target === suggested.sentence) suggested.target = '';
  for (const role of roles) {
    const value = previous[role];
    const keep = oldModel === model && (names.includes(value) || (role !== 'sentence' && value === ''));
    fill(get(role), names, keep ? value : suggested[role],
      role === 'sentence' ? 'Chọn trường' : role === 'image' ? 'Dùng chung trường Âm thanh' : 'Bỏ qua');
  }
}

async function withConnectionStatus(action, button) {
  const inputs = [...get('settings').querySelectorAll('button, select, input')];
  inputs.forEach(input => { input.disabled = true; });
  connectionStatus.textContent = 'Đang truy vấn Anki Desktop…';
  try {
    connectionStatus.textContent = await action();
  } catch (error) {
    connectionStatus.textContent = error.message;
  } finally {
    inputs.forEach(input => { input.disabled = false; });
    button.focus();
  }
}

get('connect').onclick = () => withConnectionStatus(async () => {
  const oldModel = get('model').value;
  const oldMapping = mapping();
  const { models, decks } = await request('connect', { apiKey: get('apiKey').value.trim() });
  fill(get('deck'), decks, get('deck').value, 'Chọn bộ thẻ');
  fill(get('model'), models, oldModel);
  await loadFields(oldMapping, oldModel);
  return 'Đã kết nối. Kiểm tra bộ thẻ và các trường rồi bấm Lưu cài đặt.';
}, get('connect'));

get('model').onchange = () => withConnectionStatus(async () => {
  await loadFields({}, null);
  get('settings').requestSubmit();
  return 'Đã tải các trường của note type.';
}, get('model'));

get('settings').onsubmit = async event => {
  event.preventDefault();
  const settings = Object.fromEntries(['deck', 'model', 'apiKey', 'mode', 'language'].map(id => [id, get(id).value.trim()]));
  settings.fields = mapping();
  if (recordingMode(settings.mode) !== 'text' && !settings.fields.media) {
    connectionStatus.textContent = 'Chọn trường Âm thanh hoặc chuyển sang chế độ Chỉ phụ đề.';
    return;
  }
  try {
    const result = await request('save-settings', { settings });
    connectionStatus.textContent = result.fileError
      ? `Đã lưu trong Chrome. Chưa ghi được JSON: ${result.fileError}`
      : 'Đã lưu trong Chrome và megaku-defaults-all.json.';
  } catch (error) {
    connectionStatus.textContent = error.message;
  }
};

get('settings').addEventListener('change', event => {
  if (event.target.id !== 'model') get('settings').requestSubmit();
});

function renderDraft(draft) {
  let card = renderedDrafts.get(draft.id);
  if (!card) {
    card = get('draftTemplate').content.firstElementChild.cloneNode(true);
    renderedDrafts.set(draft.id, card);
    const sentence = card.querySelector('textarea');
    const target = card.querySelector('textarea[name="target"]');
    const send = card.querySelector('.send');
    const discard = card.querySelector('.discard');
    sentence.value = draft.sentence;
    target.value = draft.target || '';
    card.querySelector('.draft-title').textContent = `${draft.title} · ${draft.timestamp}`;
    async function run(type, data) {
      send.disabled = discard.disabled = true;
      try {
        const id = await request(type, { id: draft.id, ...data });
        get('draftStatus').textContent = id ? `Đã gửi thẻ sang Anki · ${id}` : 'Đã xóa bản nháp.';
      } catch (error) {
        card.querySelector('.draft-error').textContent = error.message;
      } finally {
        send.disabled = discard.disabled = false;
      }
    }
    send.onclick = () => sentence.reportValidity() && run('retry', { sentence: sentence.value, target: target.value });
    discard.onclick = () => run('discard');
  }
  const draftError = draft.sentence?.trim()
    ? draft.error
    : 'Megaku không đọc được câu phụ đề lúc ghi. Thêm câu vào bản nháp để gửi sang Anki.';
  card.querySelector('.draft-error').textContent = [draftError, draft.mediaError].filter(Boolean).join(' · ');
  if (draft.image && !card.querySelector('img')) {
    const image = document.createElement('img');
    image.alt = 'Khung hình đã chụp';
    image.src = `data:image/jpeg;base64,${draft.image.data}`;
    card.querySelector('.draft-error').after(image);
  }
  if (draft.media && !draft.media.mimeType?.startsWith('video/') && !card.querySelector('audio')) {
    const media = document.createElement('audio');
    media.controls = true;
    media.preload = 'none';
    media.src = `data:audio/webm;base64,${draft.media.data}`;
    (card.querySelector('img') || card.querySelector('.draft-error')).after(media);
  }
  return card;
}

const captionForm = get('captionSettings');
populateCaptionFonts(captionForm.elements.font);
function showCaptionSettings(style = {}) {
  const fields = captionForm.elements;
  fields.size.value = style.size ?? '';
  fields.font.value = style.font ?? 'system-ui';
  fields.color.value = style.color ?? '#ffffff';
  fields.backgroundColor.value = style.backgroundColor ?? '#111111';
  fields.background.value = style.background ?? 85;
}

captionForm.onsubmit = async event => {
  event.preventDefault();
  const fields = captionForm.elements;
  const captionStyle = {
    size: fields.size.value === '' ? null : fields.size.valueAsNumber,
    font: fields.font.value, color: fields.color.value,
    backgroundColor: fields.backgroundColor.value, background: fields.background.valueAsNumber
  };
  const status = get('captionStatus');
  try {
    const result = await request('save-caption-preferences', { captionStyle });
    status.textContent = result.fileSaved ? 'Đã lưu giao diện phụ đề và cập nhật megaku-defaults-all.json.'
      : `Đã lưu giao diện trong trình duyệt. Chưa ghi được JSON: ${result.fileError}`;
  } catch (error) {
    status.textContent = error.message;
  }
};

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.captionStyle) showCaptionSettings(changes.captionStyle.newValue);
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith('draft:')) continue;
    if (change.newValue) {
      const card = renderDraft(change.newValue);
      if (!card.isConnected) get('drafts').prepend(card);
      if (get('draftStatus').textContent === 'Chưa có bản nháp.') get('draftStatus').textContent = '';
    } else {
      renderedDrafts.get(change.oldValue.id)?.remove();
      renderedDrafts.delete(change.oldValue.id);
      if (!renderedDrafts.size) get('draftStatus').textContent = 'Chưa có bản nháp.';
    }
  }
});

await request('initialize-local-data').catch(error => { get('wordStatus').textContent = error.message; });
const stored = await chrome.storage.local.get();
showCaptionSettings(stored.captionStyle);
const settings = { ...defaults, ...stored.settings, fields: { ...defaults.fields, ...stored.settings?.fields } };
fill(get('deck'), [settings.deck], settings.deck);
fill(get('model'), [settings.model], settings.model);
for (const id of ['apiKey', 'language']) get(id).value = settings[id];
get('mode').value = recordingMode(settings.mode);
const fields = [...new Set(Object.values(settings.fields).filter(Boolean))];
for (const role of roles) fill(get(role), fields, settings.fields[role],
  role === 'sentence' ? 'Chọn trường' : role === 'image' ? 'Dùng chung trường Âm thanh' : 'Bỏ qua');
setupVocabularyPanel(stored, request);
const drafts = Object.entries(stored).filter(([key]) => key.startsWith('draft:')).map(([, value]) => value);
for (const draft of drafts.sort((left, right) => right.created - left.created)) get('drafts').append(renderDraft(draft));
if (!renderedDrafts.size) get('draftStatus').textContent = 'Chưa có bản nháp.';
