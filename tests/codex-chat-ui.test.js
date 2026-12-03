"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Constants = require("../plugin/content/constants.js");
const {
  CodexChatUI,
  CODEX_L10N_RESOURCE,
  CODEX_HEADER_L10N_ID,
  CODEX_SIDENAV_L10N_ID,
  ensureCodexLocalization,
  resolveReaderAttachmentID,
  openExternalURL,
  renderSafeMarkdown,
  selectedReplyText,
  appendMermaidBlock,
  captureTranscriptViewport,
  restoreTranscriptViewport,
  isGPTModel,
  thinkingActivityText,
  describeToolEntry,
  describeToolImage,
  appendToolDetails
} = require("../plugin/content/codex-chat-ui.js");

test("branch selection stays inside one completed reply and opening preserves main transcript/draft/scroll", async () => {
  const savedZotero = global.Zotero;
  global.Zotero = { locale: "zh-CN", Reader: { getByTabID: id => id === "branch-tab" ? { itemID: 10 } : null } };
  const opened = [];
  const ui = new CodexChatUI({ service: { configurationCatalog: { configOptions: [] } }, openBranch: async (...args) => opened.push(args) });
  const doc = new Document();
  const body = doc.createElement("div");
  doc.body.append(body);
  body.closestValues = { "item-details": { tabID: "branch-tab" } };
  try {
    ui._renderShell({ doc, body });
    const view = ui.views.get(body);
    view.attachmentID = 10;
    view.state = {
      agentId: "codex", attachmentID: 10,
      paper: { attachmentID: 10, storageKey: "1--ABCDEFGH", attachmentKey: "HGFEDCBA", title: "Paper" },
      configOptions: [], status: "generating", record: { session: { localID: "local", config: {} }, transcript: [
        { id: "q", kind: "message", role: "user", text: "Explain paper" },
        { id: "a", kind: "message", role: "agent", status: "complete", text: "Some term" },
        { id: "q2", kind: "message", role: "user", text: "Another question" },
        { id: "a2", kind: "message", role: "agent", status: "streaming", text: "Incomplete" }
      ] }
    };
    ui._renderTranscript(view, view.state);
    const messages = view.elements.messages;
    messages.scrollTop = 37;
    view.elements.input.value = "unsent draft";
    const content = messages.children[1].children[1];
    const range = { startContainer: content, endContainer: content, toString: () => "term", getBoundingClientRect: () => ({ left: 22, bottom: 40 }), intersectsNode: node => node === messages };
    doc.defaultView.getSelection = () => ({ isCollapsed: false, rangeCount: 1, getRangeAt: () => range });
    ui._updateBranchButton(view);
    assert.equal(view.branchButton.hidden, false);
    assert.equal(view.branchButton.textContent, "分支提问");
    assert.deepEqual(selectedReplyText(messages).text, "term");
    let prevented = false;
    view.branchButton.dispatchEvent({ type: "pointerdown", preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    const before = JSON.stringify(view.state);
    await ui._openSelectedBranch(view);
    assert.equal(opened.length, 1);
    assert.equal(opened[0][0], doc.defaultView);
    assert.equal(opened[0][1].selectionText, "term");
    assert.equal(opened[0][1].questionText, "Explain paper");
    assert.equal(opened[0][1].answerText, "Some term");
    assert.equal(JSON.stringify(view.state), before);
    assert.equal(messages.scrollTop, 37);
    assert.equal(view.elements.input.value, "unsent draft");
    // Mixed messages/header/body selections and currently streaming replies fail closed.
    range.endContainer = messages.children[2].children[1];
    assert.equal(selectedReplyText(messages), null);
    ui._updateBranchButton(view);
    assert.equal(view.branchButton.hidden, true);
    range.endContainer = content;
    range.startContainer = messages.children[1].children[0];
    assert.equal(selectedReplyText(messages), null);
    range.startContainer = range.endContainer = messages.children[3].children[1];
    ui._updateBranchButton(view);
    assert.equal(view.branchButton.hidden, true);
    // Even a previously captured valid selection cannot outlive a reload/session switch.
    range.startContainer = range.endContainer = content;
    ui._updateBranchButton(view);
    view.requestSerial++;
    await ui._openSelectedBranch(view);
    assert.equal(opened.length, 1);
    ui._destroyView(body);
    assert.equal(view.branchButton.parentNode, null);
    assert.equal(doc.listeners.has("selectionchange"), false);
  }
  finally { await ui.shutdown(); global.Zotero = savedZotero; }
});

class Node {
  constructor(localName, text = "") {
    this.localName = localName;
    this.tagName = localName;
    this.children = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.textContent = text;
    this.className = "";
    const properties = new Map();
    this.style = {
      setProperty: (name, value) => properties.set(name, value),
      getPropertyValue: name => properties.get(name) ?? ""
    };
    this.dataset = {};
    this.open = false;
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.clientHeight = 0;
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.ownerDocument = null;
  }
  append(...children) {
    for (const child of children) {
      child.parentNode = this;
      child.ownerDocument ||= this.ownerDocument;
      this.children.push(child);
    }
  }
  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...children);
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    this.parentNode = null;
  }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  removeEventListener(name) { this.listeners.delete(name); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  focus() {
    this.focused = true;
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  closest(selector) { return this.closestValues?.[selector] || null; }
  dispatchEvent(event) {
    event.target ||= this;
    event.currentTarget ||= this;
    return this.listeners.get(event.type)?.(event);
  }
  get lastElementChild() { return [...this.children].reverse().find((child) => child.localName) || null; }
}

class Document {
  constructor() {
    this.listeners = new Map();
    this.defaultView = {
      navigator: { clipboard: { writeText: async () => {} } },
      MouseEvent: class {
        constructor(type, init = {}) { Object.assign(this, init, { type }); }
      },
      confirm: () => true
    };
    this.documentElement = new Node("html");
    this.documentElement.ownerDocument = this;
    this.body = new Node("body");
    this.body.ownerDocument = this;
    this.documentElement.append(this.body);
  }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  removeEventListener(name) { this.listeners.delete(name); }
  dispatchEvent(event) {
    event.target ||= this;
    event.currentTarget ||= this;
    return this.listeners.get(event.type)?.(event);
  }
  createElement(name) {
    const node = new Node(name);
    node.ownerDocument = this;
    return node;
  }
  createElementNS(_namespace, name) { return this.createElement(name); }
  createTextNode(text) {
    const node = new Node(null, text);
    node.ownerDocument = this;
    return node;
  }
}

function bindReader(t, body, id = 10) {
  const original = global.Zotero;
  t.after(() => { global.Zotero = original; });
  global.Zotero = { Reader: { getByTabID: tab => tab === `reader-tab-${id}` ? { itemID: id } : null } };
  body.closest = selector => selector === "item-details" ? { tabID: `reader-tab-${id}` } : null;
}

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}

// Implements just the window-manager contract. These tests exercise the real
// shell, chat state subscription and resource/draft ownership on both surfaces.
async function mainChatFixture(t) {
  const original = global.Zotero;
  const tabs = new Map([["tab-a", 10], ["tab-b", 11]]);
  global.Zotero = { Reader: { getByTabID: id => tabs.has(id) ? { itemID: tabs.get(id) } : null } };
  const source = new Document(), child = new Document();
  for (const doc of [source, child]) doc.defaultView.document = doc;
  const main = source.body, detached = child.body;
  main.closestValues = { "item-details": { tabID: "tab-a" } };
  const focus = [], loads = [], commands = [], releases = [], charts = [], callbacks = new Map();
  const refs = new Map(), zero = [], active = new Map([[10, "pi"], [11, "codex"]]);
  let mounted = null, notifySelection;
  const manager = {
    has: id => mounted?.id === id,
    focus(id) { focus.push(id); },
    open(options) {
      assert.equal(options.owner, source.defaultView); assert.equal(options.title, "Paper A");
      assert.equal(options.tabID, "tab-a"); assert.ok(options.isCurrent());
      const cleanup = options.mount({ win: child.defaultView, doc: child, body: detached });
      mounted = { cleanup, id: options.attachmentID, onChange: options.onChange };
      options.onChange(); return true;
    },
    close(id) {
      assert.equal(id, mounted.id);
      const record = mounted; mounted = null; record.cleanup(); record.onChange();
    }
  };
  const state = (id, agentId) => ({ agentId, attachmentID: id, status: "waiting-approval",
    paper: { attachmentID: id, storageKey: "1--ABCDEFGH", attachmentKey: "HGFEDCBA", title: id === 10 ? "Paper A" : "Paper B" },
    adapter: { preparedVersion: "1", requiredVersion: "1" }, configOptions: [{ id: "model", currentValue: "m", options: ["m", "n"] }],
    pendingInteractions: [{ type: "permission", id: "request", title: "Read file", toolCall: { kind: "read" }, options: [{ name: "Allow once", optionId: "once" }] }],
    record: { session: { id: `remote-${id}`, localID: `local-${id}`, config: { model: "m" } }, transcript: [
      { id: "q", role: "user", kind: "message", text: "Question" },
      { id: "a", role: "agent", kind: "message", status: "complete", text: "Answer" } ] }
  });
  const service = {
    retain(agent, id) { const key = `${agent}:${id}`; refs.set(key, (refs.get(key) || 0) + 1); },
    release(agent, id) { const key = `${agent}:${id}`; refs.set(key, refs.get(key) - 1); if (!refs.get(key)) zero.push(key); },
    getActiveAgent: async id => active.get(id),
    subscribeSelection(fn) { notifySelection = fn; return () => {}; },
    async setActiveAgent(id, agent) { active.set(id, agent); notifySelection({ attachmentID: id }); },
    forAgent: (agent, id) => ({
      subscribe(_id, fn) { if (!callbacks.has(id)) callbacks.set(id, new Set()); callbacks.get(id).add(fn); return () => callbacks.get(id).delete(fn); },
      async load() { loads.push([id, agent]); return service.readState(id, agent); },
      async respondPermission(...args) { commands.push([agent, "permission", ...args]); },
      async cancel(...args) { commands.push([agent, "cancel", ...args]); },
      async openWorkspace(...args) { commands.push([agent, "workspace", ...args]); },
      async send(...args) { commands.push([agent, "send", ...args]); await service.pendingSend?.(); },
      async setSessionConfig(id, key, value, options) { commands.push([agent, key, value, options.isCurrent(), id]); }
    }), readState: state
  };
  const branches = [];
  const ui = new CodexChatUI({ service, detachedWindows: manager,
    openBranch: async (...args) => branches.push(args),
    mermaidRenderer: { releaseWindow(win) { releases.push(win); } },
    visualizeRenderer: { mount(doc, _card, opts) { charts.push(doc); opts.registerCleanup(() => charts.splice(charts.indexOf(doc), 1)); } }
  });
  t.after(async () => { if (mounted) manager.close(mounted.id); await ui.shutdown(); global.Zotero = original; });
  ui._renderShell({ doc: source, body: main }); await ui._loadView({ body: main });
  const tick = () => new Promise(r => setImmediate(r));
  const open = async () => { await ui.views.get(main).elements.detach.dispatchEvent({ type: "click" }); await tick(); };
  const button = (root, text) => descendants(root).find(n => n.localName === "button" && n.textContent === text);
  return { source, child, main, detached, state, service, manager, refs, zero, active, ui, charts,
    button, tick, open, callbacks, focus, loads, commands, releases, tabs, branches };
}

function replySize(view) {
  const groups = descendants(view.root).filter(node => node.className.split(/\s+/u).includes("spt-reply-size"));
  assert.equal(groups.length, 1, "one reply size group per live view");
  assert.equal(groups[0].getAttribute("role"), "group");
  const buttons = descendants(groups[0]).filter(node => node.localName === "button");
  assert.equal(buttons.length, 3);
  const [smaller, reset, larger] = buttons;
  return { smaller, reset, larger, check(percent) {
    assert.equal(view.root.style.getPropertyValue("--spt-reply-scale"), String(percent / 100));
    assert.equal(reset.textContent, `${percent}%`);
    assert.equal(smaller.disabled, percent === 80);
    assert.equal(larger.disabled, percent === 200);
  } };
}

const clickSize = button => button.dispatchEvent({ type: "click" });

test("reply size steps, limits and reset change presentation without rendering or contacting the Agent", async t => {
  const f = await mainChatFixture(t);
  const view = f.ui.views.get(f.main), controls = replySize(view);
  const { messages, input, stop } = view.elements;
  const reply = messages.children[1], allow = f.button(view.root, "Allow once");
  messages.scrollTop = 37;
  input.value = "Unsent";
  const render = t.mock.method(f.ui, "_renderTranscript");
  const lookup = t.mock.method(f.service, "forAgent");
  const write = t.mock.method(view.root.style, "setProperty");
  controls.check(100);
  for (const percent of [90, 80, 80]) { clickSize(controls.smaller); controls.check(percent); }
  clickSize(controls.reset); controls.check(100);
  for (let percent = 110; percent <= 200; percent += 10) { clickSize(controls.larger); controls.check(percent); }
  clickSize(controls.larger); controls.check(200);
  clickSize(controls.reset); controls.check(100);
  assert.ok(write.mock.callCount() > 0);
  assert.ok(write.mock.calls.every(call => call.arguments[0] === "--spt-reply-scale" && typeof call.arguments[1] === "string"));
  assert.equal(render.mock.callCount(), 0);
  assert.equal(lookup.mock.callCount(), 0);
  assert.deepEqual(f.commands, []);
  assert.deepEqual(f.loads, [[10, "pi"]]);
  assert.equal(messages.children[1], reply);
  assert.equal(messages.scrollTop, 37);
  assert.equal(input.value, "Unsent");
  assert.ok(allow && f.button(view.root, "Allow once") === allow);
  assert.equal(stop.disabled, false);
});

test("reply size synchronizes live views only in the same document and survives recreating its last view", async t => {
  const ui = new CodexChatUI({ service: {} });
  t.after(() => ui.shutdown());
  const here = new Document(), there = new Document();
  const mount = body => {
    ui._renderShell({ doc: body.ownerDocument, body });
    return replySize(ui.views.get(body));
  };
  const sibling = here.createElement("section");
  here.documentElement.append(sibling);
  const a = mount(here.body), b = mount(sibling), other = mount(there.body);
  clickSize(a.larger);
  a.check(110); b.check(110); other.check(100);
  clickSize(b.larger);
  a.check(120); b.check(120); other.check(100);
  ui._destroyView(here.body);
  clickSize(b.smaller);
  a.check(120); b.check(110);
  clickSize(a.reset); b.check(110);
  ui._destroyView(sibling);
  const replacement = mount(here.body);
  replacement.check(110);
  clickSize(a.larger); clickSize(b.reset);
  replacement.check(110); other.check(100);
});

test("detached reply size starts at its owner's value but never writes back on reattach", async t => {
  const f = await mainChatFixture(t);
  const owner = replySize(f.ui.views.get(f.main));
  clickSize(owner.larger); owner.check(110);
  await f.open();
  const detached = replySize(f.ui.views.get(f.detached));
  detached.check(110);
  const sibling = f.source.createElement("section");
  sibling.closestValues = { "item-details": { tabID: "tab-b" } };
  f.source.documentElement.append(sibling);
  f.ui._renderShell({ doc: f.source, body: sibling });
  const liveOwner = replySize(f.ui.views.get(sibling));
  clickSize(detached.larger); detached.check(120); liveOwner.check(110);
  clickSize(liveOwner.larger); clickSize(liveOwner.larger);
  liveOwner.check(130); detached.check(120);
  f.manager.close(10); await f.tick();
  const restored = replySize(f.ui.views.get(f.main));
  restored.check(130);
  clickSize(detached.larger); clickSize(owner.smaller);
  restored.check(130);
});

test("detached chat takes over the pending turn and draft; only it can answer, stop or open a branch", async t => {
  const f = await mainChatFixture(t);
  const { ui, main, detached, child, button, commands } = f;
  const old = ui.views.get(main), staleAllow = button(main, "Allow once");
  const draft = ui._draftFor(10, true, "pi");
  draft.question = "Unsent"; draft.selections.push(makeSelection());
  const staleUpdate = [...f.callbacks.get(10)][0];
  await f.open();
  assert.deepEqual(f.loads, [[10, "pi"], [10, "pi"]]);
  assert.equal(f.callbacks.get(10).size, 1);
  assert.deepEqual(descendants(main).filter(n => n.localName === "button").map(n => n.textContent), ["定位对话窗口", "移回侧栏"]);
  assert.ok(!ui.views.has(main)); assert.equal(old.branchButton.parentNode, null);
  staleAllow.dispatchEvent({ type: "click" }); old.elements.stop.dispatchEvent({ type: "click" });
  staleUpdate({}); assert.deepEqual(commands, []);
  const view = ui.views.get(detached);
  assert.equal(view.elements.input.value, "Unsent"); assert.equal(view.state.record.session.localID, "local-10");
  assert.equal(view.detachedContext.owner, f.source.defaultView); assert.equal(view.detachedContext.tabID, "tab-a");
  assert.ok(!view.elements.stop.hidden); assert.equal(view.elements.agent.disabled, true);
  await button(main, "定位对话窗口").dispatchEvent({ type: "click" }); assert.deepEqual(f.focus, [10]);
  button(detached, "Allow once").dispatchEvent({ type: "click" }); await view.elements.stop.dispatchEvent({ type: "click" });
  assert.deepEqual(commands, [["pi", "permission", 10, "request", "once"], ["pi", "cancel", 10]]);
  const reply = view.elements.messages.children[1].children[1];
  child.defaultView.getSelection = () => ({ isCollapsed: false, rangeCount: 1, getRangeAt: () => ({ startContainer: reply, endContainer: reply, toString: () => "Answer" }) });
  ui._updateBranchButton(view); await ui._openSelectedBranch(view);
  assert.equal(f.branches[0][0], f.source.defaultView); assert.equal(f.branches[0][1].attachmentID, 10);
  await button(detached, "移回侧栏").dispatchEvent({ type: "click" }); await f.tick();
  assert.equal(ui.views.get(main).elements.input.value, "Unsent"); assert.equal(ui._draftFor(10, false, "pi"), draft);
  assert.deepEqual(f.zero, []); assert.equal(f.refs.get("pi:10"), 1); assert.equal(f.callbacks.get(10).size, 1);
  assert.deepEqual(f.releases, [child.defaultView]); assert.equal(detached.children.length, 0);
  const before = commands.length; await view.elements.stop.dispatchEvent({ type: "click" }); assert.equal(commands.length, before);
});

test("detached PDF survives Reader close, A/B switches and reopens; handoff retains the selected Agent", async t => {
  const f = await mainChatFixture(t);
  const { ui, main, detached, manager, state, source, service, button } = f;
  service.readState = (id, agent) => { const s = state(id, agent); s.status = "ready"; s.pendingInteractions = [];
    s.record.transcript[1].text = '\uE200visualize\uE202{"path":"chart.html"}\uE201'; return s; };
  await ui._loadView({ body: main }); assert.deepEqual(f.charts, [source]);
  await f.open(); assert.deepEqual(f.charts, [f.child]);
  const locate = button(main, "定位对话窗口"), back = button(main, "移回侧栏");
  main.closestValues["item-details"].tabID = "tab-b";
  await locate.dispatchEvent({ type: "click" }); await back.dispatchEvent({ type: "click" });
  assert.deepEqual(f.focus, []); assert.ok(manager.has(10));
  await ui._loadView({ body: main }); assert.equal(ui.views.get(main).attachmentID, 11);
  assert.equal(f.charts.length, 2);
  ui._destroyView(main); f.tabs.delete("tab-a");
  const view = ui.views.get(detached);
  await view.elements.workspace.dispatchEvent({ type: "click" });
  const model = descendants(view.elements.configuration).find(n => n.className === "spt-codex-config-native");
  model.value = "n"; await model.dispatchEvent({ type: "change" });
  assert.deepEqual(f.commands, [["pi", "workspace", 10], ["pi", "model", "n", true, 10]]);
  view.elements.agent.value = "opencode"; await view.elements.agent.dispatchEvent({ type: "change" }); await f.tick();
  assert.equal(f.loads.filter(([id, agent]) => id === 10 && agent === "opencode").length, 1);
  f.tabs.set("reopened", 10); main.closestValues["item-details"].tabID = "reopened";
  ui._renderShell({ doc: source, body: main }); await ui._loadView({ body: main });
  assert.equal(ui.placeholders.get(main).attachmentID, 10); assert.deepEqual(f.charts, [f.child]);
  view.elements.input.value = "Pinned draft"; view.elements.input.dispatchEvent({ type: "input" });
  manager.close(10); await f.tick();
  assert.equal(ui.views.get(main).agentId, "opencode"); assert.equal(ui.views.get(main).elements.input.value, "Pinned draft");
  assert.equal(f.refs.get("opencode:10"), 1); assert.ok(!f.zero.includes("opencode:10"));
  assert.deepEqual(f.charts, [source]);
});

test("stale open fails closed; failed open keeps the original interactive shell, draft and subscription", async t => {
  const f = await mainChatFixture(t);
  const view = f.ui.views.get(f.main);
  const draft = f.ui._draftFor(10, true, "pi"); draft.question = "Keep this";
  let pending;
  f.manager.open = options => { pending = options; options.onChange(); return false; };
  await f.open();
  assert.equal(f.ui.views.get(f.main), view); assert.match(view.elements.notices.textContent, /重试/u);
  assert.deepEqual(f.loads, [[10, "pi"]]); assert.equal(f.callbacks.get(10).size, 1); assert.equal(draft.question, "Keep this");
  f.source.defaultView.Zotero_Tabs = { selectedID: "tab-b" };
  assert.equal(pending.isCurrent(), false, "an intact but background Reader cannot complete a late open");
  f.source.defaultView.Zotero_Tabs.selectedID = "tab-a";
  f.tabs.set("tab-a", 11);
  assert.equal(pending.isCurrent(), false);
  assert.throws(() => pending.mount({ doc: f.child, win: f.child.defaultView, body: f.detached }), /切换/u);
  await view.elements.workspace.dispatchEvent({ type: "click" }); assert.deepEqual(f.commands, []);
});

test("a late pinned history result cannot overwrite a live turn or a draft restored while loading", async t => {
  const f = await mainChatFixture(t);
  let finish;
  f.service.readState = () => new Promise(r => { finish = r; });
  await f.open(); const pinned = f.ui.views.get(f.detached);
  const draft = f.ui._draftFor(10, true, "pi"); draft.question = "restored"; f.ui._syncDraftViews(10, "pi");
  const live = f.state(10, "pi"); live.status = "generating";
  for (const fn of f.callbacks.get(10)) fn(live);
  assert.equal(pinned.elements.input.value, "restored");
  finish(f.state(10, "pi")); await f.tick(); assert.equal(pinned.state, live); assert.equal(pinned.elements.input.value, "restored");
});

for (const rejected of [false, true]) {
  test(`handoff during ${rejected ? "rejected" : "successful"} send keeps pending screenshots out of next draft`, async t => {
    const f = await mainChatFixture(t);
    const sent = makeScreenshot({ id: "sending" }), savedLater = makeScreenshot({ id: "saved-later" }), added = makeScreenshot({ id: "added" });
    const ready = f.state(10, "pi"); ready.status = "ready"; ready.pendingInteractions = [];
    for (const fn of f.callbacks.get(10)) fn(ready);
    const draft = f.ui._draftFor(10, true, "pi"); draft.question = "My question"; draft.screenshots = [sent];
    f.ui._syncDraftViews(10, "pi");
    let settle;
    f.service.pendingSend = () => new Promise((resolve, reject) => { settle = rejected ? () => reject(new Error("Failed")) : resolve; });
    const pending = f.ui._run(f.main, "send");
    const busy = f.state(10, "pi"); busy.status = "generating"; busy.record.draft = { screenshots: [sent, savedLater] };
    f.service.readState = () => busy;
    for (const fn of f.callbacks.get(10)) fn(busy);
    await f.open();
    const next = f.ui._draftFor(10, false, "pi");
    assert.deepEqual(next.screenshots.map(s => s.id), [savedLater.id]); assert.equal(next.screenshots[0].localURI, savedLater.localURI);
    next.screenshots.push(added);
    // The renderer needs the local preview URI, but the ACP-facing send must not get it.
    assert.equal(f.commands[0][4].screenshots[0].localURI, undefined);
    settle(); await pending;
    assert.deepEqual(next.screenshots.map(s => s.id), rejected ? [sent.id, savedLater.id, added.id] : [savedLater.id, added.id]);
    assert.equal(f.ui.sendingScreenshotIDs.size, 0);
    assert.equal(next.question, rejected ? "My question" : "");
    if (rejected) assert.equal(next.screenshots[0].localURI, sent.localURI);
  });
}

test("local load error offers retry and detached reattach even when the chat is disabled", async t => {
  const f = await mainChatFixture(t);
  f.service.readState = () => { throw new Error("Local history unavailable"); };
  await f.open(); const pinned = f.ui.views.get(f.detached);
  assert.equal(pinned.elements.agent.disabled, true); assert.ok(f.button(f.detached, "重试"));
  f.service.readState = f.state;
  await f.button(f.detached, "移回侧栏").dispatchEvent({ type: "click" }); await f.tick();
  assert.equal(f.ui.views.get(f.main).state.record.session.localID, "local-10"); assert.deepEqual(f.zero, []);
});

function makeSelection({ text = "Selected paper text", pageIndex = 2 } = {}) {
  return {
    schemaVersion: 1,
    source: "source.pdf",
    text,
    location: {
      coordinateSystem: "pdf-points",
      pageIndex,
      pageNumber: pageIndex + 1,
      pageLabel: String(pageIndex + 1),
      rects: [[10, 20, 30, 40]],
      nextPage: null
    }
  };
}

function makeScreenshot({ id = "shot-ui-1", pageIndex = 2 } = {}) {
  return {
    schemaVersion: 1,
    id,
    source: "source.pdf",
    mimeType: "image/png",
    byteSize: 1024,
    width: 40,
    height: 20,
    fileName: `capture-${id}.png`,
    localURI: `file:///screenshots/capture-${id}.png`,
    location: {
      coordinateSystem: "pdf-points",
      pageIndex,
      pageNumber: pageIndex + 1,
      pageLabel: String(pageIndex + 1),
      rect: [10.25, 20.5, 30.75, 40.875],
      pixelSize: { width: 40, height: 20 },
      pageRotation: 0,
      renderScale: 4
    }
  };
}

test("a cancelled or failed New conversation preserves the draft and its screenshots", async () => {
  const original = global.Zotero;
  let attachmentID = 10, confirmed = false, rebuilds = 0;
  global.Zotero = { Reader: { getByTabID: () => ({ itemID: attachmentID }) } };
  const doc = new Document(), body = doc.createElement("section");
  body.closestValues = { "item-details": { tabID: "t" } };
  doc.defaultView.confirm = () => confirmed;
  const ui = new CodexChatUI({ service: {
    async rebuild(id, reason, { isCurrent }) {
      rebuilds++;
      assert.equal(id, 10); assert.equal(reason, "user-reset"); assert.ok(isCurrent());
      attachmentID = 11; assert.equal(isCurrent(), false); attachmentID = 10;
      throw new Error("刷新失败，当前显示上次列表，可重试");
    }
  } });
  try {
    ui._renderShell({ doc, body });
    const view = ui.views.get(body); view.attachmentID = 10;
    view.state = { status: "ready", record: { session: { localID: "old" } } };
    const draft = ui._draftFor(10, true, "codex");
    draft.question = "keep question"; draft.screenshots = [makeScreenshot({ id: "keep" })];
    await ui._run(body, "reset"); assert.equal(rebuilds, 0);
    confirmed = true; await ui._run(body, "reset"); assert.equal(rebuilds, 1);
    assert.equal(draft.question, "keep question"); assert.equal(draft.screenshots[0].id, "keep");
    assert.match(view.elements.notices.textContent, /可重试/u);
  }
  finally { ui._destroyView(body); global.Zotero = original; }
});

test("an unavailable model is shown by name and blocks sending, not drafting", async () => {
  let sends = 0;
  const ui = new CodexChatUI({ service: { send() { sends++; } } });
  const doc = new Document(), body = doc.createElement("section");
  ui._renderShell({ doc, body });
  const view = ui.views.get(body); view.agentId = "pi"; view.attachmentID = 10;
  const state = { status: "ready", modelUnavailable: true,
    record: { session: { id: "sid", config: { model: "gone" } } },
    configOptions: [{ id: "model", currentValue: "new", options: ["new"] }] };
  view.state = state;
  view.elements.input.value = "keep me";
  ui._renderConfig(view, state); ui._updateComposerAvailability(view);
  const nodes = descendants(view.elements.configuration);
  assert.ok(nodes.some(n => n.localName === "option" && n.disabled && n.value === "gone"));
  assert.ok(nodes.some(n => n.className === "spt-codex-config-value" && /gone/.test(n.textContent)));
  assert.equal(view.elements.input.disabled, false); assert.equal(view.elements.send.disabled, true);
  await ui._run(body, "send"); assert.equal(sends, 0); assert.equal(view.elements.input.value, "keep me");
  ui._destroyView(body);
});

test("Reader attachment resolution uses only the owning item-details tab ID", () => {
  const details = { tabID: "reader-tab-7", dataset: { tabId: "wrong-fallback" } };
  const body = { closest: (selector) => selector === "item-details" ? details : null };
  const calls = [];
  const zotero = {
    Reader: {
      getByTabID(tabID) {
        calls.push(tabID);
        return { itemID: 42 };
      }
    },
    Items: { get: () => ({ parentItemID: 999 }) }
  };
  assert.equal(resolveReaderAttachmentID(body, zotero), 42);
  assert.deepEqual(calls, ["reader-tab-7"]);
});

test("resolution fails closed for library panes, stale tabs, and standalone Reader windows", () => {
  const zotero = { Reader: { getByTabID: () => null } };
  assert.equal(resolveReaderAttachmentID({ closest: () => null }, zotero), null);
  assert.equal(resolveReaderAttachmentID({
    closest: () => ({ dataset: { tabId: "stale" } })
  }, zotero), null);
  assert.equal(resolveReaderAttachmentID({
    closest: () => ({ tabID: "reader" })
  }, { Reader: { getByTabID: () => ({ itemID: 0 }) } }), null);
});

test("PDF selections accumulate in the matching in-memory draft without calling ACP", async () => {
  const originalZotero = global.Zotero;
  global.Zotero = {
    Reader: {
      getByTabID(tabID) {
        return tabID === "reader-tab-10" ? { itemID: 10 } : null;
      }
    }
  };
  let serviceCalls = 0;
  const ui = new CodexChatUI({
    service: {
      async send() { serviceCalls += 1; }
    }
  });
  const doc = new Document();
  const body = doc.createElement("section");
  body.closestValues = { "item-details": { tabID: "reader-tab-10" } };
  ui._renderShell({ doc, body, setSectionSummary() {} });
  const view = ui.views.get(body);
  view.attachmentID = 10;
  view.state = { status: "ready", sourceChanged: false, historyReadOnly: false };
  ui._revealCodexPane = async (tabID) => tabID === "reader-tab-10";
  view.elements.input.value = "保留我已经写好的问题";
  view.elements.input.listeners.get("input")();

  try {
    const selection = makeSelection();
    assert.deepEqual(await ui.addSelectionContext({
      tabID: "reader-tab-10",
      attachmentID: 10,
      selection
    }), { added: true, revealed: true });
    assert.deepEqual(await ui.addSelectionContext({
      tabID: "reader-tab-10",
      attachmentID: 10,
      selection
    }), { added: false, revealed: true });

    assert.equal(serviceCalls, 0);
    assert.equal(ui.drafts.get(10).question, "保留我已经写好的问题");
    assert.equal(ui.drafts.get(10).selections.length, 1);
    assert.equal(view.elements.draftContexts.children.length, 1);
    assert.equal(view.elements.input.focused, true);

    const remove = descendants(view.elements.draftContexts).find(
      (node) => node.localName === "button" && node.textContent === "移除"
    );
    remove.listeners.get("click")();
    assert.equal(ui.drafts.get(10).selections.length, 0);
    assert.equal(ui.drafts.get(10).question, "保留我已经写好的问题");
  }
  finally {
    global.Zotero = originalZotero;
  }
});

test("PDF screenshots enter a grouped lazy draft, can be removed, and allow pure-image sending", async () => {
  const originalZotero = global.Zotero;
  global.Zotero = {
    Reader: {
      getByTabID(tabID) {
        return tabID === "reader-tab-10" ? { itemID: 10 } : null;
      }
    }
  };
  const stored = makeScreenshot();
  const calls = { save: 0, delete: 0, send: [] };
  const ui = new CodexChatUI({
    service: {
      async saveScreenshotDrafts(_attachmentID, captures) {
        calls.save++;
        assert.equal(captures.length, 1);
        return [stored];
      },
      async deleteScreenshotDrafts(_attachmentID, screenshots) {
        calls.delete++;
        assert.equal(screenshots[0].id, stored.id);
        return { deleted: 1, cleanupFailed: 0 };
      },
      async send(attachmentID, question, options) {
        calls.send.push({ attachmentID, question, options });
      }
    }
  });
  const doc = new Document();
  const body = doc.createElement("section");
  body.closestValues = { "item-details": { tabID: "reader-tab-10" } };
  ui._renderShell({ doc, body, setSectionSummary() {} });
  const view = ui.views.get(body);
  view.attachmentID = 10;
  view.state = { status: "ready", sourceChanged: false, historyReadOnly: false };
  ui._revealCodexPane = async () => true;

  try {
    assert.deepEqual(await ui.addScreenshotContexts({
      tabID: "reader-tab-10",
      attachmentID: 10,
      captures: [{ opaqueCapture: true }]
    }), { added: 1, revealed: true });
    assert.equal(calls.save, 1);
    assert.equal(calls.send.length, 0, "adding a screenshot must not start an ACP turn");
    assert.equal(view.elements.send.disabled, false, "a pure-image draft can be sent");

    let nodes = descendants(view.elements.draftContexts);
    const group = nodes.find((node) => node.localName === "details");
    assert.equal(group.open, false);
    assert.equal(nodes.some((node) => node.localName === "img"), false);
    assert.ok(nodes.some((node) => node.textContent === "重新框选"));
    assert.ok(nodes.some((node) => node.textContent === "第 3 页"));
    const position = nodes.find((node) => node.className === "spt-codex-screenshot-metadata");
    assert.match(position.textContent, /PDF 坐标/u);

    group.open = true;
    group.listeners.get("toggle")();
    nodes = descendants(view.elements.draftContexts);
    const image = nodes.find((node) => node.localName === "img");
    assert.equal(image.src, stored.localURI);

    const remove = nodes.find((node) => node.textContent === "移除");
    await remove.listeners.get("click")();
    assert.equal(calls.delete, 1);
    assert.equal(ui.drafts.get(10).screenshots.length, 0);

    await ui.addScreenshotContexts({
      tabID: "reader-tab-10",
      attachmentID: 10,
      captures: [{ opaqueCapture: true }]
    });
    await ui._run(body, "send");
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].question, "");
    assert.equal(calls.send[0].options.screenshots[0].id, stored.id);
    assert.deepEqual(ui.drafts.get(10), { question: "", selections: [], screenshots: [] });
  }
  finally {
    global.Zotero = originalZotero;
  }
});

test("persisted screenshot metadata restores a draft when the Reader pane is reopened", () => {
  const ui = new CodexChatUI();
  const screenshot = makeScreenshot({ id: "shot-restored" });
  assert.equal(ui._restoreScreenshotDrafts(10, {
    record: { draft: { screenshots: [screenshot] } }
  }), true);
  assert.equal(ui._restoreScreenshotDrafts(10, {
    record: { draft: { screenshots: [screenshot] } }
  }), false);
  assert.equal(ui.drafts.get(10).screenshots.length, 1);
});

test("sent screenshot history stays folded and does not decode until expanded", () => {
  const doc = new Document();
  const messages = doc.createElement("div");
  const ui = new CodexChatUI();
  const view = {
    body: { ownerDocument: doc },
    attachmentID: 10,
    transcriptRendered: false,
    elements: { messages, notices: doc.createElement("div") }
  };
  ui._renderTranscript(view, {
    record: {
      session: { workspacePath: "/workspace" },
      transcript: [{
        kind: "message",
        role: "user",
        text: "",
        screenshots: [makeScreenshot()]
      }]
    }
  });
  let nodes = descendants(messages);
  const group = nodes.find((node) => node.localName === "details");
  assert.ok(group);
  assert.equal(nodes.some((node) => node.localName === "img"), false);
  group.open = true;
  group.listeners.get("toggle")();
  nodes = descendants(messages);
  assert.equal(nodes.find((node) => node.localName === "img").src,
    "file:///screenshots/capture-shot-ui-1.png");
});

test("selection drafts stay isolated by PDF when automatic pane reveal is unavailable", async () => {
  const originalZotero = global.Zotero;
  global.Zotero = {
    Reader: {
      getByTabID(tabID) {
        return {
          "reader-tab-10": { itemID: 10 },
          "reader-tab-11": { itemID: 11 }
        }[tabID] || null;
      }
    }
  };
  const ui = new CodexChatUI();
  ui._revealCodexPane = async () => false;

  try {
    const first = await ui.addSelectionContext({
      tabID: "reader-tab-10",
      attachmentID: 10,
      selection: makeSelection({ text: "Paper ten" })
    });
    const second = await ui.addSelectionContext({
      tabID: "reader-tab-11",
      attachmentID: 11,
      selection: makeSelection({ text: "Paper eleven", pageIndex: 7 })
    });
    assert.equal(first.revealed, false);
    assert.equal(second.revealed, false);
    assert.deepEqual(ui.drafts.get(10).selections.map((entry) => entry.text), ["Paper ten"]);
    assert.deepEqual(ui.drafts.get(11).selections.map((entry) => entry.text), ["Paper eleven"]);
  }
  finally {
    global.Zotero = originalZotero;
  }
});

test("Codex pane reveal dispatches only to the exact Reader tab's sidenav button", async () => {
  const originalZotero = global.Zotero;
  const doc = new Document();
  const events = [];
  const makeDetails = (tabID) => {
    const button = doc.createElement("button");
    button.dataset.pane = "qualified-codex-pane";
    button.dispatchEvent = (event) => events.push({ tabID, type: event.type });
    return {
      tabID,
      ownerDocument: doc,
      sidenav: { querySelectorAll: () => [button] }
    };
  };
  const wrong = makeDetails("reader-tab-wrong");
  const right = makeDetails("reader-tab-right");
  global.Zotero = {
    getMainWindows: () => [{
      document: { querySelectorAll: () => [wrong, right] }
    }]
  };
  const ui = new CodexChatUI();
  ui.paneID = "qualified-codex-pane";

  try {
    assert.equal(await ui._revealCodexPane("reader-tab-right"), true);
    assert.deepEqual(events, [{ tabID: "reader-tab-right", type: "click" }]);
    assert.equal(await ui._revealCodexPane("missing-tab"), false);
  }
  finally {
    global.Zotero = originalZotero;
  }
});

test("sending clears a selection draft on success and restores it intact on failure", async t => {
  const doc = new Document();
  const body = doc.createElement("section");
  bindReader(t, body);
  const sent = [];
  let fail = false;
  const ui = new CodexChatUI({
    service: {
      async send(attachmentID, question, options) {
        sent.push({ attachmentID, question, options });
        if (fail) throw new Error("simulated send failure");
      }
    }
  });
  ui._renderShell({ doc, body, setSectionSummary() {} });
  const view = ui.views.get(body);
  view.attachmentID = 10;
  view.state = { status: "ready", sourceChanged: false, historyReadOnly: false };

  ui.drafts.set(10, { question: "First question", selections: [makeSelection()] });
  ui._syncDraftViews(10);
  await ui._run(body, "send");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].question, "First question");
  assert.equal(sent[0].options.selections[0].location.rects[0][3], 40);
  assert.deepEqual(ui.drafts.get(10), { question: "", selections: [], screenshots: [] });

  fail = true;
  ui.drafts.set(10, {
    question: "Retry question",
    selections: [makeSelection({ text: "Retry selection", pageIndex: 4 })]
  });
  ui._syncDraftViews(10);
  await ui._run(body, "send");
  assert.equal(view.elements.notices.textContent, "simulated send failure");
  assert.equal(ui.drafts.get(10).question, "Retry question");
  assert.equal(ui.drafts.get(10).selections[0].text, "Retry selection");
});

test("selection cards render hostile markup as text and never expose precise coordinates", () => {
  const doc = new Document();
  const messages = doc.createElement("div");
  const ui = new CodexChatUI({ service: { revealCitation: async () => {} } });
  const view = {
    body: { ownerDocument: doc },
    attachmentID: 10,
    transcriptRendered: false,
    elements: { messages, notices: doc.createElement("div") }
  };
  ui._renderTranscript(view, {
    record: {
      session: { workspacePath: "/workspace" },
      transcript: [{
        kind: "message",
        role: "user",
        text: "Question with <script>bad()</script>",
        selections: [makeSelection({
          text: '<img src="https://tracker.invalid/pixel"> **not Markdown**'
        })]
      }]
    }
  });

  const nodes = descendants(messages);
  assert.equal(nodes.some((node) => node.localName === "script" || node.localName === "img"), false);
  const selectionText = nodes.find((node) => node.className === "spt-codex-selection-text");
  assert.equal(selectionText.textContent, '<img src="https://tracker.invalid/pixel"> **not Markdown**');
  assert.equal(nodes.some((node) => /10,20,30,40/u.test(node.textContent)), false);
});

test("restricted Markdown creates text and safe links but never HTML or remote images", () => {
  const doc = new Document();
  const container = new Node("div");
  let opened = null;
  renderSafeMarkdown(
    doc,
    container,
    '<img src="https://tracker.invalid/pixel">\n\n[docs](https://example.com)\n\n```html\n<script>alert(1)</script>\n```',
    { onExternalLink(url) { opened = url; } }
  );
  const nodes = descendants(container);
  assert.equal(nodes.some((node) => node.localName === "img" || node.localName === "script"), false);
  const link = nodes.find((node) => node.localName === "a");
  assert.equal(link.href, "https://example.com");
  assert.equal(link.rel, "noopener noreferrer");
  let prevented = false;
  link.listeners.get("click")({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(opened, "https://example.com");
  assert.ok(nodes.some((node) => node.textContent.includes("<img src=")));
  assert.ok(nodes.some((node) => node.textContent.includes("<script>")));
});

test("external URLs use Zotero's system-browser launcher and reject unsafe schemes", () => {
  const launched = [];
  assert.equal(
    openExternalURL("https://example.com/paper", { launchURL: (url) => launched.push(url) }),
    "https://example.com/paper"
  );
  assert.deepEqual(launched, ["https://example.com/paper"]);
  assert.throws(
    () => openExternalURL("javascript:alert(1)", { launchURL() {} }),
    /HTTP 或 HTTPS/u
  );
});

test("academic Markdown renders emphasis, lists, tables, formula containers, and Codex file citations", () => {
  const doc = new Document();
  const container = new Node("div");
  let opened = null;
  renderSafeMarkdown(doc, container, [
    "### 核心方法：**AIM** 与 `attention mask`",
    "",
    "1. 保留真实缺失",
    "2. 注入人工掩码",
    "",
    "| 模式 | 比例 |",
    "|:---|---:|",
    "| random | 80% |",
    "",
    "\\[",
    "M = M_{\\text{inherited}} \\lor M_{\\text{artificial}}",
    "\\]",
    "",
    "原文：:codex-file-citation{path=\"/workspace/source.pdf\" purpose=\"source\"}",
    "",
    "行号：::codex-file-citation{path=\"/workspace/notes.md\" line=12}"
  ].join("\n"), {
    onFileCitation(citation) { opened = citation; }
  });

  const nodes = descendants(container);
  for (const tag of ["strong", "code", "ol", "table", "math"]) {
    assert.ok(nodes.some((node) => node.localName === tag), `missing ${tag}`);
  }
  const formulas = nodes.filter((node) => node.localName === "math");
  const formula = formulas.find((node) =>
    node.attributes.get("aria-label") === "M = M_{\\text{inherited}} \\lor M_{\\text{artificial}}"
  );
  assert.equal(
    formula.attributes.get("aria-label"),
    "M = M_{\\text{inherited}} \\lor M_{\\text{artificial}}"
  );
  assert.equal(formula.attributes.get("data-math-renderer"), "fallback");
  const citations = nodes.filter((node) => node.className === "spt-codex-file-citation");
  assert.equal(citations.length, 2);
  assert.equal(citations[0].localName, "button");
  assert.equal(citations[0].textContent, "▧ source.pdf");
  citations[0].listeners.get("click")();
  assert.deepEqual(opened, { path: "/workspace/source.pdf", start: undefined, end: undefined });
  assert.equal(citations[1].textContent, "▧ notes.md:12");
  assert.equal(nodes.some((node) => /:?codex-file-citation/u.test(node.textContent)), false);
});

test("visualize markers mount outside code, preserve source and enforce the per-view preview limit", () => {
  const doc = new Document(), container = new Node("div"), calls = [];
  const marker = '\uE200visualize\uE202{"path":"output/chart.html"}\uE201';
  renderSafeMarkdown(doc, container, '前文 ' + marker + '\n\n`' + marker + '`\n\n```text\n' + marker + '\n```\n\n' + marker, {
    visualizeRenderer: { mount: (_doc, _node, options) => calls.push(options.reference) },
    visualizationBudget: { remaining: 1 }, loadVisualization: async () => ({ html: "<p>test</p>" })
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "output/chart.html");
  assert.equal(descendants(container).filter(x => x.className === "spt-visualize").length, 2);
  assert.ok(descendants(container).some(x => x.textContent === marker));
});

test("streaming responses defer chart IO and runtime creation until the response finishes", () => {
  const doc = new Document(), container = new Node("div");
  const options = {
    visualizeRenderer: { mount() { assert.fail("No iframe should be started during streaming"); } },
    visualizationPending: true, visualizationBudget: { remaining: 4 },
    loadVisualization() { assert.fail("No HTML should be read during streaming"); }
  };
  renderSafeMarkdown(doc, container, '\uE200visualize\uE202{"path":"output/chart.html"}\uE201', options);
  assert.ok(descendants(container).some(node => node.textContent === "回复完成后显示图表…"));
  assert.equal(options.visualizationBudget.remaining, 4);
});

test("All three agent messages route visualization reads to their local session and dispose on switching", async t => {
  const doc = new Document();
  bindReader(t, doc.body);
  for (const agentId of ["codex", "pi", "opencode"]) {
    const loads = []; let mounted, disposed = 0;
    const ui = new CodexChatUI({
      service: { forAgent: (agent, id) => { assert.equal(agent, agentId); assert.equal(id, 10); return {
        readVisualization: async (...args) => { loads.push(args); return { html: "<p>test</p>" }; }
      }; } },
      visualizeRenderer: { mount: (_doc, _node, options) => { mounted = options; options.registerCleanup(() => disposed++); } }
    });
    ui._renderShell({ doc, body: doc.body });
    const view = ui.views.get(doc.body); view.attachmentID = 10; view.agentId = agentId;
    view.state = { status: "ready", record: { session: { localID: "local-test" }, transcript: [
      { kind: "message", role: "agent", text: '\uE200visualize\uE202{"path":"output/chart.html"}\uE201' }
    ] } };
    ui._renderTranscript(view, view.state);
    assert.ok(mounted.current());
    await mounted.load("output/chart.html");
    assert.deepEqual(loads, [[10, "output/chart.html", "local-test"]]);
    view.agentId = agentId === "pi" ? "codex" : "pi";
    assert.equal(mounted.current(), false);
    ui._destroyView(doc.body);
    assert.equal(disposed, 1);
  }
});

test("Mermaid fenced blocks render as isolated diagrams and keep collapsible source", async () => {
  const doc = new Document();
  const container = new Node("div");
  const diagram = [
    "flowchart LR",
    '  A["一天CGM<br/>288个五分钟位置"] --> B["拆成慢趋势和短期波动"]',
    '  B --> C["每小时生成一个特征<br/>共24小时"]',
    '  C --> D["24 × 128 的特征矩阵"]',
    '  D --> E["对24小时做汇总"]',
    '  E --> F["一天的特征向量<br/>128个浮点数"]',
    '  F --> G["简单分类器"]',
    '  G --> H["正常 / 糖尿病风险等概率"]'
  ].join("\n");
  const calls = [];
  renderSafeMarkdown(doc, container, `\`\`\`mermaid\n${diagram}\n\`\`\``, {
    mermaidRenderer: {
      async render(renderDoc, source) {
        calls.push({ renderDoc, source });
        return {
          dataURI: "data:image/svg+xml;charset=UTF-8,%3Csvg%2F%3E",
          width: 640,
          height: 320,
          title: "CGM 特征学习流程"
        };
      }
    }
  });

  const card = container.children[0];
  assert.equal(card.className, "spt-codex-mermaid");
  assert.equal(card.attributes.get("data-mermaid-state"), "rendering");
  await card.mermaidRenderPromise;
  assert.deepEqual(calls, [{ renderDoc: doc, source: diagram }]);
  assert.equal(card.attributes.get("data-mermaid-state"), "ready");
  const nodes = descendants(card);
  const image = nodes.find((node) => node.className === "spt-codex-mermaid-image");
  assert.equal(image.src, "data:image/svg+xml;charset=UTF-8,%3Csvg%2F%3E");
  assert.equal(image.alt, "CGM 特征学习流程");
  assert.equal(nodes.some((node) => node.localName === "iframe" || node.localName === "svg"), false);
  const source = nodes.find((node) => node.className === "spt-codex-mermaid-source");
  assert.equal(source.open, false);
  assert.ok(nodes.some((node) => node.localName === "code" && node.textContent === diagram));
});

test("Mermaid rendering failures fail closed to the original source", async () => {
  const doc = new Document();
  const container = new Node("div");
  const failures = [];
  const card = appendMermaidBlock(doc, container, "flowchart LR\nA -->", {
    mermaidRenderer: {
      async render() { throw new Error("Parse error near A"); }
    },
    onMermaidError(error) { failures.push(error.message); }
  });
  await card.mermaidRenderPromise;

  assert.equal(card.attributes.get("data-mermaid-state"), "error");
  assert.deepEqual(failures, ["Parse error near A"]);
  const nodes = descendants(card);
  const source = nodes.find((node) => node.className === "spt-codex-mermaid-source");
  assert.equal(source.open, true);
  assert.ok(nodes.some((node) => node.className === "spt-codex-mermaid-error"));
  assert.ok(nodes.some((node) => node.localName === "code" && node.textContent === "flowchart LR\nA -->"));
  assert.equal(nodes.some((node) => node.localName === "img"), false);
});

test("an incomplete streaming Mermaid fence stays code until it is closed", () => {
  const doc = new Document();
  const container = new Node("div");
  let renderCalls = 0;
  renderSafeMarkdown(doc, container, "```mermaid\nflowchart LR\nA --> B", {
    mermaidRenderer: {
      async render() { renderCalls++; }
    }
  });
  const nodes = descendants(container);
  assert.equal(renderCalls, 0);
  assert.equal(nodes.some((node) => node.className === "spt-codex-mermaid"), false);
  assert.ok(nodes.some((node) => node.localName === "code" && node.textContent.includes("A --> B")));
});

test("the reply scale affects only direct Markdown bodies of Agent and assistant messages", () => {
  const css = fs.readFileSync(path.join(__dirname, "../plugin/content/codex-chat.css"), "utf8");
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
    .filter(([, , declarations]) => /var\(\s*--spt-reply-scale\b/u.test(declarations));
  assert.ok(rules.length, "the stylesheet must consume the root's scale");
  const selectors = new Set();
  for (const [, group, declarations] of rules) {
    assert.match(declarations, /font-size\s*:[^;]*var\(\s*--spt-reply-scale\b/u);
    for (const selector of group.split(",")) selectors.add(selector.trim().replace(/\s*>\s*/gu, " > "));
  }
  assert.deepEqual(selectors, new Set([".spt-codex-agent > .spt-codex-markdown", ".spt-codex-assistant > .spt-codex-markdown"]));
});

test("wide Mermaid images keep readable dimensions and scroll inside the sidebar", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../plugin/content/codex-chat.css"),
    "utf8"
  );
  assert.match(css, /\.spt-codex-mermaid-preview\s*\{[^}]*max-height:\s*520px/isu);
  assert.match(css, /\.spt-codex-mermaid-preview\s*\{[^}]*overflow:\s*auto/isu);
  assert.match(css, /\.spt-codex-mermaid-image\s*\{[^}]*flex:\s*0\s+0\s+auto/isu);
  assert.match(css, /\.spt-codex-mermaid-image\s*\{[^}]*max-width:\s*none/isu);
});

test("tool and thought rows retain a fixed flex basis in long transcripts", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../plugin/content/codex-chat.css"),
    "utf8"
  );
  assert.match(css, /\.spt-codex-messages\s*>\s*\*\s*\{[^}]*flex:\s*0\s+0\s+auto/isu);
  assert.match(css, /\.spt-codex-event\s*\{[^}]*min-height:\s*36px/isu);
  assert.match(css, /\.spt-codex-chat\s*\{[^}]*width:\s*100%[^}]*max-width:\s*100%/isu);
  assert.match(css, /\.spt-codex-messages\s*>\s*\*\s*\{[^}]*max-width:\s*100%/isu);
  assert.match(css, /\.spt-codex-event\s+pre[\s\S]*?word-break:\s*break-word/isu);
});

test("selected transcript nodes survive streaming and final updates until selection clears", t => {
  const doc = new Document();
  bindReader(t, doc.body);
  const ui = new CodexChatUI({ service: {} });
  ui._renderShell({ doc, body: doc.body });
  const view = ui.views.get(doc.body);
  view.attachmentID = 10;
  const { messages } = view.elements;
  const selection = {
    isCollapsed: false,
    rangeCount: 1,
    getRangeAt: () => ({ intersectsNode: (node) => node === messages })
  };
  doc.defaultView.getSelection = () => selection;
  const state = (text, status = "generating") => ({
    status,
    record: {
      session: { localID: "local-1", workspacePath: "/workspace" },
      transcript: [{ id: "answer", kind: "message", role: "agent", text }]
    }
  });
  view.state = state("Selected answer");
  ui._renderTranscript(view, view.state);
  const selectedArticle = messages.children[0];
  view.state = state("Selected answer plus more");
  ui._renderTranscript(view, view.state);
  view.state = state("Selected answer plus the final paragraph", "ready");
  ui._renderTranscript(view, view.state);
  doc.dispatchEvent({ type: "selectionchange" });
  assert.equal(messages.children[0], selectedArticle);
  assert.equal(view.transcriptDeferred, true);

  selection.isCollapsed = true;
  doc.dispatchEvent({ type: "selectionchange" });
  assert.notEqual(messages.children[0], selectedArticle);
  assert.ok(descendants(messages).some((node) => node.textContent === "Selected answer plus the final paragraph"));
  assert.equal(view.transcriptDeferred, false);

  const callback = doc.listeners.get("selectionchange");
  ui._destroyView(doc.body);
  assert.equal(doc.listeners.has("selectionchange"), false);
  view.transcriptDeferred = true;
  ui._renderTranscript = () => assert.fail("Destroyed views must ignore late selection events");
  callback();
});

test("selections outside the transcript do not pause updates", () => {
  const doc = new Document();
  const ui = new CodexChatUI({ service: {} });
  ui._renderShell({ doc, body: doc.body });
  const view = ui.views.get(doc.body);
  const { messages, input } = view.elements;
  doc.defaultView.getSelection = () => ({
    isCollapsed: false,
    rangeCount: 1,
    getRangeAt: () => ({ intersectsNode: (node) => node === input })
  });
  const state = {
    record: {
      session: { localID: "local-1", workspacePath: "/workspace" },
      transcript: [{ id: "answer", kind: "message", role: "agent", text: "First" }]
    }
  };
  ui._renderTranscript(view, state);
  const firstArticle = messages.children[0];
  state.record.transcript[0].text = "Updated";
  ui._renderTranscript(view, state);
  assert.notEqual(messages.children[0], firstArticle);
  assert.equal(view.transcriptDeferred, false);
});

test("selected old transcripts never block a different paper, agent, session or load", () => {
  for (const change of [
    (view) => { view.attachmentID = 11; },
    (view) => { view.agentId = "pi"; },
    (_view, state) => { state.record.session.localID = "local-2"; },
    (view) => { view.requestSerial++; }
  ]) {
    const doc = new Document();
    const ui = new CodexChatUI({ service: {} });
    ui._renderShell({ doc, body: doc.body });
    const view = ui.views.get(doc.body);
    view.attachmentID = 10;
    const { messages } = view.elements;
    doc.defaultView.getSelection = () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => ({ intersectsNode: (node) => node === messages })
    });
    const state = {
      record: {
        session: { localID: "local-1", workspacePath: "/workspace" },
        transcript: [{ id: "answer", kind: "message", role: "agent", text: "Old answer" }]
      }
    };
    ui._renderTranscript(view, state);
    const oldArticle = messages.children[0];
    ui._renderTranscript(view, state);
    assert.equal(view.transcriptDeferred, true);
    change(view, state);
    state.record.transcript[0].text = "Current answer";
    ui._renderTranscript(view, state);
    assert.notEqual(messages.children[0], oldArticle);
    assert.equal(view.transcriptDeferred, false);
  }
});

test("streaming rerenders restore tool scroll only after mounting the populated card", () => {
  const doc = new Document();
  const createElement = doc.createElement.bind(doc);
  doc.createElement = (name) => {
    const node = createElement(name);
    let scrollTop = 0;
    Object.defineProperty(node, "scrollTop", {
      get: () => scrollTop,
      set: value => {
        // A detached or empty element has no scrollable CSS box.
        scrollTop = descendants(doc.body).includes(node) && node.children.length ? value : 0;
      }
    });
    return node;
  };
  const messages = new Node("div");
  doc.body.append(messages);
  messages.scrollHeight = 600;
  messages.clientHeight = 200;
  const view = {
    body: { ownerDocument: doc },
    elements: { messages, notices: new Node("div") },
    transcriptRendered: false,
    attachmentID: 10
  };
  const state = {
    record: {
      session: { workspacePath: "/workspace" },
      transcript: [{
        id: "tool-1",
        kind: "tool",
        toolKind: "execute",
        title: "printf first",
        rawInput: { command: "printf first", cwd: "/workspace" },
        rawOutput: { formatted_output: "first", exit_code: 0 },
        status: "in_progress"
      }]
    }
  };
  const ui = new CodexChatUI({ service: { revealCitation: async () => {} } });

  ui._renderTranscript(view, state);
  const firstDetails = messages.children[0];
  const firstContent = firstDetails.children[1];
  firstDetails.open = true;
  firstDetails.dispatchEvent({ type: "toggle" });
  firstContent.scrollTop = 17;
  messages.scrollTop = 140;

  state.record.transcript[0].rawOutput.formatted_output += "\nsecond";
  state.record.transcript[0].status = "completed";
  ui._renderTranscript(view, state);
  const updatedDetails = messages.children[0];
  assert.equal(updatedDetails.open, true);
  assert.equal(updatedDetails.children[1].scrollTop, 17);
  assert.equal(messages.scrollTop, 140);
  const populatedChildren = updatedDetails.children[1].children.slice();
  updatedDetails.dispatchEvent({ type: "toggle" });
  assert.deepEqual(updatedDetails.children[1].children, populatedChildren);
  assert.equal(updatedDetails.children[1].scrollTop, 17);
});

test("common ACP tools become semantic cards without raw transcript metadata", () => {
  const workspace = "/Users/alice/Zotero/workspaces/paper-1";
  const execute = describeToolEntry({
    kind: "tool",
    remoteID: "must-not-render",
    toolKind: "execute",
    title: "pwd && pdfinfo source.pdf",
    status: "completed",
    rawInput: { command: "pwd && pdfinfo source.pdf", cwd: workspace },
    rawOutput: { formatted_output: "Pages: 32", exit_code: 0 }
  }, workspace);
  assert.equal(execute.label, "运行命令");
  assert.equal(execute.fields[0].value, "当前论文工作区");
  assert.equal(execute.output, "Pages: 32");
  assert.equal(execute.exitCode, 0);

  const image = describeToolEntry({
    kind: "tool",
    toolKind: "read",
    title: "View Image /tmp/pages/page-06.png",
    rawInput: { path: "/tmp/pages/page-06.png" },
    locations: [{ path: "/tmp/pages/page-06.png" }],
    status: "completed"
  });
  assert.equal(image.label, "查看图片");
  assert.equal(image.subject, "page-06.png");
  assert.equal(image.emptyMessage, "图片已读取");

  const search = describeToolEntry({
    kind: "tool",
    toolKind: "search",
    title: "Search for 'masking|optimizer' in source-layout.txt",
    rawOutput: { formatted_output: "42: masking", exit_code: 0 },
    status: "completed"
  });
  assert.equal(search.label, "搜索内容");
  assert.deepEqual(search.fields.map((field) => field.label), ["关键词", "范围"]);

  const doc = new Document();
  const container = new Node("div");
  appendToolDetails(doc, container, {
    kind: "tool",
    remoteID: "must-not-render",
    createdAt: "2026-08-21",
    toolKind: "execute",
    title: "echo ok",
    rawInput: { command: "echo ok", cwd: workspace },
    rawOutput: { formatted_output: "ok", exit_code: 0 }
  }, workspace);
  const renderedText = descendants(container).map((node) => node.textContent).join("\n");
  assert.doesNotMatch(renderedText, /remoteID|createdAt|must-not-render/u);
  assert.match(renderedText, /命令|echo ok|命令输出|退出码 0/u);
});

test("View Image stays collapsed and undecoded until opened, then previews and enlarges locally", () => {
  const doc = new Document();
  const body = doc.createElement("section");
  doc.body.append(body);
  const messages = doc.createElement("div");
  const notices = doc.createElement("div");
  const view = {
    body,
    elements: { messages, notices },
    transcriptRendered: false,
    attachmentID: 10,
    closeImageLightbox: null
  };
  const state = {
    record: {
      session: { workspacePath: "/workspace" },
      transcript: [{
        id: "tool-image-local-1",
        remoteID: "view-image-1",
        kind: "tool",
        toolKind: "read",
        title: "View Image /Users/alice/private/page-06.png",
        status: "completed",
        rawInput: { path: "/Users/alice/private/page-06.png" },
        locations: [{ path: "/Users/alice/private/page-06.png" }],
        imageSnapshot: {
          schemaVersion: 1,
          status: "ready",
          originalName: "page-06.png",
          mimeType: "image/png",
          size: 2048,
          localURI: "file:///safe/session-media/tool-image-local-1.png"
        }
      }]
    }
  };
  const ui = new CodexChatUI({ service: { revealCitation: async () => {} } });

  ui._renderTranscript(view, state);
  const details = messages.children[0];
  assert.equal(details.open, false);
  assert.equal(descendants(details).some((node) => node.localName === "img"), false);
  const renderedText = descendants(details).map((node) => node.textContent).join("\n");
  assert.doesNotMatch(renderedText, /Users\/alice|private\//u);
  assert.match(renderedText, /page-06\.png/u);

  details.open = true;
  details.dispatchEvent({ type: "toggle" });
  const image = descendants(details).find((node) => node.localName === "img");
  const preview = descendants(details).find(
    (node) => node.className === "spt-codex-tool-image-preview"
  );
  assert.equal(image.src, "file:///safe/session-media/tool-image-local-1.png");
  assert.equal(preview.disabled, true);
  image.dispatchEvent({ type: "load" });
  assert.equal(preview.disabled, false);
  preview.dispatchEvent({ type: "click" });

  const overlay = descendants(doc.documentElement).find(
    (node) => node.className === "spt-codex-image-lightbox"
  );
  assert.ok(overlay);
  assert.equal(overlay.dataset.zoom, "fit");
  const zoom = descendants(overlay).find(
    (node) => node.localName === "button" && node.textContent === "1:1"
  );
  zoom.dispatchEvent({ type: "click" });
  assert.equal(overlay.dataset.zoom, "actual");
  doc.dispatchEvent({ type: "keydown", key: "Escape", preventDefault() {} });
  assert.equal(descendants(doc.documentElement).includes(overlay), false);
});

test("collapsed tool cards defer large output DOM until expanded", () => {
  const doc = new Document();
  const messages = new Node("div");
  const marker = "large-output-marker";
  const state = {
    record: {
      session: { localID: "local-1", workspacePath: "/workspace" },
      transcript: [{
        id: "tool-large-1",
        kind: "tool",
        toolKind: "execute",
        title: "generate report",
        status: "completed",
        rawInput: { command: "generate report", cwd: "/workspace" },
        rawOutput: { formatted_output: marker.repeat(2000), exit_code: 0 }
      }]
    }
  };
  const view = {
    body: { ownerDocument: doc },
    attachmentID: 10,
    agentId: "codex",
    requestSerial: 1,
    elements: { messages, notices: new Node("div") },
    transcriptRendered: false
  };
  const ui = new CodexChatUI({ service: { revealCitation: async () => {} } });

  ui._renderTranscript(view, state);
  const details = messages.children[0];
  assert.equal(details.open, false);
  assert.equal(descendants(details).some((node) => String(node.textContent).includes(marker)), false);

  details.open = true;
  details.dispatchEvent({ type: "toggle" });
  assert.equal(descendants(details).some((node) => String(node.textContent).includes(marker)), true);
});

test("late toggle events cannot populate a tool card removed by a newer render", () => {
  const doc = new Document();
  const ui = new CodexChatUI({ service: {} });
  const view = { body: doc.body, attachmentID: 10, requestSerial: 1,
    elements: { messages: doc.createElement("div"), notices: doc.createElement("div") } };
  const state = { record: { session: { localID: "local", workspacePath: "/workspace" },
    transcript: [{ id: "tool", kind: "tool", toolKind: "execute", rawOutput: "private output" }] } };
  ui._renderTranscript(view, state);
  const stale = view.elements.messages.children[0];
  ui._renderTranscript(view, state);
  stale.open = true;
  stale.dispatchEvent({ type: "toggle" });
  assert.equal(stale.children[1].children.length, 0);
  const current = view.elements.messages.children[0];
  current.open = true;
  current.dispatchEvent({ type: "toggle" });
  assert.ok(current.children[1].children.length);
});

test("tool image presentation refuses remote preview URLs and surfaces copy errors", () => {
  assert.deepEqual(describeToolImage({
    status: "ready",
    originalName: "chart.png",
    mimeType: "image/png",
    size: 100,
    localURI: "https://tracker.example/chart.png"
  }), {
    status: "error",
    originalName: "chart.png",
    message: "本地图片副本引用无效，请重新调用 View Image。"
  });
  const doc = new Document();
  const container = doc.createElement("div");
  appendToolDetails(doc, container, {
    kind: "tool",
    toolKind: "read",
    title: "View Image /tmp/chart.png",
    status: "completed",
    imageSnapshot: {
      status: "error",
      originalName: "chart.png",
      message: "图片扩展名与文件内容不一致，未创建本地副本。"
    }
  });
  assert.equal(descendants(container).some((node) => node.localName === "img"), false);
  assert.match(
    descendants(container).map((node) => node.textContent).join("\n"),
    /扩展名与文件内容不一致/u
  );
});

test("Codex web-search actions render full queries, page operations, and returned links", () => {
  const searchEntry = {
    kind: "tool",
    toolKind: "search",
    title: "Web search: first query, second query",
    status: "completed",
    rawInput: {
      type: "webSearch",
      query: "first query ...",
      action: { type: "search", queries: ["first query", "second query"] }
    }
  };
  const search = describeToolEntry(searchEntry);
  assert.equal(search.category, "web-search");
  assert.equal(search.label, "网页搜索");
  assert.equal(search.subject, "2 个查询");
  assert.deepEqual(search.web.queries, ["first query", "second query"]);
  assert.match(search.emptyMessage, /ACP 事件未携带结果摘要/u);

  const doc = new Document();
  const searchCard = new Node("div");
  appendToolDetails(doc, searchCard, searchEntry);
  const searchText = descendants(searchCard).map((node) => node.textContent).join("\n");
  assert.match(searchText, /搜索请求（2）/u);
  assert.match(searchText, /first query/u);
  assert.match(searchText, /second query/u);

  let opened = null;
  const openPageEntry = {
    kind: "tool",
    toolKind: "search",
    title: "Open page: https://arxiv.org/html/2608.13316",
    status: "completed",
    rawInput: {
      type: "webSearch",
      query: "https://arxiv.org/html/2608.13316",
      action: { type: "openPage", url: "https://arxiv.org/html/2608.13316" }
    },
    rawOutput: {
      results: [{
        title: "A paper",
        url: "https://arxiv.org/abs/2608.13316",
        snippet: "A returned result summary."
      }]
    }
  };
  const openPage = describeToolEntry(openPageEntry);
  assert.equal(openPage.label, "打开网页");
  assert.equal(openPage.web.queries.length, 0);
  assert.equal(openPage.web.results.length, 1);
  const pageCard = new Node("div");
  appendToolDetails(doc, pageCard, openPageEntry, "", {
    onExternalLink(url) { opened = url; }
  });
  const links = descendants(pageCard).filter((node) => node.localName === "a");
  assert.equal(links.length, 2);
  links[0].listeners.get("click")({ preventDefault() {} });
  assert.equal(opened, "https://arxiv.org/html/2608.13316");
  links[1].listeners.get("click")({ preventDefault() {} });
  assert.equal(opened, "https://arxiv.org/abs/2608.13316");
  const pageText = descendants(pageCard).map((node) => node.textContent).join("\n");
  assert.match(pageText, /返回内容（1）|A returned result summary/u);

  const find = describeToolEntry({
    kind: "tool",
    toolKind: "search",
    title: "Find in page for 'LSM-2'",
    status: "completed",
    rawInput: {
      type: "webSearch",
      action: { type: "findInPage", url: null, pattern: "LSM-2" }
    }
  });
  assert.equal(find.label, "页内查找");
  assert.equal(find.web.pattern, "LSM-2");
});

test("transcript viewport follows only when the reader was already at the bottom", () => {
  const container = new Node("div");
  container.scrollTop = 380;
  container.scrollHeight = 600;
  container.clientHeight = 200;
  const snapshot = captureTranscriptViewport(container, true);
  assert.equal(snapshot.pinnedToBottom, true);
  container.scrollHeight = 720;
  restoreTranscriptViewport(container, snapshot, true);
  assert.equal(container.scrollTop, 720);

  container.scrollTop = 100;
  container.scrollHeight = 720;
  const reading = captureTranscriptViewport(container, true);
  assert.equal(reading.pinnedToBottom, false);
  container.scrollHeight = 900;
  restoreTranscriptViewport(container, reading, true);
  assert.equal(container.scrollTop, 100);
});

test("GPT thought text appears as a loading status and historical thought cards stay hidden", () => {
  const doc = new Document();
  const makeElement = (name = "div") => new Node(name);
  const view = {
    body: { ownerDocument: doc },
    root: makeElement(),
    attachmentID: 10,
    transcriptRendered: false,
    setSectionSummary() {},
    elements: {
      status: makeElement("span"),
      configuration: makeElement(),
      notices: makeElement(),
      messages: makeElement(),
      activity: makeElement(),
      activityText: makeElement("span"),
      input: makeElement("textarea"),
      send: makeElement("button"),
      stop: makeElement("button"),
      reset: makeElement("button"),
      copyLog: makeElement("button")
    }
  };
  const state = {
    status: "generating",
    activityText: "Extracting and inspecting PDF text for sections",
    developerMode: false,
    diagnosticEventCount: 0,
    error: null,
    sourceChanged: false,
    historyReadOnly: false,
    configOptions: [],
    pendingInteractions: [],
    adapter: { preparedVersion: "1.6.2", requiredVersion: "1.6.2" },
    record: {
      session: { id: "thread-1", workspacePath: "/workspace", config: { model: "gpt-5.6" } },
      transcript: [
        { id: "thought-1", kind: "thought", text: "**Old status**", status: "streaming" },
        { id: "message-1", kind: "message", role: "agent", text: "Visible answer" }
      ]
    }
  };
  const ui = new CodexChatUI({ service: { revealCitation: async () => {} } });

  ui._updateView(view, state);
  assert.equal(view.elements.activity.hidden, false);
  assert.equal(view.elements.activityText.textContent, state.activityText);
  assert.equal(view.elements.copyLog.hidden, true);
  assert.equal(view.elements.messages.children.length, 1);
  assert.equal(view.elements.messages.children[0].localName, "article");

  state.status = "ready";
  state.developerMode = true;
  state.diagnosticEventCount = 7;
  ui._updateView(view, state);
  assert.equal(view.elements.activity.hidden, true);
  assert.equal(view.elements.copyLog.hidden, false);
  assert.equal(view.elements.copyLog.textContent, "复制日志 (7)");

  state.record.session.config.model = "anthropic/claude-sonnet-4";
  state.status = "generating";
  ui._updateView(view, state);
  assert.equal(view.elements.activityText.textContent, "thinking…");
  assert.equal(view.elements.messages.children[0].localName, "details");
  assert.equal(view.elements.messages.children[0].open, true);
  state.status = "waiting-approval";
  ui._updateView(view, state);
  assert.equal(view.elements.activityText.textContent, "等待你的授权…");
});

test("thought presentation follows model IDs, not Agent names or provider names", () => {
  for (const model of ["gpt-5.6", "openai/gpt-5.6-codex", "openrouter/openai/GPT-5", "gpt4", "gpt-oss-120b"]) {
    assert.equal(isGPTModel(model), true, model);
    for (const agentId of ["codex", "pi", "opencode"]) {
      assert.equal(thinkingActivityText({ agentId, activityText: "Latest progress", record: { session: { config: { model } } } }), "Latest progress");
    }
  }
  for (const model of ["claude-sonnet-4", "google/gemini-2.5-pro", "gpt-provider/claude", "not-gpt-5", "", undefined]) {
    assert.equal(isGPTModel(model), false);
    assert.equal(thinkingActivityText({ activityText: "Full private thought", record: { session: { config: { model } } } }), "thinking…");
  }
  assert.equal(thinkingActivityText({ configOptions: [{ id: "model", currentValue: "anthropic/claude" }],
    activityText: "Progress", record: { session: { config: { model: "gpt-5" } } } }), "thinking…");
});

test("non-GPT thoughts expand live, retain native toggles and collapse when the turn ends", () => {
  const doc = new Document();
  const ui = new CodexChatUI({ service: {} });
  const view = { body: { ownerDocument: doc }, attachmentID: 10, agentId: "pi", requestSerial: 1,
    elements: { messages: doc.createElement("div") } };
  const raw = "<script>untrusted()</script>\n**Full thought**\n:visualize{path=\"plot.html\"}";
  const state = { status: "generating", record: { session: { localID: "s1", config: { model: "claude-sonnet-4" } },
    transcript: [
      { id: "old", kind: "thought", text: "Old", status: "streaming" },
      { id: "question", kind: "message", role: "user", text: "Question" },
      { id: "live", kind: "thought", text: raw, status: "streaming", model: "claude-sonnet-4" }
    ] } };
  const render = () => ui._renderTranscript(view, state);
  const live = () => view.elements.messages.children[2];
  render();
  assert.equal(view.elements.messages.children[0].open, false, "old streaming flags must not expand earlier turns");
  assert.equal(live().open, true);
  const text = descendants(live()).find(node => node.className === "spt-codex-thought-text");
  assert.equal(text.textContent, raw);
  assert.equal(descendants(live()).some(node => ["script", "iframe", "a"].includes(node.localName)), false);
  live().open = false;
  render();
  assert.equal(live().open, false, "manual collapse survives a stream redraw");
  live().open = true;
  state.status = "waiting-approval";
  render();
  assert.equal(live().open, true);
  state.status = "ready";
  render();
  assert.equal(live().open, false);
  live().open = true;
  render();
  assert.equal(live().open, true, "completed thoughts remain manually expandable");
  state.record.session.config.model = "gpt-5.6";
  render();
  assert.equal(live(), undefined, "legacy thought follows session model, recorded non-GPT thought remains");
  assert.equal(view.elements.messages.children[1].className, "spt-codex-event spt-codex-event-thought");
  state.record.session.localID = "s2";
  render();
  assert.equal(view.elements.messages.children[1].open, false, "same IDs in another session do not inherit expansion");
});

test("thought selection delays collapse but not the terminal state; new turns and identities clear old expansion", () => {
  for (const status of ["ready", "cancelled", "error"]) {
    const doc = new Document(), ui = new CodexChatUI({ service: {} });
    const view = { body: { ownerDocument: doc }, attachmentID: 10, requestSerial: 1,
      elements: { messages: doc.createElement("div") } };
    const state = { status: "generating", record: { session: { localID: "s", config: { model: "gemini-pro" } }, transcript: [
      { id: "q", kind: "message", role: "user", text: "Question" },
      { id: "t", kind: "thought", text: "Thinking", status: "streaming" }
    ] } };
    ui._renderTranscript(view, state);
    const selected = view.elements.messages.children[1];
    doc.defaultView.getSelection = () => ({ isCollapsed: false, rangeCount: 1,
      getRangeAt: () => ({ intersectsNode: node => node === view.elements.messages }) });
    state.status = status;
    ui._renderTranscript(view, state);
    assert.equal(view.transcriptDeferred, true);
    assert.equal(view.elements.messages.children[1], selected);
    doc.defaultView.getSelection = () => ({ isCollapsed: true });
    ui._renderTranscript(view, state);
    assert.equal(view.elements.messages.children[1].open, false);
    state.record.transcript.push({ id: "q2", kind: "message", role: "user", text: "Next" });
    state.status = "generating";
    ui._renderTranscript(view, state);
    assert.equal(view.elements.messages.children[1].open, false);
  }
});

test("copy log action writes the developer report to the clipboard", async t => {
  const doc = new Document();
  let copied = "";
  doc.defaultView.navigator.clipboard.writeText = async (value) => { copied = value; };
  const body = { ownerDocument: doc };
  bindReader(t, body);
  const copyLog = new Node("button");
  const ui = new CodexChatUI({
    service: {
      async getDiagnosticReport(attachmentID) {
        assert.equal(attachmentID, 10);
        return { schemaVersion: 1, eventCount: 2, events: [{ sessionUpdate: "tool_call" }] };
      }
    }
  });
  ui.views.set(body, {
    body,
    attachmentID: 10,
    elements: {
      input: new Node("textarea"),
      notices: new Node("div"),
      copyLog
    }
  });

  await ui._run(body, "copy-log");
  assert.equal(JSON.parse(copied).eventCount, 2);
  assert.equal(copyLog.textContent, "已复制 2 条");
  assert.equal(copyLog.dataset.copiedCount, "2");
});

test("source contains no innerHTML sink and the only configured ACP mode is agent", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../plugin/content/codex-chat-ui.js"),
    "utf8"
  );
  assert.doesNotMatch(source, /\.innerHTML\s*=/u);
  assert.equal(Constants.ACP_MODE, "agent");
  assert.notEqual(Constants.ACP_MODE, "agent-full-access");
});

test("Item Pane Fluent messages localize attributes without replacing the section body", () => {
  for (const locale of ["en-US", "zh-CN"]) {
    const source = fs.readFileSync(
      path.join(__dirname, `../plugin/locale/${locale}/${CODEX_L10N_RESOURCE}`),
      "utf8"
    );
    assert.match(
      source,
      /^smart-paper-translator-codex-chat-pane-header[ \t]*=[ \t]*\r?\n[ \t]+\.label[ \t]*=[ \t]*\S/mu
    );
    assert.match(
      source,
      /^smart-paper-translator-codex-chat-pane-sidenav[ \t]*=[ \t]*\r?\n[ \t]+\.tooltiptext[ \t]*=[ \t]*\S/mu
    );
    assert.doesNotMatch(
      source,
      /^smart-paper-translator-codex-chat-pane-(?:header|sidenav)[ \t]*=[ \t]*\S/mu
    );
  }
});

test("Codex localization replaces the legacy hot-update resource", () => {
  const links = [];
  const makeLink = (href) => ({
    getAttribute(name) { return name === "href" ? href : "localization"; },
    remove() {
      const index = links.indexOf(this);
      if (index >= 0) links.splice(index, 1);
    }
  });
  links.push(makeLink("smart-paper-translator.ftl"));
  const inserted = [];
  const win = {
    document: {
      querySelectorAll() { return links; }
    },
    MozXULElement: {
      insertFTLIfNeeded(resource) {
        inserted.push(resource);
        if (!links.some((link) => link.getAttribute("href") === resource)) {
          links.push(makeLink(resource));
        }
      }
    }
  };

  const link = ensureCodexLocalization(win);
  assert.deepEqual(inserted, [CODEX_L10N_RESOURCE]);
  assert.equal(links.some((item) => item.getAttribute("href") === "smart-paper-translator.ftl"), false);
  assert.equal(link.getAttribute("href"), CODEX_L10N_RESOURCE);
});

test("Codex localization is available before Item Pane registration", () => {
  const originalZotero = global.Zotero;
  const order = [];
  let registration;
  const win = {
    document: { querySelectorAll: () => [] },
    MozXULElement: {
      insertFTLIfNeeded(resource) { order.push(`localize:${resource}`); }
    }
  };
  global.Zotero = {
    getMainWindows: () => [win],
    ItemPaneManager: {
      registerSection(options) {
        order.push("register");
        registration = options;
        return "qualified-codex-pane";
      },
      unregisterSection(paneID) { order.push(`unregister:${paneID}`); }
    }
  };

  try {
    const ui = new CodexChatUI({ rootURI: "jar:test!/" });
    ui.init("smart-paper-translator@zotero.local");
    assert.deepEqual(order.slice(0, 2), [
      `localize:${CODEX_L10N_RESOURCE}`,
      "register"
    ]);
    assert.equal(registration.header.l10nID, CODEX_HEADER_L10N_ID);
    assert.equal(registration.sidenav.l10nID, CODEX_SIDENAV_L10N_ID);
    ui.shutdown();
    assert.equal(order.at(-1), "unregister:qualified-codex-pane");
  }
  finally {
    global.Zotero = originalZotero;
  }
});

test("sidebar renders per-PDF model controls before the first session is created", () => {
  const doc = new Document();
  const configuration = new Node("div");
  const body = { ownerDocument: doc };
  const ui = new CodexChatUI({ service: { setSessionConfig: async () => {} } });
  ui._renderConfig({
    body,
    attachmentID: 10,
    elements: { configuration, notices: new Node("div") }
  }, {
    status: "idle",
    record: {
      session: {
        id: null,
        config: { model: null, reasoningEffort: null }
      }
    },
    configOptions: [
      {
        id: "model",
        currentValue: "model-a",
        options: [{ value: "model-a", name: "Model A" }, { value: "model-b", name: "Model B" }]
      },
      {
        id: "reasoning_effort",
        currentValue: "high",
        options: [{ value: "high", name: "High" }]
      }
    ]
  });
  const nodes = descendants(configuration);
  assert.equal(nodes.filter((node) => node.localName === "select").length, 3);
  assert.ok(nodes.some((node) => /设置页只提供默认值/u.test(node.textContent)));
});

test("sidebar full selected labels stay synchronized with native controls and failed selection rollback", async () => {
  const doc = new Document(), configuration = doc.createElement("div");
  const name = "openai-codex/GPT-6 Astra with a long model name";
  let rejectChange;
  const ui = new CodexChatUI({ service: { setSessionConfig: () => new Promise((_resolve, reject) => { rejectChange = reject; }) } });
  const view = { body: { ownerDocument: doc }, attachmentID: 10, agentId: "pi", requestSerial: 1,
    elements: { configuration, notices: new Node("div") } };
  const state = { status: "ready", record: { session: { id: "pi-session", config: { model: "a", reasoningEffort: "max" } } },
    configOptions: [
      { id: "model", currentValue: "a", options: [{ value: "a", name }, { value: "b", name: "Another model" }] },
      { id: "reasoning_effort", currentValue: "max", options: [{ value: "max", name: "Thinking: max" }] }
    ] };
  ui._renderConfig(view, state);
  const controls = descendants(configuration).filter(node => node.localName === "select");
  const labels = descendants(configuration).filter(node => node.className === "spt-codex-config-value");
  assert.equal(labels[0].textContent, name);
  assert.equal(labels[0].getAttribute("aria-hidden"), "true");
  assert.equal(labels[1].textContent, "Thinking: max");
  controls[0].value = "b";
  const changed = controls[0].dispatchEvent({ type: "change" });
  assert.equal(labels[0].textContent, "Another model");
  assert.equal(controls[0].disabled, true);
  rejectChange(new Error("Configuration rejected"));
  await changed;
  assert.equal(controls[0].value, "a");
  assert.equal(controls[0].disabled, false);
  assert.equal(labels[0].textContent, name);
  assert.equal(controls[0].title, name);
  state.status = "generating";
  ui._renderConfig(view, state);
  assert.ok(descendants(configuration).filter(node => node.localName === "select").every(node => node.disabled));
});

test("rapid Agent switches ignore late local history and subscription responses", async () => {
  const original = global.Zotero;
  global.Zotero = { Reader: { getByTabID: () => ({ itemID: 10 }) } };
  let active = "codex", finishCodex;
  const subscriptions = {};
  const ui = new CodexChatUI({ service: {
    getActiveAgent: async () => active,
    forAgent: agentId => ({
      subscribe(_id, callback) { subscriptions[agentId] = callback; return () => {}; },
      load: async () => agentId === "codex" ? new Promise(resolve => { finishCodex = resolve; }) : { agentId, record: { draft: { screenshots: [] } } }
    })
  } });
  const doc = new Document(), body = doc.createElement("section");
  body.closestValues = { "item-details": { tabID: "tab-10" } };
  ui._renderShell({ doc, body });
  const updates = [];
  ui._updateView = (_view, state) => updates.push(state.agentId);
  ui._draftFor(10, true, "codex").question = "Codex draft";
  ui._draftFor(10, true, "pi").question = "Pi draft";
  try {
    const old = ui._loadView({ body });
    await new Promise(resolve => setImmediate(resolve));
    active = "pi";
    await ui._loadView({ body });
    finishCodex({ agentId: "codex", record: { draft: { screenshots: [] } } });
    await old;
    subscriptions.codex({ agentId: "codex" });
    assert.deepEqual(updates, ["pi"]);
    assert.equal(ui.views.get(body).elements.input.value, "Pi draft");
    assert.equal(ui._draftFor(10, false, "codex").question, "Codex draft");
  } finally { global.Zotero = original; }
});

test("selection and screenshot drafts use their owning Agent even after a selection changes", async () => {
  const original = global.Zotero;
  global.Zotero = { Reader: { getByTabID: () => ({ itemID: 10 }) } };
  let active = "pi";
  const saves = [];
  const ui = new CodexChatUI({ service: {
    getActiveAgent: async () => active,
    forAgent: agentId => ({ saveScreenshotDrafts: async () => { saves.push(agentId); return [makeScreenshot({ id: `shot-${agentId}` })]; } })
  } });
  ui._revealCodexPane = async () => false;
  try {
    await ui.addSelectionContext({ attachmentID: 10, tabID: "tab-10", selection: makeSelection({ text: "Pi context" }) });
    active = "codex";
    await ui.addScreenshotContexts({ attachmentID: 10, tabID: "tab-10", agentId: "pi", captures: [{}] });
    await ui.addSelectionContext({ attachmentID: 10, tabID: "tab-10", selection: makeSelection({ text: "Codex context" }) });
    assert.deepEqual(saves, ["pi"]);
    assert.equal(ui._draftFor(10, false, "pi").screenshots.length, 1);
    assert.equal(ui._draftFor(10, false, "pi").selections[0].text, "Pi context");
    assert.equal(ui._draftFor(10, false, "codex").selections[0].text, "Codex context");
    assert.equal(ui._draftFor(10, false, "codex").screenshots.length, 0);
  } finally { global.Zotero = original; }
});

test("delayed screenshot removal updates only its original Agent draft", async t => {
  let finish;
  const ui = new CodexChatUI({ service: { forAgent: () => ({ deleteScreenshotDrafts: () => new Promise(resolve => { finish = resolve; }) }) } });
  const doc = new Document(), body = doc.createElement("section");
  bindReader(t, body);
  ui._renderShell({ doc, body });
  const view = ui.views.get(body);
  view.attachmentID = 10; view.agentId = "codex";
  ui._draftFor(10, true, "codex").screenshots = [makeScreenshot()];
  ui._draftFor(10, true, "pi").screenshots = [makeScreenshot()];
  ui._renderDraftContexts(view);
  const remove = descendants(view.elements.draftContexts).find(node => node.textContent === "移除");
  const pending = remove.listeners.get("click")();
  view.agentId = "pi";
  finish(); await pending;
  assert.equal(ui._draftFor(10, false, "codex").screenshots.length, 0);
  assert.equal(ui._draftFor(10, false, "pi").screenshots.length, 1);
});

test("Agent and Codex access selectors stay locked until cancellation finishes", () => {
  const doc = new Document(), body = doc.createElement("section");
  const ui = new CodexChatUI({ service: {} });
  ui._renderShell({ doc, body });
  const view = ui.views.get(body);
  view.attachmentID = 10;
  const state = { status: "ready", configOptions: [], record: { session: { config: {} } } };
  for (const status of ["connecting", "generating", "waiting-approval", "cancelling", "ready"]) {
    state.status = status; view.state = state;
    ui._renderConfig(view, state);
    ui._updateComposerAvailability(view);
    const access = descendants(view.elements.configuration).find(node => node.localName === "select");
    assert.equal(view.elements.agent.disabled, status !== "ready");
    assert.equal(access.disabled, status !== "ready");
  }
  view.agentId = "pi";
  ui._renderConfig(view, state);
  assert.equal(descendants(view.elements.configuration).some(node => node.localName === "select"), false);
});

test("OpenCode exposes native session modes with full labels and rolls back rejected changes", async t => {
  const doc = new Document(), body = doc.createElement("section");
  bindReader(t, body);
  const changes = [];
  const ui = new CodexChatUI({ service: { forAgent: () => ({ setSessionConfig: async (...args) => { changes.push(args); throw new Error("mode rejected"); } }) } });
  ui._renderShell({ doc, body });
  const view = ui.views.get(body); view.attachmentID = 10; view.agentId = "opencode";
  const state = { status: "ready", configOptions: [{ id: "mode", currentValue: "plan", options: [
    { value: "plan", name: "Plan and carefully review this paper" }, { value: "build", name: "Build" }
  ] }], record: { session: { config: { mode: null, agentMode: "plan" } } } };
  ui._renderConfig(view, state);
  const picker = descendants(view.elements.configuration).find(node => node.localName === "select");
  assert.deepEqual(picker.children.map(node => node.value), ["plan", "build"]);
  picker.value = "build";
  await picker.listeners.get("change")();
  assert.deepEqual(changes, [[10, "mode", "build"]]);
  assert.equal(picker.value, "plan");
  assert.ok(descendants(view.elements.configuration).some(node => node.textContent === "Plan and carefully review this paper"));
  state.status = "waiting-approval";
  ui._renderConfig(view, state);
  assert.equal(descendants(view.elements.configuration).find(node => node.localName === "select").disabled, true);
  ui._destroyView(body);
});
