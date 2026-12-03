"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ReaderUI, normalizeCodexSelection } = require("../plugin/content/reader-ui.js");
const Constants = require("../plugin/content/constants.js");
const { makePaper } = require("./helpers.js");

test("fulltext toolbar uses bound Reader identity and removes both controls on disposal", async () => {
  const calls = [], ui = new ReaderUI({ openFulltext: async reader => calls.push(["open", reader.itemID]),
    openFulltextVersion: async (reader, language) => calls.push([language, reader.itemID]) });
  const reader = { tabID: "pdf-tab", itemID: 42 }, doc = new FakeDocument();
  const state = { reader, doc, domCleanups: [], destroyed: false }; ui.states.set(reader, state);
  const appended = []; ui._appendFulltextControls(state, node => appended.push(node));
  assert.equal(appended.length, 1);
  const group = appended[0], controls = group.children;
  assert.equal(group.className, "spt-fulltext-controls");
  assert.equal(group.getAttribute("role"), "group");
  assert.equal(group.getAttribute("aria-label"), "论文全文翻译");
  assert.equal(controls.length, 2); assert.deepEqual(calls, []);
  await controls[0].dispatch("click"); controls[1].value = "zh"; await controls[1].dispatch("change");
  assert.deepEqual(calls, [["open", 42], ["zh", 42]]);
  ui._disposeDOM(state); assert.equal(controls[0].listeners.size, 0); assert.equal(controls[1].listeners.size, 0);
  assert.equal(group.isConnected, false);
});

test("fulltext toolbar styles use a centered nonshrinking group and native-height controls", () => {
  const css = fs.readFileSync(path.join(__dirname, "../plugin/content/reader.css"), "utf8");
  const rule = selector => css.slice(css.indexOf(selector)).split("}")[0];
  const group = rule(".spt-fulltext-controls {");
  for (const declaration of ["display: flex", "align-items: center", "gap: 4px", "flex-shrink: 0"]) {
    assert.ok(group.includes(declaration), declaration);
  }
  const shared = rule(".spt-fulltext-controls .spt-fulltext-button,");
  assert.ok(shared.includes(".spt-fulltext-version"));
  assert.ok(shared.includes("height: 28px"));
  assert.ok(shared.includes("box-sizing: border-box"));
  assert.ok(rule(".spt-fulltext-controls .spt-fulltext-button {").includes("width: auto"));
});

class FakeElement {
  constructor(tag, namespaceURI = "http://www.w3.org/1999/xhtml") {
    this.tagName = tag;
    this.namespaceURI = namespaceURI;
    this.children = [];
    this.listeners = new Map();
    this.dataset = {};
    this.attributes = new Map();
    this.style = {};
    this.classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => this.classes.add(name)),
      remove: (...names) => names.forEach((name) => this.classes.delete(name)),
      toggle: (name, force) => {
        const active = force === undefined ? !this.classes.has(name) : Boolean(force);
        if (active) this.classes.add(name);
        else this.classes.delete(name);
        return active;
      },
      contains: (name) => this.classes.has(name)
    };
    this.isConnected = true;
    this.textContent = "";
    this.disabled = false;
    this.hidden = false;
    this.offsetWidth = 390;
    this.offsetHeight = tag === "header" ? 52 : 300;
  }
  append(...children) {
    for (const child of children) {
      child.parentNode = this;
      child.isConnected = true;
      this.children.push(child);
    }
  }
  replaceChildren(...children) {
    this.children = [];
    this.append(...children);
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    }
    this.parentNode = null;
    this.isConnected = false;
  }
  addEventListener(name, handler) { this.listeners.set(name, handler); }
  removeEventListener(name) { this.listeners.delete(name); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  querySelectorAll(selector) {
    return this.children.flatMap((child) => [
      ...(selector.startsWith(".") && String(child.className || "").split(/\s+/u).includes(selector.slice(1)) ? [child] : []),
      ...child.querySelectorAll(selector)
    ]);
  }
  focus() { this.focused = true; }
  closest(selector) { return selector === "button" && this.tagName === "button" ? this : null; }
  setPointerCapture(pointerId) { this.capturedPointerId = pointerId; }
  releasePointerCapture(pointerId) {
    if (this.capturedPointerId === pointerId) this.capturedPointerId = null;
  }
  getBoundingClientRect() {
    const numericStyle = (name, fallback) => {
      const value = Number.parseFloat(this.style[name]);
      return Number.isFinite(value) ? value : fallback;
    };
    return {
      left: numericStyle("left", 500),
      top: numericStyle("top", 56),
      width: numericStyle("width", this.offsetWidth),
      height: numericStyle("height", this.offsetHeight)
    };
  }
  async dispatch(name, event = {}) {
    const payload = Object.assign({
      target: this,
      currentTarget: this,
      button: 0,
      shiftKey: false,
      stopPropagation() { this.propagationStopped = true; },
      preventDefault() { this.defaultPrevented = true; }
    }, event);
    return this.listeners.get(name)?.(payload);
  }
}

class FakeDocument {
  constructor() {
    this.head = new FakeElement("head");
    this.body = new FakeElement("body");
    this.documentElement = { clientWidth: 900, clientHeight: 700 };
    this.listeners = new Map();
  }
  querySelector() { return null; }
  createElement(tag) { return Object.assign(new FakeElement(tag), { ownerDocument: this }); }
  createElementNS(namespaceURI, tag) { return new FakeElement(tag, namespaceURI); }
  addEventListener(name, handler) { this.listeners.set(name, handler); }
  removeEventListener(name) { this.listeners.delete(name); }
  async dispatch(name, event = {}) {
    const payload = Object.assign({
      target: this.body,
      preventDefault() { this.defaultPrevented = true; }
    }, event);
    return this.listeners.get(name)?.(payload);
  }
}

const readerStylesheet = fs.readFileSync(
  path.join(__dirname, "../plugin/content/reader.css"),
  "utf8"
);

function createSelectableTranslations() {
  const doc = new FakeDocument();
  const ui = new ReaderUI();
  const state = {};
  doc.body.append(ui._createPanel(doc, state));
  let popup;
  ui.handleSelectionPopup({
    reader: { itemID: 10 }, doc, params: {},
    append(node) { popup = node; doc.body.append(node); }
  });
  return { doc, state, nodes: [state.summaryNode, popup.children.at(-1)] };
}

test("both translations preserve native pointer selection against Reader focus cancellation", async () => {
  const { state, nodes } = createSelectableTranslations();
  for (const node of nodes) {
    let stopped = false;
    let prevented = false;
    await node.dispatch("pointerdown", {
      stopPropagation() { stopped = true; },
      preventDefault() { prevented = true; }
    });
    // Zotero 10.0.4 FocusManager would preventDefault at the window if reached.
    if (!stopped) prevented = true;
    assert.equal(prevented, false);
    assert.equal(node.tabIndex, 0);
    assert.equal(node.getAttribute("role"), "region");
    assert.ok(node.getAttribute("aria-label"));
    assert.equal(node.getAttribute("contenteditable"), null);
  }
  assert.equal(state.panelHeader.listeners.has("copy"), false);
  assert.equal(state.tabButtons.summary.listeners.has("pointerdown"), false);
});

test("copy uses only selected translation text and removes Reader annotation clipboard formats", async () => {
  const { doc, nodes } = createSelectableTranslations();
  for (const node of nodes) {
    node.textContent = "完整译文：只复制这一段\n第二行 🧠，保留剩余内容。";
    const selected = "只复制这一段\n第二行 🧠";
    const child = doc.createElement("span");
    node.append(child);
    doc.defaultView = {
      getSelection: () => ({
        isCollapsed: false, rangeCount: 1,
        getRangeAt: () => ({ startContainer: child, endContainer: child }),
        toString: () => selected
      })
    };
    const clipboard = new Map([
      ["text/plain", "PDF source text"], ["text/html", "<p>PDF annotation</p>"],
      ["application/x-zotero-annotations", "annotation metadata"]
    ]);
    let prevented = false;
    let stopped = false;
    await node.dispatch("copy", {
      clipboardData: {
        clearData() { clipboard.clear(); },
        setData(type, value) { clipboard.set(type, value); }
      },
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; }
    });
    assert.deepEqual([...clipboard], [["text/plain", selected]]);
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.match(node.textContent, /保留剩余内容/u);
  }
});

test("translation copy leaves empty, outside, cross-region, and mixed-range selections alone", async () => {
  const { doc, nodes } = createSelectableTranslations();
  const [summary, popup] = nodes;
  const inside = { startContainer: summary, endContainer: summary };
  const outside = { startContainer: popup, endContainer: popup };
  for (const ranges of [[], [outside], [{ ...inside, endContainer: popup }], [inside, outside]]) {
    doc.defaultView = {
      getSelection: () => ({
        isCollapsed: !ranges.length, rangeCount: ranges.length,
        getRangeAt: (index) => ranges[index], toString: () => "其他内容"
      })
    };
    const unexpected = () => assert.fail("must preserve native copy outside this translation");
    await summary.dispatch("copy", {
      clipboardData: { clearData: unexpected, setData: unexpected },
      preventDefault: unexpected, stopPropagation: unexpected
    });
  }
});

function createGlossaryUI(service) {
  const doc = new FakeDocument();
  const ui = new ReaderUI({ service });
  const state = {
    doc,
    reader: { itemID: 10 },
    itemID: 10,
    requestSerial: 1,
    paperStorageKey: makePaper().storageKey,
    destroyed: false
  };
  doc.body.append(ui._createPanel(doc, state));
  ui.states.set(state.reader, state);
  const terms = [
    { source: "model", normalizedSource: "model", translation: "模型" },
    { source: "policy", normalizedSource: "policy", translation: "策略" }
  ];
  ui._renderGlossary(state, terms);
  return {
    ui, state, terms,
    deleteButton: (index = 0) => state.glossaryNode.children[0].children[index].children[0].children[0]
  };
}

test("glossary delete is accessible, blocks repeated clicks, and updates the count and empty state", async () => {
  let release;
  let terms;
  const calls = [];
  const { state, deleteButton, terms: initial } = createGlossaryUI({
    async deleteGlossaryTerm(itemID, target) {
      calls.push({ itemID, ...target });
      await new Promise((resolve) => { release = resolve; });
      terms = terms.filter((term) => term.source !== target.source);
    },
    async getGlossaryForItem() { return { paper: makePaper(), entries: terms }; }
  });
  terms = initial;
  const first = deleteButton();
  assert.equal(first.textContent, "删除");
  assert.equal(first.type, "button");
  assert.equal(first.getAttribute("aria-label"), "删除术语“model”及其缓存");
  const pending = first.dispatch("click");
  assert.equal(first.disabled, true);
  await first.dispatch("click");
  assert.deepEqual(calls, [{ itemID: 10, paperStorageKey: makePaper().storageKey, source: "model" }]);
  release();
  await pending;
  assert.equal(state.glossaryCountNode.textContent, "1");
  assert.equal(state.glossaryEntries[0].source, "policy");
  const last = deleteButton().dispatch("click");
  release();
  await last;
  assert.equal(state.glossaryCountNode.textContent, "0");
  assert.equal(state.glossaryNode.textContent, "尚无已翻译术语");
});

test("failed glossary deletion keeps the term visible and enables retry", async () => {
  let failed = true;
  const { state, deleteButton } = createGlossaryUI({
    async deleteGlossaryTerm() { if (failed) throw new Error("disk full"); },
    async getGlossaryForItem() { return { paper: makePaper(), entries: [] }; }
  });
  const button = deleteButton();
  await button.dispatch("click");
  assert.equal(state.glossaryCountNode.textContent, "2");
  assert.equal(button.disabled, false);
  assert.equal(state.glossaryStatusNode.hidden, false);
  assert.equal(state.glossaryStatusNode.textContent, "删除失败，请重试。");
  failed = false;
  await button.dispatch("click");
  assert.equal(state.glossaryStatusNode.hidden, true);
  assert.equal(state.glossaryCountNode.textContent, "1");
});

test("stale glossary buttons cannot delete after a reader switch, refresh, or shutdown", async () => {
  let calls = 0;
  const service = { async deleteGlossaryTerm() { calls++; } };
  const switched = createGlossaryUI(service);
  switched.state.reader.itemID = 99;
  await switched.deleteButton().dispatch("click");
  const refreshed = createGlossaryUI(service);
  const oldButton = refreshed.deleteButton();
  refreshed.ui._renderGlossary(refreshed.state, []);
  await oldButton.dispatch("click");
  const disposed = createGlossaryUI(service);
  const detachedButton = disposed.deleteButton();
  disposed.ui.shutdown();
  await detachedButton.dispatch("click");
  assert.equal(calls, 0);
});

test("late deletion failures do not change a switched or destroyed panel", async () => {
  for (const dispose of [false, true]) {
    let reject;
    const { ui, state, deleteButton } = createGlossaryUI({
      deleteGlossaryTerm: () => new Promise((_resolve, failure) => { reject = failure; })
    });
    const statusNode = state.glossaryStatusNode;
    const pending = deleteButton().dispatch("click");
    if (dispose) ui.shutdown();
    else {
      state.itemID = 99;
      state.reader.itemID = 99;
      state.requestSerial++;
      ui._renderGlossary(state, [{ source: "new paper", translation: "另一篇论文" }]);
    }
    reject(new Error("late disk failure"));
    await pending;
    assert.equal(statusNode.hidden, true);
    assert.equal(ui.deletingTerms.size, 0);
    if (!dispose) assert.equal(state.glossaryEntries[0].source, "new paper");
  }
});

test("glossary deletion updates matching readers and rejects an earlier stale list", async () => {
  let finishOld;
  let calls = 0;
  const { ui, state, terms } = createGlossaryUI({
    async getGlossaryForItem() {
      calls++;
      if (calls === 1) return new Promise((resolve) => { finishOld = resolve; });
      return { paper: makePaper(), entries: [] };
    }
  });
  const other = createGlossaryUI({}).state;
  Object.assign(other, { reader: { itemID: 99 }, itemID: 99, paperStorageKey: "1--OTHERKEY" });
  ui.states.set(other.reader, other);
  const sibling = createGlossaryUI({}).state;
  sibling.reader.itemID = sibling.itemID = 11;
  ui.states.set(sibling.reader, sibling);
  const pending = ui._refreshGlossaryForState(state);
  ui._handleServiceEvent({ type: "glossary-deleted", paper: makePaper(), normalizedSource: "model" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  assert.equal(state.glossaryCountNode.textContent, "1");
  assert.equal(sibling.glossaryCountNode.textContent, "1");
  assert.equal(other.glossaryCountNode.textContent, "2");
  finishOld({ paper: makePaper(), entries: terms });
  await pending;
  assert.equal(state.glossaryCountNode.textContent, "1");
  assert.equal(state.glossaryEntries[0].source, "policy");
});

test("a failed deletion re-enables matching buttons after a refresh in every reader", async () => {
  let reject;
  const { ui, state, terms, deleteButton } = createGlossaryUI({
    deleteGlossaryTerm: () => new Promise((_resolve, failure) => { reject = failure; })
  });
  const sibling = createGlossaryUI({}).state;
  ui.states.set(sibling.reader, sibling);
  const pending = deleteButton().dispatch("click");
  ui._renderGlossary(state, terms.slice());
  ui._renderGlossary(sibling, terms.slice());
  assert.equal(deleteButton().disabled, true);
  assert.equal(sibling.glossaryNode.querySelectorAll(".spt-term-delete")[0].disabled, true);
  reject(new Error("disk full"));
  await pending;
  assert.equal(deleteButton().disabled, false);
  assert.equal(sibling.glossaryNode.querySelectorAll(".spt-term-delete")[0].disabled, false);
});

test("Codex selection normalization copies only text and precise PDF coordinates", () => {
  assert.deepEqual(normalizeCodexSelection({
    text: "  selected model  ",
    pageLabel: "iv",
    sortIndex: "00003|000001|00000",
    hidden: "must-not-cross",
    position: {
      pageIndex: 3,
      rects: [[10.25, 20, 30.5, 40]],
      nextPageRects: [[5, 6, 7, 8]],
      privateField: "must-not-cross"
    }
  }), {
    schemaVersion: 1,
    source: "source.pdf",
    text: "selected model",
    location: {
      coordinateSystem: "pdf-points",
      pageIndex: 3,
      pageNumber: 4,
      pageLabel: "iv",
      rects: [[10.25, 20, 30.5, 40]],
      nextPage: {
        pageIndex: 4,
        pageNumber: 5,
        rects: [[5, 6, 7, 8]]
      }
    }
  });
  assert.equal(normalizeCodexSelection({
    text: "bad",
    position: { pageIndex: 0, rects: [[0, 1, Number.NaN, 2]] }
  }), null);
  assert.equal(normalizeCodexSelection({
    text: "numeric strings are not coordinates",
    position: { pageIndex: 0, rects: [[0, 1, "2", 3]] }
  }), null);
  assert.equal(normalizeCodexSelection({ text: "", position: { pageIndex: 0, rects: [[0, 1, 2, 3]] } }), null);
});

test("disabled selection translation still offers a local-only Codex draft action", async () => {
  let cacheLookups = 0;
  let translationCalls = 0;
  let addedContext = null;
  const ui = new ReaderUI({
    service: {
      subscribe() { return () => {}; },
      async getCachedSelection() { cacheLookups++; return null; },
      async translateSelection() { translationCalls++; return null; }
    },
    getPreference(name) {
      if (name === Constants.PREFS.selectionTranslationDisabledItems) return '["10"]';
      return false;
    },
    canAddSelectionToCodex({ tabID, attachmentID }) {
      return tabID === "reader-tab-10" && attachmentID === 10;
    },
    async addSelectionToCodex(context) {
      addedContext = context;
      return { added: true, revealed: false, detached: true };
    },
    stylesheetText: readerStylesheet
  });
  const reader = { itemID: 10, tabID: "reader-tab-10" };
  let container = null;
  ui.handleSelectionPopup({
    reader,
    doc: new FakeDocument(),
    params: {
      annotation: {
        text: "model",
        pageLabel: "2",
        position: { pageIndex: 1, rects: [[1, 2, 3, 4]] }
      }
    },
    append(node) { container = node; }
  });

  assert.ok(container);
  assert.equal(container.className, "spt-selection-codex-only");
  assert.equal(cacheLookups, 0);
  assert.equal(translationCalls, 0);
  const codexButton = container.children[0].children[0];
  assert.equal(codexButton.textContent, "添加到 Agents");
  await codexButton.dispatch("click");
  assert.equal(codexButton.textContent, "已添加");
  assert.equal(container.children[0].children[1].textContent, "已加入此 PDF 的 Agents 草稿");
  assert.deepEqual(addedContext, {
    tabID: "reader-tab-10",
    attachmentID: 10,
    selection: {
      schemaVersion: 1,
      source: "source.pdf",
      text: "model",
      location: {
        coordinateSystem: "pdf-points",
        pageIndex: 1,
        pageNumber: 2,
        pageLabel: "2",
        rects: [[1, 2, 3, 4]],
        nextPage: null
      }
    }
  });
});

test("selection popup waits for a click after a cache miss when automatic mode is off", async () => {
  let calls = 0;
  let cacheLookups = 0;
  const ui = new ReaderUI({
    service: {
      subscribe() { return () => {}; },
      async getCachedSelection() {
        cacheLookups++;
        return null;
      },
      async translateSelection() {
        calls++;
        return { translation: "模型", fromCache: false };
      }
    },
    getPreference(name) {
      if (name.endsWith("autoTranslateSelection")) return false;
    },
    stylesheetText: readerStylesheet
  });
  const doc = new FakeDocument();
  const reader = { itemID: 10 };
  let container;
  ui.handleSelectionPopup({
    reader,
    doc,
    params: { annotation: { text: "model", position: { pageIndex: 1 } } },
    append(node) { container = node; }
  });
  assert.equal(calls, 0);
  const button = container.children[0];
  assert.equal(button.disabled, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cacheLookups, 1);
  assert.equal(button.disabled, false);
  await button.dispatch("click");
  assert.equal(calls, 1);
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, true);
  assert.equal(container.children[1].hidden, true);
  assert.equal(container.children[2].textContent, "翻译完成");
  assert.equal(container.children[3].textContent, "模型");
});

test("selection popup translates automatically after a cache miss when enabled", async () => {
  let calls = 0;
  let cacheLookups = 0;
  const ui = new ReaderUI({
    service: {
      subscribe() { return () => {}; },
      async getCachedSelection() {
        cacheLookups++;
        return null;
      },
      async translateSelection() {
        calls++;
        return { translation: "模型", fromCache: false };
      }
    },
    getPreference(name) {
      if (name.endsWith("autoTranslateSelection")) return true;
    },
    stylesheetText: readerStylesheet
  });
  const doc = new FakeDocument();
  const reader = { itemID: 10 };
  let container;

  ui.handleSelectionPopup({
    reader,
    doc,
    params: { annotation: { text: "model", position: { pageIndex: 1 } } },
    append(node) { container = node; }
  });
  assert.equal(calls, 0);
  await new Promise((resolve) => setImmediate(resolve));

  const [button, cacheTag, status, result] = container.children;
  assert.equal(cacheLookups, 1);
  assert.equal(calls, 1);
  assert.equal(button.hidden, true);
  assert.equal(button.disabled, true);
  assert.equal(cacheTag.hidden, true);
  assert.equal(status.textContent, "翻译完成");
  assert.equal(result.textContent, "模型");
});

test("selection popup displays a cached translation and only refreshes it after a click", async () => {
  let translationCalls = 0;
  let translationArguments;
  const ui = new ReaderUI({
    service: {
      subscribe() { return () => {}; },
      async getCachedSelection() {
        return { translation: "模型", fromCache: true };
      },
      async translateSelection(...args) {
        translationCalls++;
        translationArguments = args;
        return { translation: "新版模型", fromCache: false };
      }
    },
    getPreference(name) {
      if (name.endsWith("autoTranslateSelection")) return true;
    },
    stylesheetText: readerStylesheet
  });
  const doc = new FakeDocument();
  const reader = { itemID: 10 };
  let container;

  ui.handleSelectionPopup({
    reader,
    doc,
    params: { annotation: { text: "model", position: { pageIndex: 1 } } },
    append(node) { container = node; }
  });
  await new Promise((resolve) => setImmediate(resolve));

  const [button, cacheTag, status, result] = container.children;
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "重新翻译");
  assert.match(button.getAttribute("aria-label"), /重新翻译/u);
  assert.equal(cacheTag.hidden, false);
  assert.equal(cacheTag.textContent, "缓存");
  assert.equal(status.textContent, "");
  assert.equal(result.textContent, "模型");
  assert.equal(translationCalls, 0);

  await button.dispatch("click");

  assert.equal(translationCalls, 1);
  assert.deepEqual(translationArguments, [10, "model", 2, { forceRefresh: true }]);
  assert.equal(button.hidden, true);
  assert.equal(cacheTag.hidden, true);
  assert.equal(status.textContent, "翻译完成");
  assert.equal(result.textContent, "新版模型");
});

test("failed cached retranslation keeps the cached result visible and retryable", async () => {
  let translationCalls = 0;
  const ui = new ReaderUI({
    service: {
      subscribe() { return () => {}; },
      async getCachedSelection() {
        return { translation: "原缓存译文", fromCache: true };
      },
      async translateSelection() {
        translationCalls++;
        throw new Error("服务暂时不可用");
      }
    },
    getPreference() { return false; },
    stylesheetText: readerStylesheet
  });
  const doc = new FakeDocument();
  const reader = { itemID: 10 };
  let container;

  ui.handleSelectionPopup({
    reader,
    doc,
    params: { annotation: { text: "model", position: { pageIndex: 0 } } },
    append(node) { container = node; }
  });
  await new Promise((resolve) => setImmediate(resolve));

  const [button, cacheTag, status, result] = container.children;
  await button.dispatch("click");

  assert.equal(translationCalls, 1);
  assert.equal(cacheTag.hidden, false);
  assert.equal(result.textContent, "原缓存译文");
  assert.match(status.textContent, /重新翻译失败.*服务暂时不可用/u);
  assert.equal(status.classList.contains("spt-error"), true);
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "重新翻译");
});

test("toolbar injects separate panel, selection-translation, and screenshot buttons", async () => {
  const ui = new ReaderUI({
    service: { subscribe() { return () => {}; } },
    getPreference(name) {
      if (name.endsWith("autoOpen")) return false;
      return -1;
    },
    setPreference() {},
    stylesheetText: readerStylesheet
  });
  ui.refreshState = () => {};
  const doc = new FakeDocument();
  const reader = { itemID: 10 };
  const appended = [];

  ui.handleToolbar({ reader, doc, append: (...nodes) => appended.push(...nodes) });

  assert.equal(appended.length, 3);
  assert.equal(appended[0].tagName, "button");
  assert.equal(appended[0].children[0].tagName, "svg");
  assert.equal(appended[0].getAttribute("aria-pressed"), "false");
  assert.equal(appended[1].tagName, "button");
  assert.equal(appended[1].children[0].tagName, "svg");
  assert.equal(appended[1].getAttribute("aria-pressed"), "false");
  assert.equal(appended[1].getAttribute("aria-label"), "禁用当前论文的划线翻译");
  assert.equal(appended[2].tagName, "button");
  assert.equal(appended[2].children[0].tagName, "svg");
  assert.equal(appended[2].getAttribute("aria-pressed"), "false");
  assert.equal(appended[2].disabled, true);
  assert.equal(doc.body.children.length, 1);
  assert.equal(doc.body.children[0].tagName, "aside");
  assert.notEqual(doc.body.children[0].parentNode, appended[0]);
  assert.equal(doc.head.children[0].tagName, "style");
  assert.match(doc.head.children[0].textContent, /\.spt-panel\s*\{[\s\S]*position:\s*fixed/);

  const state = ui.states.get(reader);
  assert.equal(state.resizeHandle.tagName, "button");
  assert.equal(state.resizeHandle.getAttribute("aria-label"), "调整论文智译悬浮窗大小");
  assert.equal(state.tabButtons.summary.getAttribute("aria-selected"), "true");
  assert.equal(state.tabButtons.glossary.getAttribute("aria-selected"), "false");
  assert.equal(state.tabPanels.summary.hidden, false);
  assert.equal(state.tabPanels.glossary.hidden, true);

  await state.tabButtons.glossary.dispatch("click");
  assert.equal(state.tabButtons.summary.getAttribute("aria-selected"), "false");
  assert.equal(state.tabButtons.glossary.getAttribute("aria-selected"), "true");
  assert.equal(state.tabPanels.summary.hidden, true);
  assert.equal(state.tabPanels.glossary.hidden, false);

  await state.tabButtons.glossary.dispatch("keydown", { key: "ArrowLeft" });
  assert.equal(state.tabButtons.summary.getAttribute("aria-selected"), "true");
  assert.equal(state.tabButtons.summary.focused, true);

  await appended[0].dispatch("click");
  assert.equal(doc.body.children[0].hidden, false);
  assert.equal(appended[0].getAttribute("aria-pressed"), "true");
  assert.equal(appended[0].classList.contains("active"), true);

  await appended[0].dispatch("click");
  assert.equal(doc.body.children[0].hidden, true);
  assert.equal(appended[0].getAttribute("aria-pressed"), "false");
  assert.equal(appended[0].classList.contains("active"), false);
});

test("Reader screenshot toolbar sends clean cross-page captures only to the exact Codex tab draft", async () => {
  const captures = [
    { page: 1, data: new Uint8Array([1]) },
    { page: 2, data: new Uint8Array([2]) }
  ];
  const calls = [];
  const bridge = {
    active: false,
    canCapture() { return true; },
    isCapturing() { return this.active; },
    async capture({ doc, onProgress }) {
      this.active = true;
      onProgress("正在渲染 1 / 2");
      assert.ok(doc);
      this.active = false;
      return captures;
    },
    cancel() { this.cancelled = true; },
    shutdown() {}
  };
  const ui = new ReaderUI({
    service: { subscribe() { return () => {}; } },
    getPreference(name) {
      if (name.endsWith("autoOpen")) return false;
      return -1;
    },
    setPreference() {},
    screenshotBridge: bridge,
    canAddScreenshotToCodex({ tabID, attachmentID }) {
      return tabID === "reader-tab-10" && attachmentID === 10;
    },
    async addScreenshotsToCodex(context) {
      calls.push(context);
      return { added: context.captures.length, revealed: true };
    },
    stylesheetText: readerStylesheet
  });
  ui.refreshState = () => {};
  const doc = new FakeDocument();
  const reader = { itemID: 10, tabID: "reader-tab-10" };
  const appended = [];
  ui.handleToolbar({ reader, doc, append: (...nodes) => appended.push(...nodes) });

  const screenshotButton = appended[2];
  assert.equal(screenshotButton.disabled, false);
  assert.equal(screenshotButton.getAttribute("aria-label"), "截取 PDF 原页区域到 Agents 草稿");
  await screenshotButton.dispatch("click");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].tabID, "reader-tab-10");
  assert.equal(calls[0].attachmentID, 10);
  assert.equal(calls[0].captures, captures);
  assert.equal(screenshotButton.getAttribute("aria-pressed"), "false");
});

test("selection-translation toggle persists per PDF and blocks popup work", async () => {
  const values = new Map([
    [Constants.PREFS.selectionTranslationDisabledItems, "[]"],
    [Constants.PREFS.autoOpen, false]
  ]);
  const saved = [];
  let cacheLookups = 0;
  let translationCalls = 0;
  const ui = new ReaderUI({
    service: {
      subscribe() { return () => {}; },
      async getCachedSelection() {
        cacheLookups++;
        return null;
      },
      async translateSelection() {
        translationCalls++;
        return { translation: "不应出现", fromCache: false };
      }
    },
    getPreference(name) {
      return values.has(name) ? values.get(name) : -1;
    },
    setPreference(name, value) {
      saved.push([name, value]);
      values.set(name, value);
    },
    stylesheetText: readerStylesheet
  });
  ui.refreshState = () => {};

  const firstReader = { itemID: 10 };
  const firstButtons = [];
  ui.handleToolbar({
    reader: firstReader,
    doc: new FakeDocument(),
    append: (...nodes) => firstButtons.push(...nodes)
  });
  const firstToggle = firstButtons[1];
  await firstToggle.dispatch("click");

  assert.deepEqual(saved, [[Constants.PREFS.selectionTranslationDisabledItems, '["10"]']]);
  assert.equal(firstToggle.getAttribute("aria-pressed"), "true");
  assert.equal(firstToggle.getAttribute("aria-label"), "启用当前论文的划线翻译");
  assert.equal(firstToggle.classList.contains("active"), true);

  let popupAppends = 0;
  ui.handleSelectionPopup({
    reader: firstReader,
    doc: new FakeDocument(),
    params: { annotation: { text: "model", position: { pageIndex: 0 } } },
    append() { popupAppends++; }
  });
  assert.equal(popupAppends, 0);
  assert.equal(cacheLookups, 0);
  assert.equal(translationCalls, 0);

  const secondReader = { itemID: 10 };
  const secondButtons = [];
  ui.handleToolbar({
    reader: secondReader,
    doc: new FakeDocument(),
    append: (...nodes) => secondButtons.push(...nodes)
  });
  assert.equal(secondButtons[1].getAttribute("aria-pressed"), "true");

  const otherPaperButtons = [];
  ui.handleToolbar({
    reader: { itemID: 11 },
    doc: new FakeDocument(),
    append: (...nodes) => otherPaperButtons.push(...nodes)
  });
  assert.equal(otherPaperButtons[1].getAttribute("aria-pressed"), "false");

  await secondButtons[1].dispatch("click");
  assert.equal(values.get(Constants.PREFS.selectionTranslationDisabledItems), "[]");
  assert.equal(firstToggle.getAttribute("aria-pressed"), "false");
  assert.equal(secondButtons[1].getAttribute("aria-pressed"), "false");
  assert.equal(otherPaperButtons[1].getAttribute("aria-pressed"), "false");
});

test("abstract cache state is a tag and never mutates the translation text", async () => {
  const errors = [];
  const ui = new ReaderUI({
    service: {
      subscribe() { return () => {}; },
      async ensureSmartTags() {
        throw new Error("tag provider unavailable");
      },
      async getGlossaryForItem() {
        return {
          paper: {
            storageKey: "1--ABCDEFGH",
            attachmentID: 10,
            parentItemID: 20,
            title: "A Test Paper"
          },
          entries: []
        };
      },
      async ensureAbstract() {
        return {
          status: "translated",
          fromCache: true,
          translation: "完整摘要译文",
          paper: {
            storageKey: "1--ABCDEFGH",
            attachmentID: 10,
            parentItemID: 20,
            title: "A Test Paper"
          }
        };
      }
    },
    getPreference(name) {
      if (name.endsWith("autoOpen")) return true;
      return -1;
    },
    setPreference() {},
    stylesheetText: readerStylesheet,
    log(message) { errors.push(message); }
  });
  const doc = new FakeDocument();
  const reader = { itemID: 10 };

  ui.handleToolbar({ reader, doc, append() {} });
  await new Promise((resolve) => setImmediate(resolve));

  const state = ui.states.get(reader);
  assert.equal(state.summaryNode.textContent, "完整摘要译文");
  assert.doesNotMatch(state.summaryNode.textContent, /来自缓存/);
  assert.equal(state.summaryCacheTag.hidden, false);
  assert.equal(state.summaryCacheTag.textContent, "缓存");
  assert.deepEqual(errors, ["智能标签生成失败"]);
});

test("panel drag uses pointer capture and persists its freely moved position", async () => {
  const saved = [];
  const ui = new ReaderUI({
    service: { subscribe() { return () => {}; } },
    getPreference(name) {
      if (name.endsWith("autoOpen")) return true;
      if (name.endsWith("panelY")) return 56;
      return -1;
    },
    setPreference(name, value) { saved.push([name, value]); },
    stylesheetText: readerStylesheet
  });
  ui.refreshState = () => {};
  const doc = new FakeDocument();
  const reader = { itemID: 10 };

  ui.handleToolbar({ reader, doc, append() {} });
  const state = ui.states.get(reader);
  await state.panelHeader.dispatch("pointerdown", {
    pointerId: 7,
    clientX: 600,
    clientY: 80
  });
  assert.equal(state.panelHeader.capturedPointerId, 7);
  assert.equal(state.panel.classList.contains("spt-dragging"), true);

  await doc.dispatch("pointermove", {
    pointerId: 7,
    clientX: 320,
    clientY: 260
  });
  assert.equal(state.panel.style.left, "220px");
  assert.equal(state.panel.style.top, "236px");

  await doc.dispatch("pointerup", { pointerId: 7 });
  assert.equal(state.panelHeader.capturedPointerId, null);
  assert.equal(state.panel.classList.contains("spt-dragging"), false);
  assert.deepEqual(saved.map((entry) => entry[1]), [220, 236]);
});

test("panel resize handle changes both dimensions and persists them", async () => {
  const saved = [];
  const ui = new ReaderUI({
    service: { subscribe() { return () => {}; } },
    getPreference(name) {
      if (name.endsWith("autoOpen")) return true;
      if (name.endsWith("panelX")) return 100;
      if (name.endsWith("panelY")) return 56;
      if (name.endsWith("panelWidth")) return 390;
      if (name.endsWith("panelHeight")) return 300;
      return -1;
    },
    setPreference(name, value) { saved.push([name, value]); },
    stylesheetText: readerStylesheet
  });
  ui.refreshState = () => {};
  const doc = new FakeDocument();
  const reader = { itemID: 10 };

  ui.handleToolbar({ reader, doc, append() {} });
  const state = ui.states.get(reader);
  await state.resizeHandle.dispatch("pointerdown", {
    pointerId: 9,
    clientX: 490,
    clientY: 356
  });
  assert.equal(state.resizeHandle.capturedPointerId, 9);
  assert.equal(state.panel.classList.contains("spt-resizing"), true);

  await doc.dispatch("pointermove", {
    pointerId: 9,
    clientX: 610,
    clientY: 436
  });
  assert.equal(state.panel.style.width, "510px");
  assert.equal(state.panel.style.height, "380px");

  await doc.dispatch("pointerup", { pointerId: 9 });
  assert.equal(state.resizeHandle.capturedPointerId, null);
  assert.equal(state.panel.classList.contains("spt-resizing"), false);
  assert.deepEqual(saved.map(([name, value]) => [name.split(".").pop(), value]), [
    ["panelWidth", 510],
    ["panelHeight", 380]
  ]);
});

test("reopening a dismissed panel refreshes state", async () => {
  const ui = new ReaderUI({
    service: { subscribe() { return () => {}; } },
    getPreference() { return false; },
    setPreference() {}
  });
  let refreshes = 0;
  ui.refreshState = () => { refreshes++; };
  const state = {
    doc: new FakeDocument(),
    panel: Object.assign(new FakeElement("aside"), { hidden: true, isConnected: false }),
    panelHeader: new FakeElement("header"),
    closeButton: new FakeElement("button"),
    resizeHandle: new FakeElement("button"),
    toolbarButton: new FakeElement("button"),
    tabButtons: {
      summary: new FakeElement("button"),
      glossary: new FakeElement("button")
    },
    tabPanels: {
      summary: new FakeElement("section"),
      glossary: new FakeElement("section")
    },
    dismissed: true,
    manualOpen: false,
    requestSerial: 1,
    domCleanups: []
  };

  ui._bindPanelEvents(state);
  await state.toolbarButton.dispatch("click");

  assert.equal(state.panel.hidden, false);
  assert.equal(state.dismissed, false);
  assert.equal(state.manualOpen, true);
  assert.equal(refreshes, 1);
});

test("abstract service events cannot bypass the active render guard", () => {
  const ui = new ReaderUI({ service: { subscribe() { return () => {}; } } });
  const summary = new FakeElement("div");
  const state = {
    destroyed: false,
    itemID: 10,
    paperStorageKey: "1--ABCDEFGH",
    summaryNode: summary
  };
  ui.states.set({}, state);
  ui._handleServiceEvent({
    type: "translation",
    paper: { storageKey: "1--ABCDEFGH", attachmentID: 10 },
    entry: { kind: "abstract", isTerm: false },
    translation: "可能已经过期的摘要译文"
  });
  assert.equal(summary.textContent, "");
});
