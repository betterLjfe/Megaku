(() => {
  let sequence = 0;
  let catalog;
  const fetch = window.fetch;
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  const requests = new WeakMap();

  function identify(input) {
    try {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.protocol !== 'https:' ||
          !/(^|\.)(?:primevideo\.com|amazonvideo\.com|amazon\.co\.jp|amazon\.com)$/.test(url.hostname) ||
          !/\/(?:GetVodPlaybackResources|GetPlaybackResources)\/?$/i.test(url.pathname)) return;
      return {
        page: MegakuEpisodePage(), number: ++sequence,
        episode: url.searchParams.get('titleId') || url.searchParams.get('asin') ||
          url.searchParams.get('episodeId') || url.searchParams.get('gti') || ''
      };
    } catch {
      // Leave requests that do not have a usable URL to the browser.
    }
  }

  function publish() {
    if (!catalog) return;
    const page = MegakuEpisodePage();
    if (catalog.page !== page) {
      if (!MegakuEpisodeMatches(catalog.episode)) return;
      catalog = { ...catalog, page };
    }
    document.dispatchEvent(new CustomEvent('megaku:prime-tracks', { detail: JSON.stringify(catalog) }));
  }

  function read(request, data) {
    const page = MegakuEpisodePage();
    const episode = request.episode || data?.resources?.catalogMetadataV2?.catalog?.id || data?.catalogMetadataV2?.catalog?.id || '';
    if (request.page !== page && !MegakuEpisodeMatches(episode)) return;
    if (catalog?.page === page && request.number < catalog.number) return;
    const list = data?.timedTextUrls?.result?.subtitleUrls ?? data?.subtitleUrls ??
      data?.resources?.playbackResources?.subtitleUrls;
    if (!Array.isArray(list)) return;
    const tracks = list.slice(0, 150).flatMap(track => {
      if (typeof track?.url !== 'string' || typeof track.languageCode !== 'string' || /forced/i.test(track.type || '')) return [];
      const label = typeof track.displayName === 'string' ? track.displayName : track.languageCode;
      return [{ url: track.url, language: track.languageCode, label }];
    });
    catalog = {
      ...request, page,
      episode,
      tracks
    };
    publish();
  }

  document.addEventListener('megaku:request-prime-tracks', publish);

  window.fetch = function (input, init) {
    const request = identify(input);
    const response = fetch.apply(this, arguments);
    if (request) {
      void response.then(result => {
        if (result.ok) return result.clone().json().then(data => read(request, data));
      }).catch(() => {});
    }
    return response;
  };

  XMLHttpRequest.prototype.open = function (method, url) {
    const result = open.apply(this, arguments);
    requests.set(this, identify(url));
    return result;
  };

  XMLHttpRequest.prototype.send = function () {
    const request = requests.get(this);
    if (request) {
      this.addEventListener('load', () => {
        if (requests.get(this) !== request || this.status < 200 || this.status >= 300) return;
        try {
          const data = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
          read(request, data);
        } catch {
          // Ignore non-JSON playback responses.
        }
      }, { once: true });
    }
    return send.apply(this, arguments);
  };
})();
