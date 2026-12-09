const subtitleHosts = /(^|\.)(?:aiv-cdn\.net|aiv-delivery\.net|amazonvideo\.com|media-amazon\.com|primevideo\.com|pv-cdn\.net)$/;
const cloudfrontHosts = new Set([
  'dmqdd6hw24ucf.cloudfront.net', 'd25xi40x97liuc.cloudfront.net', 'd22qjgkvxw22r6.cloudfront.net',
  'dfz2vhpi7dg50.cloudfront.net'
]);

export async function downloadSubtitles(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
    (!subtitleHosts.test(url.hostname) && !cloudfrontHosts.has(url.hostname))) {
    throw new Error('Máy chủ tệp phụ đề Prime chưa được hỗ trợ.');
  }
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok || !response.body) throw new Error(`Prime trả về lỗi ${response.status} khi tải tệp phụ đề.`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 5_000_000) throw new Error('Tệp phụ đề lớn hơn 5 MB.');
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}
