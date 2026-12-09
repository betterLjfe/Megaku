import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as vocabularyModule from '../src/shared/vocabulary.js';

test('CC, trang điều hướng, Yomitan và Ctrl+Z/X/C/V hoạt động cùng nhau', async () => {
  const nodes = new Map();
  const windowEvents = new Map();
  const storageListeners = [];
  const messages = [];
  let pointed;
  class Element extends EventTarget {
    constructor(name = 'DIV') {
      super();
      this.nodeName = name.toUpperCase();
      this.nodeType = 1;
      this.children = [];
      this.style = { setProperty() {} };
      this.dataset = {};
      this.options = [];
      this.value = '';
      this.hidden = true;
      this.textContent = '';
      this.className = '';
    }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0]; }
    get firstElementChild() { return this.children[0]; }
    get lastElementChild() { return this.children.at(-1); }
    get childElementCount() { return this.children.length; }
    get nextSibling() { return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1]; }
    append(...children) {
      for (let child of children) {
        if (typeof child === 'string') child = document.createTextNode(child);
        if (child.nodeType === 11) { this.append(...[...child.children]); continue; }
        child.remove();
        child.parentNode = this;
        this.children.push(child);
      }
    }
    remove() {
      if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
      this.parentNode = null;
    }
    replaceChildren(...children) { for (const child of [...this.children]) child.remove(); this.append(...children); }
    replaceWith(next) {
      const parent = this.parentNode;
      parent.children[parent.children.indexOf(this)] = next;
      next.parentNode = parent;
      this.parentNode = null;
    }
    after(next) { this.parentNode.append(next); }
    setAttribute() {}
    removeAttribute() {}
    toggleAttribute() {}
    matches() { return false; }
    closest() { return null; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }; }
    querySelector(selector) { return nodes.get(selector); }
    querySelectorAll() { return []; }
    attachShadow() { return shadow; }
    set innerHTML(html) {
      for (const match of html.matchAll(/(id|class)="([^"]+)"/g)) {
        const element = new Element();
        for (const name of match[2].split(' ')) nodes.set((match[1] === 'id' ? '#' : '.') + name, element);
        this.append(element);
      }
      nodes.get('#placement').options = ['bottom', 'top', 'custom', 'panel', 'off'].map(value => ({ value }));
      nodes.get('#placement').value = 'bottom';
      nodes.get('#annotate').checked = true;
    }
  }
  const shadow = new Element();
  const video = new Element('video');
  video.readyState = 4;
  video.currentTime = 0.5;
  video.addTextTrack = () => Object.assign(new Element(), { addCue() {}, removeCue() {} });
  const document = new Element();
  document.documentElement = new Element();
  document.createElement = name => new Element(name);
  document.createTextNode = text => Object.assign(new Element('#text'), { nodeType: 3, data: text });
  document.createDocumentFragment = () => Object.assign(new Element(), { nodeType: 11 });
  document.querySelectorAll = () => [video];
  document.elementFromPoint = () => pointed;
  const context = {
    document, vocabularyModule, Intl, Event, console, crypto,
    Node: { DOCUMENT_FRAGMENT_NODE: 11, TEXT_NODE: 3 }, HTMLElement: Element, HTMLVideoElement: Element,
    VTTCue: class { constructor(start, end, text) { Object.assign(this, { start, end, text }); } },
    location: { hostname: 'www.primevideo.com', href: 'https://www.primevideo.com/detail/test', pathname: '/detail/test' },
    innerWidth: 800, innerHeight: 600, getComputedStyle: () => ({ visibility: 'visible' }),
    MegakuEpisodePage: () => '/detail/test', queueMicrotask, setTimeout, clearTimeout,
    chrome: {
      runtime: {
        id: 'test', onMessage: { addListener() {} },
        async sendMessage(message) {
          messages.push(message);
          if (message.type === 'tokenize-subtitles') return { value: message.texts.map((text, index) => ({
            index, content: [[{ text, headwords: [{ term: text, sources: [{ matchSource: 'term' }] }] }]]
          })) };
          return { value: { count: 1, fileSaved: false } };
        }
      },
      storage: {
        local: { async get() { return { settings: { language: 'ja' }, vocabulary: {} }; }, async set() {} },
        onChanged: { addListener(fn) { storageListeners.push(fn); } }
      }
    },
    window: { addEventListener(name, fn) { windowEvents.set(name, fn); } }
  };
  for (const file of ['subtitles', 'track-picker', 'content']) {
    const source = readFileSync(new URL('../src/prime-video/' + file + '.js', import.meta.url), 'utf8')
      .replace("await import(chrome.runtime.getURL('src/shared/vocabulary.js'))", 'vocabularyModule');
    await runInNewContext(source, context);
  }
  assert.equal(nodes.get('#toggle').hidden, false);
  nodes.get('#toggle').onclick();
  assert.equal(nodes.get('.panel').hidden, false);
  await nodes.get('#openVocabulary').onclick();
  assert.equal(messages.at(-1).type, 'open-vocabulary');
  const openSubtitles = nodes.get('#openVocabulary').parentNode.children.find(node => node.textContent === 'Phụ đề đang phát');
  await openSubtitles.onclick();
  assert.equal(messages.at(-1).type, 'open-subtitles');
  const file = nodes.get('#file');
  file.files = [{ name: 'test.srt', size: 100, text: async () => '1\n00:00:00,000 --> 00:00:02,000\n猫\n' }];
  await file.onchange();
  await new Promise(resolve => setImmediate(resolve));
  const caption = document.documentElement.children.find(node => node.className === 'megaku-caption');
  assert.ok(caption);
  pointed = caption.children[1].firstChild.firstChild;
  assert.equal(pointed.textContent, '猫');
  windowEvents.get('pointermove')({ clientX: 10, clientY: 10 });
  for (const [code, status] of [['KeyZ', 'learning'], ['KeyX', 'remembered'], ['KeyC', 'mature'], ['KeyV', 'ignored']]) {
    await windowEvents.get('keydown')({ code, ctrlKey: true, composedPath: () => [],
      preventDefault() {}, stopImmediatePropagation() {} });
    assert.equal(messages.at(-1).type, 'set-vocabulary-status');
    assert.equal(messages.at(-1).status, status);
    assert.equal(messages.at(-1).lemma, '猫');
  }
  for (const listener of storageListeners) listener({ vocabulary: {} }, 'local');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(caption.children[1].firstChild.firstChild, pointed, 'Đổi kho từ giữ nguyên phần tử dưới chuột');
  const before = messages.length;
  await windowEvents.get('keydown')({ code: 'KeyZ', ctrlKey: true, repeat: true,
    composedPath: () => [], preventDefault() {}, stopImmediatePropagation() {} });
  assert.equal(messages.length, before, 'Giữ phím chỉ đánh dấu một lần');
  const input = new Element('input');
  input.matches = () => true;
  await windowEvents.get('keydown')({ code: 'KeyZ', ctrlKey: true, composedPath: () => [input] });
  assert.equal(messages.length, before, 'Ctrl+Z trong ô nhập giữ hành vi nhập liệu');
});
