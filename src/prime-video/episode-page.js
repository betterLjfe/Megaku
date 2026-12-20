globalThis.MegakuEpisodeMatches = function (episode, address = location.href) {
  if (!episode) return false;
  const url = new URL(address);
  return url.pathname.split('/').includes(episode) ||
    ['episodeId', 'titleId', 'asin', 'gti'].some(key => url.searchParams.get(key) === episode);
};

globalThis.MegakuEpisodePage = function (address = location.href) {
  const url = new URL(address);
  if (url.hostname === 'www.youtube.com' && url.pathname === '/watch') {
    return url.origin + '/watch?v=' + encodeURIComponent(url.searchParams.get('v') || '');
  }
  const episodeQuery = new URLSearchParams();
  for (const key of ['titleId', 'asin', 'gti', 'episodeId']) {
    if (url.searchParams.has(key)) episodeQuery.set(key, url.searchParams.get(key));
  }
  const query = episodeQuery.toString();
  return `${url.origin}${url.pathname.replace(/\/$/, '')}${query ? `?${query}` : ''}`;
};
