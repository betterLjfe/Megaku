(() => {
  function create(root, { getVideo, getLanguage, onTrack, onStatus, updateRenderedWords }) {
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
        : 'Đang chờ tệp phụ đề từ Prime. Bạn cũng có thể chọn tệp trên máy.');
      onTrack(track);
      if (preview.open && track) preview.ontoggle();
    }

    function reset(samePage = false) {
      ++request;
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
    }

    function languageCode(value) {
      try {
        return Intl.getCanonicalLocales(value.replaceAll('_', '-'))[0];
      } catch {
        return '';
      }
    }

    function start() {
      started = true;
      document.dispatchEvent(new Event('megaku:request-prime-tracks'));
    }

    document.addEventListener('megaku:prime-tracks', event => {
      if (typeof event.detail !== 'string' || event.detail.length > 1_000_000) return;
      try {
        const data = JSON.parse(event.detail);
        if (data.page !== MegakuEpisodePage() || !Number.isSafeInteger(data.number) || !Array.isArray(data.tracks)) return;
        if (latestCatalog && data.number <= latestCatalog.number) return;
        latestCatalog = data;
        if (started) onStatus();
      } catch {
        // Ignore malformed messages from the player page.
      }
    });

    function preload() {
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
      setStatus(local ? 'Đang đọc tệp phụ đề…' : 'Đang tải toàn bộ tệp phụ đề từ Prime…');
      try {
        const text = await read();
        if (isCurrent()) setTrack({ label, cues: MegakuSubtitles.parse(text) });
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
      setStatus('Chọn tệp phụ đề từ Prime hoặc từ máy.');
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

    return { start, preload, reset, refreshList, getStatus: () => status.textContent };
  }

  globalThis.MegakuTrackPicker = { create };
})();
