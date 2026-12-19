import { writableVocabularyFolder } from '../shared/backup-folder.js';
import { validateVocabularyRows } from '../shared/vocabulary.js';

let capture;

const datedFile = /^megaku(?:-word)?-(\d{8})\.json$/;

async function existingFile(folder, filename) {
  try {
    return await (await folder.getFileHandle(filename)).getFile();
  } catch (error) {
    if (error.name === 'NotFoundError') return null;
    throw error;
  }
}

async function revision(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function readVocabularyFile(today) {
  const date = today.match(datedFile)?.[1];
  if (!date) throw new Error('Tên tệp từ vựng không hợp lệ.');
  const folder = await writableVocabularyFolder();
  let filename = today;
  let file = await existingFile(folder, filename);
  if (!file?.size) {
    const candidates = [];
    for await (const name of folder.keys()) {
      const candidate = name.match(datedFile)?.[1];
      if (name !== today && candidate && candidate <= date) candidates.push({ name, date: candidate });
    }
    candidates.sort((left, right) => right.date.localeCompare(left.date) || right.name.localeCompare(left.name));
    for (const candidate of candidates) {
      const previous = await existingFile(folder, candidate.name);
      if (!previous?.size) continue;
      filename = candidate.name;
      file = previous;
      break;
    }
  }
  if (!file?.size) {
    const response = await fetch(chrome.runtime.getURL('localstorage/megaku-20261209.json'));
    if (!response.ok) throw new Error('Cannot read bundled vocabulary');
    return { filename: null, date: '', rows: validateVocabularyRows(await response.json()) };
  }
  const text = await file.text();
  try {
    return { filename, date: filename.match(datedFile)[1], revision: await revision(text), rows: validateVocabularyRows(JSON.parse(text)) };
  } catch (error) {
    throw new Error(`Không đọc được ${filename}. ${error.message}`);
  }
}

async function checkSource(folder, source) {
  const file = await existingFile(folder, source.filename);
  if (!file || await revision(await file.text()) !== source.revision) {
    throw new Error('File từ vựng vừa thay đổi trên đĩa. Megaku sẽ đọc lại ở lần đồng bộ tiếp theo.');
  }
}

async function checkVocabularyWrite(folder, filename, source) {
  if (!source) return;
  await checkSource(folder, source);
  if (filename !== source.filename && (await existingFile(folder, filename))?.size) {
    throw new Error(`Tệp ${filename} vừa được tạo. Megaku sẽ đọc lại ở lần đồng bộ tiếp theo.`);
  }
}

async function writeVocabularyFile(filename, rows, source) {
  if (!datedFile.test(filename) && filename !== 'megaku-word.json') throw new Error('Tên tệp từ vựng không hợp lệ.');
  const folder = await writableVocabularyFolder();
  await checkVocabularyWrite(folder, filename, source);
  const file = await folder.getFileHandle(filename, { create: true });
  const writer = await file.createWritable();
  try {
    await writer.write(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }));
    await checkVocabularyWrite(folder, filename, source);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

function release() {
  if (!capture) return;
  capture.stream.getTracks().forEach(track => track.stop());
  void capture.context.close();
  capture = undefined;
}

async function prepare(streamId, withImage) {
  release();
  const constraints = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } };
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: constraints,
    video: withImage && constraints
  });
  const context = new AudioContext();
  capture = { stream, context };
  context.createMediaStreamSource(stream).connect(context.destination);
  void context.resume().catch(() => { });
}

async function still(crop) {
  const video = document.createElement('video');
  video.muted = true;
  video.srcObject = capture.stream;
  try {
    await video.play();
    const x = Math.round(crop.left * video.videoWidth);
    const y = Math.round(crop.top * video.videoHeight);
    const width = Math.round(crop.width * video.videoWidth);
    const height = Math.round(crop.height * video.videoHeight);
    if (width <= 0 || height <= 0) throw new Error('Không thấy khung hình video.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(video, x, y, width, height, 0, 0, width, height);
    return { data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1], mimeType: 'image/jpeg' };
  } finally {
    video.srcObject = null;
  }
}

function start(duration) {
  if (!capture) throw new Error('Chưa mở được luồng ghi của tab.');
  const stream = new MediaStream(capture.stream.getAudioTracks());
  const mimeTypes = ['audio/webm;codecs=opus', 'audio/webm'];
  const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw new Error('Trình duyệt không hỗ trợ định dạng ghi WebM.');
  const containerType = mimeType.split(';')[0];
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks = [];
  const done = new Promise(resolve => {
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => resolve(new Blob(chunks, { type: containerType }));
    recorder.onerror = () => resolve(null);
  });
  recorder.start();
  const timer = duration && setTimeout(() => {
    if (recorder.state === 'recording') recorder.stop();
  }, duration);
  capture.stop = () => { if (recorder.state === 'recording') recorder.stop(); };
  capture.done = done.then(async blob => {
    clearTimeout(timer);
    if (!blob?.size) return null;
    const reader = new FileReader();
    const data = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error('Không đọc được clip vừa ghi.'));
      reader.readAsDataURL(blob);
    });
    return { data, mimeType: containerType };
  });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab || message.destination !== 'recorder') return;
  (async () => {
    switch (message.type) {
      case 'read-vocabulary-file': return readVocabularyFile(message.filename);
      case 'write-vocabulary-file': return writeVocabularyFile(message.filename, message.rows, message.source);
      case 'prepare': return prepare(message.streamId, message.withImage);
      case 'still': return still(message.crop);
      case 'stop': return capture?.stop?.();
      case 'start': return start(message.duration);
      case 'finish': return capture?.done;
      case 'release':
        capture?.stop?.();
        release();
        return;
    }
  })().then(value => respond({ value }), error => respond({ error: error.message }));
  return true;
});
