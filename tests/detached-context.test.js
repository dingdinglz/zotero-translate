"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CodexChatUI } = require("../plugin/content/codex-chat-ui.js");

function setup(t) {
  const readers = new Map([["a", { itemID: 10 }], ["b", { itemID: 20 }]]);
  const previous = global.Zotero;
  global.Zotero = { Reader: { getByTabID: id => readers.get(id) } };
  t.after(() => { global.Zotero = previous; });
  const revealed = [], focused = [], captures = [], saves = [];
  const ui = new CodexChatUI({
    service: {
      getActiveAgent: async id => id === 10 ? "pi" : "codex",
      saveScreenshotDrafts: async (id, images) => { saves.push(id); return images; }
    },
    canStartScreenshotCapture: () => true,
    requestScreenshotCapture: context => { captures.push(context); }
  });
  ui._revealCodexPane = async tabID => { revealed.push(tabID); return true; };
  const owner = { Zotero_Tabs: { selectedID: "a" } };
  const popup = { focus() { focused.push("window"); } };
  ui.detachedWindows = new Map([[10, popup]]);
  const view = (id, name, tabID) => {
    const body = {
      ownerDocument: { defaultView: tabID ? owner : popup },
      closest: () => tabID ? { tabID } : null
    };
    const v = {
      body, attachmentID: id, agentId: id === 10 ? "pi" : "codex", state: { status: "ready" },
      elements: { input: { value: "", focus: () => focused.push(name) }, send: {}, screenshot: {} }
    };
    ui.views.set(body, v);
    return v;
  };
  const a = view(10, "A sidebar", "a"), b = view(20, "B sidebar", "b");
  const detached = view(10, "A popup", null);
  detached.detachedContext = { owner, attachmentID: 10, tabID: "a" };
  return { ui, readers, owner, popup, a, b, detached, revealed, focused, captures, saves };
}

const selection = {
  schemaVersion: 1, source: "source.pdf", text: "paper A context",
  location: { coordinateSystem: "pdf-points", pageIndex: 1, pageNumber: 2, rects: [[1, 2, 3, 4]] }
};

test("Reader context additions only update the moved paper's draft without revealing or moving focus", async t => {
  const { ui, owner, a, b, detached, revealed, focused, saves } = setup(t);
  owner.Zotero_Tabs.selectedID = "b";
  const focusKey = ui._draftFocusKey("a", 10);
  ui.pendingDraftFocus.add(focusKey);
  const context = { tabID: "a", attachmentID: 10 };
  assert.deepEqual(await ui.addSelectionContext({ ...context, selection }),
    { added: true, revealed: false, detached: true });
  assert.deepEqual(await ui.addScreenshotContexts({ ...context, agentId: "pi", captures: [{ id: "one" }] }),
    { added: 1, revealed: false, detached: true });
  assert.deepEqual(saves, [10]);
  assert.equal(ui._draftFor(10, false, "pi").selections[0].text, selection.text);
  assert.equal(ui._draftFor(10, false, "pi").screenshots[0].id, "one");
  assert.equal(ui._draftFor(10, false, "codex"), null);
  assert.equal(ui._draftFor(20, false), null);
  assert.equal(ui.pendingDraftFocus.has(focusKey), false);
  for (const view of [detached, a]) {
    ui.pendingDraftFocus.add(focusKey);
    assert.equal(ui._focusDraftInput(view), false);
    assert.equal(ui.pendingDraftFocus.has(focusKey), false);
  }
  assert.deepEqual(revealed, []);
  assert.deepEqual(focused, []);

  // Paper B is still docked. Its own selection behaves just as before.
  assert.deepEqual(await ui.addSelectionContext({ tabID: "b", attachmentID: 20, selection }),
    { added: true, revealed: true });
  assert.deepEqual(revealed, ["b"]);
  assert.deepEqual(focused, ["B sidebar"]);
  assert.equal(ui._canRequestScreenshot(a), false);
  assert.equal(ui._canRequestScreenshot(b), true);
});

test("detached capture rechecks the owner and live attachment mapping on click, including reselect and reopen", async t => {
  const { ui, readers, owner, detached, captures } = setup(t);
  ui.refreshAvailability({ detachedOnly: true });
  assert.equal(detached.elements.screenshot.disabled, false);
  // No UI refresh in between: an old enabled button cannot use the new reader.
  owner.Zotero_Tabs.selectedID = "b";
  await assert.rejects(ui._requestScreenshot(detached, "old-shot"), /Reader/u);
  assert.deepEqual(captures, []);
  ui.refreshAvailability({ detachedOnly: true });
  assert.equal(detached.elements.screenshot.disabled, true);
  owner.Zotero_Tabs.selectedID = "a";
  readers.delete("a");
  await assert.rejects(ui._requestScreenshot(detached), /Reader/u);
  readers.set("a-reopened", { itemID: 10 });
  owner.Zotero_Tabs.selectedID = "a-reopened";
  ui.refreshAvailability({ detachedOnly: true });
  assert.equal(detached.elements.screenshot.disabled, false);
  await ui._requestScreenshot(detached, "old-shot");
  assert.deepEqual(captures, [{ tabID: "a-reopened", attachmentID: 10, agentId: "pi", replaceScreenshotID: "old-shot" }]);
  owner.closed = true;
  await assert.rejects(ui._requestScreenshot(detached), /Reader/u);
  owner.closed = false;
  ui.detachedWindows.delete(10);
  await assert.rejects(ui._requestScreenshot(detached), /Reader/u);
  ui.detachedWindows.set(10, {});
  ui.views.delete(detached.body);
  await assert.rejects(ui._requestScreenshot(detached), /Reader/u);
  assert.equal(captures.length, 1);
});

test("a handoff during capture persistence merges by screenshot ID instead of duplicating a restored file", async t => {
  const { ui } = setup(t);
  const draft = ui._draftFor(10, true, "pi");
  draft.screenshots = [{ id: "old" }, { id: "keep" }];
  let finish;
  ui.service.saveScreenshotDrafts = () => new Promise(resolve => { finish = resolve; });
  const deleted = [];
  ui.service.deleteScreenshotDrafts = async (_id, images) => { deleted.push(...images.map(s => s.id)); };
  const saving = ui.addScreenshotContexts({ tabID: "a", attachmentID: 10, agentId: "pi", captures: [{}], replaceScreenshotID: "old" });
  draft.screenshots = [{ id: "keep" }, { id: "old" }, { id: "new" }];
  finish([{ id: "new", localURI: "file:///test/new.png" }]);
  await saving;
  assert.deepEqual(deleted, ["old"]);
  assert.deepEqual(draft.screenshots.map(s => s.id), ["keep", "new"]);
  assert.equal(draft.screenshots[1].localURI, "file:///test/new.png");
});

test("tab-only refresh touches only detached controls; ordinary availability refresh still covers all views", t => {
  const { ui, a, b, detached } = setup(t);
  const updated = [];
  ui._updateComposerAvailability = view => updated.push(view);
  ui.refreshAvailability({ detachedOnly: true });
  assert.deepEqual(updated, [detached]);
  updated.length = 0;
  ui.refreshAvailability();
  assert.deepEqual(updated, [a, b, detached]);
});

test("detach/reattach during screenshot persistence cannot cause a delayed sidebar reveal or focus", async t => {
  const { ui, focused, revealed, popup } = setup(t);
  for (const detachedAtStart of [true, false]) {
    if (detachedAtStart) ui.detachedWindows.set(10, popup);
    else ui.detachedWindows.delete(10);
    let finish;
    ui.service.saveScreenshotDrafts = () => new Promise(resolve => { finish = resolve; });
    const pending = ui.addScreenshotContexts({ tabID: "a", attachmentID: 10, captures: [{}], agentId: "pi" });
    if (detachedAtStart) ui.detachedWindows.delete(10);
    else ui.detachedWindows.set(10, popup);
    finish([{ id: String(detachedAtStart) }]);
    assert.equal((await pending).revealed, false);
  }
  assert.deepEqual(focused, []);
  assert.deepEqual(revealed, []);
  assert.equal(ui.pendingDraftFocus.size, 0);
});
