"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DetachedChatWindow } = require("../plugin/content/detached-chat-window.js");

const URI = "chrome://smart-paper-translator/content/detached-chat.xhtml";
const tick = () => new Promise(resolve => setImmediate(resolve));

class MockWindow {
  constructor(uri = "about:blank") {
    this.listeners = new Map();
    this.navigate(uri);
    this.closed = false;
    this.focuses = 0;
    this.closes = 0;
  }
  navigate(uri, readyState = "complete") {
    this.document = { documentURI: uri, defaultView: this, readyState, body: {}, title: "Agents" };
    return this.document;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    const entries = this.listeners.get(type);
    entries?.delete(fn);
    if (!entries?.size) this.listeners.delete(type);
  }
  emit(type, target = this, isTrusted = true) {
    for (const fn of [...this.listeners.get(type) || []]) fn({ type, target, isTrusted });
  }
  focus() { this.focuses++; }
  close() {
    this.closes++;
    this.emit("close");
    this.closed = true;
    this.emit("unload", this.document);
  }
}

function fixture({ openWindow } = {}) {
  const owner = new MockWindow("chrome://zotero/content/zoteroPane.xhtml");
  const child = new MockWindow();
  const opened = [], mounted = [], changed = [], logged = [];
  let cleaned = 0;
  const manager = new DetachedChatWindow({ ...(openWindow && { openWindow }), log: message => logged.push(message) });
  owner.openDialog = (...args) => { opened.push(args); return child; };
  const request = {
    owner, attachmentID: 12, tabID: "reader-tab", title: "Agents — <paper title>", isCurrent: () => true,
    mount(args) { mounted.push(args); return () => { cleaned++; }; },
    onChange() { changed.push(manager.has(12)); }
  };
  return { owner, child, manager, request, opened, mounted, changed, logged, cleaned: () => cleaned };
}

function load(win, uri = URI) { win.emit("load", win.navigate(uri)); }

test("one fixed ordinary chrome window per attachment, shared pending open and explicit focus", async () => {
  const f = fixture();
  const { manager, owner, child, request } = f;
  const p = manager.open(request);
  const otherOwner = new MockWindow();
  const duplicate = manager.open({ ...request, owner: otherOwner, tabID: "other-tab" });
  assert.equal(duplicate, p);
  assert.equal(manager.has(12), false);
  assert.equal(manager.focus(12), false);
  assert.equal(f.opened.length, 1);
  const [url, name, features] = f.opened[0];
  assert.equal(f.opened[0].length, 3);
  assert.equal(url, URI);
  assert.equal(name, "_blank");
  assert.match(features, /\bdialog=no\b/);
  assert.match(features, /\bresizable\b/);
  assert.doesNotMatch(features, /modal|alwaysRaised|dependent|screen[XY]|(?:left|top)=/i);
  load(child);
  assert.deepEqual(await Promise.all([p, duplicate]), [true, true]);
  assert.deepEqual(f.mounted, [{ win: child, doc: child.document, body: child.document.body }]);
  assert.equal(child.document.title, request.title);
  assert.deepEqual(f.changed, [true]);
  assert.equal(await manager.open({ ...request, owner: otherOwner }), true);
  assert.equal(manager.focus(12), true);
  assert.equal(child.focuses, 2);
  assert.equal(owner.focuses + otherOwner.focuses, 0);
  assert.equal(f.mounted.length, 1);
  manager.shutdown();
});

test("only the complete current top-level document may mount; stale/iframe/chart events have no effect", async () => {
  const { manager, owner, child, request, mounted, cleaned } = fixture();
  const p = manager.open(request);
  const blank = child.document, iframe = new MockWindow(URI);
  child.emit("load", blank);
  child.emit("unload", blank);
  const target = child.navigate(URI, "loading");
  child.emit("load", target);
  target.readyState = "complete";
  child.emit("load", iframe.document);
  child.emit("load", blank);
  child.emit("load", child);
  child.emit("load", target, false);
  owner.emit("unload", iframe.document);
  child.emit("close", iframe.document);
  assert.equal(mounted.length, 0);
  const [lateLoad] = child.listeners.get("load");
  child.emit("load", target);
  lateLoad({ target, isTrusted: true });
  child.emit("unload", blank);
  child.emit("unload", iframe.document);
  assert.equal(await p, true);
  assert.equal(manager.has(12), true);
  assert.equal(mounted.length, 1);
  assert.equal(cleaned(), 0);
  assert.equal(child.listeners.has("load"), false);
  child.emit("unload", target);
  assert.equal(manager.has(12), false);
  assert.equal(cleaned(), 1);
  assert.equal(child.listeners.size + owner.listeners.size, 0);
});

test("source guard is checked before opening and immediately before mount, never for a mounted view", async () => {
  const { manager, request, owner, child, opened, mounted, cleaned, changed } = fixture();
  let current = false, checks = 0;
  request.isCurrent = () => { checks++; return current; };
  assert.equal(await manager.open(request), false);
  assert.equal(opened.length, 0);
  current = true;
  const pending = manager.open(request);
  current = false;
  load(child);
  assert.equal(await pending, false);
  assert.equal(mounted.length, 0);
  assert.equal(child.closed, true);
  current = true;
  const replacement = new MockWindow(URI);
  owner.openDialog = () => replacement;
  assert.equal(await manager.open(request), true);
  const afterMount = checks;
  current = false; // tab switched or closed; detached window still owns this view
  assert.equal(manager.has(12), true);
  assert.equal(manager.focus(12), true);
  assert.equal(await manager.open(request), true);
  replacement.close();
  assert.equal(owner.focuses, 0);
  assert.equal(manager.has(12), false);
  assert.equal(cleaned(), 1);
  assert.equal(checks, afterMount);
  assert.deepEqual(changed.slice(-2), [true, false]);
  manager.close(12);
  assert.equal(cleaned(), 1);
  assert.equal(owner.listeners.size + replacement.listeners.size, 0);
});

test("a cancelled owner or child close request does not return the chat to the sidebar", async () => {
  const { manager, owner, child, request, cleaned } = fixture();
  child.navigate(URI);
  assert.equal(await manager.open(request), true);
  owner.emit("close");
  child.emit("close");
  assert.equal(manager.has(12), true);
  assert.equal(cleaned(), 0);
  child.close();
  assert.equal(cleaned(), 1);
  owner.openDialog = () => new MockWindow(URI);
  assert.equal(await manager.open(request), true);
  manager.shutdown();
});

test("close before load (including about:blank) resolves open and discards a queued load", async () => {
  const { manager, request, child, owner, mounted } = fixture();
  const pending = manager.open(request);
  const [queued] = child.listeners.get("load");
  child.close();
  assert.equal(await pending, false);
  queued({ target: child.navigate(URI) });
  assert.equal(mounted.length, 0);
  assert.equal(child.listeners.size + owner.listeners.size, 0);
});

test("unload of the detached document while still loading ends the pending open", async () => {
  const { manager, request, child, owner, mounted } = fixture();
  child.navigate(URI, "interactive");
  const pending = manager.open(request);
  child.emit("unload", child.document);
  assert.equal(await pending, false);
  assert.equal(child.closed, true);
  assert.equal(mounted.length, 0);
  assert.equal(child.listeners.size + owner.listeners.size, 0);
});

test("refuse other URIs, a foreign defaultView and a missing body without invoking mount", async () => {
  for (const mutate of [
    win => { win.navigate(URI + "?redirect=true"); },
    win => { win.navigate("chrome://smart-paper-translator/content/branch-chat.xhtml"); },
    win => { win.navigate(URI).defaultView = new MockWindow(); },
    win => { win.navigate(URI).body = null; }
  ]) {
    const { manager, request, owner, child, mounted, changed } = fixture();
    mutate(child);
    assert.equal(await manager.open(request), false);
    assert.equal(mounted.length, 0);
    assert.equal(child.closed, true);
    assert.deepEqual(changed, [false]);
    assert.equal(child.listeners.size + owner.listeners.size, 0);
  }
});

test("recheck the pinned document if the source guard re-enters navigation", async () => {
  const { manager, request, child, mounted } = fixture();
  let checks = 0;
  const pending = manager.open({ ...request, isCurrent() {
    if (++checks === 2) child.navigate("about:blank");
    return true;
  } });
  load(child);
  assert.equal(await pending, false);
  assert.equal(mounted.length, 0);
  assert.equal(child.closed, true);
});

test("a throwing cleanup does not strand other windows or leave listeners active", async () => {
  const { manager, request, owner, child, changed, logged } = fixture();
  child.navigate(URI);
  assert.equal(await manager.open({ ...request, mount: () => () => { throw new Error("unexpected cleanup failure"); } }), true);
  const second = new MockWindow(URI);
  owner.openDialog = () => second;
  assert.equal(await manager.open({ ...request, attachmentID: 13, onChange: null }), true);
  manager.closeForWindow(owner);
  assert.equal(child.closed && second.closed, true);
  assert.equal(owner.listeners.size + child.listeners.size + second.listeners.size, 0);
  assert.deepEqual(changed, [true, false]);
  assert.equal(logged.length, 1);
});

test("failed mount notifies removal, frees the slot, and permits retry", async () => {
  const { manager, owner, request, child, changed, cleaned } = fixture();
  child.navigate(URI);
  assert.equal(await manager.open({ ...request, mount() { throw new Error("mount failed"); } }), false);
  assert.deepEqual(changed, [false]);
  assert.equal(owner.listeners.size + child.listeners.size, 0);
  const retry = new MockWindow(URI);
  owner.openDialog = () => retry;
  assert.equal(await manager.open(request), true);
  retry.closed = true; // native closed flag can precede unload
  assert.equal(manager.has(12), false);
  assert.equal(manager.focus(12), false);
  manager.close(12);
  assert.equal(cleaned(), 1);
  assert.equal(owner.listeners.size + retry.listeners.size, 0);
});

test("late async open never mounts or closes a replacement; closing doesn't wait for the opener", async () => {
  let deliver, count = 0;
  const replacement = new MockWindow(URI);
  const { manager, request, mounted, changed } = fixture({ openWindow: () => ++count === 1
    ? new Promise(resolve => { deliver = resolve; }) : replacement });
  const pending = manager.open(request);
  manager.close(12);
  assert.equal(await pending, false);
  assert.equal(await manager.open(request), true);
  const late = new MockWindow(URI);
  deliver(late);
  await tick();
  assert.equal(late.closed, true);
  assert.equal(replacement.closed, false);
  assert.equal(manager.has(12), true);
  assert.equal(mounted.length, 1);
  assert.deepEqual(changed, [false, true]);
  manager.shutdown();
});

test("owner unload closes only its own mounted and pending records; shutdown invalidates all", async () => {
  let deliver;
  const windows = [new MockWindow(URI), null, new MockWindow(URI)];
  let index = 0;
  const { manager, request, owner, cleaned } = fixture({ openWindow: () => windows[index++] ||
    new Promise(resolve => { deliver = resolve; }) });
  const other = new MockWindow();
  assert.equal(await manager.open(request), true);
  const pending = manager.open({ ...request, attachmentID: 13 });
  assert.equal(await manager.open({ ...request, owner: other, attachmentID: 14 }), true);
  owner.emit("unload", owner.document);
  assert.equal(await pending, false);
  assert.equal(windows[0].closed, true);
  assert.equal(owner.listeners.size, 0);
  assert.equal(manager.has(14), true);
  assert.equal(await manager.open(request), false);
  manager.shutdown();
  manager.shutdown();
  assert.equal(windows[2].closed, true);
  assert.equal(cleaned(), 2);
  assert.equal(other.listeners.size, 0);
  const late = new MockWindow(URI);
  deliver(late);
  await tick();
  assert.equal(late.closed, true);
  assert.equal(await manager.open({ ...request, owner: other }), false);
});

test("shutdown during mount runs the returned cleanup exactly once without announcing a live view", async () => {
  const { manager, request, child, changed } = fixture();
  child.navigate(URI);
  let cleaned = 0;
  assert.equal(await manager.open({ ...request, mount() {
    manager.shutdown();
    return () => { cleaned++; };
  } }), false);
  assert.equal(cleaned, 1);
  assert.deepEqual(changed, [false]);
  assert.equal(child.closed, true);
});
