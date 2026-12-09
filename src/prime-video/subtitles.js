(() => {
  function seconds(value) {
    const parts = value.replace(',', '.').split(':').map(Number);
    return parts.reduce((total, part) => total * 60 + part, 0);
  }

  function parse(input) {
    if (input.trimStart().startsWith('<')) return parseTimedText(input);
    const timing = /^(\s*(?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3})\s+-->\s+((?:\d{2,}:)?\d{2}:\d{2}[,.]\d{3})(?:\s.*)?$/;
    const entities = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '', rlm: '' };
    const cues = [];
    for (const block of input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[\t ]*\n/)) {
      const lines = block.trim().split('\n');
      if (/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) continue;
      const index = lines.findIndex(line => timing.test(line));
      if (index === -1) continue;
      const [, from, to] = lines[index].match(timing);
      const start = seconds(from);
      const end = seconds(to);
      const text = lines.slice(index + 1).join('\n').replace(/<[^>]*>/g, '')
        .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name) => entities[name]).trim();
      if (text && Number.isFinite(start) && Number.isFinite(end) && end > start) cues.push({ start, end, text });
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

    function text(node) {
      if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) return node.nodeValue;
      if (node.localName === 'br') return '\n';
      if (node.nodeType === Node.ELEMENT_NODE) return Array.from(node.childNodes, text).join('');
      return '';
    }

    const cues = [];
    function collect(node, parentStart, parentEnd) {
      const start = parentStart + (timing(node.getAttribute('begin')) ?? 0);
      const endAt = timing(node.getAttribute('end'));
      const duration = timing(node.getAttribute('dur'));
      const end = Math.min(parentEnd, endAt === undefined ? Infinity : parentStart + endAt, duration === undefined ? Infinity : start + duration);
      if (node.localName === 'p') {
        const line = text(node).replace(/[\t\r ]+/g, ' ').replace(/ *\n */g, '\n').trim();
        if (line && Number.isFinite(start) && Number.isFinite(end) && end > start) cues.push({ start, end, text: line });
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
      return previous && { start: previous.start + offset, end: previous.end + offset, text: previous.text };
    }
    return {
      start: active[0].start + offset,
      end: Math.max(...active.map(cue => cue.end)) + offset,
      text: [...new Set(active.map(cue => cue.text))].join('\n')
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

  globalThis.MegakuSubtitles = { parse, current, createClock, exportSrt, trackVisibleCaptions };
})();
