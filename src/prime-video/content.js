(async () => {
  const { episodeVocabulary, normalizeWord, subtitleWords, vocabularyIndex, yomitanEpisode, yomitanWords } = await import(chrome.runtime.getURL('src/shared/vocabulary.js'));
  const live = MegakuLiveCaptions.create(location.hostname);
  const primeHost = /(^|\.)primevideo\.com$/.test(location.hostname);
  const primePlayer = '#dv-web-player, .atvwebplayersdk-player-container';
  const playerSession = crypto.randomUUID();
  let loadedTrack;
  let trackRevision = 0;
  let replay;
  let toastTimer;
  let activeVideo;
  let episodeVideo;
  let activeSource;
  let activePage;
  let captionKey;
  let captionPosition;
  let captionDrag;
  let segmenterLanguage;
  let segmenter;
  let vocabulary;
  let annotationRevision = 0;
  let episodeCounts = null;
  let parsedTrack = new Map();
  let parseRequest = 0;
  let analysisError = '';
  let language = 'ja';
  const clocks = new WeakMap();
  let clockVideo;
  let clockTrack;
  let clockOffset;
  let lastSubtitleUpdate;
  let wordPointer;
  const wordTargets = new WeakMap();
  const wordShortcuts = {
    KeyZ: 'learning', KeyX: 'remembered', KeyC: 'mature', KeyV: 'ignored'
  };

  const host = document.createElement('div');
  host.id = 'megaku-player-controls';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; position: fixed; display: flex; flex-direction: column; align-items: flex-end; pointer-events: none; z-index: 2147483647; top: 76px; right: 20px; font: 14px/1.45 system-ui; color: #f4f7f5; }
      [hidden] { display: none !important; }
      button, input, select { font: inherit; }
      button { cursor: pointer; color: inherit; background: #1d3029; border: 1px solid #607a6d; border-radius: 8px; padding: 5px 9px; }
      button:hover { background: #2b4b3d; }
      #toggle, .panel { pointer-events: auto; }
      .panel, .notice { box-sizing: border-box; padding: 9px 10px; font: 13px/1.35 system-ui; background: #17211e; border: 1px solid #607a6d; border-radius: 10px; max-width: min(340px, 85vw); margin-top: 6px; }
      .notice { overflow-wrap: anywhere; }
      .panel { width: min(314px, 85vw); flex: none; max-height: calc(100dvh - 160px); overflow: auto; scrollbar-gutter: stable; color-scheme: dark; accent-color: #9ac7bf; }
      .panel, #cues { scrollbar-width: thin; scrollbar-color: #607a6d transparent; }
      .panel > * { margin: 5px 0; }
      .row, .actions, .check { display: flex; align-items: center; gap: 6px; }
      .row { justify-content: space-between; flex-wrap: wrap; }
      .check input { margin: 0; }
      .actions:not(:has(button:not([hidden]))) { display: none; }
      .actions button { flex: 1; padding: 3px 6px; }
      #offset { padding: 3px 6px; border-radius: 6px; border: 1px solid #49635a; background: #21332e; text-align: right; }
      #offset:disabled { color: #a8bdb6; }
      #placement { flex: 1; min-width: 0; width: 0; }
      .file-picker { position: relative; }
      .file-picker input { position: absolute; width: 1px; height: 1px; opacity: 0; }
      .file-picker label { display: inline-block; padding: 4px 8px; border: 1px solid #607a6d; border-radius: 8px; background: #1d3029; cursor: pointer; font-size: 13px; }
      .file-picker input:enabled + label:hover { background: #2b4b3d; }
      .file-picker input:focus-visible + label { outline: 2px solid #63e79a; outline-offset: 2px; }
      .file-picker input:disabled + label { opacity: .55; cursor: default; }
      #trackStatus { overflow-wrap: anywhere; }
      #episodeVocabulary { color: #d7e7dd; font-size: 13px; }
      input[type=number] { width: 72px; }
      select { max-width: 100%; color: #eef4f2; background: #253330; border: 1px solid #70857e; border-radius: 6px; padding: 3px 6px; }
      .panel :focus-visible { outline: 2px solid #a8d6cf; outline-offset: 2px; }
      #measurement { color: #a8d6cf; font-size: 12px; }
      summary { cursor: pointer; }
      .appearance { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 8px; padding: 7px; margin: 4px 0; border-radius: 7px; background: #101a17; border: 1px solid #354b43; }
      .appearance label { display: grid; gap: 2px; color: #c6d9d2; font-size: 12px; }
      .appearance :is(input:not([type=range]), select) { box-sizing: border-box; width: 100%; min-width: 0; height: 25px; background: #21332e; color: #eef4f2; border: 1px solid #49635a; border-radius: 7px; padding: 1px 5px; }
      .appearance input[type=color] { cursor: pointer; padding: 3px; }
      .appearance input::-webkit-color-swatch-wrapper { padding: 0; }
      .appearance input::-webkit-color-swatch { border: none; border-radius: 4px; }
      .appearance .opacity { grid-column: 1 / -1; grid-template-columns: 1fr auto; }
      .opacity span { color: #a8d6cf; font-variant-numeric: tabular-nums; }
      .opacity input { grid-column: 1 / -1; width: 100%; margin: 0; cursor: pointer; }
      #toggle { opacity: .45; padding: 4px 8px; }
      #toggle:hover, #toggle:focus-visible, #toggle[aria-expanded=true] { opacity: 1; }
      #toggle[data-needs-file=true] { opacity: 1; }
      .new, .learning, .remembered, .ignored { text-decoration-line: underline; text-decoration-thickness: .10em; text-underline-offset: .15em; }
      .new { text-decoration-color: #ff646b; }
      .learning { text-decoration-color: #ffd75b; }
      .remembered { text-decoration-color: #63e79a; }
      .ignored { text-decoration-color: #b0c4d2; }
      #cues { margin: 4px 0 0; padding: 0; max-height: min(34vh, 280px); overflow: auto; contain: inline-size; list-style: none; }
      #cues button { box-sizing: border-box; width: 100%; white-space: normal; overflow-wrap: anywhere; text-align: left; background: transparent; border: 0; }
      #cues button:hover { background: #2b4b3d; }
    </style>
    <button id="toggle" title="Phụ đề Megaku" aria-expanded="false" hidden>CC</button>
    <div class="panel" hidden>
      <div id="trackStatus" role="status"></div>
      <select id="primeTracks" aria-label="Tệp phụ đề" hidden></select>
      <div class="file-picker">
        <input id="file" type="file" accept=".srt,.vtt,.ttml,.ttml2,.dfxp,.xml">
        <label for="file">Nạp tệp phụ đề</label>
      </div>
      <label class="row">Độ trễ (giây) <input id="offset" type="number" step="0.001" value="0"></label>
      <div class="row">
        <label class="check"><input id="catchPrime" type="checkbox"> Tự đồng bộ CC</label>
        <output id="measurement"></output>
      </div>
      <div class="actions">
        <button id="clear" type="button" hidden>Bỏ track</button>
        <button id="exportSrt" type="button" hidden>Xuất SRT</button>
      </div>
      <label class="check"><input id="annotate" type="checkbox" checked> Gạch chân từ vựng</label>
      <label class="row">Vị trí phụ đề <select id="placement">
        <option value="bottom">Mép dưới khung phim</option><option value="top">Mép trên khung phim</option>
        <option value="custom">Vị trí tự chọn</option><option value="panel">Trong bảng CC</option>
        <option value="off">Ẩn Megaku, dùng phụ đề gốc</option>
      </select></label>
      <details><summary>Giao diện phụ đề</summary>
        <div class="appearance">
          <label>Cỡ chữ (px) <input id="captionSize" type="number" min="12" max="60" placeholder="Tự động"></label>
          <label>Phông chữ <select id="captionFont"></select></label>
          <label>Màu chữ <input id="captionColor" type="color" value="#ffffff"></label>
          <label>Màu nền <input id="captionBackgroundColor" type="color" value="#111111"></label>
          <label class="opacity">Độ đậm nền <span id="opacityValue"></span><input id="captionBackground" type="range" min="0" max="100" value="85"></label>
        </div>
      </details>
      <slot name="caption"></slot>
      <details><summary>Phím tắt</summary>
        <div>Ctrl + Z =&gt; <span class="learning">Vàng</span> (đang học)</div>
        <div>Ctrl + X =&gt; <span class="remembered">Xanh lá</span> (đã học)</div>
        <div>Ctrl + C =&gt; Nhớ vĩnh viễn</div>
        <div>Ctrl + V =&gt; <span class="ignored">Địa danh, tên riêng</span></div>
      </details>
      <div id="episodeVocabulary" role="status" hidden></div>
      <button id="openMegaku" type="button">Mở Megaku</button>
      <details id="preview" hidden><summary>Danh sách câu phụ đề</summary><ol id="cues"></ol></details>
    </div>
    <div class="notice" role="status" hidden></div>`;
  const toggle = shadow.querySelector('#toggle');
  const panel = shadow.querySelector('.panel');
  const offset = shadow.querySelector('#offset');
  const annotate = shadow.querySelector('#annotate');
  const placement = shadow.querySelector('#placement');
  const notice = shadow.querySelector('.notice');
  // Light DOM lets dictionary extensions inspect the text under the pointer.
  const captionBox = document.createElement('div');
  captionBox.className = 'megaku-caption';
  captionBox.slot = 'caption';
  captionBox.hidden = true;
  const captionHandle = document.createElement('button');
  captionHandle.className = 'megaku-caption-handle';
  captionHandle.type = 'button';
  captionHandle.title = 'Kéo để di chuyển phụ đề';
  captionHandle.setAttribute('aria-label', 'Di chuyển phụ đề bằng cách kéo hoặc dùng phím mũi tên');
  captionHandle.textContent = '⠿';
  const captionCopy = document.createElement('div');
  const captionText = document.createElement('span');
  captionText.className = 'megaku-caption-text';
  captionCopy.append(captionText);
  captionBox.append(captionHandle, captionCopy);
  const episodeSummary = shadow.querySelector('#episodeVocabulary');
  const formatCount = new Intl.NumberFormat('vi-VN');
  const trackPicker = MegakuTrackPicker.create(shadow, {
    getVideo: () => {
      syncVideo();
      return activeVideo;
    },
    getLanguage: () => language,
    live: Boolean(live),
    onStatus: () => queueMicrotask(refresh),
    onTrack: track => {
      loadedTrack = track;
      trackRevision++;
      captionKey = undefined;
      void parseEpisode();
      queueMicrotask(refresh);
    },
    updateRenderedWords
  });



  async function loadVocabulary() {
    const stored = await chrome.storage.local.get(['vocabulary', 'settings']);
    const previousLanguage = language;
    vocabulary = vocabularyIndex([], stored.vocabulary);
    language = stored.settings?.language || 'ja';
    captionKey = undefined;
    trackPicker.refreshList();
    if (loadedTrack && previousLanguage !== language) void parseEpisode();
    else renderEpisodeVocabulary();
  }

  function renderEpisodeVocabulary() {
    annotationRevision++;
    const previous = episodeCounts;
    const japanese = language.split('-')[0] === 'ja';
    episodeCounts = loadedTrack && vocabulary && (!japanese || parsedTrack.size)
      ? japanese ? yomitanEpisode(parsedTrack, vocabulary) : episodeVocabulary(loadedTrack.cues, vocabulary, language)
      : null;
    episodeSummary.hidden = !episodeCounts && !analysisError;
    episodeSummary.textContent = episodeCounts?.total
      ? `Chưa gặp: ${formatCount.format(episodeCounts.newCount)}/${formatCount.format(episodeCounts.total)}`
      : episodeCounts ? 'Track phụ đề này không có từ để đối chiếu.' : analysisError;
    if (previous || episodeCounts) {
      void chrome.runtime.sendMessage({ destination: 'options', type: 'episode-vocabulary-changed' }).catch(() => { });
    }
  }

  async function parseEpisode() {
    const request = ++parseRequest;
    const track = loadedTrack;
    parsedTrack = new Map();
    analysisError = track ? 'Đang phân tích phụ đề bằng Yomitan…' : '';
    renderEpisodeVocabulary();
    if (!track || language.split('-')[0] !== 'ja') {
      analysisError = '';
      renderEpisodeVocabulary();
      return;
    }
    const texts = [...new Set(track.cues.map(cue => cue.text))];
    const parsed = new Map();
    try {
      for (let offset = 0; offset < texts.length; offset += 40) {
        const batch = texts.slice(offset, offset + 40);
        const reply = await chrome.runtime.sendMessage({ destination: 'background', type: 'tokenize-subtitles', texts: batch });
        if (request !== parseRequest) return;
        if (reply?.error) throw new Error(reply.error);
        if (!Array.isArray(reply?.value) || reply.value.length !== batch.length) throw new Error('Yomitan trả thiếu kết quả.');
        for (const result of reply.value) {
          if (!Number.isInteger(result.index) || !batch[result.index] || !Array.isArray(result.content)) throw new Error('Yomitan trả dữ liệu không hợp lệ.');
          parsed.set(batch[result.index], result.content);
        }
      }
      if (parsed.size !== texts.length) throw new Error('Yomitan trả thiếu kết quả.');
      parsedTrack = parsed;
      analysisError = '';
    } catch (error) {
      if (request !== parseRequest) return;
      analysisError = `${error.message} Nạp lại tệp phụ đề để thử lại.`;
    }
    captionKey = undefined;
    trackPicker.refreshList();
    renderEpisodeVocabulary();
    refresh();
  }

  function video() {
    const candidates = [...document.querySelectorAll('video')].flatMap(element => {
      const player = element.closest(primePlayer);
      if ((live ? !live.accepts(element) : !primeHost && !player) || element.readyState < 1 || getComputedStyle(element).visibility === 'hidden') return [];
      const rect = element.getBoundingClientRect();
      const width = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
      const height = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
      if (width <= 0 || height <= 0) return [];
      return [{ element, player: Boolean(player), fullscreen: Boolean(document.fullscreenElement?.contains(element)), area: width * height }];
    });
    return candidates.sort((left, right) => Number(right.fullscreen) - Number(left.fullscreen) ||
      Number(right.player) - Number(left.player) || right.area - left.area)[0]?.element ?? null;
  }

  function subtitle(element, includeRecent = false) {
    if (!element) return null;
    if (!loadedTrack) return live?.current(element, includeRecent) || null;
    return MegakuSubtitles.current(loadedTrack.cues, element.currentTime, Number(offset.value) || 0, includeRecent);
  }

  function updateClock() {
    const delay = Number(offset.value) || 0;
    if (clockVideo === activeVideo && clockTrack === loadedTrack && clockOffset === delay) return;
    if (clockVideo && clockVideo !== activeVideo) clocks.get(clockVideo)?.setCues([]);
    clockVideo = activeVideo;
    clockTrack = loadedTrack;
    clockOffset = delay;
    if (!clockVideo) return;
    let clock = clocks.get(clockVideo);
    if (!clock && clockTrack) {
      const element = clockVideo;
      clock = MegakuSubtitles.createClock(element, () => {
        if (activeVideo === element) refresh(true);
      });
      clocks.set(element, clock);
    }
    clock?.setCues(clockTrack?.cues || [], delay);
  }

  function syncVideo() {
    const element = video();
    const source = element?.currentSrc || element?.srcObject;
    const page = MegakuEpisodePage();
    const changedPage = page !== activePage;
    const changedEpisode = changedPage ||
      (episodeVideo && element && (element !== episodeVideo || (source && activeSource && source !== activeSource)));
    if (element === activeVideo && !changedEpisode) {
      if (source) activeSource = source;
      return;
    }
    live?.reset();
    activeVideo?.removeAttribute('data-megaku-subtitles');
    activeVideo = element;
    activePage = page;
    if (changedEpisode) {
      episodeVideo = element;
      activeSource = source;
      panel.hidden = true;
      trackPicker.reset(!changedPage);
    } else if (element) {
      episodeVideo = element;
      if (source) activeSource = source;
    }
    queueMicrotask(refresh);
  }

  function mount() {
    const fullscreen = document.fullscreenElement;
    const parent = fullscreen && fullscreen !== activeVideo ? fullscreen : document.documentElement;
    if (host.parentNode !== parent) parent.append(host);
    const captionParent = placement.value === 'panel' ? host : parent;
    if (captionBox.parentNode !== captionParent) captionParent.append(captionBox);
  }

  function renderCaption(cue, showHandle) {
    const text = cue?.text || '';
    captionBox.hidden = !text && !showHandle && !captionDrag;
    captionCopy.hidden = !text;
    captionHandle.hidden = placement.value === 'panel';
    captionText.lang = language;
    const key = JSON.stringify([text, cue?.ruby, language, annotate.checked]);
    if (key === captionKey) return;
    captionKey = key;
    updateRenderedWords(captionText, text, cue?.ruby);
  }

  function captionBounds() {
    const rect = activeVideo.getBoundingClientRect();
    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    return { left, top, width: Math.min(innerWidth, rect.right) - left, height: Math.min(innerHeight, rect.bottom) - top };
  }

  function annotatedParts(text) {
    if (!text || !vocabulary) return [{ segment: text, status: null }];
    const japanese = language.split('-')[0] === 'ja';
    const parsed = parsedTrack.get(text);
    if (japanese && !parsed) return [{ segment: text, status: null }];
    return Array.from(japanese ? yomitanWords(parsed, vocabulary)
      : subtitleWords(text, vocabulary, new Intl.Segmenter(language, { granularity: 'word' })));
  }

  function renderWords(text, captionLanguage = language) {
    if (!text) return document.createTextNode(text);
    const isJapanese = captionLanguage.split('-')[0] === 'ja';
    const parsed = parsedTrack.get(text);
    if (isJapanese && !parsed) return document.createTextNode(text);
    if (segmenterLanguage !== captionLanguage) {
      segmenterLanguage = captionLanguage;
      segmenter = new Intl.Segmenter(captionLanguage, { granularity: 'word' });
    }
    const fragment = document.createDocumentFragment();
    for (const { segment, status, forms } of isJapanese ? yomitanWords(parsed, vocabulary) : subtitleWords(text, vocabulary, segmenter)) {
      if (!status) {
        fragment.append(segment);
        continue;
      }
      const word = document.createElement('span');
      if (annotate.checked) word.className = status;
      word.textContent = segment;
      const lemma = forms?.find(form => vocabulary.words.has(normalizeWord(form))) ?? forms?.[0];
      wordTargets.set(word, { surface: segment, lemma });
      fragment.append(word);
    }
    return fragment;
  }

  function refresh(cueChanged = false) {
    syncVideo();
    syncCatch();
    updateClock();
    toggle.hidden = !activeVideo;
    if (!activeVideo) panel.hidden = true;
    toggle.dataset.needsFile = String(!loadedTrack && panel.hidden);
    toggle.setAttribute('aria-label', 'Phụ đề Megaku');
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    const where = placement.value;
    const inPanel = where === 'panel';
    captionBox.dataset.placement = where;
    const cue = subtitle(activeVideo);
    const showMegaku = Boolean(activeVideo && (loadedTrack || cue) && document.fullscreenElement !== activeVideo &&
      where !== 'off' && (!inPanel || !panel.hidden));
    if (activeVideo || !notice.hidden) mount();
    renderCaption(showMegaku ? cue : null, showMegaku && !inPanel && !panel.hidden);
    positionCaption();
    document.documentElement.toggleAttribute('data-megaku-subtitles', showMegaku);
    activeVideo?.toggleAttribute('data-megaku-subtitles', showMegaku);
    if (activeVideo) trackPicker.preload();
    const update = JSON.stringify([Boolean(activeVideo), trackRevision, clockOffset, trackPicker.getStatus(), cue]);
    if (cueChanged || update !== lastSubtitleUpdate) {
      lastSubtitleUpdate = update;
      void chrome.runtime.sendMessage({ destination: 'options', type: 'subtitle-changed' }).catch(() => { });
    }
  }

  function snapshot() {
    syncVideo();
    const element = activeVideo;
    if (!element) throw new Error('Mở video rồi thử lại.');
    if (!loadedTrack && !subtitle(element, true)) {
      panel.hidden = false;
      refresh();
      throw new Error(live ? 'Bật CC và ghi khi câu đang hiện hoặc nạp tệp phụ đề.'
        : 'Chờ Megaku tải tệp phụ đề hoặc chọn tệp trong bảng CC trước khi ghi câu.');
    }
    const cue = subtitle(element, true);
    const rect = element.getBoundingClientRect();
    const left = Math.max(0, rect.left) / innerWidth;
    const top = Math.max(0, rect.top) / innerHeight;
    return {
      title: playbackTitle(),
      url: location.href, time: element.currentTime, rate: element.playbackRate, language,
      sentence: cue?.text || '',
      annotate: annotate.checked,
      sentenceParts: cue ? (vocabulary && !parsedTrack.has(cue.text)
        ? Array.from(subtitleWords(cue.text, vocabulary, new Intl.Segmenter(language, { granularity: 'word' })))
        : annotatedParts(cue.text)) : undefined,
      target: parsedTrack.has(cue?.text)
        ? yomitanWords(parsedTrack.get(cue.text), vocabulary).find(part => part.status === 'new' || part.status === 'learning')?.segment || ''
        : undefined,
      cue: Number.isFinite(cue?.start) ? { start: cue.start, end: cue.end ?? null } : null,
      frame: { left, top, width: Math.min(1, rect.right / innerWidth) - left, height: Math.min(1, rect.bottom / innerHeight) - top }
    };
  }

  async function seek(start, url) {
    const element = video();
    if (!element || MegakuEpisodePage() !== MegakuEpisodePage(url)) throw new Error('Video đã thay đổi.');
    replay = { element, wasPaused: element.paused };
    element.pause();
    if (Math.abs(element.currentTime - start) < 0.1) return;
    if (!Array.from({ length: element.seekable.length }, (_, index) => index)
      .some(index => start >= element.seekable.start(index) && start <= element.seekable.end(index))) return;
    await new Promise((resolve, reject) => {
      const finish = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => {
        element.removeEventListener('seeked', finish);
        reject(new Error('Trình phát không tua kịp để ghi đoạn này.'));
      }, 2500);
      element.addEventListener('seeked', finish, { once: true });
      try {
        element.currentTime = start;
      } catch (error) {
        clearTimeout(timer);
        element.removeEventListener('seeked', finish);
        reject(error);
      }
    });
  }

  function showNotice(text, duration) {
    clearTimeout(toastTimer);
    notice.textContent = text;
    notice.hidden = false;
    mount();
    if (duration) toastTimer = setTimeout(() => { notice.hidden = true; }, duration);
  }

  async function saveCaptionPreferences(preferences) {
    try {
      const reply = await chrome.runtime.sendMessage({
        destination: 'background', type: 'save-caption-preferences', ...preferences
      });
      const error = reply?.error || reply?.value?.fileError;
      if (error) console.warn('Megaku:', `Đã lưu cài đặt trong Chrome. Chưa ghi được JSON: ${error}`);
    } catch (error) {
      console.warn('Megaku:', error.message);
    }
  }

  function saveCaptionPosition() {
    void saveCaptionPreferences({ captionPlacement: 'custom', captionPosition });
  }

  function playbackTitle() { return document.querySelector('meta[property="og:title"]')?.content || document.title; }

  let seekRevision = 0;
  document.addEventListener('seeking', event => { if (event.target === activeVideo) seekRevision++; }, true);
  const revision = () => `${playerSession}:${trackRevision}`;

  function updateRenderedWords(container, text, ruby) {
    const fragment = renderWords(text);
    const nodes = fragment.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? [...fragment.childNodes] : [fragment];
    if (ruby?.length) {
      const result = document.createDocumentFragment();
      let index = 0;
      let pos = 0;
      let offset = 0;
      function appendUntil(parent, end) {
        while (pos < end && index < nodes.length) {
          const source = nodes[index];
          const value = source.textContent;
          const count = Math.min(value.length - offset, end - pos);
          const piece = source.cloneNode(false);
          piece.textContent = value.slice(offset, offset + count);
          if (wordTargets.has(source)) wordTargets.set(piece, wordTargets.get(source));
          parent.append(piece);
          pos += count;
          offset += count;
          if (offset === value.length) {
            index++;
            offset = 0;
          }
        }
      }
      for (const mark of ruby) {
        appendUntil(result, mark.start);
        const group = document.createElement('ruby');
        group.style.rubyPosition = 'over';
        appendUntil(group, mark.end);
        const reading = document.createElement('rt');
        reading.textContent = mark.reading;
        group.append(reading);
        result.append(group);
      }
      appendUntil(result, text.length);
      container.replaceChildren(result);
      return;
    }
    let current = container.firstChild;
    for (const next of nodes) {
      if (current?.nodeName === next.nodeName) {
        if (next.nodeType === Node.TEXT_NODE) {
          if (current.data !== next.data) current.data = next.data;
        } else {
          if (current.textContent !== next.textContent) current.textContent = next.textContent;
          if (current.className !== next.className) current.className = next.className;
          wordTargets.set(current, wordTargets.get(next));
        }
        current = current.nextSibling;
      } else if (current) {
        const following = current.nextSibling;
        current.replaceWith(next);
        current = following;
      } else container.append(next);
    }
    while (current) {
      const following = current.nextSibling;
      current.remove();
      current = following;
    }
  }

  function positionCaption() {
    if (!activeVideo || captionBox.hidden || placement.value === 'panel') return;
    const { left, top, width, height } = captionBounds();
    const point = placement.value === 'custom' && captionPosition || { x: 0.5, y: placement.value === 'top' ? 0.11 : 0.89 };
    captionBox.style.setProperty('--megaku-caption-width', `${Math.max(0, width - 16)}px`);
    const insetX = Math.min(width / 2, captionBox.offsetWidth / 2 + 8);
    const insetY = Math.min(height / 2, captionBox.offsetHeight / 2 + 8);
    captionBox.style.left = `${left + Math.min(width - insetX, Math.max(insetX, point.x * width))}px`;
    captionBox.style.top = `${top + Math.min(height - insetY, Math.max(insetY, point.y * height))}px`;
  }
  function moveCaption(x, y) {
    const bounds = captionBounds();
    captionPosition = {
      x: Math.min(1, Math.max(0, (x - bounds.left) / bounds.width)),
      y: Math.min(1, Math.max(0, (y - bounds.top) / bounds.height))
    };
    placement.value = 'custom';
    captionBox.dataset.placement = 'custom';
    positionCaption();
  }
  captionHandle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const rect = captionBox.getBoundingClientRect();
    captionDrag = {
      id: event.pointerId, x: event.clientX - (rect.left + rect.width / 2),
      y: event.clientY - (rect.top + rect.height / 2)
    };
    captionHandle.setPointerCapture(event.pointerId);
  });
  captionHandle.addEventListener('pointermove', event => {
    if (captionDrag?.id !== event.pointerId || !activeVideo) return;
    event.stopPropagation();
    moveCaption(event.clientX - captionDrag.x, event.clientY - captionDrag.y);
  });
  captionHandle.addEventListener('lostpointercapture', () => {
    if (!captionDrag) return;
    captionDrag = undefined;
    saveCaptionPosition();
    refresh();
  });
  captionHandle.addEventListener('click', event => event.stopPropagation());
  captionHandle.addEventListener('keydown', event => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!direction || !activeVideo) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = captionBox.getBoundingClientRect();
    moveCaption(rect.left + rect.width / 2 + direction[0] * 12, rect.top + rect.height / 2 + direction[1] * 12);
    saveCaptionPosition();
  });
  window.addEventListener('pointermove', event => { wordPointer = [event.clientX, event.clientY]; }, { capture: true, passive: true });
  window.addEventListener('pointerout', event => { if (!event.relatedTarget) wordPointer = undefined; }, { capture: true, passive: true });
  window.addEventListener('blur', () => { wordPointer = undefined; });
  window.addEventListener('keydown', async event => {
    const shortcut = wordShortcuts[event.code];
    if (!shortcut || !wordPointer || !event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
      event.isComposing || event.composedPath().some(node => node instanceof HTMLElement &&
        (node.isContentEditable || node.matches('input, textarea, select')))) return;
    let element = document.elementFromPoint(...wordPointer);
    if (element === host) element = shadow.elementFromPoint?.(...wordPointer);
    const word = wordTargets.get(element);
    if (!word) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    const status = shortcut;
    try {
      const reply = await chrome.runtime.sendMessage({ destination: 'background', type: 'set-vocabulary-status', ...word, status });
      if (reply?.value?.count !== 1) throw new Error(reply?.error || 'Megaku chưa xác nhận thay đổi.');
      if (!reply.value.fileSaved) console.warn('Megaku: JSON', reply.value.fileError);

    } catch (error) { console.warn('Megaku: Không lưu được từ vựng.', error.message); }
  }, true);

  void chrome.runtime.sendMessage({ destination: 'background', type: 'initialize-local-data' })
    .then(initial => { if (initial?.error) console.warn('Megaku:', initial.error); })
    .catch(error => console.warn('Megaku:', error.message));
  await loadVocabulary();
  const stored = await chrome.storage.local.get(['captionPlacement', 'captionStyle', 'captionPosition', 'catchPrime']);
  if (Array.from(placement.options).some(option => option.value === stored.captionPlacement)) placement.value = stored.captionPlacement;
  if (Number.isFinite(stored.captionPosition?.x) && Number.isFinite(stored.captionPosition?.y)) captionPosition = stored.captionPosition;
  const sizeInput = shadow.querySelector('#captionSize');
  const fontInput = shadow.querySelector('#captionFont');
  const { populateCaptionFonts } = await import(chrome.runtime.getURL('src/shared/caption-fonts.js'));
  populateCaptionFonts(fontInput);
  const colorInput = shadow.querySelector('#captionColor');
  const backgroundColorInput = shadow.querySelector('#captionBackgroundColor');
  const backgroundInput = shadow.querySelector('#captionBackground');
  function loadCaptionStyle(style) {
    sizeInput.value = style.size ?? '';
    fontInput.value = style.font ?? 'system-ui';
    colorInput.value = style.color ?? '#ffffff';
    backgroundColorInput.value = style.backgroundColor ?? '#111111';
    backgroundInput.value = style.background ?? 85;
    applyCaptionStyle();
  }
  function applyCaptionStyle() {
    const style = {
      size: sizeInput.value ? Math.min(60, Math.max(12, Number(sizeInput.value))) : null,
      font: fontInput.value, color: colorInput.value, backgroundColor: backgroundColorInput.value,
      background: Number(backgroundInput.value)
    };
    captionBox.style.setProperty('--caption-size', style.size ? `${style.size}px` : '');
    captionBox.style.setProperty('--caption-font', style.font);
    captionBox.style.setProperty('--caption-color', style.color);
    captionBox.style.setProperty('--caption-background-color', style.backgroundColor);
    captionBox.style.setProperty('--caption-bg', String(style.background / 100));
    shadow.querySelector('#opacityValue').textContent = style.background + '%';
    return style;
  }
  loadCaptionStyle(stored.captionStyle ?? {});
  for (const input of [sizeInput, fontInput, colorInput, backgroundColorInput, backgroundInput]) {
    input.oninput = () => { applyCaptionStyle(); positionCaption(); };
    input.onchange = () => { void saveCaptionPreferences({ captionStyle: applyCaptionStyle() }); };
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.vocabulary || changes.settings) void loadVocabulary().then(() => refresh());
    if (changes.captionStyle) { loadCaptionStyle(changes.captionStyle.newValue ?? {}); positionCaption(); }
  });
  toggle.onclick = () => { panel.hidden = !panel.hidden; refresh(); };
  placement.onchange = () => { void saveCaptionPreferences({ captionPlacement: placement.value }); refresh(); };
  annotate.onchange = () => {
    annotationRevision++; trackPicker.refreshList(); refresh();
    void chrome.runtime.sendMessage({ destination: 'options', type: 'subtitle-changed' }).catch(() => { });
  };
  offset.oninput = () => refresh();
  const catchPrime = shadow.querySelector('#catchPrime');
  const report = shadow.querySelector('#measurement');
  catchPrime.checked = stored.catchPrime !== false;
  let catchSession;
  catchPrime.onchange = () => {
    void chrome.storage.local.set({ catchPrime: catchPrime.checked });
    refresh();
  };

  function syncCatch() {
    const enabled = catchPrime.checked;
    if (catchSession && catchSession.video === activeVideo && catchSession.track === loadedTrack &&
      catchSession.enabled === enabled) return;
    if (catchSession) {
      cancelAnimationFrame(catchSession.frame);
      // The track picker resets the input itself when changing tracks.
      if (catchSession.enabled && catchSession.track === loadedTrack) offset.value = catchSession.manual;
    }
    const video = activeVideo;
    const session = catchSession = { video, track: loadedTrack, enabled, manual: offset.value };
    offset.disabled = enabled;
    report.textContent = enabled ? 'Bật CC cùng ngôn ngữ.' : '';
    if (!enabled || !video || !loadedTrack) return;
    const probe = MegakuSubtitles.measureDelay(loadedTrack.cues);
    function sample() {
      if (session !== catchSession) return;
      session.frame = requestAnimationFrame(sample);
      const root = video.closest(primePlayer) || document;
      const text = live ? live.read(video) : Array.from(root.querySelectorAll('.atvwebplayersdk-captions-text'),
        node => node.textContent).join('');
      const delay = probe(text, video.currentTime, video.paused || video.seeking || document.hidden);
      if (delay === undefined) {
        if (text && session.delay === undefined && !session.detected) {
          session.detected = true;
          report.textContent = 'Đang khớp CC…';
        }
        return;
      }
      // Keep the clock stable when Prime paints individual captions slightly late.
      if (session.delay !== undefined && Math.abs(delay - session.delay) < 0.12) return;
      session.delay = delay;
      offset.value = String(delay);
      report.textContent = 'Đã khớp · ' + (delay > 0 ? '+' : '') + delay.toFixed(3) + ' s';
      refresh();
    }
    sample();
  }
  shadow.querySelector('#openMegaku').onclick = async () => {
    const reply = await chrome.runtime.sendMessage({ destination: 'background', type: 'open-megaku' });
    if (reply?.error) console.warn('Megaku:', reply.error);
  };
  if (live || primeHost || /\/(?:gp\/video|Amazon-Video|primevideo|dp)\b/i.test(location.pathname)) {
    for (const name of ['loadedmetadata', 'play', 'emptied', 'seeking', 'seeked', 'ended']) {
      document.addEventListener(name, event => {
        if (!(event.target instanceof HTMLVideoElement)) return;
        if (event.target === activeVideo && ['seeking', 'emptied'].includes(name)) live?.reset();
        if (event.target === episodeVideo && (name === 'emptied' ||
          (name === 'loadedmetadata' && trackPicker.hasNextEpisode()))) {
          episodeVideo = null;
          activeSource = undefined;
          trackPicker.reset(MegakuEpisodePage() === activePage);
        }
        refresh();
      }, true);
    }
    document.addEventListener('fullscreenchange', () => refresh());
    document.addEventListener('visibilitychange', () => refresh());
    window.addEventListener('resize', positionCaption);
    window.navigation?.addEventListener('currententrychange', () => refresh());
    if (live) {
      document.addEventListener('yt-navigate-finish', () => refresh());
      document.addEventListener('yt-player-updated', () => refresh());
      // A reused player can become visible after both navigation and play events.
      setInterval(() => {
        if (document.hidden) return;
        if (video() !== activeVideo || activePage !== MegakuEpisodePage() ||
          (activeVideo && (!host.isConnected || activeSource !== (activeVideo.currentSrc || activeVideo.srcObject)))) {
          refresh();
        } else if (activeVideo && !loadedTrack) trackPicker.preload();
      }, 750);
      // Custom players update caption DOM independently of media events.
      setInterval(() => {
        if (!activeVideo || loadedTrack) return;
        if (!activeVideo.isConnected || activePage !== MegakuEpisodePage()) return refresh();
        if (live.changed(activeVideo)) refresh();
      }, 150);
    }
    trackPicker.start();
    refresh();
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message.destination !== 'player') return;
    (async () => {
      switch (message.type) {
        case 'snapshot': return snapshot();
        case 'dialogue-snapshot': {
          const state = snapshot();
          const delay = Number(offset.value) || 0;
          const first = loadedTrack?.cues.findIndex(cue => cue.end + delay > state.time) ?? -1;
          if (!loadedTrack || first < 0) throw new Error('Cần track phụ đề còn câu thoại để ghi.');
          const cues = loadedTrack.cues.slice(first, first + 10).map(cue => ({
            start: Math.max(0, cue.start + delay), end: cue.end + delay, text: cue.text, parsed: parsedTrack.get(cue.text),
            sentenceParts: annotate.checked ? annotatedParts(cue.text) : undefined
          }));
          const next = loadedTrack.cues[first + cues.length];
          return {
            ...state, cues, time: cues[0].start, sentence: cues[0].text,
            limit: next ? next.start + delay : null, revision: `${revision()}:${delay}`
          };
        }
        case 'dialogue-clock':
          if (!activeVideo || message.revision !== `${revision()}:${Number(offset.value) || 0}`) throw new Error('Video hoặc phụ đề đã đổi.');
          return { time: activeVideo.currentTime, ended: activeVideo.ended, paused: activeVideo.paused, seekRevision };
        case 'subtitle-state': {
          syncVideo();
          if (!activeVideo) return null;
          return {
            revision: revision(), annotationRevision, language, annotate: annotate.checked,
            title: document.title, time: activeVideo.currentTime,
            offset: Number(offset.value) || 0, label: loadedTrack?.label || '', text: subtitle(activeVideo)?.text || '',
            status: trackPicker.getStatus(),
            parts: annotatedParts(subtitle(activeVideo)?.text || ''),
            cues: message.revision === revision() && message.annotationRevision === annotationRevision
              ? undefined : (loadedTrack?.cues || []).map(cue => ({ ...cue, parts: annotatedParts(cue.text) }))
          };
        }
        case 'subtitle-jump': {
          const cue = loadedTrack?.cues[message.index];
          if (!activeVideo || !cue || message.revision !== revision()) throw new Error('Track phụ đề đã thay đổi.');
          activeVideo.currentTime = Math.max(0, cue.start + (Number(offset.value) || 0));
          return;
        }
        case 'episode-vocabulary':
          syncVideo();
          return activeVideo ? {
            counts: episodeCounts && {
              ...episodeCounts, track: loadedTrack.label, page: activePage, title: playbackTitle()
            }
          } : null;
        case 'seek': return seek(message.start, message.url);
        case 'play':
          if (!replay) throw new Error('Không còn đoạn video để phát.');
          await replay.element.play();
          return;
        case 'restore': {
          const previous = replay;
          replay = undefined;
          if (!previous) return;
          if (previous.wasPaused) previous.element.pause();
          else if (previous.element.paused) await previous.element.play();
          return;
        }
        case 'notice': return showNotice(message.text, message.duration);
      }
    })().then(value => respond({ value }), error => respond({ error: error.message }));
    return true;
  });
})();
