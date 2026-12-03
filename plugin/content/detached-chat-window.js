(function (global) {
  "use strict";

  const modules = global.SmartPaperTranslatorModules = global.SmartPaperTranslatorModules || {};
  const URI = "chrome://smart-paper-translator/content/detached-chat.xhtml";
  const FEATURES = "chrome,dialog=no,resizable,width=720,height=800";

  function listen(target, type, fn) {
    target.addEventListener(type, fn);
    return () => target.removeEventListener(type, fn);
  }

  function topEvent(event, win) {
    return event.isTrusted !== false && (event.target === win || event.target === win.document);
  }

  class DetachedChatWindow {
    // One manager per plugin, not per Reader. openWindow may be async in tests;
    // native openDialog receives no chat state, functions or dialog arguments.
    constructor({ openWindow, log } = {}) {
      this.openWindow = openWindow || ((owner, ...args) => owner.openDialog(...args));
      this.log = log || (() => {});
      this.records = new Map();
      this.goneOwners = new WeakSet();
      this.stopped = false;
    }

    _live(record) {
      return this.records.get(record.id) === record && !this.stopped && !record.owner.closed &&
        !record.win?.closed && (!record.doc || (record.doc === record.win.document && record.doc.documentURI === URI));
    }

    has(id) {
      const record = this.records.get(id);
      return !!record?.cleanup && this._live(record);
    }

    focus(id) {
      if (!this.has(id)) return false;
      this.records.get(id).win.focus();
      return true;
    }

    // Resolves true only for a mounted view, false for a stale/failed/closed open.
    open({ owner, attachmentID: id, title, isCurrent, mount, onChange } = {}) {
      if (this.stopped || !owner || owner.closed || this.goneOwners.has(owner) ||
          !Number.isSafeInteger(id) || id <= 0) return Promise.resolve(false);
      const existing = this.records.get(id);
      if (existing) {
        if (this._live(existing)) {
          this.focus(id);
          return existing.ready;
        }
        this._remove(existing);
        // Removal notifies the UI synchronously; it may have reopened or shut down.
        return this.open({ owner, attachmentID: id, title, isCurrent, mount, onChange });
      }
      if (typeof isCurrent !== "function" || typeof mount !== "function") return Promise.resolve(false);

      const record = { id, owner, title, mount, isCurrent, onChange, listeners: [] };
      record.ready = new Promise(resolve => { record.resolve = resolve; });
      this.records.set(id, record);
      try {
        const ownerClosed = event => {
          if (topEvent(event, owner)) this.closeForWindow(owner);
        };
        // A close request can be cancelled by Zotero. Only final unload (or
        // bootstrap's onMainWindowUnload) ends the owner's lifetime.
        record.listeners.push(listen(owner, "unload", ownerClosed));
        if (!isCurrent() || !this._live(record)) this._remove(record);
        else {
          record.timer = global.setTimeout(() => this._fail(record, new Error("Detached chat window load timed out")), 15000);
          const result = this.openWindow(owner, URI, "_blank", FEATURES);
          if (typeof result?.then === "function") {
            Promise.resolve(result).then(win => this._attach(record, win)).catch(error => this._fail(record, error));
          }
          else this._attach(record, result);
        }
      }
      catch (error) { this._fail(record, error); }
      return record.ready;
    }

    _attach(record, win) {
      if (!this._live(record)) {
        this._remove(record);
        if (win !== record.owner) this._closeWindow(win);
        return;
      }
      if (!win || win === record.owner) throw new Error("Detached chat window unavailable");
      record.win = win;
      if (win.closed || !win.document) return this._remove(record);
      record.listeners.push(listen(win, "unload", event => {
        if (event.isTrusted === false) return;
        // about:blank unloads normally on the way in. Subframes (charts) and
        // a late initial document unload are not this view's lifetime boundary.
        const leavingTarget = record.doc ? event.target === record.doc :
          event.target === win.document && win.document.documentURI === URI;
        if (leavingTarget || (win.closed && topEvent(event, win))) {
          this._remove(record, !win.closed);
        }
      }));
      const loaded = event => {
        try {
          if (!record.stopLoading) return; // A queued load cannot mount the same window twice.
          const doc = win.document;
          if (event && (event.isTrusted === false || event.target !== doc)) return;
          if (!this._live(record)) return this._remove(record);
          const uri = doc.documentURI;
          if (uri === "about:blank") return;
          if (uri !== URI || doc.defaultView !== win) throw new Error("Unexpected detached chat document");
          if (doc.readyState !== "complete") return;
          if (!doc.body) throw new Error("Missing detached chat body");
          record.stopLoading();
          record.doc = doc;
          if (!record.isCurrent() || !this._live(record)) return this._remove(record);
          if (record.title) doc.title = record.title;
          const cleanup = record.mount({ win, doc, body: doc.body });
          if (typeof cleanup !== "function") throw new Error("Detached view did not provide cleanup");
          if (!this._live(record)) {
            // mount can synchronously close the owner before returning cleanup.
            try { cleanup(); }
            finally { this._remove(record); }
            return;
          }
          record.cleanup = cleanup;
          // The tab, source view, and their closures are not lifetime owners.
          record.isCurrent = record.mount = null;
          record.resolve(true);
          this._changed(record);
        }
        catch (error) { this._fail(record, error); }
      };
      const offLoad = listen(win, "load", loaded);
      record.stopLoading = () => {
        record.stopLoading = null;
        global.clearTimeout(record.timer);
        offLoad();
      };
      loaded(); // openDialog may already have returned the complete target document.
    }

    _changed(record) {
      try { record.onChange?.(); }
      catch (error) { this.log("Detached chat state notification failed", error); }
    }

    _fail(record, error) {
      if (this.records.get(record.id) !== record) return;
      this.log("Detached chat opening failed", error);
      this._remove(record);
    }

    _closeWindow(win) {
      try { if (win && !win.closed) win.close(); }
      catch (error) { this.log("Detached chat window close failed", error); }
    }

    _remove(record, closeWindow = true) {
      if (this.records.get(record.id) !== record) return;
      this.records.delete(record.id);
      global.clearTimeout(record.timer);
      for (const off of [record.stopLoading, ...record.listeners.splice(0)]) {
        try { off?.(); }
        catch (error) { this.log("Detached chat listener cleanup failed", error); }
      }
      record.isCurrent = record.mount = null;
      try { record.cleanup?.(); }
      catch (error) { this.log("Detached chat view cleanup failed", error); }
      if (closeWindow) this._closeWindow(record.win);
      record.resolve(false);
      this._changed(record);
      record.onChange = record.cleanup = record.doc = record.win = null;
    }

    close(id) {
      const record = this.records.get(id);
      if (record) this._remove(record);
    }

    closeForWindow(owner) {
      this.goneOwners.add(owner);
      for (const record of [...this.records.values()]) {
        if (record.owner === owner) this._remove(record);
      }
    }

    shutdown() {
      this.stopped = true;
      for (const record of [...this.records.values()]) this._remove(record);
    }
  }

  modules.DetachedChatWindow = { DetachedChatWindow };
  if (typeof module !== "undefined" && module.exports) module.exports = modules.DetachedChatWindow;
})(typeof globalThis !== "undefined" ? globalThis : this);
