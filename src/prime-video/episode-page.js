globalThis.MegakuEpisodePage = function (address = location.href) {
  const url = new URL(address);
  const episodeQuery = new URLSearchParams();
  for (const key of ['titleId', 'asin', 'gti', 'episodeId']) {
    if (url.searchParams.has(key)) episodeQuery.set(key, url.searchParams.get(key));
  }
  const query = episodeQuery.toString();
  return `${url.origin}${url.pathname.replace(/\/$/, '')}${query ? `?${query}` : ''}`;
};
