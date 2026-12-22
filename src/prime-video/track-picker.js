(() => {
  function create(root, { live, getVideo, getLanguage, onTrack, onStatus, updateRenderedWords }) {
    const file = root.querySelector('#file');
    const tracks = root.querySelector('#primeTracks');
    const clear = root.querySelector('#clear');
    const exportButton = root.querySelector('#exportSrt');
    const offset = root.querySelector('#offset');
    const status = root.querySelector('#trackStatus');
    const preview = root.querySelector('#preview');
    const list = root.querySelector('#cues');
    let loaded;
    let request = 0;
    let latestCatalog;
    let activeCatalog;
    let previousCatalog;
    let choices = [];
    let started = false;
    let manual = false;
    let loading = false;
    let attempt;
    const youtube = location.hostname === 'www.youtube.com';
    let youtubeData;
    let nextLookup = 0;

    const liveHint = 'Bật CC trên trình phát để ghi từng câu hoặc nạp tệp phụ đề để xem toàn bộ.';
    function setStatus(text) {
      if (status.textContent === text) return;
      status.textContent = text;
      onStatus();
    }

    function setTrack(track) {
      loaded = track;
      offset.value = '0';
      preview.hidden = !track;
      clear.hidden = !track;
      exportButton.hidden = !track;
      list.replaceChildren();
      setStatus(track
        ? `Đã nạp ${track.cues.length} câu · ${track.label}`
        : live ? liveHint : 'Đang chờ tệp phụ đề từ Prime. Bạn cũng có thể chọn tệp trên máy.');
      onTrack(track);
      if (preview.open && track) preview.ontoggle();
    }

    function reset(samePage = false) {
      ++request;
      youtubeData = undefined;
      nextLookup = 0;
      previousCatalog = samePage ? activeCatalog || previousCatalog : undefined;
      activeCatalog = undefined;
      attempt = undefined;
      manual = loading = false;
      choices = [];
      tracks.replaceChildren();
      tracks.hidden = true;
      tracks.disabled = false;
      file.value = '';
      file.disabled = false;
      setTrack(null);
      if (started && !samePage) document.dispatchEvent(new Event('megaku:request-prime-tracks'));
    }

    function languageCode(value) {
      try {
        return Intl.getCanonicalLocales(value.replaceAll('_', '-'))[0];
      } catch {
        return '';
      }
    }

    function start() {
      if (youtube) return setStatus('Đang tìm phụ đề YouTube…');
      if (live) return setStatus(liveHint);
      started = true;
      document.dispatchEvent(new Event('megaku:request-prime-tracks'));
    }

    document.addEventListener('megaku:prime-tracks', event => {
      if (typeof event.detail !== 'string' || event.detail.length > 1_000_000) return;
      try {
        const data = JSON.parse(event.detail);
        if (data.page !== MegakuEpisodePage() || !Number.isSafeInteger(data.number) || !Array.isArray(data.tracks)) return;
        if (latestCatalog && (data.number < latestCatalog.number ||
            (data.number === latestCatalog.number && data.page === latestCatalog.page))) return;
        latestCatalog = data;
        if (started) onStatus();
      } catch {
        // Ignore malformed messages from the player page.
      }
    });

    function youtubeId() {
      return location.pathname === '/watch' ? new URLSearchParams(location.search).get('v')
        : location.pathname.split('/')[2];
    }

    function youtubeUrl(value) {
      const url = new URL(value);
      if (url.origin !== location.origin || url.pathname !== '/api/timedtext' ||
          url.searchParams.get('v') !== youtubeId() || url.username || url.password) return;
      url.searchParams.set('fmt', 'json3');
      return url;
    }

    if (youtube) document.addEventListener('megaku:youtube', event => {
      if (manual || loaded || typeof event.detail !== 'string' || event.detail.length > 5000000) return;
      try {
        const data = JSON.parse(event.detail);
        if (!data.id || data.id !== youtubeId()) return;
        if (Array.isArray(data.events)) {
          youtubeData = data;
          if (!loading) onStatus();
        } else if (!choices.length && Array.isArray(data.tracks)) {
          choices = data.tracks.slice(0, 150).filter(track =>
            typeof track.label === 'string' && typeof track.language === 'string' && youtubeUrl(track.url));
          if (!choices.length) return;
          tracks.replaceChildren(new Option('Chọn phụ đề YouTube', ''),
            ...choices.map((track, index) => new Option(track.label, String(index))));
          tracks.hidden = false;
          const index = choices.indexOf(data.tracks[data.index]);
          tracks.value = String(index < 0 ? 0 : index);
          onStatus();
        }
      } catch { /* Ignore invalid page messages. */ }
    });

    function preloadYoutube() {
      if (manual || loaded || loading || !youtubeId()) return;
      if (!choices.length && !youtubeData && Date.now() >= nextLookup) {
        nextLookup = Date.now() + 3000;
        document.dispatchEvent(new Event('megaku:youtube-request'));
        if (!choices.length && !youtubeData) setStatus('Chưa thấy phụ đề YouTube. ' + liveHint);
      }
      if (youtubeData) {
        const data = youtubeData;
        youtubeData = undefined;
        void load('YouTube · ' + (data.language || 'CC'), () => youtubeCues(data.events));
      } else if (!attempt && choices.length) {
        attempt = true;
        void loadYoutube(choices[tracks.value]);
      }
    }

    function youtubeCues(events) {
      const cues = [];
      for (const event of events || []) {
        const start = event.tStartMs / 1000;
        const end = start + event.dDurationMs / 1000;
        const text = event.segs?.map(segment => segment.utf8).join('').trim();
        if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        const previous = cues.at(-1);
        if (previous && previous.end > start && previous.start < start) previous.end = start;
        cues.push({ start, end, text });
      }
      if (!cues.length) throw new Error('YouTube chưa trả về phụ đề. Hãy bật CC gốc.');
      return cues;
    }

    function loadYoutube(track) {
      return load(track.label, async () => {
        const url = youtubeUrl(track.url);
        if (!url) throw new Error('Video đã thay đổi.');
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
        const text = response.ok ? await response.text() : '';
        if (!text.trim()) throw new Error('Hãy bật CC gốc trên YouTube để lấy phụ đề.');
        return youtubeCues(JSON.parse(text).events);
      });
    }

    function preload() {
      if (youtube) return preloadYoutube();
      if (!started || latestCatalog?.page !== MegakuEpisodePage()) return;
      if (previousCatalog && (latestCatalog.number <= previousCatalog.number ||
          (latestCatalog.episode && latestCatalog.episode === previousCatalog.episode))) return;
      if (activeCatalog?.episode && latestCatalog.episode && activeCatalog.episode !== latestCatalog.episode) return;

      if (activeCatalog !== latestCatalog) {
        const selectedUrl = choices[tracks.value]?.url;
        activeCatalog = latestCatalog;
        choices = activeCatalog.tracks.filter(track =>
          typeof track?.url === 'string' && track.url.startsWith('https://') &&
          typeof track.language === 'string' && typeof track.label === 'string');
        tracks.replaceChildren(new Option('Chọn tệp từ Prime', ''), ...choices.map((track, index) => new Option(track.label, String(index))));
        const selected = choices.findIndex(track => track.url === selectedUrl);
        tracks.value = selected >= 0 ? String(selected) : '';
        tracks.hidden = !choices.length;
      }
      if (loaded || loading || manual) return;
      const preferred = languageCode(getLanguage());
      const key = `${activeCatalog.number}:${preferred}`;
      if (attempt === key) return;
      attempt = key;
      const index = choices.findIndex(track => languageCode(track.language) === preferred);
      const best = index >= 0 ? index : choices.findIndex(track => languageCode(track.language).split('-')[0] === preferred.split('-')[0]);
      if (best < 0) {
        setStatus(choices.length ? 'Chọn ngôn ngữ có sẵn trong bảng CC hoặc nạp tệp trên máy.'
          : 'Prime chưa cung cấp tệp phụ đề cho video này. Bạn có thể nạp tệp trên máy.');
        return;
      }
      tracks.value = String(best);
      void loadPrime(choices[best]);
    }

    async function load(label, read, local = false) {
      const current = ++request;
      const page = MegakuEpisodePage();
      const isCurrent = () => {
        getVideo();
        return request === current && MegakuEpisodePage() === page;
      };
      loading = tracks.disabled = true;
      file.disabled = local;
      setStatus(local ? 'Đang đọc tệp phụ đề…' : youtube ? 'Đang tải phụ đề YouTube…' : 'Đang tải toàn bộ tệp phụ đề từ Prime…');
      try {
        const text = await read();
        if (isCurrent()) setTrack({ label, cues: Array.isArray(text) ? text : MegakuSubtitles.parse(text) });
      } catch (error) {
        if (isCurrent()) {
          if (!local && !loaded) tracks.value = '';
          setStatus(local ? error.message : `${error.message} Có thể chọn lại track hoặc nạp tệp trên máy.`);
        }
      } finally {
        if (request === current) {
          loading = tracks.disabled = file.disabled = false;
          onStatus();
        }
      }
    }

    function loadPrime(track) {
      return load(track.label, async () => {
        const reply = await chrome.runtime.sendMessage({ destination: 'background', type: 'download-subtitles', url: track.url });
        if (reply?.error) throw new Error(reply.error);
        return reply?.value || '';
      });
    }

    tracks.onchange = () => {
      const track = choices[tracks.value];
      if (!track) return;
      manual = true;
      if (youtube) return loadYoutube(track);
      void loadPrime(track);
    };
    file.onchange = () => {
      const selected = file.files[0];
      file.value = '';
      if (!selected || !getVideo()) return;
      manual = true;
      tracks.value = '';
      return load(selected.name, () => {
        if (selected.size > 5_000_000) throw new Error('Tệp phụ đề lớn hơn 5 MB.');
        return selected.text();
      }, true);
    };

    clear.onclick = () => {
      ++request;
      manual = true;
      loading = tracks.disabled = file.disabled = false;
      tracks.value = '';
      setTrack(null);
      setStatus(live ? liveHint : 'Chọn tệp phụ đề từ Prime hoặc từ máy.');
    };
    exportButton.onclick = () => {
      if (!loaded) return;
      const data = MegakuSubtitles.exportSrt(loaded.cues, Number(offset.value) || 0);
      const url = URL.createObjectURL(new Blob([data], { type: 'application/x-subrip;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'megaku-subtitles.srt';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
    preview.ontoggle = () => {
      if (!preview.open || !loaded || list.childElementCount) return;
      const rows = document.createDocumentFragment();
      for (const cue of loaded.cues) {
        const item = document.createElement('li');
        const jump = document.createElement('button');
        const time = Math.floor(cue.start);
        const minutes = String(Math.floor(time / 60)).padStart(2, '0');
        const seconds = String(time % 60).padStart(2, '0');
        const words = document.createElement('span');
        updateRenderedWords(words, cue.text, cue.ruby);
        jump.append(`${minutes}:${seconds}  `, words);
        jump.onclick = () => {
          const video = getVideo();
          if (video) video.currentTime = Math.max(0, cue.start + (Number(offset.value) || 0));
        };
        item.append(jump);
        rows.append(item);
      }
      list.replaceChildren(rows);
    };

    function refreshList() {
      if (!preview.open) {
        if (list.childElementCount) list.replaceChildren();
        return;
      }
      if (!list.childElementCount) return preview.ontoggle();
      for (let index = 0; index < list.children.length; index++) {
        const words = list.children[index].firstElementChild.lastElementChild;
        updateRenderedWords(words, loaded.cues[index].text, loaded.cues[index].ruby);
      }
    }

    function hasNextEpisode() {
      return Boolean(activeCatalog?.episode && latestCatalog?.episode &&
        latestCatalog.episode !== activeCatalog.episode && latestCatalog.page === MegakuEpisodePage());
    }

    return { start, preload, reset, refreshList, hasNextEpisode, getStatus: () => status.textContent };
  }

  globalThis.MegakuTrackPicker = { create };
})();
