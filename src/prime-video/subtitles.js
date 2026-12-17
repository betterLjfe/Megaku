(() => {
  function seconds(value) {
    const parts = value.replace(',', '.').split(':').map(Number);
    return parts.reduce((total, part) => total * 60 + part, 0);
  }

  function content(markup) {
    const entities = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '', rlm: '' };
    const decode = value => value.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name) => entities[name]);
    const ruby = [];
    let text = '';
    let cursor = 0;
    for (const group of markup.matchAll(/<ruby>([\s\S]*?)<\/ruby>/gi)) {
      text += decode(markup.slice(cursor, group.index));
      const body = group[1].replace(/<rp>[\s\S]*?<\/rp>/gi, '');
      let start = 0;
      for (const rt of body.matchAll(/<rt>([\s\S]*?)<\/rt>/gi)) {
        const base = decode(body.slice(start, rt.index));
        const reading = decode(rt[1]).trim();
        if (base.trim() && reading) ruby.push({ start: text.length, end: text.length + base.length, reading });
        text += base;
        start = rt.index + rt[0].length;
      }
      text += decode(body.slice(start));
      cursor = group.index + group[0].length;
    }
    text += decode(markup.slice(cursor));
    const leading = text.length - text.trimStart().length;
    text = text.trim();
    for (const mark of ruby) {
      mark.start = Math.max(0, mark.start - leading);
      mark.end = Math.min(text.length, mark.end - leading);
    }
    return ruby.length ? { text, ruby } : { text };
  }

  function parse(input) {
    if (input.trimStart().startsWith('<')) return parseTimedText(input);
    const timing = /^(\s*(?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3})\s+-->\s+((?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3})(?:\s.*)?$/;
    const cues = [];
    for (const block of input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[\t ]*\n/)) {
      const lines = block.trim().split('\n');
      if (/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) continue;
      const index = lines.findIndex(line => timing.test(line));
      if (index === -1) continue;
      const [, from, to] = lines[index].match(timing);
      const start = seconds(from);
      const end = seconds(to);
      const line = content(lines.slice(index + 1).join('\n'));
      if (line.text && Number.isFinite(start) && Number.isFinite(end) && end > start) cues.push({ start, end, ...line });
    }
    if (!cues.length) throw new Error('Không tìm thấy phụ đề hợp lệ trong tệp SRT, VTT hoặc TTML.');
    return cues.sort((left, right) => left.start - right.start);
  }

  function parseTimedText(input) {
    if (/<!DOCTYPE/i.test(input)) throw new Error('Tệp TTML không hợp lệ.');
    const doc = new DOMParser().parseFromString(input, 'application/xml');
    const root = doc.documentElement;
    if (root.localName !== 'tt') throw new Error('Tệp TTML không hợp lệ.');
    const parameter = name => root.getAttributeNS('http://www.w3.org/ns/ttml#parameter', name) || root.getAttribute(`ttp:${name}`);
    const [numerator, denominator] = (parameter('frameRateMultiplier') || '1 1').split(/\s+/).map(Number);
    const nominalRate = Number(parameter('frameRate')) || 30;
    const rate = nominalRate * numerator / denominator;
    const subFrameRate = Number(parameter('subFrameRate')) || 1;
    const tickRate = Number(parameter('tickRate')) || 1;

    function timing(value) {
      if (!value) return undefined;
      if (/^\d+:\d{2}:\d{2}(?:\.\d+)?$/.test(value)) return seconds(value);
      const frames = value.match(/^(\d+:\d{2}:\d{2}):(\d{2})(?:\.(\d+))?$/);
      if (frames) return seconds(frames[1]) + (Number(frames[2]) + Number(frames[3] || 0) / subFrameRate) / rate;
      const offset = value.match(/^(\d+(?:\.\d+)?)(ms|[hmsft])$/);
      if (offset) return Number(offset[1]) * ({ h: 3600, m: 60, s: 1, ms: 0.001, f: 1 / rate, t: 1 / tickRate }[offset[2]]);
    }

    const styles = new Map(Array.from(doc.getElementsByTagNameNS('*', 'style'), style => [style.getAttribute('xml:id'), style]));
    function role(node, seen = new Set()) {
      const direct = node.getAttributeNS('http://www.w3.org/ns/ttml#styling', 'ruby') || node.getAttribute('tts:ruby');
      if (direct) return direct;
      for (const id of (node.getAttribute('style') || '').split(/\s+/).reverse()) {
        if (!id || !styles.has(id) || seen.has(id)) continue;
        seen.add(id);
        const inherited = role(styles.get(id), seen);
        if (inherited) return inherited;
      }
    }

    function text(node) {
      if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) return node.nodeValue.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      if (node.localName === 'br') return '\n';
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = ({ container: 'ruby', text: 'rt', delimiter: 'rp' })[role(node)] || node.localName;
        const children = Array.from(node.childNodes, text).join('');
        return ['ruby', 'rt', 'rp'].includes(tag) ? '<' + tag + '>' + children + '</' + tag + '>' : children;
      }
      return '';
    }

    const cues = [];
    function collect(node, parentStart, parentEnd) {
      const start = parentStart + (timing(node.getAttribute('begin')) ?? 0);
      const endAt = timing(node.getAttribute('end'));
      const duration = timing(node.getAttribute('dur'));
      const end = Math.min(parentEnd, endAt === undefined ? Infinity : parentStart + endAt, duration === undefined ? Infinity : start + duration);
      if (node.localName === 'p') {
        const line = content(text(node).replace(/[\t\r ]+/g, ' ').replace(/ *\n */g, '\n'));
        if (line.text && Number.isFinite(start) && Number.isFinite(end) && end > start) cues.push({ start, end, ...line });
        return;
      }
      let next = start;
      const sequential = node.getAttribute('timeContainer') === 'seq';
      for (const child of node.children) {
        const childEnd = collect(child, sequential ? next : start, end);
        if (sequential && Number.isFinite(childEnd)) next = childEnd;
      }
      return end;
    }

    const body = [...root.children].find(child => child.localName === 'body');
    if (body) collect(body, 0, Infinity);
    if (!cues.length) throw new Error('Không tìm thấy câu có mốc thời gian trong track TTML.');
    return cues.sort((left, right) => left.start - right.start);
  }

  const recentSeconds = 1.2;

  function current(cues, time, offset, includeRecent = false) {
    const position = time - offset;
    const active = cues.filter(cue => cue.start <= position && cue.end > position);
    if (!active.length) {
      if (!includeRecent) return null;
      const previous = cues.reduce((latest, cue) => {
        return cue.end <= position && position - cue.end <= recentSeconds && (!latest || cue.end >= latest.end) ? cue : latest;
      }, null);
      return previous && { ...previous, start: previous.start + offset, end: previous.end + offset };
    }
    const lines = new Map(active.map(cue => [cue.text, cue]));
    let length = 0;
    const ruby = [];
    for (const cue of lines.values()) {
      for (const mark of cue.ruby || []) ruby.push({ ...mark, start: length + mark.start, end: length + mark.end });
      length += cue.text.length + 1;
    }
    return {
      start: active[0].start + offset,
      end: Math.max(...active.map(cue => cue.end)) + offset,
      text: [...lines.keys()].join('\n'),
      ...(ruby.length ? { ruby } : {})
    };
  }

  function createClock(video, onCueChange) {
    const track = video.addTextTrack('metadata');
    const cues = [];
    track.addEventListener('cuechange', onCueChange);
    return {
      setCues(entries, offset = 0) {
        track.mode = 'disabled';
        for (const cue of cues) track.removeCue(cue);
        cues.length = 0;
        for (const entry of entries) {
          const start = Math.max(0, entry.start + offset);
          const end = entry.end + offset;
          if (!Number.isFinite(end) || end <= start) continue;
          const cue = new VTTCue(start, end, entry.text);
          track.addCue(cue);
          cues.push(cue);
        }
        if (cues.length) track.mode = 'hidden';
      }
    };
  }

  function exportSrt(cues, offset = 0) {
    function timestamp(time) {
      const ms = Math.max(0, Math.round(time * 1000));
      const units = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
      return `${units.map(unit => String(unit).padStart(2, '0')).join(':')},${String(ms % 1000).padStart(3, '0')}`;
    }
    return cues.filter(cue => cue.end + offset > 0).map((cue, index) =>
      `${index + 1}\n${timestamp(cue.start + offset)} --> ${timestamp(cue.end + offset)}\n${cue.text}`
    ).join('\n\n') + '\n';
  }

  function trackVisibleCaptions() {
    let active;
    let previous;
    return {
      reset() { active = previous = undefined; },
      observe(text, time) {
        if (text === (active?.text || '')) return;
        if (active) previous = { ...active, end: time };
        active = text ? { text, start: time } : undefined;
      },
      current(time, includeRecent) {
        return active || (includeRecent && previous && time >= previous.end && time - previous.end <= recentSeconds ? previous : null);
      }
    };
  }

  function measureDelay(cues) {
    const normalize = text => text.normalize('NFKC').replace(/[\s\p{P}]/gu, '');
    const unique = new Map();
    cues.forEach(({ text, start }, i) => {
      const key = normalize(text);
      if (key.length >= 4) unique.set(key, unique.has(key) ? null : { start, number: i + 1 });
    });
    const samples = new Map();
    let last, previousTime;
    return (text, time, skip) => {
      const key = normalize(text);
      const elapsed = time - previousTime;
      previousTime = time;
      const changed = key !== last;
      last = key;
      // Ignore a caption already present on startup, resume or seek.
      if (!changed || !key || skip || !(elapsed >= 0 && elapsed < 0.25)) return;
      const cue = unique.get(key);

      if (!cue || samples.has(cue.number)) return;
      samples.set(cue.number, time - cue.start);
      // A rolling window can recover from a timeline jump mid-episode.
      if (samples.size > 11) samples.delete(samples.keys().next().value);
      const values = [...samples.values()].sort((a, b) => a - b);
      const median = list => (list[Math.floor(list.length / 2)] + list[Math.floor((list.length - 1) / 2)]) / 2;
      const center = median(values);
      const stable = values.filter(value => Math.abs(value - center) <= 0.25);
      if (stable.length < Math.max(5, Math.ceil(values.length * 0.7))) return;
      const delay = median(stable);
      return Math.abs(delay) < 0.15 ? 0 : Number(delay.toFixed(3));
    };
  }

  globalThis.MegakuSubtitles = { parse, current, createClock, exportSrt, trackVisibleCaptions, measureDelay };
})();
