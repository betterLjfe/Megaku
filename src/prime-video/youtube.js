(() => {
  function publish(detail) {
    document.dispatchEvent(new CustomEvent('megaku:youtube', { detail: JSON.stringify(detail) }));
  }

  document.addEventListener('megaku:youtube-request', () => {
    const player = document.getElementById('movie_player');
    const id = location.pathname === '/watch' ? new URLSearchParams(location.search).get('v')
      : location.pathname.split('/')[2];
    if (!id) return;
    const response = [player?.getPlayerResponse?.(), document.querySelector('ytd-watch-flexy')?.playerData, window.ytInitialPlayerResponse]
      .find(item => item?.videoDetails?.videoId === id && item.captions);
    const renderer = response?.captions?.playerCaptionsTracklistRenderer;
    if (!renderer?.captionTracks?.length) return;
    const audio = renderer.audioTracks?.[renderer.defaultAudioTrackIndex ?? 0];
    const selected = player?.getVideoData?.()?.video_id === id && player.getOption?.('captions', 'track');
    const tracks = renderer.captionTracks.map(track => ({
      url: track.baseUrl, language: track.languageCode,
      label: track.name?.simpleText || track.name?.runs?.map(run => run.text).join('') || track.languageCode
    }));
    const current = renderer.captionTracks.findIndex(track => track.vssId && track.vssId === selected?.vssId);
    publish({ id, tracks, index: current >= 0 ? current : audio?.defaultCaptionTrackIndex ?? 0 });
  });

  // Keep the player's own timed text when the standalone track URL returns no data.
  let cached;
  function capture(url, data) {
    const source = new URL(url, location.href);
    if (source.origin !== location.origin || source.pathname !== '/api/timedtext' ||
        !data?.events?.length || data.events.length > 50000) return;
    const id = source.searchParams.get('v');
    if (!id) return;
    cached = { id, events: data.events, language: source.searchParams.get('tlang') || source.searchParams.get('lang') };
    publish(cached);
  }
  document.addEventListener('megaku:youtube-request', () => {
    if (cached && (new URLSearchParams(location.search).get('v') || location.pathname.split('/')[2]) === cached.id) publish(cached);
  });
  const original = window.fetch;
  window.fetch = function (input) {
    const result = original.apply(this, arguments);
    if (String(input?.url || input).includes('/api/timedtext')) {
      void result.then(async response => {
        if (response.ok) capture(response.url, await response.clone().json());
      }).catch(() => {});
    }
    return result;
  };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('loadend', () => {
      if (!this.responseURL?.includes('/api/timedtext')) return;
      try {
        capture(this.responseURL, this.responseType === 'json' ? this.response : JSON.parse(this.responseText));
      } catch { /* The player may use a non-JSON caption format. */ }
    }, { once: true });
    return send.apply(this, arguments);
  };
})();
