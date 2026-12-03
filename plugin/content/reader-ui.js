(function (global) {
  "use strict";

  const modules = global.SmartPaperTranslatorModules = global.SmartPaperTranslatorModules || {};
  const Constants = modules.Constants || (
    typeof require === "function" ? require("./constants.js") : null
  );
  const Logic = modules.Logic || (
    typeof require === "function" ? require("./logic.js") : null
  );
  const PDFScreenshot = modules.PDFScreenshot || (
    typeof require === "function" ? require("./pdf-screenshot.js") : null
  );

  const Agents = modules.AgentProviders || (typeof require === "function" ? require("./agent-providers.js") : null);

  function createElement(doc, tag, className, text) {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  }

  function enableTranslationSelection(node, label) {
    node.tabIndex = 0;
    node.setAttribute("role", "region");
    node.setAttribute("aria-label", label);
    // Reader's window-level FocusManager cancels pointerdown on ordinary divs.
    // Keep the native focus and selection defaults within our translated text.
    node.addEventListener("pointerdown", (event) => event.stopPropagation());
    node.addEventListener("copy", (event) => {
      const selection = node.ownerDocument.defaultView?.getSelection();
      if (!event.clipboardData || !selection || selection.isCollapsed || !selection.rangeCount) return;
      for (let index = 0; index < selection.rangeCount; index++) {
        const range = selection.getRangeAt(index);
        if (!node.contains(range.startContainer) || !node.contains(range.endContainer)) return;
      }
      const text = selection.toString();
      if (!text) return;
      // Reader's capture-phase copy handler may already have added a selected
      // PDF annotation. Copy only this DOM selection, without annotation data.
      event.clipboardData.clearData();
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
      event.stopPropagation();
    });
  }

  function normalizeSelectionRects(value) {
    if (!Array.isArray(value) || !value.length) return null;
    const rects = [];
    for (const rect of value) {
      if (!Array.isArray(rect) || rect.length !== 4) return null;
      if (!rect.every((coordinate) =>
        typeof coordinate === "number" && Number.isFinite(coordinate)
      )) return null;
      rects.push(rect.slice());
    }
    return rects;
  }

  function normalizeCodexSelection(annotation) {
    const text = String(annotation?.text || "").trim();
    const position = annotation?.position;
    const pageIndex = position?.pageIndex;
    const rects = normalizeSelectionRects(position?.rects);
    if (!text || !Number.isSafeInteger(pageIndex) || pageIndex < 0 || !rects) return null;
    const pageLabelValue = String(annotation?.pageLabel || "").trim();
    const nextPageRects = position?.nextPageRects == null
      ? null
      : normalizeSelectionRects(position.nextPageRects);
    if (position?.nextPageRects != null && !nextPageRects) return null;
    return {
      schemaVersion: 1,
      source: "source.pdf",
      text,
      location: {
        coordinateSystem: "pdf-points",
        pageIndex,
        pageNumber: pageIndex + 1,
        pageLabel: pageLabelValue || null,
        rects,
        nextPage: nextPageRects
          ? {
              pageIndex: pageIndex + 1,
              pageNumber: pageIndex + 2,
              rects: nextPageRects
            }
          : null
      }
    };
  }

  function createSVGElement(doc, tag, attributes = {}) {
    const element = doc.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value);
    }
    return element;
  }

  function createTranslationIcon(doc, className = "spt-toolbar-icon") {
    const icon = createSVGElement(doc, "svg", {
      class: className,
      viewBox: "0 0 20 20",
      fill: "none",
      "aria-hidden": "true"
    });
    icon.append(
      createSVGElement(doc, "path", {
        d: "M3.25 3.5h8.5v7H7.4l-2.65 2.25V10.5h-1.5z",
        stroke: "currentColor",
        "stroke-width": "1.4",
        "stroke-linejoin": "round"
      }),
      createSVGElement(doc, "path", {
        d: "M8.25 7.75h8.5v7H15.2v2l-2.55-2h-4.4z",
        stroke: "currentColor",
        "stroke-width": "1.4",
        "stroke-linejoin": "round"
      }),
      createSVGElement(doc, "path", {
        d: "M5.4 6.1h4.1M12.05 11.35h2.9",
        stroke: "currentColor",
        "stroke-width": "1.4",
        "stroke-linecap": "round"
      })
    );
    return icon;
  }

  function createSelectionToggleIcon(doc) {
    const icon = createSVGElement(doc, "svg", {
      class: "spt-toolbar-icon spt-selection-toggle-icon",
      viewBox: "0 0 20 20",
      fill: "none",
      "aria-hidden": "true"
    });
    icon.append(
      createSVGElement(doc, "path", {
        d: "M3.25 4.25h9.25v7.5H3.25zM5.25 6.5h5.1M5.25 9.35h3.8",
        stroke: "currentColor",
        "stroke-width": "1.35",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      }),
      createSVGElement(doc, "path", {
        d: "M11.75 13.25h4.8m-1.7-1.7 1.7 1.7-1.7 1.7",
        stroke: "currentColor",
        "stroke-width": "1.35",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      }),
      createSVGElement(doc, "path", {
        class: "spt-selection-disabled-slash",
        d: "M3 3l14 14",
        stroke: "currentColor",
        "stroke-width": "1.8",
        "stroke-linecap": "round"
      })
    );
    return icon;
  }

  function createScreenshotIcon(doc) {
    const icon = createSVGElement(doc, "svg", {
      class: "spt-toolbar-icon spt-screenshot-icon",
      viewBox: "0 0 20 20",
      fill: "none",
      "aria-hidden": "true"
    });
    icon.append(
      createSVGElement(doc, "path", {
        d: "M3.25 6.25h2.1l1.25-1.7h6.8l1.25 1.7h2.1v8.5H3.25z",
        stroke: "currentColor",
        "stroke-width": "1.35",
        "stroke-linejoin": "round"
      }),
      createSVGElement(doc, "circle", {
        cx: "10",
        cy: "10.5",
        r: "2.55",
        stroke: "currentColor",
        "stroke-width": "1.35"
      }),
      createSVGElement(doc, "path", {
        d: "M2.25 3.25v3m0-3h3m12.5 0v3m0-3h-3M2.25 16.75v-3m0 3h3m12.5 0v-3m0 3h-3",
        stroke: "currentColor",
        "stroke-width": "1.2",
        "stroke-linecap": "round"
      })
    );
    return icon;
  }

  function createCloseIcon(doc) {
    const icon = createSVGElement(doc, "svg", {
      class: "spt-close-icon",
      viewBox: "0 0 16 16",
      fill: "none",
      "aria-hidden": "true"
    });
    icon.append(createSVGElement(doc, "path", {
      d: "m4 4 8 8m0-8-8 8",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round"
    }));
    return icon;
  }

  function createCacheTag(doc, extraClass = "") {
    const className = ["spt-status-tag", "spt-cache-tag", extraClass]
      .filter(Boolean)
      .join(" ");
    const tag = createElement(doc, "span", className, "缓存");
    tag.hidden = true;
    tag.setAttribute("aria-label", "内容来自本地缓存");
    return tag;
  }

  class ReaderUI {
    constructor({
      service,
      getPreference,
      setPreference,
      canAddSelectionToCodex,
      addSelectionToCodex,
      screenshotBridge,
      canAddScreenshotToCodex,
      addScreenshotsToCodex,
      getScreenshotAgent,
      onScreenshotStateChanged,
      openFulltext,
      openFulltextVersion,
      stylesheetText,
      log
    } = {}) {
      this.service = service;
      this.getPreference = getPreference;
      this.setPreference = setPreference;
      this.log = log || (() => {});
      this.canAddSelectionToCodex = canAddSelectionToCodex;
      this.addSelectionToCodex = addSelectionToCodex;
      this.screenshotBridge = screenshotBridge || new PDFScreenshot.ZoteroPDFScreenshotBridge({
        log: (message, error) => this.log(message, error)
      });
      this.canAddScreenshotToCodex = canAddScreenshotToCodex;
      this.addScreenshotsToCodex = addScreenshotsToCodex;
      this.getScreenshotAgent = getScreenshotAgent;
      this.onScreenshotStateChanged = onScreenshotStateChanged;
      this.openFulltext = openFulltext;
      this.openFulltextVersion = openFulltextVersion;
      this.stylesheetText = stylesheetText || "";
      this.states = new Map();
      this.stylesheets = new Set();
      this.deletingTerms = new Set();
      this.unsubscribeService = null;
      this.toolbarHandler = (event) => this.handleToolbar(event);
      this.selectionHandler = (event) => this.handleSelectionPopup(event);
    }

    init(pluginID) {
      global.Zotero.Reader.registerEventListener(
        "renderToolbar",
        this.toolbarHandler,
        pluginID
      );
      global.Zotero.Reader.registerEventListener(
        "renderTextSelectionPopup",
        this.selectionHandler,
        pluginID
      );
      this.unsubscribeService = this.service.subscribe((event) => this._handleServiceEvent(event));
    }

    _ensureStylesheet(doc) {
      let style = doc.querySelector('style[data-smart-paper-translator="reader-style"]');
      if (style) return style;
      style = doc.createElement("style");
      style.dataset.smartPaperTranslator = "reader-style";
      style.textContent = this.stylesheetText;
      (doc.head || doc.documentElement).append(style);
      this.stylesheets.add(style);
      return style;
    }

    _createPanel(doc, state) {
      const panel = createElement(doc, "aside", "spt-panel");
      panel.setAttribute("role", "complementary");
      panel.setAttribute("aria-label", "论文智译面板");

      const header = createElement(doc, "header", "spt-panel-header");
      header.title = "拖动面板";
      const brand = createElement(doc, "div", "spt-panel-brand");
      const brandMark = createElement(doc, "span", "spt-brand-mark");
      brandMark.append(createTranslationIcon(doc, "spt-brand-icon"));
      const headingGroup = createElement(doc, "div", "spt-panel-heading-group");
      const heading = createElement(doc, "h2", "spt-panel-heading", "论文智译");
      const subheading = createElement(doc, "div", "spt-panel-subheading", "摘要与术语");
      headingGroup.append(heading, subheading);
      brand.append(brandMark, headingGroup);
      const close = createElement(doc, "button", "spt-icon-button");
      close.type = "button";
      close.title = "关闭悬浮窗";
      close.setAttribute("aria-label", "关闭论文智译悬浮窗");
      close.append(createCloseIcon(doc));
      header.append(brand, close);

      const panelBody = createElement(doc, "div", "spt-panel-body");
      const paperMeta = createElement(doc, "div", "spt-paper-meta");
      const paperLabel = createElement(doc, "div", "spt-paper-label", "当前论文");
      const title = createElement(doc, "div", "spt-paper-title", "正在读取论文…");
      paperMeta.append(paperLabel, title);

      const tabList = createElement(doc, "div", "spt-tab-list");
      tabList.setAttribute("role", "tablist");
      tabList.setAttribute("aria-label", "翻译内容");
      const summaryTab = createElement(doc, "button", "spt-tab", "摘要译文");
      summaryTab.type = "button";
      summaryTab.id = "smart-paper-translator-summary-tab";
      summaryTab.setAttribute("role", "tab");
      summaryTab.setAttribute("aria-controls", "smart-paper-translator-summary-panel");
      const glossaryTab = createElement(doc, "button", "spt-tab");
      glossaryTab.type = "button";
      glossaryTab.id = "smart-paper-translator-glossary-tab";
      glossaryTab.setAttribute("role", "tab");
      glossaryTab.setAttribute("aria-controls", "smart-paper-translator-glossary-panel");
      const glossaryLabel = createElement(doc, "span", "", "术语");
      const glossaryCount = createElement(doc, "span", "spt-tab-count", "0");
      glossaryTab.append(glossaryLabel, glossaryCount);
      tabList.append(summaryTab, glossaryTab);

      const tabContent = createElement(doc, "div", "spt-tab-content");
      const abstractSection = createElement(doc, "section", "spt-tab-panel");
      abstractSection.id = "smart-paper-translator-summary-panel";
      abstractSection.setAttribute("role", "tabpanel");
      abstractSection.setAttribute("aria-labelledby", summaryTab.id);
      abstractSection.tabIndex = 0;
      const summaryCacheTag = createCacheTag(doc, "spt-summary-cache-tag");
      const abstractBody = createElement(doc, "div", "spt-summary spt-muted", "正在读取摘要…");
      enableTranslationSelection(abstractBody, "摘要译文");
      abstractSection.append(summaryCacheTag, abstractBody);

      const glossarySection = createElement(doc, "section", "spt-tab-panel");
      glossarySection.id = "smart-paper-translator-glossary-panel";
      glossarySection.setAttribute("role", "tabpanel");
      glossarySection.setAttribute("aria-labelledby", glossaryTab.id);
      glossarySection.tabIndex = 0;
      const glossaryBody = createElement(doc, "div", "spt-glossary spt-muted", "尚无已翻译术语");
      const glossaryStatus = createElement(doc, "div", "spt-glossary-status spt-error");
      glossaryStatus.setAttribute("role", "status");
      glossaryStatus.hidden = true;
      glossarySection.append(glossaryBody, glossaryStatus);

      tabContent.append(abstractSection, glossarySection);
      panelBody.append(paperMeta, tabList, tabContent);
      const resizeHandle = createElement(doc, "button", "spt-resize-handle");
      resizeHandle.type = "button";
      resizeHandle.title = "拖动或使用方向键调整悬浮窗大小";
      resizeHandle.setAttribute("aria-label", "调整论文智译悬浮窗大小");
      panel.append(header, panelBody, resizeHandle);
      state.panel = panel;
      state.panelHeader = header;
      state.closeButton = close;
      state.resizeHandle = resizeHandle;
      state.titleNode = title;
      state.summaryNode = abstractBody;
      state.summaryCacheTag = summaryCacheTag;
      state.glossaryNode = glossaryBody;
      state.glossaryCountNode = glossaryCount;
      state.glossaryStatusNode = glossaryStatus;
      state.tabButtons = { summary: summaryTab, glossary: glossaryTab };
      state.tabPanels = { summary: abstractSection, glossary: glossarySection };
      this._setActiveTab(state, state.activeTab || "summary");
      return panel;
    }

    _setActiveTab(state, tabName, { focus = false } = {}) {
      const selected = tabName === "glossary" ? "glossary" : "summary";
      state.activeTab = selected;
      for (const name of ["summary", "glossary"]) {
        const active = name === selected;
        const button = state.tabButtons?.[name];
        const panel = state.tabPanels?.[name];
        if (button) {
          button.setAttribute("aria-selected", String(active));
          button.tabIndex = active ? 0 : -1;
        }
        if (panel) panel.hidden = !active;
      }
      if (focus) state.tabButtons?.[selected]?.focus?.();
    }

    _readSelectionTranslationDisabledItems() {
      const raw = this.getPreference?.(Constants.PREFS.selectionTranslationDisabledItems);
      if (raw == null || raw === "") return new Set();
      if (!Array.isArray(raw) && typeof raw !== "string") return new Set();
      try {
        const values = Array.isArray(raw) ? raw : JSON.parse(String(raw));
        if (!Array.isArray(values)) throw new Error("持久化值不是数组");
        const itemIDs = new Set();
        for (const value of values) {
          const itemID = Number(value);
          if (Number.isSafeInteger(itemID) && itemID > 0) itemIDs.add(String(itemID));
        }
        return itemIDs;
      }
      catch (error) {
        this.log("读取按论文划线翻译设置失败", error);
        return new Set();
      }
    }

    _isSelectionTranslationDisabled(itemID) {
      const normalized = Number(itemID);
      if (!Number.isSafeInteger(normalized) || normalized <= 0) return false;
      return this._readSelectionTranslationDisabledItems().has(String(normalized));
    }

    _setSelectionTranslationDisabled(itemID, disabled) {
      const normalized = Number(itemID);
      if (!Number.isSafeInteger(normalized) || normalized <= 0) return false;
      const itemIDs = this._readSelectionTranslationDisabledItems();
      if (disabled) itemIDs.add(String(normalized));
      else itemIDs.delete(String(normalized));
      try {
        const serialized = JSON.stringify(
          [...itemIDs].sort((left, right) => Number(left) - Number(right))
        );
        this.setPreference(Constants.PREFS.selectionTranslationDisabledItems, serialized);
      }
      catch (error) {
        this.log("保存按论文划线翻译设置失败", error);
        return false;
      }
      for (const state of this.states.values()) {
        if (Number(state.reader?.itemID) === normalized) {
          this._updateSelectionToggleButton(state);
        }
      }
      return true;
    }

    _updateSelectionToggleButton(state) {
      const button = state?.selectionToggleButton;
      if (!button) return;
      const disabled = this._isSelectionTranslationDisabled(state.reader?.itemID);
      const label = disabled
        ? "启用当前论文的划线翻译"
        : "禁用当前论文的划线翻译";
      state.selectionTranslationDisabled = disabled;
      button.classList.toggle("active", disabled);
      button.setAttribute("aria-pressed", String(disabled));
      button.title = label;
      button.setAttribute("aria-label", label);
    }

    _createToolbarButton(doc, state) {
      const button = createElement(doc, "button", "toolbar-button spt-toolbar-button");
      button.type = "button";
      button.tabIndex = -1;
      button.title = "显示或隐藏论文智译";
      button.setAttribute("aria-label", "显示或隐藏论文智译悬浮窗");
      button.setAttribute("aria-controls", "smart-paper-translator-panel");
      button.append(createTranslationIcon(doc));
      state.toolbarButton = button;
      return button;
    }

    _createSelectionToggleButton(doc, state) {
      const button = createElement(
        doc,
        "button",
        "toolbar-button spt-toolbar-button spt-selection-toggle-button"
      );
      button.type = "button";
      button.tabIndex = -1;
      button.append(createSelectionToggleIcon(doc));
      state.selectionToggleButton = button;
      this._updateSelectionToggleButton(state);
      return button;
    }

    _createScreenshotButton(doc, state) {
      const button = createElement(
        doc,
        "button",
        "toolbar-button spt-toolbar-button spt-screenshot-toolbar-button"
      );
      button.type = "button";
      button.tabIndex = -1;
      button.append(createScreenshotIcon(doc));
      state.screenshotButton = button;
      this._updateScreenshotButton(state);
      return button;
    }

    _screenshotContextForState(state) {
      return {
        reader: state?.reader,
        tabID: state?.reader?.tabID,
        attachmentID: Number(state?.reader?.itemID)
      };
    }

    _screenshotState({ tabID, attachmentID } = {}) {
      const normalizedAttachmentID = Number(attachmentID);
      for (const state of this.states.values()) {
        if (
          state.destroyed || state.reader?.tabID !== tabID ||
          Number(state.reader?.itemID) !== normalizedAttachmentID
        ) continue;
        return state;
      }
      return null;
    }

    _screenshotAvailable(state) {
      if (!state?.doc || typeof this.canAddScreenshotToCodex !== "function") return false;
      try {
        return Boolean(
          this.canAddScreenshotToCodex(this._screenshotContextForState(state)) &&
          this.screenshotBridge?.canCapture?.({ doc: state.doc })
        );
      }
      catch (error) {
        this.log("检查 PDF 截图入口失败", error);
        return false;
      }
    }

    _updateScreenshotButton(state) {
      this.onScreenshotStateChanged?.();
      const button = state?.screenshotButton;
      if (!button) return;
      const active = Boolean(
        state.capturePromise || this.screenshotBridge?.isCapturing?.(state.doc)
      );
      const available = active || this._screenshotAvailable(state);
      button.disabled = !available;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      const label = active ? Agents.readerText("cancelScreenshot") : Agents.readerText("screenshot");
      button.title = state.screenshotProgress || (
        available
          ? label
          : `原页截图需 Zotero ${PDFScreenshot.TARGET_ZOTERO_VERSIONS.join(" / ")} 的 PDF 原页视图`
      );
      button.setAttribute("aria-label", label);
    }

    _mountPanel(doc, state) {
      const panel = this._createPanel(doc, state);
      panel.id = "smart-paper-translator-panel";
      (doc.body || doc.documentElement).append(panel);
      return panel;
    }

    handleToolbar({ reader, doc, append }) {
      let state = this.states.get(reader);
      if (!state) {
        state = {
          reader,
          dismissed: false,
          manualOpen: false,
          requestSerial: 0,
          itemID: reader.itemID,
          paperStorageKey: null,
          attachmentID: null,
          parentItemID: null,
          activeTab: "summary",
          domCleanups: [],
          destroyed: false
        };
        this.states.set(reader, state);
      }
      else {
        const documentChanged = state.doc && state.doc !== doc;
        const previousStylesheet = state.stylesheet;
        this._disposeDOM(state);
        if (documentChanged && previousStylesheet) {
          previousStylesheet.remove();
          this.stylesheets.delete(previousStylesheet);
        }
        state.destroyed = false;
        state.itemID = reader.itemID;
      }

      state.doc = doc;
      state.stylesheet = this._ensureStylesheet(doc);
      const toolbarButton = this._createToolbarButton(doc, state);
      const selectionToggleButton = this._createSelectionToggleButton(doc, state);
      const screenshotButton = this._createScreenshotButton(doc, state);
      append(toolbarButton);
      append(selectionToggleButton);
      append(screenshotButton);
      this._appendFulltextControls(state, append);
      this._mountPanel(doc, state);
      this._bindPanelEvents(state);
      this._bindSelectionToggleEvents(state);
      this._bindScreenshotEvents(state);
      this._applyStoredGeometry(state);
      this._updateVisibility(state);
      this.refreshState(state);
    }

    _appendFulltextControls(state, append) {
      if (!this.openFulltext || !this.openFulltextVersion) return;
      const { doc, reader } = state;
      const group = createElement(doc, "div", "spt-fulltext-controls");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", "论文全文翻译");
      const button = createElement(doc, "button", "toolbar-button spt-fulltext-button", "全文译");
      button.type = "button"; button.title = "PDF → Markdown → 中文 PDF";
      button.setAttribute("aria-label", "打开全文翻译确认页");
      const select = createElement(doc, "select", "spt-fulltext-version");
      select.setAttribute("aria-label", "选择论文中英文版本");
      for (const [value, text] of [["", "中 / 英"], ["en", "英文原文"], ["zh", "中文译文"]]) {
        const option = createElement(doc, "option", "", text); option.value = value; select.append(option);
      }
      button.disabled = select.disabled = !reader.tabID;
      let busy = false;
      const current = () => !state.destroyed && state.doc === doc && this.states.get(reader) === state;
      const act = async action => {
        if (busy || !current()) return;
        busy = true; button.disabled = select.disabled = true;
        try { await action(); }
        catch (error) {
          if (current()) doc.defaultView?.alert?.(String(error?.message || "全文翻译操作失败。"));
        }
        finally { if (current()) { busy = false; button.disabled = select.disabled = !reader.tabID; select.value = ""; } }
      };
      const open = () => act(() => this.openFulltext(reader));
      const change = () => { const language = select.value; if (language) return act(() => this.openFulltextVersion(reader, language)); };
      button.addEventListener("click", open); select.addEventListener("change", change);
      state.domCleanups.push(() => { button.removeEventListener("click", open); select.removeEventListener("change", change); group.remove(); });
      group.append(button, select);
      append(group);
    }

    _bindPanelEvents(state) {
      const {
        doc,
        panelHeader,
        closeButton,
        resizeHandle,
        toolbarButton,
        tabButtons
      } = state;
      const toggle = () => {
        const visible = !state.panel.hidden;
        if (visible) {
          state.dismissed = true;
          state.manualOpen = false;
        }
        else {
          state.dismissed = false;
          state.manualOpen = true;
        }
        this._updateVisibility(state);
        if (!visible) this.refreshState(state);
      };
      const close = () => {
        state.dismissed = true;
        state.manualOpen = false;
        state.requestSerial++;
        this._updateVisibility(state);
        toolbarButton.focus?.();
      };
      toolbarButton.addEventListener("click", toggle);
      closeButton.addEventListener("click", close);
      state.domCleanups.push(
        () => toolbarButton.removeEventListener("click", toggle),
        () => closeButton.removeEventListener("click", close)
      );

      const selectSummary = () => this._setActiveTab(state, "summary");
      const selectGlossary = () => this._setActiveTab(state, "glossary");
      const onTabKeyDown = (event) => {
        let nextTab = null;
        if (event.key === "Home") {
          nextTab = "summary";
        }
        else if (event.key === "End") {
          nextTab = "glossary";
        }
        else if (["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(event.key)) {
          nextTab = event.currentTarget === tabButtons.summary ? "glossary" : "summary";
        }
        if (!nextTab) return;
        event.preventDefault();
        this._setActiveTab(state, nextTab, { focus: true });
      };
      tabButtons.summary.addEventListener("click", selectSummary);
      tabButtons.glossary.addEventListener("click", selectGlossary);
      tabButtons.summary.addEventListener("keydown", onTabKeyDown);
      tabButtons.glossary.addEventListener("keydown", onTabKeyDown);
      state.domCleanups.push(
        () => tabButtons.summary.removeEventListener("click", selectSummary),
        () => tabButtons.glossary.removeEventListener("click", selectGlossary),
        () => tabButtons.summary.removeEventListener("keydown", onTabKeyDown),
        () => tabButtons.glossary.removeEventListener("keydown", onTabKeyDown)
      );

      const finishDrag = (event, persist) => {
        const drag = state.activeDrag;
        if (!drag || (event && event.pointerId !== drag.pointerId)) return;
        state.activeDrag = null;
        state.panel.classList.remove("spt-dragging");
        try {
          panelHeader.releasePointerCapture?.(drag.pointerId);
        }
        catch (_error) {}
        if (!persist || !state.panel?.isConnected) return;
        const rectNow = state.panel.getBoundingClientRect();
        this.setPreference(Constants.PREFS.panelX, Math.round(rectNow.left));
        this.setPreference(Constants.PREFS.panelY, Math.round(rectNow.top));
      };
      const finishResize = (event, persist) => {
        const resize = state.activeResize;
        if (!resize || (event && event.pointerId !== resize.pointerId)) return;
        state.activeResize = null;
        state.panel.classList.remove("spt-resizing");
        try {
          resizeHandle.releasePointerCapture?.(resize.pointerId);
        }
        catch (_error) {}
        if (persist && state.panel?.isConnected) this._persistPanelSize(state);
      };
      const onPointerDown = (event) => {
        if (event.button !== 0 || event.target.closest?.("button")) return;
        event.preventDefault();
        const rect = state.panel.getBoundingClientRect();
        state.activeDrag = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: rect.left,
          originY: rect.top
        };
        state.panel.classList.add("spt-dragging");
        try {
          panelHeader.setPointerCapture?.(event.pointerId);
        }
        catch (_error) {}
      };
      const onResizePointerDown = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation?.();
        const rect = state.panel.getBoundingClientRect();
        state.activeResize = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originWidth: rect.width,
          originHeight: rect.height
        };
        state.panel.classList.add("spt-resizing");
        try {
          resizeHandle.setPointerCapture?.(event.pointerId);
        }
        catch (_error) {}
      };
      const onPointerMove = (event) => {
        const resize = state.activeResize;
        if (resize && event.pointerId === resize.pointerId) {
          this._setPanelSize(
            state,
            resize.originWidth + event.clientX - resize.startX,
            resize.originHeight + event.clientY - resize.startY
          );
          this._clampPanel(state, { keepFullyVisible: true });
          return;
        }
        const drag = state.activeDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        this._setPanelPosition(
          state,
          drag.originX + event.clientX - drag.startX,
          drag.originY + event.clientY - drag.startY
        );
      };
      const onPointerUp = (event) => {
        finishDrag(event, true);
        finishResize(event, true);
      };
      const onPointerCancel = (event) => {
        finishDrag(event, false);
        finishResize(event, false);
      };
      const onResizeKeyDown = (event) => {
        const increments = {
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
          ArrowUp: [0, -1],
          ArrowDown: [0, 1]
        };
        const direction = increments[event.key];
        if (!direction) return;
        event.preventDefault();
        const step = event.shiftKey ? 32 : 16;
        const rect = state.panel.getBoundingClientRect();
        this._setPanelSize(
          state,
          rect.width + direction[0] * step,
          rect.height + direction[1] * step
        );
        this._clampPanel(state, { keepFullyVisible: true });
        this._persistPanelSize(state);
      };
      panelHeader.addEventListener("pointerdown", onPointerDown);
      resizeHandle.addEventListener("pointerdown", onResizePointerDown);
      resizeHandle.addEventListener("keydown", onResizeKeyDown);
      doc.addEventListener("pointermove", onPointerMove);
      doc.addEventListener("pointerup", onPointerUp);
      doc.addEventListener("pointercancel", onPointerCancel);
      state.domCleanups.push(
        () => finishDrag(null, false),
        () => finishResize(null, false),
        () => panelHeader.removeEventListener("pointerdown", onPointerDown),
        () => resizeHandle.removeEventListener("pointerdown", onResizePointerDown),
        () => resizeHandle.removeEventListener("keydown", onResizeKeyDown),
        () => doc.removeEventListener("pointermove", onPointerMove),
        () => doc.removeEventListener("pointerup", onPointerUp),
        () => doc.removeEventListener("pointercancel", onPointerCancel)
      );

      const onResize = () => this._clampPanel(state, { keepFullyVisible: true });
      doc.defaultView?.addEventListener("resize", onResize);
      state.domCleanups.push(() => doc.defaultView?.removeEventListener("resize", onResize));

      const onUnload = () => {
        state.destroyed = true;
        this._disposeDOM(state);
        state.stylesheet?.remove();
        this.stylesheets.delete(state.stylesheet);
        state.stylesheet = null;
        this.states.delete(state.reader);
      };
      doc.defaultView?.addEventListener("unload", onUnload, { once: true });
      state.domCleanups.push(() => doc.defaultView?.removeEventListener("unload", onUnload));
    }

    _bindSelectionToggleEvents(state) {
      const { selectionToggleButton } = state;
      const toggle = () => {
        const itemID = state.reader?.itemID;
        const disabled = this._isSelectionTranslationDisabled(itemID);
        this._setSelectionTranslationDisabled(itemID, !disabled);
      };
      selectionToggleButton.addEventListener("click", toggle);
      state.domCleanups.push(
        () => selectionToggleButton.removeEventListener("click", toggle)
      );
    }

    _bindScreenshotEvents(state) {
      const { screenshotButton } = state;
      const toggle = () => {
        if (state.capturePromise || this.screenshotBridge?.isCapturing?.(state.doc)) {
          this.screenshotBridge?.cancel?.(state.doc);
          return;
        }
        void this.startScreenshotCapture(this._screenshotContextForState(state)).catch((error) => {
          state.screenshotProgress = error?.message || "PDF 截图失败";
          this._updateScreenshotButton(state);
          this.log("PDF 截图失败", error);
        });
      };
      screenshotButton.addEventListener("click", toggle);
      state.domCleanups.push(
        () => screenshotButton.removeEventListener("click", toggle)
      );
    }

    isScreenshotPending(attachmentID) {
      return [...this.states.values()].some((state) => Number(state.reader?.itemID) === Number(attachmentID) && Boolean(state.capturePromise));
    }

    canStartScreenshotCapture({ tabID, attachmentID } = {}) {
      return this._screenshotAvailable(this._screenshotState({ tabID, attachmentID }));
    }

    async startScreenshotCapture({ tabID, attachmentID, replaceScreenshotID = null, agentId = null } = {}) {
      const state = this._screenshotState({ tabID, attachmentID });
      if (!state || !this._screenshotAvailable(state)) {
        throw new PDFScreenshot.PDFScreenshotError(
          "SCREENSHOT_READER_MISMATCH",
          "无法精确匹配当前 Reader PDF，未启动截图"
        );
      }
      if (state.capturePromise || this.screenshotBridge.isCapturing(state.doc)) {
        throw new PDFScreenshot.PDFScreenshotError(
          "SCREENSHOT_ACTIVE",
          "当前 Reader 已在截图模式中"
        );
      }
      const normalizedAttachmentID = Number(attachmentID);
      state.screenshotProgress = "请在 PDF 页面中拖动框选";
      const operation = (async () => {
        const targetAgent = agentId || await this.getScreenshotAgent?.(normalizedAttachmentID) || "codex";
        if (state.destroyed || !this._screenshotAvailable(state)) throw new Error("Reader changed");
        const captures = await this.screenshotBridge.capture({
          doc: state.doc,
          onProgress: (message) => {
            state.screenshotProgress = message;
            this._updateScreenshotButton(state);
          }
        });
        if (!captures.length) return { cancelled: true, added: 0, revealed: false };
        if (
          state.destroyed || state.reader?.tabID !== tabID ||
          Number(state.reader?.itemID) !== normalizedAttachmentID ||
          !this._screenshotAvailable(state)
        ) {
          throw new PDFScreenshot.PDFScreenshotError(
            "SCREENSHOT_READER_CHANGED",
            "Reader 已切换到其他 PDF，截图未加入草稿"
          );
        }
        if (typeof this.addScreenshotsToCodex !== "function") {
          throw new PDFScreenshot.PDFScreenshotError(
            "SCREENSHOT_DRAFT_UNAVAILABLE",
            "Agents 截图草稿尚未初始化"
          );
        }
        return this.addScreenshotsToCodex({
          tabID,
          attachmentID: normalizedAttachmentID,
          captures,
          ...(this.getScreenshotAgent || agentId ? { agentId: targetAgent } : {}),
          replaceScreenshotID
        });
      })();
      state.capturePromise = operation;
      this._updateScreenshotButton(state);
      try {
        return await operation;
      }
      finally {
        if (state.capturePromise === operation) state.capturePromise = null;
        state.screenshotProgress = "";
        this._updateScreenshotButton(state);
      }
    }

    _applyStoredGeometry(state) {
      const x = Number(this.getPreference(Constants.PREFS.panelX));
      const y = Number(this.getPreference(Constants.PREFS.panelY));
      const width = Number(this.getPreference(Constants.PREFS.panelWidth));
      const height = Number(this.getPreference(Constants.PREFS.panelHeight));
      const rect = state.panel.getBoundingClientRect();
      this._setPanelSize(
        state,
        Number.isFinite(width) && width > 0 ? width : rect.width,
        Number.isFinite(height) && height > 0 ? height : rect.height
      );
      if (Number.isFinite(x) && x >= 0) {
        state.panel.style.left = `${x}px`;
        state.panel.style.right = "auto";
      }
      else {
        state.panel.style.left = "auto";
        state.panel.style.right = "16px";
      }
      state.panel.style.top = `${Number.isFinite(y) ? Math.max(8, y) : 56}px`;
      global.setTimeout?.(() => this._clampPanel(state, { keepFullyVisible: true }), 0);
    }

    _setPanelSize(state, requestedWidth, requestedHeight) {
      const viewportWidth = state.doc.documentElement.clientWidth;
      const viewportHeight = state.doc.documentElement.clientHeight;
      const maxWidth = Math.max(160, viewportWidth - 16);
      const maxHeight = Math.max(160, viewportHeight - 16);
      const minWidth = Math.min(280, maxWidth);
      const minHeight = Math.min(240, maxHeight);
      const rect = state.panel.getBoundingClientRect();
      const width = Math.max(
        minWidth,
        Math.min(maxWidth, Number.isFinite(requestedWidth) ? requestedWidth : rect.width)
      );
      const height = Math.max(
        minHeight,
        Math.min(maxHeight, Number.isFinite(requestedHeight) ? requestedHeight : rect.height)
      );
      state.panel.style.width = `${Math.round(width)}px`;
      state.panel.style.height = `${Math.round(height)}px`;
    }

    _persistPanelSize(state) {
      const rect = state.panel.getBoundingClientRect();
      this.setPreference(Constants.PREFS.panelWidth, Math.round(rect.width));
      this.setPreference(Constants.PREFS.panelHeight, Math.round(rect.height));
    }

    _setPanelPosition(state, requestedLeft, requestedTop) {
      const panelWidth = state.panel.getBoundingClientRect().width || state.panel.offsetWidth || 390;
      const headerHeight = state.panelHeader?.offsetHeight || 52;
      const viewportWidth = state.doc.documentElement.clientWidth;
      const viewportHeight = state.doc.documentElement.clientHeight;
      const left = Math.max(8, Math.min(viewportWidth - panelWidth - 8, requestedLeft));
      const top = Math.max(8, Math.min(viewportHeight - headerHeight - 8, requestedTop));
      state.panel.style.left = `${Math.round(left)}px`;
      state.panel.style.top = `${Math.round(top)}px`;
      state.panel.style.right = "auto";
    }

    _clampPanel(state, { keepFullyVisible = false } = {}) {
      if (!state.panel?.isConnected || state.panel.hidden) return;
      const rect = state.panel.getBoundingClientRect();
      this._setPanelSize(state, rect.width, rect.height);
      const resizedRect = state.panel.getBoundingClientRect();
      const maxFullTop = state.doc.documentElement.clientHeight - resizedRect.height - 8;
      const top = keepFullyVisible ? Math.min(resizedRect.top, maxFullTop) : resizedRect.top;
      this._setPanelPosition(state, resizedRect.left, top);
    }

    _updateVisibility(state) {
      if (!state.panel || !state.toolbarButton) return;
      const autoOpen = Boolean(this.getPreference(Constants.PREFS.autoOpen));
      const visible = !state.dismissed && (autoOpen || state.manualOpen);
      state.panel.hidden = !visible;
      state.toolbarButton.classList.toggle("active", visible);
      state.toolbarButton.setAttribute("aria-pressed", String(visible));
      if (visible) this._clampPanel(state);
    }

    _setSummary(state, text, kind = "normal", { fromCache = false } = {}) {
      if (!state.summaryNode) return;
      state.summaryNode.textContent = text;
      state.summaryNode.classList.toggle("spt-muted", kind === "muted");
      state.summaryNode.classList.toggle("spt-error", kind === "error");
      if (state.summaryCacheTag) state.summaryCacheTag.hidden = !fromCache;
    }

    _renderGlossary(state, entries) {
      if (!state.glossaryNode) return;
      state.glossaryEntries = entries;
      state.glossaryCountNode.textContent = String(entries.length);
      state.glossaryNode.replaceChildren();
      state.glossaryNode.classList.toggle("spt-muted", entries.length === 0);
      if (!entries.length) {
        state.glossaryNode.textContent = "尚无已翻译术语";
        return;
      }
      const list = createElement(state.doc, "dl", "spt-term-list");
      const itemID = state.itemID;
      const paperStorageKey = state.paperStorageKey;
      const serial = state.requestSerial;
      for (const entry of entries) {
        const row = createElement(state.doc, "div", "spt-term-row");
        const term = createElement(state.doc, "dt", "spt-term-source", entry.source);
        const translation = createElement(state.doc, "dd", "spt-term-translation", entry.translation);
        const remove = createElement(state.doc, "button", "spt-term-delete", "删除");
        remove.type = "button";
        remove.title = "删除术语及其本地翻译缓存";
        remove.setAttribute("aria-label", `删除术语“${entry.source}”及其缓存`);
        const source = entry.normalizedSource || entry.source;
        const deletionKey = JSON.stringify([paperStorageKey, source]);
        remove.disabled = this.deletingTerms.has(deletionKey);
        const isCurrent = () => Logic.isRenderCurrent(state, serial, itemID) &&
          state.reader.itemID === itemID && state.paperStorageKey === paperStorageKey;
        remove.addEventListener("click", async (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!isCurrent() || state.glossaryEntries !== entries || this.deletingTerms.has(deletionKey)) return;
          this.deletingTerms.add(deletionKey);
          remove.disabled = true;
          this._updateTermDeleteButtons(paperStorageKey);
          state.glossaryStatusNode.hidden = true;
          try {
            await this.service.deleteGlossaryTerm(itemID, { paperStorageKey, source });
            if (isCurrent()) this._removeGlossaryTerm(state, source);
          }
          catch (error) {
            this.log("删除术语缓存失败", error);
            if (isCurrent()) {
              state.glossaryStatusNode.textContent = "删除失败，请重试。";
              state.glossaryStatusNode.hidden = false;
            }
          }
          finally {
            this.deletingTerms.delete(deletionKey);
            remove.disabled = false;
            this._updateTermDeleteButtons(paperStorageKey);
          }
        });
        remove.dataset.deletionKey = deletionKey;
        term.append(remove);
        row.append(term, translation);
        list.append(row);
      }
      state.glossaryNode.append(list);
    }

    _updateTermDeleteButtons(paperStorageKey) {
      // A refresh or another Reader can display the same pending deletion.
      for (const state of this.states.values()) {
        if (state.destroyed || state.reader?.itemID !== state.itemID ||
          state.paperStorageKey !== paperStorageKey) continue;
        for (const button of state.glossaryNode?.querySelectorAll(".spt-term-delete") || []) {
          button.disabled = this.deletingTerms.has(button.dataset.deletionKey);
        }
      }
    }

    _removeGlossaryTerm(state, source) {
      // Commit the saved deletion without depending on another disk read, and
      // invalidate any list snapshot that began before it.
      state.glossarySerial = (state.glossarySerial || 0) + 1;
      this._renderGlossary(state, (state.glossaryEntries || []).filter((entry) =>
        (entry.normalizedSource || entry.source) !== source
      ));
    }

    refreshState(state) {
      if (!state || state.destroyed) return;
      const itemID = state.reader.itemID;
      state.itemID = itemID;
      const serial = ++state.requestSerial;
      state.paperStorageKey = null;
      state.glossaryStatusNode.hidden = true;
      this._renderGlossary(state, []);
      state.titleNode.textContent = "正在读取论文…";
      this._setSummary(state, "正在翻译或读取摘要缓存…", "muted");

      if (typeof this.service.ensureSmartTags === "function") {
        this.service.ensureSmartTags(itemID).catch((error) => {
          if (!Logic.isRenderCurrent(state, serial, itemID)) return;
          this.log("智能标签生成失败", error);
        });
      }

      void this._refreshGlossaryForState(state);

      this.service.ensureAbstract(itemID).then((result) => {
        if (!Logic.isRenderCurrent(state, serial, itemID)) return;
        state.paperStorageKey = result.paper.storageKey;
        state.attachmentID = result.paper.attachmentID;
        state.parentItemID = result.paper.parentItemID;
        state.titleNode.textContent = result.paper.title;
        if (result.status === "missing") {
          this._setSummary(state, "摘要缺失：Zotero 父条目未提供摘要，插件不会猜测或生成摘要。", "muted");
        }
        else {
          this._setSummary(state, result.translation, "normal", {
            fromCache: result.fromCache
          });
        }
      }).catch((error) => {
        if (!Logic.isRenderCurrent(state, serial, itemID)) return;
        this.log("摘要翻译失败", error);
        this._setSummary(state, error.message || "摘要翻译失败", "error");
      });
    }

    async _refreshGlossaryForState(state) {
      const itemID = state.itemID;
      const serial = state.requestSerial;
      const glossarySerial = state.glossarySerial = (state.glossarySerial || 0) + 1;
      try {
        const { paper, entries } = await this.service.getGlossaryForItem(itemID);
        if (!Logic.isRenderCurrent(state, serial, itemID) ||
          state.reader.itemID !== itemID || state.glossarySerial !== glossarySerial) return;
        state.paperStorageKey = paper.storageKey;
        state.attachmentID = paper.attachmentID;
        state.parentItemID = paper.parentItemID;
        state.titleNode.textContent = paper.title;
        this._renderGlossary(state, entries);
      }
      catch (error) {
        this.log("刷新术语列表失败", error);
      }
    }

    _handleServiceEvent(event) {
      if (event.type !== "translation" && event.type !== "glossary-deleted") return;
      for (const state of this.states.values()) {
        const samePaper = state.paperStorageKey === event.paper.storageKey ||
          state.itemID === event.paper.attachmentID;
        if (state.destroyed || state.reader?.itemID !== state.itemID || !samePaper) continue;
        // Abstract rendering is owned by refreshState's request serial guard. Handling
        // abstract events here would let an older request bypass that guard.
        if (event.type === "glossary-deleted") {
          this._removeGlossaryTerm(state, event.normalizedSource);
        }
        else if (event.entry.kind === "selection" && event.entry.isTerm) {
          this._refreshGlossaryForState(state);
        }
      }
    }

    handleSelectionPopup({ reader, doc, params, append }) {
      const itemID = reader.itemID;
      const translationDisabled = this._isSelectionTranslationDisabled(itemID);
      const selection = normalizeCodexSelection(params?.annotation);
      let codexAvailable = false;
      if (selection && typeof this.canAddSelectionToCodex === "function") {
        try {
          codexAvailable = Boolean(this.canAddSelectionToCodex({
            reader,
            tabID: reader?.tabID,
            attachmentID: itemID
          }));
        }
        catch (error) {
          this.log("检查 Codex 选区入口失败", error);
        }
      }
      if (translationDisabled && !codexAvailable) return;
      this._ensureStylesheet(doc);
      const container = createElement(
        doc,
        "div",
        translationDisabled ? "spt-selection-codex-only" : "spt-selection-translation"
      );
      let codexButton = null;
      let codexStatus = null;
      if (codexAvailable) {
        const codexActions = createElement(doc, "div", "spt-selection-codex-actions");
        codexButton = createElement(
          doc,
          "button",
          "spt-codex-selection-button",
          Agents.readerText("add")
        );
        codexButton.type = "button";
        codexButton.title = Agents.readerText("selection");
        codexButton.setAttribute("aria-label", Agents.readerText("selection"));
        codexStatus = createElement(doc, "div", "spt-selection-codex-status");
        codexStatus.setAttribute("role", "status");
        codexActions.append(codexButton, codexStatus);
        container.append(codexActions);
      }

      if (translationDisabled) {
        append(container);
        this._bindCodexSelectionAction({
          reader,
          itemID,
          selection,
          button: codexButton,
          status: codexStatus
        });
        return;
      }

      const button = createElement(doc, "button", "spt-translate-button", "翻译");
      button.type = "button";
      button.setAttribute("aria-label", "翻译选中文本");
      const cacheTag = createCacheTag(doc, "spt-selection-cache-tag");
      const status = createElement(doc, "div", "spt-selection-status");
      status.setAttribute("role", "status");
      const resultNode = createElement(doc, "div", "spt-selection-result");
      enableTranslationSelection(resultNode, "划线译文");
      const text = String(params?.annotation?.text || "").trim();
      const pageIndex = params?.annotation?.position?.pageIndex;
      const pageNumber = Number.isInteger(pageIndex) ? pageIndex + 1 : null;
      button.disabled = true;
      if (text) status.textContent = "检查本地缓存…";
      container.append(button, cacheTag, status, resultNode);
      append(container);

      this._bindCodexSelectionAction({
        reader,
        itemID,
        selection,
        button: codexButton,
        status: codexStatus
      });

      const isCurrent = () => container.isConnected && reader.itemID === itemID;
      let forceRefreshOnClick = false;
      const configureButton = ({ mode, disabled = false, hidden = false }) => {
        forceRefreshOnClick = mode === "retranslate";
        button.disabled = disabled;
        button.hidden = hidden;
        if (mode === "retranslate") {
          button.textContent = "重新翻译";
          button.title = "忽略本地缓存并重新调用翻译 API";
          button.setAttribute("aria-label", "重新翻译选中文本，将调用翻译 API");
        }
        else if (mode === "retry") {
          button.textContent = "重试";
          button.title = "重试翻译选中文本";
          button.setAttribute("aria-label", "重试翻译选中文本");
        }
        else {
          button.textContent = "翻译";
          button.title = "翻译选中文本";
          button.setAttribute("aria-label", "翻译选中文本");
        }
      };
      const renderTranslation = (result, { hideButton = false } = {}) => {
        const fromCache = Boolean(result.fromCache);
        cacheTag.hidden = !fromCache;
        status.textContent = fromCache ? "" : "翻译完成";
        status.classList.remove("spt-error");
        resultNode.classList.remove("spt-error");
        resultNode.textContent = result.translation;
        configureButton({
          mode: fromCache ? "retranslate" : "translate",
          disabled: !fromCache,
          hidden: !fromCache && hideButton
        });
      };

      let translating = false;
      const runTranslation = async ({ automatic = false, forceRefresh = false } = {}) => {
        if (translating || !text || !isCurrent()) return;
        if (this._isSelectionTranslationDisabled(itemID)) {
          container.remove();
          return;
        }
        translating = true;
        const retainCachedResult = forceRefresh && !cacheTag.hidden && Boolean(resultNode.textContent);
        configureButton({
          mode: forceRefresh ? "retranslate" : "translate",
          disabled: true,
          hidden: automatic
        });
        if (forceRefresh) button.textContent = "重新翻译中…";
        if (!retainCachedResult) {
          cacheTag.hidden = true;
          resultNode.textContent = "";
        }
        status.classList.remove("spt-error");
        resultNode.classList.remove("spt-error");
        status.textContent = forceRefresh ? "正在重新翻译…" : "翻译中…";
        try {
          const result = await this.service.translateSelection(itemID, text, pageNumber, {
            forceRefresh
          });
          if (!isCurrent()) return;
          if (this._isSelectionTranslationDisabled(itemID)) {
            container.remove();
            return;
          }
          renderTranslation(result, { hideButton: automatic || forceRefresh });
        }
        catch (error) {
          if (!isCurrent()) return;
          if (this._isSelectionTranslationDisabled(itemID)) {
            container.remove();
            return;
          }
          if (retainCachedResult) {
            cacheTag.hidden = false;
            status.textContent = `重新翻译失败：${error.message || "无法翻译所选内容"}`;
            status.classList.add("spt-error");
            configureButton({ mode: "retranslate" });
          }
          else {
            cacheTag.hidden = true;
            status.textContent = "翻译失败";
            resultNode.textContent = error.message || "无法翻译所选内容";
            resultNode.classList.add("spt-error");
            configureButton({ mode: "retry" });
          }
        }
        finally {
          translating = false;
        }
      };

      const continueAfterCacheMiss = () => {
        if (this._isSelectionTranslationDisabled(itemID)) {
          container.remove();
          return;
        }
        const automatic = Boolean(
          this.getPreference?.(Constants.PREFS.autoTranslateSelection)
        );
        if (automatic) {
          void runTranslation({ automatic: true });
          return;
        }
        status.textContent = "";
        button.hidden = false;
        button.disabled = false;
      };

      button.addEventListener("click", () => {
        if (button.disabled || button.hidden) return;
        return runTranslation({ forceRefresh: forceRefreshOnClick });
      });

      if (text) {
        Promise.resolve(this.service.getCachedSelection(itemID, text, pageNumber)).then((cached) => {
          if (!isCurrent()) return;
          if (this._isSelectionTranslationDisabled(itemID)) {
            container.remove();
            return;
          }
          if (cached) {
            renderTranslation(cached);
            return;
          }
          continueAfterCacheMiss();
        }).catch((error) => {
          if (!isCurrent()) return;
          this.log("检查划线翻译缓存失败", error);
          continueAfterCacheMiss();
        });
      }
    }

    _bindCodexSelectionAction({ reader, itemID, selection, button, status }) {
      if (!button || !selection || typeof this.addSelectionToCodex !== "function") return;
      let adding = false;
      button.addEventListener("click", async () => {
        if (adding || button.disabled || reader.itemID !== itemID) return;
        adding = true;
        button.disabled = true;
        button.textContent = "添加中…";
        status.textContent = "";
        try {
          const result = await this.addSelectionToCodex({
            tabID: reader.tabID,
            attachmentID: itemID,
            selection
          });
          if (reader.itemID !== itemID) return;
          button.textContent = result?.added === false ? "已在草稿中" : "已添加";
          const destination = result?.detached ? "detachedDraft" : result?.revealed === false ? "manual" : "added";
          status.textContent = Agents.readerText(destination);
        }
        catch (error) {
          if (reader.itemID !== itemID) return;
          button.disabled = false;
          button.textContent = Agents.readerText("add");
          status.textContent = error?.message || Agents.readerText("failed");
          status.classList.add("spt-error");
        }
        finally {
          adding = false;
        }
      });
    }

    onPreferencesChanged() {
      for (const state of this.states.values()) {
        if (state.destroyed) continue;
        this._updateSelectionToggleButton(state);
        if (!this.getPreference(Constants.PREFS.autoOpen) && !state.manualOpen) {
          state.panel.hidden = true;
        }
        this._updateVisibility(state);
        this.refreshState(state);
      }
    }

    refreshModifiedItems(itemIDs) {
      const ids = new Set(itemIDs.map(Number).filter(Number.isFinite));
      for (const state of this.states.values()) {
        if (ids.has(state.attachmentID) || ids.has(state.parentItemID)) this.refreshState(state);
      }
    }

    _disposeDOM(state) {
      state.requestSerial++;
      for (const cleanup of state.domCleanups || []) {
        try {
          cleanup();
        }
        catch (_error) {}
      }
      state.domCleanups = [];
      state.toolbarButton?.remove();
      state.selectionToggleButton?.remove();
      this.screenshotBridge?.cancel?.(state.doc);
      state.screenshotButton?.remove();
      state.panel?.remove();
      state.activeDrag = null;
      state.activeResize = null;
      state.panelHeader = null;
      state.closeButton = null;
      state.resizeHandle = null;
      state.summaryCacheTag = null;
      state.glossaryEntries = null;
      state.glossaryNode = null;
      state.glossaryStatusNode = null;
      state.tabButtons = null;
      state.tabPanels = null;
      state.panel = null;
      state.toolbarButton = null;
      state.selectionToggleButton = null;
      state.screenshotButton = null;
      state.capturePromise = null;
      state.screenshotProgress = "";
    }

    shutdown() {
      this.unsubscribeService?.();
      this.unsubscribeService = null;
      for (const state of this.states.values()) {
        state.destroyed = true;
        this._disposeDOM(state);
      }
      this.states.clear();
      this.deletingTerms.clear();
      for (const stylesheet of this.stylesheets) stylesheet.remove();
      this.stylesheets.clear();
      this.screenshotBridge?.shutdown?.();
      // Reader listeners are registered with pluginID and Zotero removes them during plugin shutdown.
    }
  }

  modules.ReaderUI = {
    ReaderUI,
    createElement,
    normalizeCodexSelection,
    createScreenshotIcon
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { ReaderUI, createElement, normalizeCodexSelection, createScreenshotIcon };
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
