globalThis.MegakuLiveCaptions = {
  create(host) {
    const youtube = host === 'www.youtube.com';
    const netflix = host === 'www.netflix.com';
    if (!youtube && !netflix && host !== 'video.unext.jp') return null;
    const visible = MegakuSubtitles.trackVisibleCaptions();
    let sampled = '';

    function accepts(video) {
      if (youtube) return /^\/(watch|shorts|live)(\/|$)/.test(location.pathname) &&
        Boolean(video.matches('video.html5-main-video') || video.closest('#movie_player, .html5-video-player, ytd-player'));
      return !netflix || location.pathname.includes('/watch/');
    }

    function read(video) {
      const root = video.closest('.html5-video-player, .watch-video, .video-js, .shaka-video-container') || document;
      const selector = youtube ? '.ytp-caption-window-container .caption-visual-line'
        : netflix ? '.player-timedtext-text-container'
          : '.vjs-text-track-display .vjs-text-track-cue, .shaka-text-container, [data-testid="subtitle"]';
      const lines = Array.from(root.querySelectorAll(selector), node => node.innerText?.trim()).filter(Boolean);
      if (lines.length) return lines.join('\n');
      for (const track of video.textTracks) {
        if (track.mode !== 'showing' || !['captions', 'subtitles'].includes(track.kind)) continue;
        const text = Array.from(track.activeCues || [], cue =>
          cue.getCueAsHTML?.().textContent || cue.text || '').join('\n').trim();
        if (text) return text;
      }
      return '';
    }

    return {
      accepts, read,
      changed(video) {
        const text = read(video);
        if (text === sampled) return false;
        sampled = text;
        return true;
      },
      reset() { sampled = ''; visible.reset(); },
      current(video, recent) {
        visible.observe(read(video), video.currentTime);
        return visible.current(video.currentTime, recent);
      }
    };
  }
};
