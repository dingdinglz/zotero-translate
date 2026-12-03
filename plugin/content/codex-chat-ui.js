(function (global) {
  "use strict";

  const modules = global.SmartPaperTranslatorModules = global.SmartPaperTranslatorModules || {};
  const Constants = modules.Constants || (
    typeof require === "function" ? require("./constants.js") : null
  );
  const CodexChat = modules.CodexChat || (
    typeof require === "function" ? require("./codex-chat.js") : null
  );
  const MathRenderer = modules.MathRenderer || (
    typeof require === "function" ? require("./math-renderer.js") : null
  );
  const MermaidRenderer = modules.MermaidRenderer || (
    typeof require === "function" ? require("./mermaid-renderer.js") : null
  );
  const Visualize = modules.VisualizeRenderer || (
    typeof require === "function" ? require("./visualize-renderer.js") : null
  );
  const PDFScreenshot = modules.PDFScreenshot || (
    typeof require === "function" ? require("./pdf-screenshot.js") : null
  );

  const Agents = modules.AgentProviders || (typeof require === "function" ? require("./agent-providers.js") : null);
  const BranchChat = modules.BranchChat || (typeof require === "function" ? require("./branch-chat.js") : null);

  const CODEX_L10N_RESOURCE = "smart-paper-translator-codex-chat.ftl";
  const LEGACY_CODEX_L10N_RESOURCE = "smart-paper-translator.ftl";
  const CODEX_HEADER_L10N_ID = "smart-paper-translator-codex-chat-pane-header";
  const CODEX_SIDENAV_L10N_ID = "smart-paper-translator-codex-chat-pane-sidenav";

  function ensureCodexLocalization(win) {
    const doc = win?.document;
    if (!doc) return null;
    const localizationLinks = () => Array.from(
      doc.querySelectorAll?.('link[rel="localization"]') || []
    );
    for (const link of localizationLinks()) {
      if (link.getAttribute("href") === LEGACY_CODEX_L10N_RESOURCE) link.remove();
    }
    win.MozXULElement?.insertFTLIfNeeded?.(CODEX_L10N_RESOURCE);
    return localizationLinks().find(
      (link) => link.getAttribute("href") === CODEX_L10N_RESOURCE
    ) || null;
  }

  function resolveReaderAttachmentID(body, zotero = global.Zotero) {
    try {
      const details = body?.closest?.("item-details");
      const tabID = details?.tabID || details?.dataset?.tabId;
      if (!tabID || typeof zotero?.Reader?.getByTabID !== "function") return null;
      const attachmentID = Number(zotero.Reader.getByTabID(tabID)?.itemID);
      return Number.isSafeInteger(attachmentID) && attachmentID > 0 ? attachmentID : null;
    }
    catch (_error) { return null; } // A closing Reader no longer identifies a PDF.
  }

  function selectionPageLabel(selection) {
    const location = selection?.location || {};
    const firstPage = location.pageLabel || location.pageNumber || "?";
    if (!location.nextPage) return `第 ${firstPage} 页`;
    return `第 ${firstPage}–${location.nextPage.pageNumber} 页`;
  }

  function normalizeDraftScreenshots(screenshots) {
    return Array.isArray(screenshots) ? screenshots.map(PDFScreenshot.normalizeStoredScreenshot).filter(Boolean) : [];
  }

  function screenshotPageLabel(screenshot) {
    const location = screenshot?.location || {};
    return `第 ${location.pageLabel || location.pageNumber || "?"} 页`;
  }

  function screenshotPositionSummary(screenshot) {
    const location = screenshot?.location || {};
    const rect = Array.isArray(location.rect) ? location.rect : [];
    const pixelSize = location.pixelSize || {};
    const coordinates = rect.length === 4
      ? rect.map((value) => Number(value).toFixed(1)).join(", ")
      : "位置不可用";
    return `${pixelSize.width || "?"} × ${pixelSize.height || "?"} px · PDF 坐标 [${coordinates}]`;
  }

  function setAttribute(element, name, value) {
    if (typeof element.setAttribute === "function") element.setAttribute(name, value);
    else element[name] = value;
  }

  function normalizeExternalURL(value) {
    const url = String(value || "").trim();
    if (!/^https?:\/\//iu.test(url)) throw new Error("只允许打开 HTTP 或 HTTPS 链接");
    let parsed;
    try {
      parsed = new URL(url);
    }
    catch (_error) {
      throw new Error("链接地址无效");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("只允许打开 HTTP 或 HTTPS 链接");
    }
    return url;
  }

  function openExternalURL(value, zotero = global.Zotero) {
    const url = normalizeExternalURL(value);
    if (typeof zotero?.launchURL !== "function") {
      throw new Error("当前 Zotero 无法调用系统浏览器");
    }
    zotero.launchURL(url);
    return url;
  }

  function configureExternalLink(link, value, options = {}) {
    const url = normalizeExternalURL(value);
    link.href = url;
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    link.title = url;
    setAttribute(link, "tooltiptext", url);
    const launch = typeof options.onExternalLink === "function"
      ? options.onExternalLink
      : (href) => openExternalURL(href);
    link.addEventListener("click", (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      try {
        const result = launch(url);
        if (result && typeof result.then === "function") {
          result.catch((error) => options.onExternalLinkError?.(error));
        }
      }
      catch (error) {
        if (typeof options.onExternalLinkError === "function") {
          options.onExternalLinkError(error);
        }
        else global.Zotero?.logError?.(error);
      }
    });
    return link;
  }

  function parseDirectiveAttributes(source) {
    const attributes = {};
    const pattern = /([A-Za-z_][\w-]*)\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s}]+))/gu;
    let match;
    while ((match = pattern.exec(source))) {
      attributes[match[1]] = String(match[2] ?? match[3] ?? match[4] ?? "")
        .replace(/\\([\\"'])/gu, "$1");
    }
    return attributes;
  }

  function parseCodexDirectiveAt(source, start) {
    const heading = source.slice(start).match(/^(?:::([A-Za-z][\w-]*)|:(codex-file-citation))\{/u);
    if (!heading) return null;
    let index = start + heading[0].length;
    const attributesStart = index;
    let quote = null;
    let escaped = false;
    while (index < source.length) {
      const character = source[index];
      if (escaped) escaped = false;
      else if (character === "\\" && quote) escaped = true;
      else if (quote && character === quote) quote = null;
      else if (!quote && (character === '"' || character === "'")) quote = character;
      else if (!quote && character === "}") {
        const raw = source.slice(start, index + 1);
        return {
          raw,
          length: raw.length,
          name: heading[1] || heading[2],
          attributes: parseDirectiveAttributes(source.slice(attributesStart, index))
        };
      }
      index++;
    }
    return null;
  }

  function basename(path) {
    return String(path || "").split(/[\\/]/u).filter(Boolean).at(-1) || "文件";
  }

  function appendCodexDirective(doc, parent, directive, options) {
    const attributes = directive.attributes;
    if (directive.name === "codex-file-citation") {
      const path = attributes.path || attributes.file;
      if (!path) return false;
      const start = attributes.line || attributes.start || attributes.line_range_start;
      const end = attributes.end || attributes.line_range_end;
      const label = `${basename(path)}${start ? `:${start}${end && end !== start ? `–${end}` : ""}` : ""}`;
      const citation = doc.createElement(typeof options.onFileCitation === "function" ? "button" : "span");
      citation.className = "spt-codex-file-citation";
      citation.textContent = `▧ ${label}`;
      citation.title = path;
      if (citation.localName === "button") {
        citation.type = "button";
        citation.addEventListener("click", () => options.onFileCitation({ path, start, end }));
      }
      parent.append(citation);
      return true;
    }
    if (directive.name === "code-comment") {
      const file = attributes.file || attributes.path;
      const start = attributes.start || attributes.line;
      const comment = doc.createElement("span");
      comment.className = "spt-codex-code-comment";
      const location = file ? `${basename(file)}${start ? `:${start}` : ""}` : "代码审查";
      comment.textContent = `${attributes.title || "代码批注"} · ${location}`;
      comment.title = attributes.body || file || "";
      parent.append(comment);
      return true;
    }
    if (directive.name === "created-thread") {
      const badge = doc.createElement("span");
      badge.className = "spt-codex-directive-badge";
      badge.textContent = "已创建 Codex 任务";
      parent.append(badge);
      return true;
    }
    return false;
  }

  function appendSafeInline(doc, parent, source, options = {}, depth = 0) {
    const text = String(source || "");
    if (depth > 12) {
      parent.append(doc.createTextNode(text));
      return;
    }
    let index = 0;
    const appendNested = (element, value) => {
      appendSafeInline(doc, element, value, options, depth + 1);
      parent.append(element);
    };
    while (index < text.length) {
      if (text[index] === "\n") {
        parent.append(doc.createElement("br"));
        index++;
        continue;
      }
      if (text[index] === "\\" && text[index + 1] === "(") {
        const end = text.indexOf("\\)", index + 2);
        if (end !== -1) {
          MathRenderer.appendMath(doc, parent, text.slice(index + 2, end));
          index = end + 2;
          continue;
        }
      }
      if (text[index] === "\\" && /[\\`*_[\]{}()#+.!~-]/u.test(text[index + 1] || "")) {
        parent.append(doc.createTextNode(text[index + 1]));
        index += 2;
        continue;
      }
      if (text[index] === "`" && text[index + 1] !== "`") {
        const end = text.indexOf("`", index + 1);
        if (end !== -1) {
          const code = doc.createElement("code");
          code.className = "spt-codex-inline-code";
          code.textContent = text.slice(index + 1, end);
          parent.append(code);
          index = end + 1;
          continue;
        }
      }
      if (text.startsWith("::", index) || text.startsWith(":codex-file-citation{", index)) {
        const directive = parseCodexDirectiveAt(text, index);
        if (directive && appendCodexDirective(doc, parent, directive, options)) {
          index += directive.length;
          continue;
        }
      }
      if (options.visualizeRenderer && text.startsWith(Visualize.MARKER_START, index)) {
        const reference = Visualize.parseMarkerAt(text, index);
        if (reference) {
          const card = doc.createElement("span");
          card.className = "spt-visualize";
          parent.append(card);
          if (options.visualizationPending) {
            const notice = doc.createElement("span");
            notice.className = "spt-visualize-status";
            notice.textContent = "回复完成后显示图表…";
            card.append(notice);
          }
          else if (options.visualizationBudget && options.visualizationBudget.remaining-- > 0 &&
            typeof options.loadVisualization === "function") {
            options.visualizeRenderer.mount(doc, card, {
              reference, load: options.loadVisualization,
              current: options.visualizationCurrent,
              registerCleanup: options.registerVisualizationCleanup
            });
          }
          else {
            const notice = doc.createElement("span");
            notice.textContent = "当前消息区最多同时预览 4 个图表。";
            card.append(notice);
          }
          const source = doc.createElement("details");
          source.className = "spt-visualize-source";
          const summary = doc.createElement("summary"); summary.textContent = "查看原标记";
          const code = doc.createElement("code"); code.textContent = reference.raw;
          source.append(summary, code); card.append(source);
          index += reference.length;
          continue;
        }
      }
      if (text.startsWith("![", index)) {
        const image = text.slice(index).match(/^!\[([^\]]*)\]\(([^\s)]+)(?:\s+["'][^"']*["'])?\)/u);
        if (image) {
          const placeholder = doc.createElement("span");
          placeholder.className = "spt-codex-image-placeholder";
          placeholder.textContent = image[1] ? `图片：${image[1]}（未自动加载）` : "图片（未自动加载）";
          parent.append(placeholder);
          index += image[0].length;
          continue;
        }
      }
      if (text[index] === "[") {
        const linkMatch = text.slice(index).match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)(?:\s+["'][^"']*["'])?\)/iu);
        if (linkMatch) {
          const link = configureExternalLink(doc.createElement("a"), linkMatch[2], options);
          appendSafeInline(doc, link, linkMatch[1], options, depth + 1);
          parent.append(link);
          index += linkMatch[0].length;
          continue;
        }
      }
      if (text.startsWith("**", index) || text.startsWith("__", index)) {
        const marker = text.slice(index, index + 2);
        const end = text.indexOf(marker, index + 2);
        if (end > index + 2) {
          appendNested(doc.createElement("strong"), text.slice(index + 2, end));
          index = end + 2;
          continue;
        }
      }
      if (text.startsWith("~~", index)) {
        const end = text.indexOf("~~", index + 2);
        if (end > index + 2) {
          appendNested(doc.createElement("del"), text.slice(index + 2, end));
          index = end + 2;
          continue;
        }
      }
      if (text[index] === "*" || text[index] === "_") {
        const marker = text[index];
        const end = text.indexOf(marker, index + 1);
        const previous = text[index - 1] || " ";
        const next = text[index + 1] || " ";
        if (end > index + 1 && (!/\w/u.test(previous) || marker === "*") && !/\s/u.test(next)) {
          appendNested(doc.createElement("em"), text.slice(index + 1, end));
          index = end + 1;
          continue;
        }
      }
      if (text[index] === "<") {
        const autolink = text.slice(index).match(/^<(https?:\/\/[^>\s]+)>/iu);
        if (autolink) {
          const link = configureExternalLink(doc.createElement("a"), autolink[1], options);
          link.textContent = autolink[1];
          parent.append(link);
          index += autolink[0].length;
          continue;
        }
      }
      if (text[index] === "$" && text[index + 1] !== "$") {
        const end = text.indexOf("$", index + 1);
        if (end > index + 1 && !/\s/u.test(text[index + 1]) && !/\s/u.test(text[end - 1])) {
          MathRenderer.appendMath(doc, parent, text.slice(index + 1, end));
          index = end + 1;
          continue;
        }
      }
      const special = "\n\\`![:*_~<$\uE200";
      let end = index + 1;
      while (end < text.length && !special.includes(text[end])) end++;
      parent.append(doc.createTextNode(text.slice(index, end)));
      index = end;
    }
  }

  function makeCodeCopyButton(doc, value) {
    const copy = doc.createElement("button");
    copy.type = "button";
    copy.textContent = "复制";
    copy.addEventListener("click", async () => {
      try {
        await copyTextToClipboard(doc, value);
        copy.textContent = "已复制";
      }
      catch (_error) {
        copy.textContent = "复制失败";
      }
    });
    return copy;
  }

  function appendCodeBlock(doc, container, value, language) {
    const wrapper = doc.createElement("div");
    wrapper.className = "spt-codex-code";
    const header = doc.createElement("div");
    header.className = "spt-codex-code-header";
    const label = doc.createElement("span");
    label.textContent = language || "code";
    const copy = makeCodeCopyButton(doc, value);
    header.append(label, copy);
    const pre = doc.createElement("pre");
    const code = doc.createElement("code");
    code.textContent = value;
    pre.append(code);
    wrapper.append(header, pre);
    container.append(wrapper);
  }

  function setLocalizedText(element, id, fallback, args = null) {
    element.textContent = fallback;
    element.setAttribute("data-l10n-id", id);
    if (args) element.setAttribute("data-l10n-args", JSON.stringify(args));
  }

  function appendMermaidBlock(doc, container, value, options = {}) {
    const renderer = options.mermaidRenderer;
    if (typeof renderer?.render !== "function") {
      appendCodeBlock(doc, container, value, "mermaid");
      return null;
    }

    const wrapper = doc.createElement("div");
    wrapper.className = "spt-codex-mermaid";
    wrapper.setAttribute("data-mermaid-state", "rendering");
    const header = doc.createElement("div");
    header.className = "spt-codex-code-header";
    const label = doc.createElement("span");
    label.textContent = "mermaid";
    header.append(label, makeCodeCopyButton(doc, value));

    const preview = doc.createElement("div");
    preview.className = "spt-codex-mermaid-preview";
    preview.setAttribute("role", "status");
    const status = doc.createElement("span");
    status.className = "spt-codex-mermaid-status";
    setLocalizedText(
      status,
      "smart-paper-translator-codex-mermaid-rendering",
      "正在渲染 Mermaid 图表…"
    );
    preview.append(status);

    const source = doc.createElement("details");
    source.className = "spt-codex-mermaid-source";
    const sourceSummary = doc.createElement("summary");
    setLocalizedText(
      sourceSummary,
      "smart-paper-translator-codex-mermaid-source",
      "查看 Mermaid 源码"
    );
    const pre = doc.createElement("pre");
    const code = doc.createElement("code");
    code.textContent = value;
    pre.append(code);
    source.append(sourceSummary, pre);
    wrapper.append(header, preview, source);
    container.append(wrapper);

    let failed = false;
    const showFallback = (error) => {
      if (failed) return;
      failed = true;
      wrapper.setAttribute("data-mermaid-state", "error");
      preview.replaceChildren();
      preview.setAttribute("role", "alert");
      const message = doc.createElement("span");
      message.className = "spt-codex-mermaid-error";
      setLocalizedText(
        message,
        "smart-paper-translator-codex-mermaid-error",
        "Mermaid 渲染失败，已在下方保留源码。"
      );
      const detail = String(error?.message || "").trim();
      if (detail) message.title = detail.slice(0, 300);
      preview.append(message);
      source.open = true;
      try { options.onMermaidError?.(error); }
      catch (_error) {}
    };

    const renderPromise = Promise.resolve()
      .then(() => options.renderCurrent?.() === false ? null : renderer.render(doc, value))
      .then((result) => {
        if (options.renderCurrent?.() === false) return null;
        if (!result?.dataURI || failed) throw new Error("Mermaid 渲染结果不可用");
        const image = doc.createElement("img");
        image.className = "spt-codex-mermaid-image";
        image.alt = result.title || "Mermaid 图表";
        if (!result.title) {
          image.setAttribute("data-l10n-id", "smart-paper-translator-codex-mermaid-image");
        }
        image.decoding = "async";
        image.draggable = false;
        image.addEventListener("error", () => showFallback(new Error("Mermaid 图表无法解码")));
        if (result.width && result.height) {
          preview.style ||= {};
          preview.style.aspectRatio = `${result.width} / ${result.height}`;
        }
        preview.replaceChildren(image);
        preview.removeAttribute?.("role");
        wrapper.setAttribute("data-mermaid-state", "ready");
        image.src = result.dataURI;
        return result;
      })
      .catch((error) => {
        if (options.renderCurrent?.() !== false) showFallback(error);
        return null;
      });
    wrapper.mermaidRenderPromise = renderPromise;
    return wrapper;
  }

  function splitTableRow(line) {
    const value = line.trim().replace(/^\|/u, "").replace(/\|$/u, "");
    const cells = [];
    let cell = "";
    let escaped = false;
    for (const character of value) {
      if (escaped) {
        cell += character;
        escaped = false;
      }
      else if (character === "\\") escaped = true;
      else if (character === "|") {
        cells.push(cell.trim());
        cell = "";
      }
      else cell += character;
    }
    cells.push(cell.trim());
    return cells;
  }

  function isTableDelimiter(line) {
    const cells = splitTableRow(line);
    return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/u.test(cell));
  }

  function renderSafeMarkdown(doc, container, source, options = {}) {
    container.replaceChildren();
    const lines = String(source || "").replace(/\r\n?/gu, "\n").split("\n");
    const isBlockStart = (line, next) => Boolean(
      /^\s*(?:#{1,6}\s+|>\s?|[-+*]\s+|\d+[.)]\s+|```|~~~|\\\[|\$\$|(?:-{3,}|\*{3,}|_{3,})\s*$)/u.test(line) ||
      (next !== undefined && line.includes("|") && isTableDelimiter(next))
    );
    let index = 0;
    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        index++;
        continue;
      }

      const fence = line.match(/^\s{0,3}(`{3,}|~{3,})\s*([^`]*)$/u);
      if (fence) {
        const marker = fence[1];
        const language = fence[2].trim();
        const code = [];
        index++;
        while (index < lines.length && !new RegExp(`^\\s{0,3}${marker[0]}{${marker.length},}\\s*$`, "u").test(lines[index])) {
          code.push(lines[index++]);
        }
        const closed = index < lines.length;
        if (closed) index++;
        const value = code.join("\n");
        if (closed && MermaidRenderer?.isMermaidLanguage(language)) {
          appendMermaidBlock(doc, container, value, options);
        }
        else appendCodeBlock(doc, container, value, language);
        continue;
      }

      if (/^\s*(?:\\\[|\$\$)/u.test(line)) {
        const bracket = /^\s*\\\[/u.test(line);
        const opener = bracket ? /\\\[/u : /\$\$/u;
        const closer = bracket ? /\\\]/u : /\$\$/u;
        let math = line.replace(opener, "");
        if (closer.test(math)) {
          math = math.replace(closer, "");
          index++;
        }
        else {
          const parts = [math];
          index++;
          while (index < lines.length && !closer.test(lines[index])) parts.push(lines[index++]);
          if (index < lines.length) {
            parts.push(lines[index].replace(closer, ""));
            index++;
          }
          math = parts.join("\n");
        }
        MathRenderer.appendMath(doc, container, math.trim(), true);
        continue;
      }

      const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*$/u);
      if (heading) {
        const element = doc.createElement(`h${Math.min(heading[1].length + 2, 6)}`);
        appendSafeInline(doc, element, heading[2], options);
        container.append(element);
        index++;
        continue;
      }

      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u.test(line)) {
        container.append(doc.createElement("hr"));
        index++;
        continue;
      }

      if (/^\s*>/u.test(line)) {
        const quoteLines = [];
        while (index < lines.length && /^\s*>/u.test(lines[index])) {
          quoteLines.push(lines[index++].replace(/^\s*>\s?/u, ""));
        }
        const quote = doc.createElement("blockquote");
        renderSafeMarkdown(doc, quote, quoteLines.join("\n"), options);
        container.append(quote);
        continue;
      }

      const listStart = line.match(/^\s*([-+*]|\d+[.)])\s+(.+)$/u);
      if (listStart) {
        const ordered = /^\d/u.test(listStart[1]);
        const list = doc.createElement(ordered ? "ol" : "ul");
        while (index < lines.length) {
          const itemMatch = lines[index].match(/^\s*([-+*]|\d+[.)])\s+(.+)$/u);
          if (!itemMatch || /^\d/u.test(itemMatch[1]) !== ordered) break;
          const item = doc.createElement("li");
          const task = itemMatch[2].match(/^\[([ xX])\]\s+(.+)$/u);
          if (task) {
            const checkbox = doc.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = task[1].toLowerCase() === "x";
            checkbox.disabled = true;
            item.append(checkbox, doc.createTextNode(" "));
            appendSafeInline(doc, item, task[2], options);
          }
          else appendSafeInline(doc, item, itemMatch[2], options);
          list.append(item);
          index++;
        }
        container.append(list);
        continue;
      }

      if (index + 1 < lines.length && line.includes("|") && isTableDelimiter(lines[index + 1])) {
        const headers = splitTableRow(line);
        const alignments = splitTableRow(lines[index + 1]).map((cell) =>
          cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "left"
        );
        const table = doc.createElement("table");
        const head = doc.createElement("thead");
        const headRow = doc.createElement("tr");
        headers.forEach((cell, cellIndex) => {
          const header = doc.createElement("th");
          header.style ||= {};
          header.style.textAlign = alignments[cellIndex] || "left";
          appendSafeInline(doc, header, cell, options);
          headRow.append(header);
        });
        head.append(headRow);
        const body = doc.createElement("tbody");
        index += 2;
        while (index < lines.length && lines[index].includes("|") && lines[index].trim()) {
          const row = doc.createElement("tr");
          splitTableRow(lines[index++]).forEach((cell, cellIndex) => {
            const data = doc.createElement("td");
            data.style ||= {};
            data.style.textAlign = alignments[cellIndex] || "left";
            appendSafeInline(doc, data, cell, options);
            row.append(data);
          });
          body.append(row);
        }
        table.append(head, body);
        const scroller = doc.createElement("div");
        scroller.className = "spt-codex-table-wrap";
        scroller.append(table);
        container.append(scroller);
        continue;
      }

      const paragraph = [line];
      index++;
      while (
        index < lines.length && lines[index].trim() &&
        !isBlockStart(lines[index], lines[index + 1])
      ) paragraph.push(lines[index++]);
      const element = doc.createElement("p");
      appendSafeInline(doc, element, paragraph.join("\n"), options);
      container.append(element);
    }
  }

  function stringifyDetails(value) {
    try { return JSON.stringify(value, null, 2); }
    catch (_error) { return String(value || ""); }
  }

  const TRANSCRIPT_BOTTOM_THRESHOLD = 24;

  function transcriptEntryKey(entry, index) {
    return String(entry?.id || entry?.remoteID || `${entry?.kind || "entry"}-${index}`);
  }

  function hasTranscriptSelection(container) {
    const selection = container.ownerDocument?.defaultView?.getSelection?.();
    if (!selection || selection.isCollapsed) return false;
    for (let index = 0; index < selection.rangeCount; index++) {
      if (selection.getRangeAt(index).intersectsNode(container)) return true;
    }
    return false;
  }

  function selectedReplyText(container) {
    const selection = container?.ownerDocument?.defaultView?.getSelection?.();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
    const range = selection.getRangeAt(0);
    const contains = (parent, node) => {
      for (let current = node; current; current = current.parentNode) if (current === parent) return true;
      return false;
    };
    // Both endpoints must be in the same reply body, not its header, a tool,
    // another message, or an iframe. Never copy HTML or a privileged DOM object.
    for (const article of Array.from(container.children || [])) {
      if (!String(article.className).split(/\s+/u).some(name => ["spt-codex-agent", "spt-codex-assistant"].includes(name))) continue;
      const content = Array.from(article.children || []).find(child => String(child.className).split(/\s+/u).includes("spt-codex-markdown"));
      if (!content || !contains(content, range.startContainer) || !contains(content, range.endContainer)) continue;
      const text = String(range.toString()).trim();
      if (!text) return null;
      const rect = range.getBoundingClientRect?.();
      return { entryKey: article.getAttribute("data-entry-key"), text,
        rect: rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } : null };
    }
    return null;
  }

  function thoughtModel(state) {
    return state.configOptions?.find(option => option.id === "model")?.currentValue ||
      state.record?.session?.config?.model || "";
  }

  function isGPTModel(model) {
    return /^gpt(?:[-._\d]|$)/iu.test(String(model || "").trim().split("/").pop());
  }

  function thinkingActivityText(state) {
    return isGPTModel(thoughtModel(state)) ? state.activityText || "" : "thinking…";
  }

  function captureTranscriptViewport(container, renderedBefore) {
    const expanded = new Set();
    const thoughts = new Map();
    const innerScroll = new Map();
    for (const child of Array.from(container.children || [])) {
      const key = child.getAttribute?.("data-entry-key");
      if (!key || String(child.localName || "").toLowerCase() !== "details") continue;
      if (child.open) expanded.add(key);
      if (child.dataset?.thoughtActive !== undefined) {
        thoughts.set(key, { active: child.dataset.thoughtActive === "true", open: child.open });
      }
      const content = Array.from(child.children || []).find((candidate) =>
        String(candidate.className || "").split(/\s+/u).includes("spt-codex-event-content")
      );
      if (content) innerScroll.set(key, Number(content.scrollTop) || 0);
    }
    const scrollTop = Number(container.scrollTop) || 0;
    const scrollHeight = Number(container.scrollHeight) || 0;
    const clientHeight = Number(container.clientHeight) || 0;
    return {
      expanded,
      thoughts,
      innerScroll,
      scrollTop,
      pinnedToBottom: Boolean(
        renderedBefore && scrollHeight > 0 &&
        scrollHeight - clientHeight - scrollTop <= TRANSCRIPT_BOTTOM_THRESHOLD
      )
    };
  }

  function restoreTranscriptViewport(container, snapshot, renderedBefore) {
    if (!renderedBefore || snapshot.pinnedToBottom) {
      container.scrollTop = Number(container.scrollHeight) || 0;
      return;
    }
    container.scrollTop = snapshot.scrollTop;
  }

  function truncateLabel(value, limit = 96) {
    const text = String(value || "").replace(/\s+/gu, " ").trim();
    return text.length > limit ? text.slice(0, limit - 1) + "…" : text;
  }

  function fileNameFromPath(path) {
    const parts = String(path || "").replace(/\\/gu, "/").split("/").filter(Boolean);
    return parts[parts.length - 1] || String(path || "");
  }

  function formatToolImageSize(value) {
    const size = Number(value);
    if (!Number.isFinite(size) || size <= 0) return "";
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MiB`;
  }

  function describeToolImage(snapshot) {
    if (!snapshot || !["copying", "ready", "error"].includes(snapshot.status)) return null;
    const originalName = fileNameFromPath(snapshot.originalName || "图片").slice(0, 120) || "图片";
    if (snapshot.status === "ready") {
      const localURI = String(snapshot.localURI || "");
      if (!/^file:\/\/\//iu.test(localURI)) {
        return {
          status: "error",
          originalName,
          message: "本地图片副本引用无效，请重新调用 View Image。"
        };
      }
      return {
        status: "ready",
        originalName,
        mimeType: String(snapshot.mimeType || ""),
        size: Number(snapshot.size) || 0,
        localURI
      };
    }
    return {
      status: snapshot.status,
      originalName,
      message: snapshot.status === "error"
        ? String(snapshot.message || "图片副本创建失败，请重新调用 View Image。").slice(0, 240)
        : "正在校验并复制图片…"
    };
  }

  function displayToolPath(path, workspacePath = "") {
    const value = String(path || "").trim();
    if (!value) return "";
    const workspace = String(workspacePath || "").replace(/\/+$/u, "");
    if (workspace && value === workspace) return "当前论文工作区";
    if (workspace && value.startsWith(workspace + "/")) {
      return "工作区/" + value.slice(workspace.length + 1);
    }
    return value.replace(/^\/Users\/[^/]+/u, "/Users/<user>");
  }

  function resourcePathFromContent(content) {
    for (const item of Array.isArray(content) ? content : []) {
      if (item?.type === "resource_link") return item.uri || item.name || "";
      if (item?.content?.type === "resource_link") {
        return item.content.uri || item.content.name || "";
      }
    }
    return "";
  }

  function toolPath(entry) {
    const direct = entry?.rawInput?.path || entry?.locations?.[0]?.path ||
      resourcePathFromContent(entry?.content);
    if (direct) return String(direct);
    const match = String(entry?.title || "").match(/^(?:Read file|View Image)\s+['"]?(.+?)['"]?$/iu);
    return match?.[1] || "";
  }

  function toolOutputText(rawOutput) {
    if (typeof rawOutput === "string") return rawOutput;
    if (typeof rawOutput?.formatted_output === "string") return rawOutput.formatted_output;
    if (typeof rawOutput?.output === "string") return rawOutput.output;
    if (typeof rawOutput?.text === "string") return rawOutput.text;
    return "";
  }

  function toolContentText(content) {
    const values = [];
    for (const item of Array.isArray(content) ? content : []) {
      const block = item?.type === "content" ? item.content : item;
      if (typeof block === "string") values.push(block);
      else if (typeof block?.text === "string") values.push(block.text);
    }
    return values.filter(Boolean).join("\n\n");
  }

  function safeExternalURL(value) {
    try {
      return normalizeExternalURL(value);
    }
    catch (_error) {
      return "";
    }
  }

  function webSearchResults(entry) {
    const results = [];
    const seen = new Set();
    const sources = [
      entry?.rawOutput?.results,
      entry?.rawOutput?.items,
      entry?.rawOutput?.sources,
      entry?.rawOutput?.data?.results,
      entry?.content
    ];
    for (const source of sources) {
      for (const rawItem of Array.isArray(source) ? source : []) {
        const item = rawItem?.type === "content" ? rawItem.content : rawItem;
        if (!item || typeof item !== "object") continue;
        const url = safeExternalURL(item.url || item.uri || item.href || item.link);
        if (!url) continue;
        const title = String(item.title || item.name || url).trim() || url;
        const snippet = String(
          item.snippet || item.description || (item.type === "text" ? item.text : "") || ""
        ).trim();
        const key = `${url}\n${title}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({ title, url, snippet });
      }
    }
    return results;
  }

  function describeWebSearch(entry) {
    const title = String(entry?.title || "").trim();
    const input = entry?.rawInput && typeof entry.rawInput === "object" ? entry.rawInput : {};
    const action = input.action && typeof input.action === "object" ? input.action : null;
    const isWebSearch = input.type === "webSearch" ||
      /^(?:Web search|Open page|Find in page)(?::|\s|$)/iu.test(title);
    if (!isWebSearch) return null;

    let type = String(action?.type || "");
    if (!type) {
      if (/^Open page(?::|\s|$)/iu.test(title)) type = "openPage";
      else if (/^Find in page(?::|\s|$)/iu.test(title)) type = "findInPage";
      else type = "search";
    }
    const queries = [];
    const addQuery = (value) => {
      const query = String(value || "").trim();
      if (query && !queries.includes(query)) queries.push(query);
    };
    if (type === "search") {
      for (const query of Array.isArray(action?.queries) ? action.queries : []) addQuery(query);
      addQuery(action?.query);
      if (!queries.length) addQuery(input.query);
      const titleQuery = title.match(/^Web search:\s*(.+)$/iu)?.[1];
      if (!queries.length) addQuery(titleQuery);
    }

    let url = safeExternalURL(action?.url);
    if (!url && type === "openPage") {
      url = safeExternalURL(input.query) || safeExternalURL(title.replace(/^Open page:\s*/iu, ""));
    }
    let pattern = String(action?.pattern || "").trim();
    if (!pattern && type === "findInPage") {
      pattern = title.match(/^Find in page for\s+['"](.+?)['"](?:\s+in\s+|$)/iu)?.[1] || "";
    }
    return {
      type,
      queries,
      url,
      pattern,
      results: webSearchResults(entry)
    };
  }

  function describeToolEntry(entry, workspacePath = "") {
    const title = String(entry?.title || "").trim();
    const kind = String(entry?.toolKind || "").toLowerCase();
    const path = toolPath(entry);
    const visiblePath = displayToolPath(path, workspacePath);
    const output = toolOutputText(entry?.rawOutput) || toolContentText(entry?.content);
    const web = describeWebSearch(entry);
    const exitCode = Object.prototype.hasOwnProperty.call(entry?.rawOutput || {}, "exit_code")
      ? entry.rawOutput.exit_code
      : null;
    const result = {
      category: "other",
      icon: "⌘",
      label: "工具调用",
      subject: truncateLabel(title || kind || "工具"),
      command: "",
      fields: [],
      output,
      outputLabel: "工具输出",
      exitCode,
      web: null,
      image: null,
      emptyMessage: "工具已完成，未返回文本输出"
    };

    if (kind === "execute" || entry?.rawInput?.command) {
      const command = String(entry?.rawInput?.command || title);
      result.category = "execute";
      result.icon = ">_";
      result.label = "运行命令";
      result.subject = truncateLabel(command);
      result.command = command;
      result.outputLabel = "命令输出";
      result.emptyMessage = "命令尚未返回输出";
      const cwd = displayToolPath(entry?.rawInput?.cwd, workspacePath);
      if (cwd) result.fields.push({ label: "工作目录", value: cwd, code: true });
    }
    else if (web) {
      result.category = "web-search";
      result.icon = "◎";
      result.web = web;
      result.outputLabel = "返回内容";
      if (web.type === "openPage") {
        result.label = "打开网页";
        result.subject = truncateLabel(web.url || "网页");
        result.emptyMessage = "页面读取已完成；当前 ACP 事件未携带页面正文";
      }
      else if (web.type === "findInPage") {
        result.label = "页内查找";
        result.subject = truncateLabel(web.pattern ? `“${web.pattern}”` : "网页");
        result.emptyMessage = "页内查找已完成；当前 ACP 事件未携带匹配片段";
      }
      else if (web.type === "search") {
        result.label = "网页搜索";
        result.subject = web.queries.length > 1
          ? `${web.queries.length} 个查询`
          : truncateLabel(web.queries[0] || "网页");
        result.emptyMessage = "搜索动作已完成；当前 ACP 事件未携带结果摘要，引用链接会随 Codex 回答显示";
      }
      else {
        result.label = "网页操作";
        result.subject = "浏览与检索";
        result.emptyMessage = "网页操作已完成；当前 ACP 事件未携带可展示详情";
      }
    }
    else if (kind === "search" || /^Search for\s+/iu.test(title)) {
      const match = title.match(/^Search for\s+['"](.+)['"]\s+in\s+(.+)$/iu);
      const query = match?.[1] || title.replace(/^Search for\s+/iu, "");
      const target = match?.[2] || path;
      result.category = "search";
      result.icon = "⌕";
      result.label = "搜索内容";
      result.subject = truncateLabel(fileNameFromPath(target) || query);
      result.outputLabel = "搜索结果";
      result.emptyMessage = "搜索已完成，没有文本结果";
      if (query) result.fields.push({ label: "关键词", value: query, code: true });
      if (target) {
        result.fields.push({
          label: "范围",
          value: displayToolPath(target, workspacePath),
          code: true
        });
      }
    }
    else if (kind === "read" || /^(?:Read file|View Image)\s+/iu.test(title)) {
      const isImage = /^View Image\s+/iu.test(title) ||
        /\.(?:avif|gif|jpe?g|png|webp)$/iu.test(path);
      result.category = isImage ? "image" : "read";
      result.icon = isImage ? "▧" : "▤";
      result.label = isImage ? "查看图片" : "读取文件";
      result.subject = truncateLabel(fileNameFromPath(path) || title);
      result.outputLabel = isImage ? "图片信息" : "读取内容";
      result.emptyMessage = isImage ? "图片已读取" : "文件已读取，未返回文本内容";
      if (isImage) {
        result.image = describeToolImage(entry?.imageSnapshot);
        if (result.image) {
          result.subject = truncateLabel(result.image.originalName || result.subject);
          result.fields.push({ label: "文件", value: result.image.originalName, code: false });
          if (result.image.status === "ready") {
            result.fields.push({
              label: "格式",
              value: result.image.mimeType.replace(/^image\//u, "").toUpperCase(),
              code: false
            });
            result.fields.push({
              label: "大小",
              value: formatToolImageSize(result.image.size),
              code: false
            });
            result.fields.push({ label: "副本", value: "会话媒体目录（Codex 不可见）", code: false });
          }
        }
      }
      else if (visiblePath) result.fields.push({ label: "位置", value: visiblePath, code: true });
    }
    else {
      for (const [name, value] of Object.entries(entry?.rawInput || {})) {
        if (!["string", "number", "boolean"].includes(typeof value)) continue;
        result.fields.push({ label: name, value: String(value), code: true });
      }
    }

    if (!result.output) {
      if (entry?.status === "pending") result.emptyMessage = "等待授权或执行";
      else if (entry?.status === "in_progress") result.emptyMessage = "正在执行…";
      else if (entry?.status === "failed") result.emptyMessage = "工具调用失败，未返回文本输出";
    }

    result.summary = result.subject ? `${result.label} · ${result.subject}` : result.label;
    return result;
  }

  function appendWebSearchDetails(doc, container, presentation, options = {}) {
    const web = presentation.web;
    if (!web) return;
    if (web.queries.length) {
      const section = doc.createElement("section");
      section.className = "spt-codex-tool-section spt-codex-web-search-section";
      const heading = doc.createElement("strong");
      heading.textContent = web.queries.length > 1 ? `搜索请求（${web.queries.length}）` : "搜索请求";
      const list = doc.createElement("ol");
      list.className = "spt-codex-web-queries";
      for (const query of web.queries) {
        const item = doc.createElement("li");
        item.textContent = query;
        list.append(item);
      }
      section.append(heading, list);
      container.append(section);
    }
    if (web.url || web.pattern) {
      const section = doc.createElement("section");
      section.className = "spt-codex-tool-section spt-codex-web-search-section";
      const heading = doc.createElement("strong");
      heading.textContent = web.type === "findInPage" ? "页内操作" : "页面";
      section.append(heading);
      if (web.pattern) {
        const pattern = doc.createElement("code");
        pattern.className = "spt-codex-web-pattern";
        pattern.textContent = web.pattern;
        section.append(pattern);
      }
      if (web.url) {
        const link = configureExternalLink(doc.createElement("a"), web.url, options);
        link.className = "spt-codex-web-link";
        link.textContent = web.url;
        section.append(link);
      }
      container.append(section);
    }
    if (web.results.length) {
      const section = doc.createElement("section");
      section.className = "spt-codex-tool-section spt-codex-web-search-section";
      const heading = doc.createElement("strong");
      heading.textContent = `返回内容（${web.results.length}）`;
      const results = doc.createElement("div");
      results.className = "spt-codex-web-results";
      for (const result of web.results) {
        const item = doc.createElement("article");
        item.className = "spt-codex-web-result";
        const link = configureExternalLink(doc.createElement("a"), result.url, options);
        link.className = "spt-codex-web-result-title";
        link.textContent = result.title;
        item.append(link);
        if (result.snippet) {
          const snippet = doc.createElement("p");
          snippet.textContent = result.snippet;
          item.append(snippet);
        }
        results.append(item);
      }
      section.append(heading, results);
      container.append(section);
    }
  }

  function appendToolImageDetails(doc, container, presentation, options = {}) {
    const image = presentation.image;
    if (!image) return null;
    const section = doc.createElement("section");
    section.className = `spt-codex-tool-image spt-codex-tool-image-${image.status}`;
    const status = doc.createElement("p");
    status.className = "spt-codex-tool-image-status";
    status.setAttribute("role", image.status === "error" ? "alert" : "status");
    if (image.status !== "ready") {
      status.textContent = image.message;
      section.append(status);
      container.append(section);
      return null;
    }

    const preview = doc.createElement("button");
    preview.type = "button";
    preview.className = "spt-codex-tool-image-preview";
    preview.disabled = true;
    preview.setAttribute("aria-label", `放大查看 ${image.originalName}`);
    const element = doc.createElement("img");
    element.className = "spt-codex-tool-image-element";
    element.alt = image.originalName;
    element.decoding = "async";
    status.textContent = "展开卡片后加载本地图片副本";
    preview.append(element);
    section.append(preview, status);
    container.append(section);

    let requested = false;
    let loaded = false;
    const load = () => {
      if (requested) return;
      requested = true;
      status.textContent = "正在加载本地图片副本…";
      element.src = image.localURI;
    };
    element.addEventListener("load", () => {
      loaded = true;
      preview.disabled = false;
      status.textContent = "点击图片放大";
    });
    element.addEventListener("error", () => {
      loaded = false;
      preview.disabled = true;
      section.className = "spt-codex-tool-image spt-codex-tool-image-error";
      status.setAttribute("role", "alert");
      status.textContent = "本地图片副本无法解码或已不存在，请重新调用 View Image。";
    });
    preview.addEventListener("click", () => {
      if (loaded && typeof options.onImagePreview === "function") {
        options.onImagePreview(image);
      }
    });
    if (typeof options.registerDeferredImageLoader === "function") {
      options.registerDeferredImageLoader(load);
    }
    else if (!options.deferImageLoad) load();
    return load;
  }

  function appendToolDetails(doc, container, entry, workspacePath = "", options = {}) {
    const presentation = describeToolEntry(entry, workspacePath);
    appendWebSearchDetails(doc, container, presentation, options);
    if (presentation.command) {
      const section = doc.createElement("section");
      section.className = "spt-codex-tool-section";
      const heading = doc.createElement("strong");
      heading.textContent = "命令";
      const command = doc.createElement("pre");
      command.className = "spt-codex-tool-command";
      command.textContent = presentation.command;
      section.append(heading, command);
      container.append(section);
    }
    if (presentation.fields.length) {
      const fields = doc.createElement("dl");
      fields.className = "spt-codex-tool-fields";
      for (const field of presentation.fields) {
        const row = doc.createElement("div");
        const term = doc.createElement("dt");
        term.textContent = field.label;
        const description = doc.createElement("dd");
        description.textContent = field.value;
        if (field.code) description.className = "spt-codex-tool-value-code";
        row.append(term, description);
        fields.append(row);
      }
      container.append(fields);
    }
    appendToolImageDetails(doc, container, presentation, options);
    if (presentation.output) {
      const section = doc.createElement("section");
      section.className = "spt-codex-tool-section";
      const header = doc.createElement("div");
      header.className = "spt-codex-tool-output-header";
      const heading = doc.createElement("strong");
      heading.textContent = presentation.outputLabel;
      header.append(heading);
      if (presentation.exitCode !== null && presentation.exitCode !== undefined) {
        const exit = doc.createElement("span");
        exit.className = Number(presentation.exitCode) === 0
          ? "spt-codex-tool-exit spt-codex-tool-exit-ok"
          : "spt-codex-tool-exit spt-codex-tool-exit-error";
        exit.textContent = `退出码 ${presentation.exitCode}`;
        header.append(exit);
      }
      const output = doc.createElement(presentation.web ? "div" : "pre");
      output.className = presentation.web
        ? "spt-codex-tool-output spt-codex-tool-web-output spt-codex-markdown"
        : "spt-codex-tool-output";
      if (presentation.web) renderSafeMarkdown(doc, output, presentation.output, options);
      else output.textContent = presentation.output;
      section.append(header, output);
      container.append(section);
    }
    else if (!presentation.web?.results.length && !presentation.image) {
      const empty = doc.createElement("p");
      empty.className = "spt-codex-tool-empty";
      empty.textContent = presentation.emptyMessage;
      container.append(empty);
    }
    return presentation;
  }

  function makeButton(doc, label, action, className = "") {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.className = ["spt-codex-button", className].filter(Boolean).join(" ");
    button.addEventListener("click", action);
    return button;
  }

  async function copyTextToClipboard(doc, value) {
    if (global.Zotero?.Utilities?.Internal?.copyTextToClipboard) {
      global.Zotero.Utilities.Internal.copyTextToClipboard(value);
      return;
    }
    const clipboard = doc.defaultView?.navigator?.clipboard;
    if (!clipboard?.writeText) throw new Error("当前窗口无法访问剪贴板");
    await clipboard.writeText(value);
  }

  class CodexChatUI {
    constructor({
      service,
      stylesheetText,
      rootURI,
      mermaidRenderer,
      visualizeRenderer,
      requestScreenshotCapture,
      canStartScreenshotCapture,
      isScreenshotPending,
      openBranch,
      detachedWindows,
      log
    } = {}) {
      this.service = service;
      this.stylesheetText = stylesheetText || "";
      this.rootURI = rootURI;
      this.mermaidRenderer = mermaidRenderer || MermaidRenderer?.createMermaidRenderer?.({
        runtimeURI: rootURI ? `${rootURI}content/vendor/mermaid/mermaid.min.js` : ""
      });
      this.visualizeRenderer = visualizeRenderer || Visualize?.createRenderer?.({ rootURI });
      this.requestScreenshotCapture = requestScreenshotCapture;
      this.canStartScreenshotCapture = canStartScreenshotCapture;
      this.isScreenshotPending = isScreenshotPending;
      this.openBranch = openBranch;
      this.detachedWindows = detachedWindows;
      this.placeholders = new Map();
      this.log = log || (() => {});
      this.pluginID = null;
      this.paneID = null;
      this.views = new Map();
      this.drafts = new Map();
      this.sendingScreenshotIDs = new Map();
      this.pendingDraftFocus = new Set();
      this.replyScaleByWindow = new WeakMap();
      this.windowCleanups = new Map();
      this.selectionCleanup = service?.subscribeSelection?.(({ attachmentID }) => {
        for (const view of this.views.values()) {
          if (this._viewAttachment(view) === attachmentID) void this._loadView({ body: view.body });
        }
      });
    }

    // A pinned binding comes only from the manager's trusted mount callback,
    // never from Item Pane props, DOM attributes or the currently selected tab.
    _viewAttachment(view) {
      if (view.body.isConnected === false || (view.mainShell && view.root.parentNode !== view.body)) return null;
      const pin = view.detachedContext;
      if (pin) return !pin.owner.closed && !pin.win.closed && pin.win.document === view.body.ownerDocument
        ? pin.attachmentID : null;
      if (view.body.ownerDocument?.defaultView?.closed) return null;
      const id = resolveReaderAttachmentID(view.body);
      return id && !this.detachedWindows?.has(id) ? id : null;
    }

    _canAct(view) {
      return Boolean(view && this.views.get(view.body) === view && !view.loading &&
        view.attachmentID && this._viewAttachment(view) === view.attachmentID &&
        (!view.detachedContext || this.detachedWindows.has(view.attachmentID)));
    }

    _bindingGuard(view) {
      const { requestSerial, attachmentID, agentId } = view;
      const localID = view.state?.record?.session?.localID;
      // The temporary branch renderer has its own lifecycle, not a Reader.
      return () => view.requestSerial === requestSerial && view.attachmentID === attachmentID &&
        view.agentId === agentId && view.state?.record?.session?.localID === localID &&
        (!view.mainShell || this._canAct(view));
    }

    _setLease(holder, agentId, attachmentID) {
      const old = holder.lease;
      if (old?.agentId === agentId && old?.attachmentID === attachmentID) return;
      if (attachmentID) this.service?.retain?.(agentId, attachmentID);
      holder.lease = attachmentID ? { agentId, attachmentID } : null;
      if (old) this.service?.release?.(old.agentId, old.attachmentID);
    }

    _agentService(attachmentID, agentId = "codex") {
      return this.service?.forAgent ? this.service.forAgent(agentId, attachmentID) : this.service || {};
    }

    _draftKey(attachmentID, agentId = "codex") {
      return agentId === "codex" ? attachmentID : `${agentId}:${attachmentID}`;
    }

    _draftFor(attachmentID, create = true, agentId = "codex") {
      const draftKey = this._draftKey(attachmentID, agentId);
      let draft = this.drafts.get(draftKey);
      if (!draft && create) {
        draft = { question: "", selections: [], screenshots: [] };
        this.drafts.set(draftKey, draft);
      }
      if (draft) {
        if (!Array.isArray(draft.selections)) draft.selections = [];
        if (!Array.isArray(draft.screenshots)) draft.screenshots = [];
        if (typeof draft.question !== "string") draft.question = "";
      }
      return draft || null;
    }

    _matchingReader({ tabID, attachmentID }, zotero = global.Zotero) {
      if (!tabID || typeof zotero?.Reader?.getByTabID !== "function") return null;
      const reader = zotero.Reader.getByTabID(tabID);
      return Number(reader?.itemID) === Number(attachmentID) ? reader : null;
    }

    canAddSelectionContext({ reader, tabID, attachmentID } = {}) {
      const normalizedAttachmentID = Number(attachmentID ?? reader?.itemID);
      const normalizedTabID = tabID || reader?.tabID;
      return Boolean(
        Number.isSafeInteger(normalizedAttachmentID) &&
        normalizedAttachmentID > 0 &&
        this._matchingReader({
          tabID: normalizedTabID,
          attachmentID: normalizedAttachmentID
        })
      );
    }

    canAddScreenshotContext(context = {}) {
      return this.canAddSelectionContext(context);
    }

    _itemDetailsForTab(tabID) {
      for (const win of global.Zotero?.getMainWindows?.() || []) {
        for (const details of win.document?.querySelectorAll?.("item-details") || []) {
          if (details.tabID === tabID) return details;
        }
      }
      return null;
    }

    async _revealCodexPane(tabID) {
      const details = this._itemDetailsForTab(tabID);
      if (!details || !this.paneID) return false;
      const sidenavButtons = details.sidenav?.querySelectorAll?.("[data-pane]") || [];
      const paneButton = Array.from(sidenavButtons).find(
        (button) => button.dataset?.pane === this.paneID
      );
      const win = details.ownerDocument?.defaultView;
      if (paneButton?.dispatchEvent && typeof win?.MouseEvent === "function") {
        paneButton.dispatchEvent(new win.MouseEvent("click", {
          bubbles: true,
          button: 0,
          detail: 1
        }));
        return true;
      }

      // Zotero 9.0.6 fallback. ItemPaneManager has no public "open section" API,
      // so keep this target-version DOM bridge isolated and capability-guarded.
      if (typeof details.scrollToPane !== "function") return false;
      const parentPane = details.closest?.("item-pane, context-pane");
      await details.scrollToPane(this.paneID, parentPane?.collapsed ? "instant" : "smooth");
      if (parentPane && "collapsed" in parentPane) parentPane.collapsed = false;
      details.sidenav?.render?.();
      return true;
    }

    _viewForTab(tabID, attachmentID) {
      for (const view of this.views.values()) {
        const details = view.body?.closest?.("item-details");
        if (details?.tabID === tabID && view.attachmentID === attachmentID) return view;
      }
      return null;
    }

    _draftFocusKey(tabID, attachmentID) {
      return `${tabID}\u0000${attachmentID}`;
    }

    _focusDraftInput(view) {
      const details = view?.body?.closest?.("item-details");
      const tabID = view?.detachedContext?.tabID || details?.tabID;
      const attachmentID = view?.attachmentID;
      const key = this._draftFocusKey(tabID, attachmentID);
      if (!this.pendingDraftFocus.delete(key)) return false;
      if (view.detachedContext || this.detachedWindows?.has(attachmentID) ||
        !this.canAddSelectionContext({ tabID, attachmentID })) return false;
      view.elements.input.focus?.();
      return true;
    }

    _syncDraftViews(attachmentID, agentId = "codex") {
      const draft = this._draftFor(attachmentID, false, agentId) || {
        question: "",
        selections: [],
        screenshots: []
      };
      for (const view of this.views.values()) {
        if (view.attachmentID !== attachmentID || (view.agentId || "codex") !== agentId ||
          (view.mainShell && !this._canAct(view))) continue;
        if (view.elements.input.value !== draft.question) {
          view.elements.input.value = draft.question;
        }
        this._renderDraftContexts(view);
        this._updateComposerAvailability(view);
      }
    }

    _trackSendingScreenshots(draftKey, screenshots) {
      if (!screenshots.length) return () => {};
      // The service keeps the on-disk screenshot draft until its ACP prompt
      // settles. A view handoff must not copy those images into the next turn.
      const counts = this.sendingScreenshotIDs.get(draftKey) || new Map();
      this.sendingScreenshotIDs.set(draftKey, counts);
      for (const { id } of screenshots) counts.set(id, (counts.get(id) || 0) + 1);
      return () => {
        for (const { id } of screenshots) {
          const remaining = counts.get(id) - 1;
          if (remaining) counts.set(id, remaining); else counts.delete(id);
        }
        if (!counts.size && this.sendingScreenshotIDs.get(draftKey) === counts) this.sendingScreenshotIDs.delete(draftKey);
      };
    }

    _restoreScreenshotDrafts(attachmentID, state, agentId = "codex") {
      const persisted = normalizeDraftScreenshots(state?.record?.draft?.screenshots);
      if (!persisted.length) return false;
      const draft = this._draftFor(attachmentID, true, agentId);
      const known = new Set(draft.screenshots.map((screenshot) => screenshot.id));
      let changed = false;
      const pending = this.sendingScreenshotIDs.get(this._draftKey(attachmentID, agentId));
      for (const screenshot of persisted) {
        if (known.has(screenshot.id) || pending?.has(screenshot.id)) continue;
        draft.screenshots.push(screenshot);
        known.add(screenshot.id);
        changed = true;
      }
      if (changed) this._syncDraftViews(attachmentID, agentId);
      return changed;
    }

    async addSelectionContext({ tabID, attachmentID, selection } = {}) {
      const normalizedAttachmentID = Number(attachmentID);
      if (!this.canAddSelectionContext({ tabID, attachmentID: normalizedAttachmentID })) {
        throw new Error("无法精确匹配当前 Reader PDF，未添加选区");
      }
      const wasDetached = this.detachedWindows?.has(normalizedAttachmentID);
      const agentId = await this.service?.getActiveAgent?.(normalizedAttachmentID) || "codex";
      if (!this.canAddSelectionContext({ tabID, attachmentID: normalizedAttachmentID })) throw new Error("Reader changed");
      const normalizedSelection = CodexChat.normalizeSelectionContext(selection);
      if (!normalizedSelection) throw new Error("选中文本的位置无效，未添加到 Agents");
      const draft = this._draftFor(normalizedAttachmentID, true, agentId);
      const key = CodexChat.selectionContextKey(normalizedSelection);
      const added = !draft.selections.some(
        (candidate) => CodexChat.selectionContextKey(candidate) === key
      );
      if (added) draft.selections.push(normalizedSelection);
      this._syncDraftViews(normalizedAttachmentID, agentId);
      const focusKey = this._draftFocusKey(tabID, normalizedAttachmentID);
      if (wasDetached || this.detachedWindows?.has(normalizedAttachmentID)) {
        this.pendingDraftFocus.delete(focusKey);
        return { added, revealed: false, detached: true };
      }
      this.pendingDraftFocus.add(focusKey);
      const revealed = await this._revealCodexPane(tabID).catch((error) => {
        this.log("展开 Codex Item Pane 失败", error);
        return false;
      });
      const view = this._viewForTab(tabID, normalizedAttachmentID);
      if (view) this._focusDraftInput(view);
      return { added, revealed };
    }

    async addScreenshotContexts({
      tabID,
      attachmentID,
      captures,
      replaceScreenshotID = null,
      agentId = null
    } = {}) {
      const normalizedAttachmentID = Number(attachmentID);
      if (!this.canAddScreenshotContext({ tabID, attachmentID: normalizedAttachmentID })) {
        throw new Error("无法精确匹配当前 Reader PDF，未添加截图");
      }
      if (!Array.isArray(captures) || !captures.length) {
        throw new Error("没有可加入 Agents 草稿的 PDF 截图");
      }
      const wasDetached = this.detachedWindows?.has(normalizedAttachmentID);
      agentId ||= await this.service?.getActiveAgent?.(normalizedAttachmentID) || "codex";
      Agents.getProvider(agentId);
      if (!this.canAddScreenshotContext({ tabID, attachmentID: normalizedAttachmentID })) throw new Error("Reader changed");
      const service = this._agentService(normalizedAttachmentID, agentId);
      const draft = this._draftFor(normalizedAttachmentID, true, agentId);
      const previous = replaceScreenshotID && draft.screenshots.find(s => s.id === replaceScreenshotID);
      if (replaceScreenshotID && !previous) {
        throw new Error("待重新框选的截图已不在当前草稿中");
      }
      const stored = await service.saveScreenshotDrafts(normalizedAttachmentID, captures);
      const storedIDs = new Set(stored.map(s => s.id));
      if (previous) {
        try {
          await service.deleteScreenshotDrafts(normalizedAttachmentID, [previous]);
        }
        catch (error) {
          await service.deleteScreenshotDrafts(normalizedAttachmentID, stored).then(() => {
            const current = this._draftFor(normalizedAttachmentID, false, agentId);
            if (current) current.screenshots = current.screenshots.filter(s => !storedIDs.has(s.id));
            this._syncDraftViews(normalizedAttachmentID, agentId);
          }).catch((cleanupError) => this.log("清理未采用的 PDF 截图失败", cleanupError));
          throw error;
        }
      }
      // A newly mounted view can already have restored these IDs from the
      // persisted snapshot. Merge into the current draft, not an old array/index.
      const currentDraft = this._draftFor(normalizedAttachmentID, true, agentId);
      const images = currentDraft.screenshots.filter(s => !storedIDs.has(s.id));
      const position = previous ? images.findIndex(s => s.id === previous.id) : -1;
      if (position >= 0) images.splice(position, 1, ...stored);
      else images.push(...stored);
      currentDraft.screenshots = images;
      this._syncDraftViews(normalizedAttachmentID, agentId);
      const focusKey = this._draftFocusKey(tabID, normalizedAttachmentID);
      if (wasDetached || this.detachedWindows?.has(normalizedAttachmentID)) {
        this.pendingDraftFocus.delete(focusKey);
        return { added: stored.length, revealed: false, detached: true };
      }
      // The files already belong to this attachment. Do not reveal a tab that
      // closed or changed papers while its screenshots were being saved.
      if (!this.canAddScreenshotContext({ tabID, attachmentID: normalizedAttachmentID })) {
        this.pendingDraftFocus.delete(focusKey);
        return { added: stored.length, revealed: false };
      }
      this.pendingDraftFocus.add(focusKey);
      const revealed = await this._revealCodexPane(tabID).catch((error) => {
        this.log("展开 Codex Item Pane 失败", error);
        return false;
      });
      const view = this._viewForTab(tabID, normalizedAttachmentID);
      if (view) this._focusDraftInput(view);
      return { added: stored.length, revealed };
    }

    _screenshotRequestContext(view, replaceScreenshotID = null) {
      const attachmentID = view?.attachmentID;
      const detached = view?.detachedContext;
      let tabID;
      if (detached) {
        if (!this.detachedWindows?.has(attachmentID) || detached.attachmentID !== attachmentID ||
          this.views.get(view.body) !== view || view.body.ownerDocument?.defaultView?.closed ||
          !detached.owner || detached.owner.closed) return null;
        // The original tab may have closed and the same PDF may be reopened.
        // Only the owner's selected Reader can be used, never another window
        // or the original tab ID cached at detach time.
        tabID = detached.owner.Zotero_Tabs?.selectedID;
      }
      else {
        if (this.detachedWindows?.has(attachmentID)) return null;
        tabID = view?.body?.closest?.("item-details")?.tabID;
      }
      if (!tabID || !attachmentID) return null;
      return { tabID, attachmentID, agentId: view.agentId || "codex", replaceScreenshotID };
    }

    _canRequestScreenshot(view, context = this._screenshotRequestContext(view)) {
      try {
        return Boolean(context && this.canAddScreenshotContext(context) &&
          this.canStartScreenshotCapture?.(context));
      }
      catch (_error) { return false; }
    }

    async _requestScreenshot(view, replaceScreenshotID = null) {
      const context = this._screenshotRequestContext(view, replaceScreenshotID);
      if (typeof this.requestScreenshotCapture !== "function" || !this._canRequestScreenshot(view, context)) {
        throw new Error("当前 Reader 无法启动 PDF 原页截图");
      }
      return this.requestScreenshotCapture(context);
    }

    _externalLinkOptions(view) {
      const current = this._bindingGuard(view);
      return {
        renderCurrent: current,
        onExternalLink: (url) => current() && openExternalURL(url),
        onExternalLinkError: (error) => {
          const message = error?.message || "无法在系统浏览器中打开链接";
          if (view?.elements?.notices) view.elements.notices.textContent = message;
          this.log("External link failed", error);
        }
      };
    }

    init(pluginID) {
      if (this.paneID) return;
      this.pluginID = pluginID;
      for (const win of global.Zotero.getMainWindows?.() || []) {
        ensureCodexLocalization(win);
      }
      this.paneID = global.Zotero.ItemPaneManager.registerSection({
        paneID: "codex-chat",
        pluginID,
        header: {
          l10nID: CODEX_HEADER_L10N_ID,
          icon: this.rootURI + "content/agents.svg"
        },
        sidenav: {
          l10nID: CODEX_SIDENAV_L10N_ID,
          icon: this.rootURI + "content/agents.svg"
        },
        onInit: ({ doc }) => {
          ensureCodexLocalization(doc.defaultView);
          this._ensureStyles(doc);
        },
        onDestroy: ({ body }) => this._destroyView(body),
        onItemChange: ({ tabType, setEnabled, setSectionSummary }) => {
          setEnabled(tabType === "reader");
          if (tabType !== "reader") setSectionSummary("");
        },
        onRender: (props) => this._renderShell(props),
        onAsyncRender: (props) => this._loadView(props),
        onToggle: (props) => {
          if (props.tabType === "reader" && props.body.childElementCount) this._loadView(props);
        }
      });
      if (!this.paneID) throw new Error("无法注册 Codex Item Pane section");
    }

    addToWindow(win) {
      if (!win?.ZoteroPane || this.windowCleanups.has(win)) return null;
      const localizationLink = ensureCodexLocalization(win);
      const style = win.document.createElement("style");
      style.dataset.smartPaperTranslatorCodex = "true";
      style.textContent = this.stylesheetText;
      win.document.documentElement.append(style);
      const cleanup = () => {
        for (const view of [...this.views.values(), ...this.placeholders.values()]) {
          if (view.body.ownerDocument?.defaultView === win) this._destroyView(view.body);
        }
        style.remove();
        localizationLink?.remove();
      };
      this.windowCleanups.set(win, cleanup);
      return () => {
        cleanup();
        this.windowCleanups.delete(win);
      };
    }

    _ensureStyles(doc) {
      if (doc.querySelector("style[data-smart-paper-translator-codex]")) return;
      const style = doc.createElement("style");
      style.dataset.smartPaperTranslatorCodex = "true";
      style.textContent = this.stylesheetText;
      doc.documentElement.append(style);
    }

    _destroyView(body, successor = null) {
      const placeholder = this.placeholders.get(body);
      const view = this.views.get(body);
      const holder = placeholder || view;
      if (!holder) return;
      if (placeholder) this.placeholders.delete(body);
      else { this.views.delete(body); ++view.requestSerial; }
      // Transfer the reference before teardown. A moment at zero can stop a
      // healthy Pi/OpenCode connection during the view handoff.
      if (successor) { successor.lease = holder.lease; holder.lease = null; }
      this._setLease(holder, null, null);
      if (placeholder) return;
      for (const cleanup of view.visualizationCleanups || []) cleanup();
      view.visualizationCleanups = [];
      view.closeImageLightbox?.();
      view.unsubscribe?.();
      for (const cleanup of view.cleanups) cleanup();
    }

    _openImageLightbox(view, image) {
      if (!view || image?.status !== "ready" || !/^file:\/\/\//iu.test(image.localURI || "")) {
        return false;
      }
      view.closeImageLightbox?.();
      const doc = view.body.ownerDocument;
      const host = doc.documentElement || doc.body;
      if (!host) return false;
      const previousFocus = doc.activeElement;
      const overlay = doc.createElement("div");
      overlay.className = "spt-codex-image-lightbox";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", `图片预览：${image.originalName}`);
      const toolbar = doc.createElement("div");
      toolbar.className = "spt-codex-image-lightbox-toolbar";
      const title = doc.createElement("strong");
      title.textContent = image.originalName;
      const actions = doc.createElement("div");
      let zoom;
      const toggleZoom = () => {
        const actual = overlay.dataset.zoom === "actual";
        overlay.dataset.zoom = actual ? "fit" : "actual";
        zoom.textContent = actual ? "1:1" : "适应窗口";
        zoom.setAttribute("aria-pressed", String(!actual));
      };
      zoom = makeButton(doc, "1:1", toggleZoom, "spt-codex-image-lightbox-button");
      zoom.title = "在适应窗口和原始像素之间切换";
      zoom.setAttribute("aria-pressed", "false");
      const close = makeButton(doc, "关闭", () => cleanup(), "spt-codex-image-lightbox-button");
      actions.append(zoom, close);
      toolbar.append(title, actions);
      const viewport = doc.createElement("div");
      viewport.className = "spt-codex-image-lightbox-viewport";
      const element = doc.createElement("img");
      element.className = "spt-codex-image-lightbox-image";
      element.alt = image.originalName;
      element.decoding = "async";
      element.src = image.localURI;
      const error = doc.createElement("p");
      error.className = "spt-codex-image-lightbox-error";
      error.hidden = true;
      error.setAttribute("role", "alert");
      error.textContent = "本地图片副本无法解码或已不存在。";
      element.addEventListener("error", () => {
        element.hidden = true;
        error.hidden = false;
        zoom.disabled = true;
      });
      element.addEventListener("click", toggleZoom);
      viewport.append(element, error);
      overlay.append(toolbar, viewport);
      overlay.dataset.zoom = "fit";

      let closed = false;
      const keydown = (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          cleanup();
        }
        else if (event.key === "Tab") {
          const controls = [zoom, close].filter((control) => !control.disabled);
          const index = controls.indexOf(doc.activeElement);
          const nextIndex = event.shiftKey
            ? (index <= 0 ? controls.length - 1 : index - 1)
            : (index < 0 || index === controls.length - 1 ? 0 : index + 1);
          event.preventDefault();
          controls[nextIndex]?.focus?.();
        }
      };
      const backdrop = (event) => {
        if (event.target === overlay || event.target === viewport) cleanup();
      };
      const cleanup = () => {
        if (closed) return;
        closed = true;
        doc.removeEventListener("keydown", keydown, true);
        overlay.remove();
        if (view.closeImageLightbox === cleanup) view.closeImageLightbox = null;
        previousFocus?.focus?.();
      };
      overlay.addEventListener("click", backdrop);
      viewport.addEventListener("click", backdrop);
      doc.addEventListener("keydown", keydown, true);
      view.closeImageLightbox = cleanup;
      host.append(overlay);
      close.focus?.();
      return true;
    }

    _branchIdentity(view) {
      return JSON.stringify([view.attachmentID, view.agentId || "codex", view.requestSerial, view.state?.record?.session?.localID]);
    }

    _updateBranchButton(view) {
      const button = view.branchButton;
      if (!button) return;
      const identity = this._branchIdentity(view);
      const selected = selectedReplyText(view.elements.messages);
      view.branchSelection = null;
      button.hidden = true;
      if (!selected || this.views.get(view.body) !== view || !view.state ||
        view.renderedTranscriptKey !== identity || !this._canAct(view)) return;
      try {
        // Validate status/turn now; the same checks run again on activation.
        BranchChat.contextFromTranscript(view.state, selected.entryKey, selected.text);
      }
      catch (_error) { return; }
      view.branchSelection = { ...selected, identity };
      button.hidden = false;
      const win = view.body.ownerDocument.defaultView;
      const rect = selected.rect;
      button.style.left = `${Math.max(8, Math.min(Number(rect?.left) || 8, (win.innerWidth || 900) - 140))}px`;
      button.style.top = `${Math.max(8, Math.min((Number(rect?.bottom) || 8) + 6, (win.innerHeight || 700) - 44))}px`;
    }

    async _openSelectedBranch(view) {
      const saved = view.branchSelection;
      if (!saved || !this.openBranch || view.branchOpening || this.views.get(view.body) !== view ||
        this._branchIdentity(view) !== saved.identity || !this._canAct(view)) return;
      view.branchOpening = true;
      view.branchButton.disabled = true;
      try {
        const context = BranchChat.contextFromTranscript(view.state, saved.entryKey, saved.text);
        const service = this._agentService(view.attachmentID, view.agentId);
        // Copy the capability catalog, not a live service/connection. It is never prompt data.
        context.configurationCatalog = service.configurationCatalog ? JSON.parse(JSON.stringify(service.configurationCatalog)) : null;
        await this.openBranch(view.detachedContext?.owner || view.body.ownerDocument.defaultView, context);
      }
      catch (error) {
        if (this.views.get(view.body) === view && this._branchIdentity(view) === saved.identity) {
          view.elements.notices.textContent = error.message || "无法打开临时分支";
        }
      }
      finally {
        view.branchOpening = false;
        if (this.views.get(view.body) === view) {
          view.branchButton.disabled = false;
          this._updateBranchButton(view);
        }
      }
    }

    _addReplySizeControl(view, host) {
      const doc = host.ownerDocument;
      const win = doc.defaultView;
      const scales = this.replyScaleByWindow;
      if (!scales.has(win)) scales.set(win, scales.get(view.detachedContext?.owner) ?? 100);
      const zh = /^zh/iu.test(doc.documentElement.getAttribute("lang") || global.Zotero?.locale || "zh-CN");
      const group = doc.createElement("div");
      group.className = "spt-reply-size";
      group.setAttribute("role", "group");
      const label = doc.createElement("span");
      label.textContent = zh ? "回答字号" : "Reply size";
      group.setAttribute("aria-label", label.textContent);
      group.append(label);
      const button = (text, name, valueFor) => {
        const node = doc.createElement("button");
        node.type = "button";
        node.className = "spt-codex-button";
        node.textContent = text;
        node.title = name;
        node.setAttribute("aria-label", name);
        const click = () => {
          if (node.disabled || this.views.get(view.body) !== view) return;
          const next = Math.max(80, Math.min(200, valueFor(scales.get(win))));
          scales.set(win, next);
          for (const other of this.views.values()) {
            if (other.body.ownerDocument.defaultView === win) other.applyReplyScale?.(next);
          }
        };
        node.addEventListener("click", click);
        view.cleanups.push(() => node.removeEventListener("click", click));
        group.append(node);
        return node;
      };
      const smaller = button("−", zh ? "缩小回答字号" : "Decrease reply size", value => value - 10);
      const resetName = zh ? "恢复默认字号" : "Reset reply size";
      const reset = button("100%", resetName, () => 100);
      reset.setAttribute("aria-live", "polite");
      const larger = button("+", zh ? "放大回答字号" : "Increase reply size", value => value + 10);
      view.applyReplyScale = percent => {
        view.root.style.setProperty("--spt-reply-scale", String(percent / 100));
        reset.textContent = `${percent}%`;
        reset.setAttribute("aria-label", `${label.textContent} ${percent}%, ${resetName}`);
        smaller.disabled = percent <= 80;
        larger.disabled = percent >= 200;
      };
      view.applyReplyScale(scales.get(win));
      host.append(group);
    }

    _showPlaceholder({ doc, body, setSectionSummary }, attachmentID) {
      const holder = { body, attachmentID, setSectionSummary };
      this._destroyView(body, holder);
      if (holder.lease && holder.lease.attachmentID !== attachmentID) this._setLease(holder, null, null);
      this.placeholders.set(body, holder);
      const current = () => this.placeholders.get(body) === holder && root.parentNode === body &&
        body.isConnected !== false && !doc.defaultView.closed &&
        resolveReaderAttachmentID(body) === attachmentID && this.detachedWindows.has(attachmentID);
      const root = doc.createElement("div");
      root.className = "spt-codex-chat spt-codex-detached-placeholder";
      const notice = doc.createElement("p");
      notice.setAttribute("role", "status");
      setLocalizedText(notice, "smart-paper-translator-agents-detached-notice", "此对话已在独立窗口中打开。");
      const actions = doc.createElement("div");
      actions.className = "spt-codex-toolbar-actions";
      for (const [action, key, label] of [["focus", "locate", "定位对话窗口"], ["close", "reattach", "移回侧栏"]]) {
        const button = makeButton(doc, label, async () => {
          if (!current()) return;
          try { await this.detachedWindows[action](attachmentID); }
          catch (error) { if (current()) notice.textContent = error.message; }
        });
        setLocalizedText(button, `smart-paper-translator-agents-${key}`, label);
        actions.append(button);
      }
      root.append(notice, actions);
      body.replaceChildren(root);
      setSectionSummary?.("");
    }

    _syncDetachedSidebars(attachmentID) {
      if (this.detachedWindows.stopped) return;
      for (const view of [...this.views.values(), ...this.placeholders.values()]) {
        if (view.detachedContext || view.body.ownerDocument.defaultView.closed) continue;
        const id = resolveReaderAttachmentID(view.body);
        const wasPlaceholder = this.placeholders.has(view.body);
        if ((id === attachmentID || view.attachmentID === attachmentID) &&
          (wasPlaceholder !== Boolean(id && this.detachedWindows.has(id)) ||
           (view.attachmentID && id !== view.attachmentID))) void this._loadView({ body: view.body });
      }
    }

    async _detach(view) {
      if (!this.detachedWindows || view.detachedContext || !this._canAct(view)) return;
      const { attachmentID, requestSerial, agentId } = view;
      const localID = view.state?.record?.session?.localID;
      const owner = view.body.ownerDocument.defaultView;
      const readerTab = () => {
        const details = view.body.closest("item-details");
        return details?.tabID || details?.dataset?.tabId;
      };
      const tabID = readerTab();
      const isCurrent = () => this._canAct(view) && view.requestSerial === requestSerial &&
        view.state?.record?.session?.localID === localID && view.agentId === agentId && readerTab() === tabID &&
        (!owner.Zotero_Tabs || owner.Zotero_Tabs.selectedID === tabID);
      try {
        const opened = await this.detachedWindows.open({ owner, attachmentID, tabID,
          title: view.state?.paper?.title || "PDF", isCurrent,
          mount: target => {
            if (!isCurrent()) throw new Error("Reader 已切换，未打开对话窗口。");
            return this._mountDetached({ owner, attachmentID, tabID }, agentId, target);
          },
          onChange: this._syncDetachedSidebars.bind(this, attachmentID)
        });
        if (opened === false && isCurrent()) view.elements.notices.textContent = "未能打开独立窗口。请重试；当前对话和草稿未变更。";
      }
      catch (error) { if (isCurrent()) view.elements.notices.textContent = error.message || "无法打开对话窗口。"; }
    }

    _mountDetached(pin, agentId, { win, doc, body }) {
      if (win.closed || win.document !== doc || body.ownerDocument !== doc) throw new Error("无法绑定对话窗口。");
      const cleanup = () => {
        const pinned = this.views.get(body);
        try {
          // Reopened sidebars may have no lease; the active Agent may also
          // have changed. Restore those references before releasing this one.
          for (const holder of this.placeholders.values()) {
            if (!this.detachedWindows.stopped && pinned?.lease && !holder.body.ownerDocument.defaultView.closed &&
              resolveReaderAttachmentID(holder.body) === pin.attachmentID) {
              this._setLease(holder, pinned.lease.agentId, pin.attachmentID);
            }
          }
        }
        finally {
          try { this._destroyView(body); body.replaceChildren(); }
          finally { this.mermaidRenderer?.releaseWindow?.(win); }
        }
      };
      try {
        ensureCodexLocalization(win);
        this._renderShell({ doc, body }, Object.freeze({ ...pin, win }));
        const pinned = this.views.get(body);
        this._setLease(pinned, agentId, pin.attachmentID);
        // has() becomes true only after mount returns; an immediate close must
        // not start even a local history load.
        void Promise.resolve().then(() => {
          if (this.views.get(body) === pinned && this.detachedWindows.has(pin.attachmentID)) return this._loadView({ body });
        }).catch(error => this.log("Detached chat load failed", error));
      }
      catch (error) { cleanup(); throw error; }
      return cleanup;
    }

    _renderShell({ doc, body, setSectionSummary }, detachedContext = null) {
      const attachmentID = !detachedContext && resolveReaderAttachmentID(body);
      if (attachmentID && this.detachedWindows?.has(attachmentID)) {
        this._showPlaceholder({ doc, body, setSectionSummary }, attachmentID);
        return;
      }
      const successor = {};
      this._destroyView(body, successor);
      if (successor.lease && successor.lease.attachmentID !== attachmentID) this._setLease(successor, null, null);
      body.replaceChildren();
      const root = doc.createElement("div");
      root.className = detachedContext ? "spt-codex-chat spt-detached-chat" : "spt-codex-chat";
      const act = action => this._canAct(view) && this._run(body, action);
      const agentLabel = doc.createElement("label");
      agentLabel.className = "spt-agents-selector";
      const agentTitle = doc.createElement("span");
      setLocalizedText(agentTitle, "smart-paper-translator-agents-selector", "Agent");
      const agent = doc.createElement("select");
      agent.setAttribute("aria-label", "Agent");
      for (const provider of Object.values(Agents.providers)) {
        const option = doc.createElement("option");
        option.value = provider.id;
        option.textContent = provider.label;
        agent.append(option);
      }
      agent.value = "codex";
      agent.addEventListener("change", () => this._canAct(view) && this._switchAgent(body, agent.value));
      agentLabel.append(agentTitle, agent);
      const toolbar = doc.createElement("div");
      toolbar.className = "spt-codex-toolbar";
      const statusGroup = doc.createElement("div");
      statusGroup.className = "spt-codex-status-group";
      const statusDot = doc.createElement("span");
      statusDot.className = "spt-codex-status-dot";
      statusDot.setAttribute("aria-hidden", "true");
      const status = doc.createElement("span");
      status.className = "spt-codex-status";
      status.textContent = "本地历史";
      statusGroup.append(statusDot, status);
      const toolbarActions = doc.createElement("div");
      toolbarActions.className = "spt-codex-toolbar-actions";
      const reload = makeButton(doc, "重新加载", () => act("reload"), "spt-codex-button-subtle");
      reload.title = "刷新当前 Agent 的模型列表；已有会话也会重新同步对话";
      const workspace = makeButton(doc, "工作区", () => act("workspace"), "spt-codex-button-subtle");
      workspace.title = "在 Finder 中显示当前论文的 Agent 工作区";
      const copyLog = makeButton(doc, "复制日志", () => act("copy-log"), "spt-codex-button-subtle");
      copyLog.title = "复制当前实时 turn 的脱敏工具与思考事件日志";
      copyLog.hidden = true;
      const reset = makeButton(doc, "新建会话", () => act("reset"), "spt-codex-danger-button");
      reset.title = "归档当前映射并为这篇论文新建会话";
      let detach = null;
      if (detachedContext) {
        const reattach = makeButton(doc, "移回侧栏", () => {
          if (this.views.get(body) === view && this._viewAttachment(view) === detachedContext.attachmentID &&
            this.detachedWindows.has(detachedContext.attachmentID)) this.detachedWindows.close(detachedContext.attachmentID);
        }, "spt-codex-button-subtle");
        setLocalizedText(reattach, "smart-paper-translator-agents-reattach", "移回侧栏");
        toolbarActions.append(reattach);
      }
      else if (this.detachedWindows) {
        detach = makeButton(doc, "独立窗口", () => this._detach(view), "spt-codex-button-subtle");
        setLocalizedText(detach, "smart-paper-translator-agents-detach", "独立窗口");
        detach.disabled = true;
        toolbarActions.append(detach);
      }
      toolbarActions.append(reload, workspace, copyLog, reset);
      toolbar.append(statusGroup, toolbarActions);
      const configuration = doc.createElement("div");
      configuration.className = "spt-codex-config";
      const notices = doc.createElement("div");
      notices.className = "spt-codex-notices";
      const messages = doc.createElement("div");
      messages.className = "spt-codex-messages";
      messages.tabIndex = 0;
      messages.setAttribute("role", "region");
      messages.setAttribute("aria-label", "对话消息");
      messages.setAttribute("data-l10n-id", "smart-paper-translator-agents-messages");
      messages.setAttribute("aria-live", "polite");
      const composer = doc.createElement("div");
      composer.className = "spt-codex-composer";
      const activity = doc.createElement("div");
      activity.className = "spt-codex-activity";
      activity.hidden = true;
      activity.setAttribute("role", "status");
      activity.setAttribute("aria-live", "polite");
      activity.setAttribute("aria-atomic", "true");
      const activitySpinner = doc.createElement("span");
      activitySpinner.className = "spt-codex-activity-spinner";
      activitySpinner.setAttribute("aria-hidden", "true");
      const activityText = doc.createElement("span");
      activityText.className = "spt-codex-activity-text";
      activity.append(activitySpinner, activityText);
      const draftContexts = doc.createElement("div");
      draftContexts.className = "spt-codex-draft-contexts";
      draftContexts.hidden = true;
      draftContexts.setAttribute("aria-label", "待发送的 PDF 选区上下文");
      const input = doc.createElement("textarea");
      input.rows = 3;
      input.placeholder = "围绕当前 PDF 向本机 Codex 提问…";
      input.disabled = true;
      const actions = doc.createElement("div");
      actions.className = "spt-codex-composer-actions";
      const screenshot = makeButton(
        doc,
        "截图",
        () => act("screenshot"),
        "spt-codex-screenshot-button"
      );
      screenshot.title = "在当前 PDF 原页中框选区域，并加入本轮草稿";
      const stop = makeButton(doc, "停止", () => act("cancel"));
      stop.hidden = true;
      const send = makeButton(doc, "发送", () => act("send"), "spt-codex-primary-button");
      send.disabled = true;
      actions.append(screenshot, stop, send);
      composer.append(activity, draftContexts, input, actions);
      root.append(agentLabel, toolbar, configuration, notices, messages, composer);
      body.append(root);
      const view = {
        body,
        root,
        mainShell: true,
        detachedContext,
        lease: successor.lease,
        attachmentID: null,
        agentId: "codex",
        requestSerial: 0,
        state: null,
        transcriptRendered: false,
        setSectionSummary,
        elements: {
          agent, status, configuration, notices, messages, activity, activityText, draftContexts,
          input, send, stop, screenshot,
          detach, reload, workspace, copyLog, reset
        },
        cleanups: []
      };
      this._addReplySizeControl(view, statusGroup);
      const keydown = (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          act("send");
        }
      };
      const inputChanged = () => {
        if (!this._canAct(view)) return;
        this._draftFor(view.attachmentID, true, view.agentId).question = input.value;
        this._syncDraftViews(view.attachmentID, view.agentId);
      };
      if (this.openBranch) {
        const button = makeButton(doc, /^zh/iu.test(global.Zotero?.locale || "zh-CN") ? "分支提问" : "Ask in branch",
          () => this._openSelectedBranch(view), "spt-codex-branch-button");
        button.hidden = true;
        button.title = /^zh/iu.test(global.Zotero?.locale || "zh-CN") ? "在独立临时窗口中提问，不改变主对话" : "Ask in a temporary window without changing this chat";
        button.addEventListener("pointerdown", event => event.preventDefault());
        doc.documentElement.append(button);
        view.branchButton = button;
        const reposition = () => this._updateBranchButton(view);
        view.elements.messages.addEventListener("scroll", reposition);
        view.cleanups.push(() => {
          button.remove();
          view.branchSelection = null;
          view.elements.messages.removeEventListener("scroll", reposition);
        });
      }
      const selectionChanged = () => {
        if (this._canAct(view) && view.transcriptDeferred && view.state) {
          this._renderTranscript(view, view.state);
        }
        this._updateBranchButton(view);
      };
      input.addEventListener("keydown", keydown);
      input.addEventListener("input", inputChanged);
      doc.addEventListener("selectionchange", selectionChanged);
      view.cleanups.push(
        () => input.removeEventListener("keydown", keydown),
        () => input.removeEventListener("input", inputChanged),
        () => doc.removeEventListener("selectionchange", selectionChanged)
      );
      this.views.set(body, view);
    }

    _appendSelectionContextCard(container, selection, { onRemove = null } = {}) {
      const doc = container.ownerDocument || container.parentNode?.ownerDocument;
      if (!doc) return;
      const card = doc.createElement("article");
      card.className = "spt-codex-selection-context";
      const header = doc.createElement("header");
      const page = doc.createElement("strong");
      page.textContent = selectionPageLabel(selection);
      header.append(page);
      if (onRemove) {
        const remove = makeButton(doc, "移除", onRemove, "spt-codex-selection-remove");
        remove.title = "从本轮草稿中移除此 PDF 选区";
        remove.setAttribute("aria-label", `移除${selectionPageLabel(selection)}的选区`);
        header.append(remove);
      }
      const text = doc.createElement("div");
      text.className = "spt-codex-selection-text";
      text.textContent = selection.text;
      card.append(header, text);
      container.append(card);
    }

    _screenshotLightboxImage(screenshot) {
      const normalized = PDFScreenshot.normalizeStoredScreenshot(screenshot);
      if (!normalized?.localURI) return null;
      return {
        status: "ready",
        originalName: `${screenshotPageLabel(normalized)} PDF 截图`,
        mimeType: "image/png",
        size: normalized.byteSize,
        localURI: normalized.localURI
      };
    }

    _appendScreenshotContextCard(container, screenshot, {
      view,
      onRemove = null,
      onReselect = null,
      registerDeferredImageLoader = null
    } = {}) {
      const normalized = PDFScreenshot.normalizeStoredScreenshot(screenshot);
      const doc = container.ownerDocument || container.parentNode?.ownerDocument;
      if (!doc || !normalized) return;
      const card = doc.createElement("article");
      card.className = "spt-codex-screenshot-context";
      card.dataset.screenshotId = normalized.id;
      const header = doc.createElement("header");
      const page = doc.createElement("strong");
      page.textContent = screenshotPageLabel(normalized);
      const size = doc.createElement("span");
      size.textContent = formatToolImageSize(normalized.byteSize);
      header.append(page, size);
      const actions = doc.createElement("div");
      actions.className = "spt-codex-screenshot-actions";
      const lightboxImage = this._screenshotLightboxImage(normalized);
      const preview = doc.createElement("button");
      preview.type = "button";
      preview.className = "spt-codex-screenshot-preview";
      preview.title = "放大查看 PDF 截图";
      preview.setAttribute("aria-label", `放大查看${screenshotPageLabel(normalized)}截图`);
      const placeholder = doc.createElement("span");
      placeholder.className = "spt-codex-screenshot-placeholder";
      placeholder.textContent = "展开后加载截图预览";
      preview.append(placeholder);
      const current = this._bindingGuard(view);
      let loaded = false;
      const loadImage = () => {
        if (loaded || !current() || preview.isConnected === false) return;
        loaded = true;
        if (!lightboxImage) {
          placeholder.textContent = "本地截图副本不可用";
          preview.disabled = true;
          return;
        }
        const image = doc.createElement("img");
        image.className = "spt-codex-screenshot-image";
        image.alt = `${screenshotPageLabel(normalized)}截图`;
        image.loading = "lazy";
        image.decoding = "async";
        image.addEventListener("error", () => {
          image.remove();
          placeholder.hidden = false;
          placeholder.textContent = "本地截图副本无法解码";
          preview.disabled = true;
        });
        placeholder.hidden = true;
        image.src = lightboxImage.localURI;
        preview.append(image);
      };
      registerDeferredImageLoader?.(loadImage);
      preview.addEventListener("click", () => {
        loadImage();
        if (lightboxImage && current() && preview.isConnected !== false) this._openImageLightbox(view, lightboxImage);
      });
      const metadata = doc.createElement("div");
      metadata.className = "spt-codex-screenshot-metadata";
      metadata.textContent = screenshotPositionSummary(normalized);
      if (lightboxImage) {
        const enlarge = makeButton(doc, "放大", () => {
          if (!current() || preview.isConnected === false) return;
          loadImage();
          this._openImageLightbox(view, lightboxImage);
        }, "spt-codex-screenshot-action");
        actions.append(enlarge);
      }
      if (onReselect) {
        const reselect = makeButton(
          doc,
          "重新框选",
          onReselect,
          "spt-codex-screenshot-action"
        );
        reselect.title = "保留当前截图，成功框选新区域后再替换";
        actions.append(reselect);
      }
      if (onRemove) {
        const remove = makeButton(doc, "移除", onRemove, "spt-codex-screenshot-action");
        remove.title = "从草稿移除并删除未发送的本地截图副本";
        actions.append(remove);
      }
      card.append(header, preview, metadata);
      if (actions.children.length) card.append(actions);
      container.append(card);
    }

    _appendScreenshotGroups(container, screenshots, { view, draft = false } = {}) {
      const attachmentID = view?.attachmentID;
      const agentId = view?.agentId || "codex";
      const service = this._agentService(attachmentID, agentId);
      const currentView = this._bindingGuard(view);
      const normalized = screenshots.map(PDFScreenshot.normalizeStoredScreenshot).filter(Boolean);
      const groups = new Map();
      for (const screenshot of normalized) {
        const key = String(screenshot.location.pageIndex);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(screenshot);
      }
      for (const group of [...groups.values()].sort(
        (left, right) => left[0].location.pageIndex - right[0].location.pageIndex
      )) {
        const doc = container.ownerDocument;
        const details = doc.createElement("details");
        details.className = "spt-codex-screenshot-group";
        const summary = doc.createElement("summary");
        summary.textContent = `${screenshotPageLabel(group[0])} · ${group.length} 张截图`;
        const cards = doc.createElement("div");
        cards.className = "spt-codex-screenshot-group-cards";
        const loaders = [];
        for (const screenshot of group) {
          this._appendScreenshotContextCard(cards, screenshot, {
            view,
            registerDeferredImageLoader: (loader) => loaders.push(loader),
            onRemove: draft ? async () => {
              try {
                if (!currentView()) return;
                await service.deleteScreenshotDrafts(attachmentID, [screenshot]);
                const current = this._draftFor(attachmentID, false, agentId);
                if (!current) return;
                current.screenshots = current.screenshots.filter(
                  (candidate) => candidate.id !== screenshot.id
                );
                this._syncDraftViews(attachmentID, agentId);
              }
              catch (error) {
                if (currentView()) view.elements.notices.textContent = error?.message || "无法移除 PDF 截图";
              }
            } : null,
            onReselect: draft ? async () => {
              if (!currentView() || view.screenshotPending) return;
              view.screenshotPending = true;
              this._updateComposerAvailability(view);
              try {
                const result = await this._requestScreenshot(view, screenshot.id);
                if (currentView()) view.elements.notices.textContent = result?.cancelled
                  ? "已取消重新框选，原截图仍保留"
                  : `已用 ${Number(result?.added) || 0} 张新截图替换原截图`;
              }
              catch (error) {
                if (currentView()) view.elements.notices.textContent = error?.message || "重新框选失败，原截图仍保留";
              }
              finally {
                view.screenshotPending = false;
                this._updateComposerAvailability(view);
              }
            } : null
          });
        }
        let imagesLoaded = false;
        const loadWhenExpanded = () => {
          if (!details.open || imagesLoaded || !currentView() || details.isConnected === false) return;
          imagesLoaded = true;
          for (const loader of loaders) loader();
        };
        details.addEventListener("toggle", loadWhenExpanded);
        details.append(summary, cards);
        container.append(details);
      }
    }

    _renderDraftContexts(view) {
      const container = view?.elements?.draftContexts;
      if (!container) return;
      container.replaceChildren();
      const draft = this._draftFor(view.attachmentID, false, view.agentId);
      const selections = draft?.selections || [];
      const screenshots = draft?.screenshots || [];
      container.hidden = !selections.length && !screenshots.length;
      for (const selection of selections) {
        const key = CodexChat.selectionContextKey(selection);
        const stillCurrent = this._bindingGuard(view);
        this._appendSelectionContextCard(container, selection, {
          onRemove: () => {
            if (!stillCurrent()) return;
            const current = this._draftFor(view.attachmentID, false, view.agentId);
            if (!current) return;
            current.selections = current.selections.filter(
              (candidate) => CodexChat.selectionContextKey(candidate) !== key
            );
            this._syncDraftViews(view.attachmentID, view.agentId);
          }
        });
      }
      if (screenshots.length) {
        this._appendScreenshotGroups(container, screenshots, { view, draft: true });
      }
    }

    _updateComposerAvailability(view) {
      if (!view?.elements?.input || !view.elements.send) return;
      if (view.loading) {
        view.elements.input.disabled = view.elements.send.disabled = true;
        if (view.elements.agent) view.elements.agent.disabled = true;
        if (view.elements.screenshot) view.elements.screenshot.disabled = true;
        return;
      }
      const state = view.state;
      const busy = ["connecting", "generating", "cancelling"].includes(state?.status);
      const waiting = state?.status === "waiting-approval";
      if (view.elements.agent) view.elements.agent.disabled = Boolean(!view.attachmentID || busy || waiting ||
        view.screenshotPending || this.isScreenshotPending?.(view.attachmentID));
      const blocked = !view.attachmentID || !state || busy || waiting ||
        state.sourceChanged || state.historyReadOnly;
      const question = this._draftFor(view.attachmentID, false, view.agentId)?.question ||
        view.elements.input.value || "";
      const screenshots = this._draftFor(view.attachmentID, false, view.agentId)?.screenshots || [];
      view.elements.input.disabled = Boolean(blocked);
      view.elements.send.disabled = Boolean(blocked || state?.modelUnavailable || (!question.trim() && !screenshots.length));
      if (view.elements.screenshot) {
        view.elements.screenshot.disabled = Boolean(
          blocked || view.screenshotPending || !this._canRequestScreenshot(view)
        );
        view.elements.screenshot.textContent = view.screenshotPending ? "框选中…" : "截图";
      }
    }

    refreshAvailability({ detachedOnly = false } = {}) {
      for (const view of this.views.values()) {
        if (!detachedOnly || view.detachedContext) this._updateComposerAvailability(view);
      }
    }

    async _switchAgent(body, agentId) {
      const view = this.views.get(body);
      if (!this._canAct(view) || !this.service.setActiveAgent) return;
      const previous = view.agentId;
      const current = this._bindingGuard(view);
      if (["connecting", "generating", "cancelling", "waiting-approval"].includes(view.state?.status) ||
        view.screenshotPending || this.isScreenshotPending?.(view.attachmentID)) {
        view.elements.agent.value = previous;
        return;
      }
      view.elements.agent.disabled = true;
      try {
        await this.service.setActiveAgent(view.attachmentID, agentId);
        // subscribeSelection normally initiated the load before setActiveAgent resolved.
        if (current()) await this._loadView({ body });
      }
      catch (error) {
        if (current()) {
          view.elements.agent.value = previous;
          view.elements.notices.textContent = error.message;
        }
      }
      finally { if (current()) this._updateComposerAvailability(view); }
    }

    async _loadView({ body, setSectionSummary }) {
      let view = this.views.get(body);
      const placeholder = this.placeholders.get(body);
      if (!view && !placeholder) return;
      const attachmentID = view?.detachedContext ? this._viewAttachment(view) : resolveReaderAttachmentID(body);
      const props = { doc: body.ownerDocument, body, setSectionSummary: setSectionSummary || (view || placeholder).setSectionSummary };
      if (!view?.detachedContext && attachmentID && this.detachedWindows?.has(attachmentID)) {
        if (placeholder?.attachmentID !== attachmentID) this._showPlaceholder(props, attachmentID);
        return;
      }
      if (placeholder || (view.attachmentID && view.attachmentID !== attachmentID && !view.detachedContext)) {
        this._renderShell(props);
        view = this.views.get(body);
      }
      const serial = ++view.requestSerial;
      for (const cleanup of view.visualizationCleanups || []) cleanup();
      view.visualizationCleanups = [];
      view.setSectionSummary = setSectionSummary || view.setSectionSummary;
      const current = () => this.views.get(body) === view && view.requestSerial === serial &&
        this._viewAttachment(view) === attachmentID && (!view.detachedContext || this.detachedWindows.has(attachmentID));
      view.loading = true;
      if (view.elements.detach) view.elements.detach.disabled = true;
      view.elements.input.disabled = true;
      view.elements.send.disabled = true;
      if (view.elements.agent) view.elements.agent.disabled = true;
      if (!attachmentID) {
        view.unsubscribe?.();
        this._setLease(view, null, null);
        view.attachmentID = null;
        view.state = null;
        view.elements.notices.textContent = "无法从当前 Reader tab 精确取得 PDF 附件，Agents 对话已禁用。";
        view.setSectionSummary?.("无法识别 PDF");
        return;
      }
      try {
        const agentId = await this.service?.getActiveAgent?.(attachmentID) || "codex";
        if (!current()) return;
        const service = this._agentService(attachmentID, agentId);
        view.unsubscribe?.();
        this._setLease(view, agentId, attachmentID);
        if (view.attachmentID !== attachmentID || view.agentId !== agentId) {
          view.closeImageLightbox?.();
          view.state = null;
          view.transcriptRendered = false;
        }
        view.attachmentID = attachmentID;
        view.agentId = agentId;
        let receivedUpdate = false;
        view.unsubscribe = service.subscribe(attachmentID, (state) => {
          if (current()) {
            if (view.loading) view.elements.input.value = this._draftFor(attachmentID, false, agentId)?.question || "";
            receivedUpdate = true;
            view.loading = false;
            this._updateView(view, state);
          }
        });
        if (view.elements.agent) view.elements.agent.value = agentId;
        view.elements.input.value = this._draftFor(attachmentID, false, agentId)?.question || "";
        this._renderDraftContexts(view);
        const state = await service.load(attachmentID);
        if (!current()) return;
        view.loading = false;
        view.elements.input.value = this._draftFor(attachmentID, false, agentId)?.question || "";
        this._restoreScreenshotDrafts(attachmentID, receivedUpdate ? view.state : state, agentId);
        if (!receivedUpdate) this._updateView(view, state);
        else { this._renderDraftContexts(view); this._updateComposerAvailability(view); }
        this._focusDraftInput(view);
      }
      catch (error) {
        if (!current()) return;
        view.elements.notices.textContent = error.message || "无法加载论文对话";
        view.elements.input.disabled = true;
        view.elements.send.disabled = true;
        view.loading = true;
        this._updateComposerAvailability(view);
        const retry = makeButton(body.ownerDocument, "重试", () => {
          if (current()) return this._loadView({ body });
        });
        view.elements.notices.append(retry);
      }
    }

    async _run(body, action) {
      const view = this.views.get(body);
      if (!this._canAct(view)) return;
      const attachmentID = view.attachmentID;
      const agentId = view.agentId || "codex";
      const service = this._agentService(attachmentID, agentId);
      const serial = view.requestSerial;
      const current = () => this._canAct(view) && view.requestSerial === serial && view.attachmentID === attachmentID && (view.agentId || "codex") === agentId;
      const localID = view.state?.record?.session?.localID;
      const isCurrent = () => current() && view.state?.record?.session?.localID === localID;
      let pendingDraft = null, finishSending = null;
      try {
        if (action === "send") {
          if (!view.state || view.state.modelUnavailable || view.state.sourceChanged || view.state.historyReadOnly ||
            ["connecting", "generating", "cancelling", "waiting-approval"].includes(view.state.status)) return;
          const draft = this._draftFor(attachmentID, true, agentId);
          draft.question = view.elements.input.value;
          const question = draft.question.trim();
          const screenshots = normalizeDraftScreenshots(draft.screenshots);
          if (!question && !screenshots.length) return;
          pendingDraft = {
            question,
            selections: CodexChat.normalizeSelectionContexts(draft.selections),
            screenshots
          };
          const draftKey = this._draftKey(attachmentID, agentId);
          finishSending = this._trackSendingScreenshots(draftKey, screenshots);
          this.drafts.set(draftKey, {
            question: "",
            selections: [],
            screenshots: []
          });
          this._syncDraftViews(attachmentID, agentId);
          await service.send(attachmentID, question, {
            selections: pendingDraft.selections,
            screenshots: CodexChat.normalizeStoredScreenshots(pendingDraft.screenshots)
          });
        }
        else if (action === "screenshot") {
          view.screenshotPending = true;
          view.elements.notices.textContent = "请在对应 PDF 阅读区拖动框选";
          this._updateComposerAvailability(view);
          try {
            const result = await this._requestScreenshot(view);
            if (current()) view.elements.notices.textContent = result?.cancelled
              ? "已取消截图"
              : `已加入 ${Number(result?.added) || 0} 张 PDF 截图草稿`;
          }
          finally {
            view.screenshotPending = false;
            this._updateComposerAvailability(view);
          }
        }
        else if (action === "reload" && isCurrent()) await service.reload(attachmentID, { isCurrent });
        else if (action === "cancel") await service.cancel(attachmentID);
        else if (action === "workspace") await service.openWorkspace(attachmentID);
        else if (action === "copy-log") {
          const report = await service.getDiagnosticReport(attachmentID);
          if (!isCurrent()) return;
          await copyTextToClipboard(
            body.ownerDocument,
            JSON.stringify(report, null, 2)
          );
          if (current()) {
            view.elements.copyLog.dataset.copiedCount = String(report.eventCount);
            view.elements.copyLog.textContent = `已复制 ${report.eventCount} 条`;
          }
        }
        else if ((action === "reset" || action === "source-changed") && isCurrent()) {
          const confirmed = body.ownerDocument.defaultView.confirm(
            "先刷新模型列表。刷新成功后，将归档当前对话和旧工作区，删除旧会话的工具图片与 PDF 截图副本；不会删除 Agent 远端会话。继续吗？"
          );
          if (confirmed && isCurrent()) {
            await service.rebuild(attachmentID, action === "reset" ? "user-reset" : action, { isCurrent });
            const draft = this._draftFor(attachmentID, false, agentId);
            if (draft) draft.screenshots = [];
            this._syncDraftViews(attachmentID, agentId);
          }
        }
      }
      catch (error) {
        if (action === "send" && pendingDraft && !this.stopped) {
          const current = this._draftFor(attachmentID, true, agentId);
          const restored = [];
          const seen = new Set();
          for (const selection of [...pendingDraft.selections, ...current.selections]) {
            const key = CodexChat.selectionContextKey(selection);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            restored.push(selection);
          }
          current.question ||= pendingDraft.question;
          current.selections = restored;
          const restoredScreenshots = [];
          const screenshotIDs = new Set();
          for (const screenshot of [...pendingDraft.screenshots, ...current.screenshots]) {
            const normalized = PDFScreenshot.normalizeStoredScreenshot(screenshot);
            if (!normalized || screenshotIDs.has(normalized.id)) continue;
            screenshotIDs.add(normalized.id);
            restoredScreenshots.push(normalized);
          }
          current.screenshots = restoredScreenshots;
          this._syncDraftViews(attachmentID, agentId);
        }
        if (current() && (!error.message || view.state?.error !== error.message)) view.elements.notices.textContent = error.message || "操作失败";
      }
      finally { finishSending?.(); }
    }

    _renderConfig(view, state) {
      const attachmentID = view.attachmentID;
      const agentId = view.agentId || "codex";
      const service = this._agentService(attachmentID, agentId);
      const current = this._bindingGuard(view);
      const doc = view.body.ownerDocument;
      const container = view.elements.configuration;
      container.replaceChildren();
      const access = doc.createElement("label");
      access.className = "spt-agents-access";
      if (agentId === "codex") {
        const label = doc.createElement("span");
        setLocalizedText(label, "smart-paper-translator-agents-access", "权限");
        const select = doc.createElement("select");
        select.setAttribute("aria-label", "Codex access mode");
        for (const [value, key, fallback] of [["agent", "approval", "审批模式"], ["agent-full-access", "full", "Full Access"]]) {
          const choice = doc.createElement("option");
          choice.value = value;
          setLocalizedText(choice, `smart-paper-translator-agents-${key}`, fallback);
          select.append(choice);
        }
        select.value = state.record.session.config.mode || "agent";
        select.disabled = ["connecting", "generating", "cancelling", "waiting-approval"].includes(state.status);
        select.addEventListener("change", async () => {
          if (!current() || select.disabled || select.isConnected === false) return;
          const previous = state.record.session.config.mode || "agent";
          select.disabled = true;
          try { await service.setSessionConfig(attachmentID, "mode", select.value); }
          catch (error) {
            select.value = previous;
            select.disabled = false;
            if (current()) view.elements.notices.textContent = error.message;
          }
        });
        access.append(label, select);
        const hint = doc.createElement("p");
        hint.className = "spt-codex-config-hint";
        setLocalizedText(hint, "smart-paper-translator-agents-full-hint", "Full Access 允许操作工作区外的文件和联网，仅作用于当前 Codex 会话。");
        access.append(hint);
      }
      else if (agentId === "opencode") {
        setLocalizedText(access, "smart-paper-translator-agents-opencode-access", "OpenCode 按本机配置执行工具；需要授权时会在当前对话中询问。运行模式仅作用于当前论文会话。");
      }
      else {
        access.classList?.add("spt-agents-access-pi");
        setLocalizedText(access, "smart-paper-translator-agents-pi-access", "Pi 按本机配置直接执行工具；这里不提供 Codex 的审批模式。扩展发出的交互请求仍需回应。");
      }
      container.append(access);
      if (!state.configOptions.length) {
        const unavailable = doc.createElement("p");
        unavailable.className = "spt-codex-config-hint";
        unavailable.textContent = state.adapter?.preparedVersion
          ? "点击「重新加载」读取当前 Agent 的模型列表，无需重新准备适配器。"
          : "请先在插件设置中准备或检测当前 Agent。";
        container.append(unavailable);
        return;
      }
      const hint = doc.createElement("p");
      hint.className = "spt-codex-config-hint";
      hint.textContent = state.record.session.id
        ? "当前 PDF 已绑定 session；这里的选择只修改该 session。"
        : "设置页只提供默认值；这里的选择将用于当前 PDF 的新 session。";
      container.append(hint);
      for (const [id, label, recordKey] of [
        ["model", "模型", "model"],
        ["reasoning_effort", "推理", "reasoningEffort"],
        ...(agentId === "opencode" ? [["mode", "运行模式", "agentMode"]] : [])
      ]) {
        const option = state.configOptions.find((entry) => entry.id === id);
        const values = (option?.options || option?.values || []).map((entry) =>
          typeof entry === "string" ? { value: entry, name: entry } : entry
        ).filter((entry) => entry?.value);
        if (!option || !values.length) continue;
        const labelElement = doc.createElement("label");
        labelElement.className = "spt-codex-config-field";
        const labelText = doc.createElement("span");
        setLocalizedText(labelText, `smart-paper-translator-agents-${id === "model" ? "model" : id === "mode" ? "session-mode" : "thinking-label"}`, label);
        labelElement.append(labelText);
        const picker = doc.createElement("span");
        picker.className = "spt-codex-config-picker";
        const selectedText = doc.createElement("span");
        selectedText.className = "spt-codex-config-value";
        selectedText.setAttribute("aria-hidden", "true");
        const select = doc.createElement("select");
        select.className = "spt-codex-config-native";
        for (const entry of values) {
          const choice = doc.createElement("option");
          choice.value = entry.value;
          choice.textContent = entry.name || entry.label || entry.value;
          select.append(choice);
        }
        const selectedValue = state.record.session.config[recordKey] || option.currentValue || "";
        if (id === "model" && state.modelUnavailable && !values.some(entry => entry.value === selectedValue)) {
          const missing = doc.createElement("option");
          missing.value = selectedValue;
          missing.textContent = `${selectedValue}（不可用，请重选）`;
          missing.disabled = true;
          select.append(missing);
          values.push({ value: selectedValue, name: missing.textContent });
        }
        select.value = selectedValue;
        select.disabled = ["connecting", "generating", "cancelling", "waiting-approval"]
          .includes(state.status);
        // A closed native select cannot wrap its selected label. Keep the
        // native control for its menu/keyboard semantics and paint a wrapping
        // label beneath it, synchronized on selection and failure rollback.
        const syncPicker = () => {
          const selected = values.find(entry => entry.value === select.value);
          selectedText.textContent = selected?.name || selected?.label || select.value;
          select.title = selectedText.textContent;
          picker.setAttribute("data-disabled", String(select.disabled));
        };
        syncPicker();
        select.addEventListener("change", async () => {
          if (!current() || select.disabled || select.isConnected === false) return;
          const previous = state.record.session.config[recordKey] || option.currentValue || "";
          select.disabled = true;
          syncPicker();
          try {
            if (id === "model") {
              const localID = state.record.session.localID;
              const isCurrent = () => current() && this.views.get(view.body) === view &&
                view.state?.record?.session?.localID === localID;
              await service.setSessionConfig(attachmentID, id, select.value, { isCurrent });
            }
            else await service.setSessionConfig(attachmentID, id, select.value);
          }
          catch (error) {
            select.value = previous;
            if (current()) view.elements.notices.textContent = error.message || "配置失败";
            select.disabled = false;
            syncPicker();
          }
        });
        picker.append(selectedText, select);
        labelElement.append(picker);
        container.append(labelElement);
      }
    }

    _renderNotices(view, state) {
      const attachmentID = view.attachmentID;
      const agentId = view.agentId || "codex";
      const service = this._agentService(attachmentID, agentId);
      const current = this._bindingGuard(view);
      const doc = view.body.ownerDocument;
      const container = view.elements.notices;
      container.replaceChildren();
      if (state.error) {
        const error = doc.createElement("div");
        error.className = "spt-codex-notice spt-codex-error";
        error.textContent = state.error;
        container.append(error);
      }
      if (state.sourceChanged) {
        const notice = doc.createElement("div");
        notice.className = "spt-codex-notice";
        const text = doc.createElement("p");
        text.textContent = "PDF 源文件已变化，发送已暂停。";
        notice.append(
          text,
          makeButton(doc, "继续使用旧快照", () => {
            if (!current() || notice.isConnected === false) return;
            service.acknowledgeSourceChange(attachmentID).catch((error) => {
              if (current()) container.textContent = error.message;
            });
          }),
          makeButton(doc, "为新 PDF 新建会话", () => {
            if (current()) return this._run(view.body, "source-changed");
          }, "spt-codex-danger-button")
        );
        container.append(notice);
      }
      if (!state.adapter.preparedVersion || state.adapter.preparedVersion !== state.adapter.requiredVersion) {
        const notice = doc.createElement("div");
        notice.className = "spt-codex-notice";
        if (agentId === "opencode") setLocalizedText(notice, "smart-paper-translator-agents-opencode-needs-setup", "请在插件设置中选择本机程序并检测 OpenCode。");
        else setLocalizedText(notice, "smart-paper-translator-agents-not-prepared", `尚未准备 ${Agents.getProvider(agentId).command} ${state.adapter.requiredVersion}。请先到插件设置执行“准备并检测 ACP”。`,
          { adapter: Agents.getProvider(agentId).command, version: state.adapter.requiredVersion });
        container.append(notice);
      }
      for (const interaction of state.pendingInteractions) {
        container.append(this._renderInteraction(view, interaction));
      }
    }

    _renderInteraction(view, interaction) {
      const attachmentID = view.attachmentID;
      const agentId = view.agentId || "codex";
      const service = this._agentService(attachmentID, agentId);
      const bound = this._bindingGuard(view);
      const doc = view.body.ownerDocument;
      const card = doc.createElement("div");
      const current = () => bound() && card.isConnected !== false;
      card.className = "spt-codex-interaction";
      const heading = doc.createElement("strong");
      heading.textContent = interaction.type === "permission" ? interaction.title : interaction.message;
      card.append(heading);
      if (interaction.type === "permission") {
        const details = doc.createElement("div");
        details.className = "spt-codex-permission-tool";
        appendToolDetails(doc, details, {
          kind: "tool",
          title: interaction.title,
          toolKind: interaction.toolCall.kind,
          rawInput: interaction.toolCall.rawInput,
          content: interaction.toolCall.content,
          locations: interaction.toolCall.locations,
          status: "pending"
        }, view.state?.record?.session?.workspacePath || "", this._externalLinkOptions(view));
        card.append(details);
        const actions = doc.createElement("div");
        actions.className = "spt-codex-interaction-actions";
        for (const option of interaction.options) {
          actions.append(makeButton(doc, option.name, () => {
            if (!current()) return;
            service.respondPermission(attachmentID, interaction.id, option.optionId)
              .catch((error) => { if (current()) view.elements.notices.textContent = error.message; });
          }, /reject|deny|cancel|拒绝/iu.test(`${option.kind} ${option.name}`) ? "spt-codex-danger-button" : ""));
        }
        card.append(actions);
      }
      else {
        const form = doc.createElement("form");
        form.addEventListener("submit", event => event.preventDefault());
        const schema = interaction.requestedSchema || {};
        const inputs = new Map();
        for (const [name, property] of Object.entries(schema.properties || {})) {
          const label = doc.createElement("label");
          label.textContent = property.title || name;
          let input;
          const choices = property.oneOf || property.enum;
          if (Array.isArray(choices)) {
            input = doc.createElement("select");
            for (const choice of choices) {
              const option = doc.createElement("option");
              option.value = typeof choice === "object" ? choice.const : choice;
              option.textContent = typeof choice === "object" ? (choice.title || choice.const) : choice;
              input.append(option);
            }
          }
          else {
            input = doc.createElement("input");
            input.type = property.type === "boolean" ? "checkbox" :
              (property.isSecret ? "password" : "text");
          }
          input.required = (schema.required || []).includes(name);
          label.append(input);
          form.append(label);
          inputs.set(name, { input, property });
        }
        const accept = makeButton(doc, "提交", (event) => {
          event.preventDefault();
          if (!current() || !form.reportValidity()) return;
          const content = {};
          for (const [name, { input, property }] of inputs) {
            let value = property.type === "boolean" ? input.checked : input.value;
            if (property.type === "number" || property.type === "integer") value = Number(value);
            content[name] = value;
          }
          service.respondElicitation(attachmentID, interaction.id, "accept", content)
            .catch((error) => { if (current()) view.elements.notices.textContent = error.message; });
        });
        const decline = makeButton(doc, "拒绝", (event) => {
          event.preventDefault();
          if (!current()) return;
          service.respondElicitation(attachmentID, interaction.id, "decline")
            .catch((error) => { if (current()) view.elements.notices.textContent = error.message; });
        }, "spt-codex-danger-button");
        form.append(accept, decline);
        card.append(form);
      }
      return card;
    }

    _renderTranscript(view, state) {
      const attachmentID = view.attachmentID;
      const agentId = view.agentId || "codex";
      const service = this._agentService(attachmentID, agentId);
      const serial = view.requestSerial;
      const current = this._bindingGuard(view);
      const doc = view.body.ownerDocument;
      const container = view.elements.messages;
      const renderedBefore = Boolean(view.transcriptRendered);
      const transcriptKey = JSON.stringify([
        attachmentID, agentId, serial, state.record.session.localID
      ]);
      // Replacing selected nodes collapses Gecko's native selection. Keep the
      // visible transcript stable until selection clears; view.state stays live.
      if (renderedBefore && view.renderedTranscriptKey === transcriptKey &&
        hasTranscriptSelection(container)) {
        view.transcriptDeferred = true;
        return;
      }
      const sameTranscript = view.renderedTranscriptKey === transcriptKey;
      view.transcriptDeferred = false;
      view.renderedTranscriptKey = transcriptKey;
      const viewport = captureTranscriptViewport(container, renderedBefore);
      for (const cleanup of view.visualizationCleanups || []) cleanup();
      view.visualizationCleanups = [];
      const visualizationBudget = { remaining: Visualize.MAX_PREVIEWS };
      container.replaceChildren();
      if (!state.record.transcript.length) {
        const empty = doc.createElement("p");
        empty.className = "spt-codex-empty";
        empty.textContent = "首条消息会复制当前 PDF 到专用工作区；截图会以内嵌图片和精确 PDF 位置发送，后续不重复附加原 PDF。";
        container.append(empty);
        view.transcriptRendered = true;
        restoreTranscriptViewport(container, viewport, renderedBefore);
        return;
      }
      const lastUserIndex = state.record.transcript.findLastIndex(entry =>
        entry.kind === "message" && entry.role === "user");
      for (const [index, entry] of state.record.transcript.entries()) {
        if (entry.kind === "thought" && isGPTModel(entry.model ?? thoughtModel(state))) continue;
        const entryKey = transcriptEntryKey(entry, index);
        if (entry.kind === "message") {
          const article = doc.createElement("article");
          article.className = `spt-codex-message spt-codex-${entry.role}`;
          article.setAttribute("data-entry-key", entryKey);
          const header = doc.createElement("header");
          header.className = "spt-codex-message-header";
          const avatar = doc.createElement("span");
          avatar.className = "spt-codex-message-avatar";
          avatar.textContent = entry.role === "user" ? "你" : Agents.getProvider(agentId).label[0];
          avatar.setAttribute("aria-hidden", "true");
          const label = doc.createElement("strong");
          label.textContent = entry.role === "user" ? "你" : Agents.getProvider(agentId).label;
          header.append(avatar, label);
          const content = doc.createElement("div");
          content.className = "spt-codex-markdown";
          renderSafeMarkdown(doc, content, entry.text, {
            ...this._externalLinkOptions(view),
            mermaidRenderer: this.mermaidRenderer,
            onMermaidError: (error) => this.log("Mermaid rendering failed", error),
            visualizeRenderer: ["agent", "assistant"].includes(entry.role) ? this.visualizeRenderer : null,
            visualizationBudget,
            visualizationPending: ["connecting", "generating", "cancelling", "waiting-approval"].includes(state.status),
            visualizationCurrent: () => current() && this.views.get(view.body) === view &&
              view.state?.record?.session?.localID === state.record.session.localID,
            registerVisualizationCleanup: (cleanup) => view.visualizationCleanups.push(cleanup),
            loadVisualization: (path) => {
              if (!current()) throw new Error("对话已切换");
              return service.readVisualization(attachmentID, path, state.record.session.localID);
            },
            onFileCitation: ({ path }) => {
              if (!current() || article.isConnected === false) return;
              service.revealCitation(attachmentID, path).catch((error) => {
                if (current()) view.elements.notices.textContent = error.message || "无法打开引用文件";
              });
            }
          });
          article.append(header);
          const selections = entry.role === "user"
            ? CodexChat.normalizeSelectionContexts(entry.selections)
            : [];
          const screenshots = entry.role === "user"
            ? (entry.screenshots || []).map(PDFScreenshot.normalizeStoredScreenshot).filter(Boolean)
            : [];
          if (selections.length || screenshots.length) {
            const contexts = doc.createElement("div");
            contexts.className = "spt-codex-message-contexts";
            for (const selection of selections) {
              this._appendSelectionContextCard(contexts, selection);
            }
            if (screenshots.length) {
              this._appendScreenshotGroups(contexts, screenshots, { view, draft: false });
            }
            article.append(contexts);
          }
          article.append(content);
          container.append(article);
        }
        else {
          const details = doc.createElement("details");
          details.className = `spt-codex-event spt-codex-event-${entry.kind}`;
          details.setAttribute("data-entry-key", entryKey);
          details.open = sameTranscript && viewport.expanded.has(entryKey);
          if (entry.kind === "thought") {
            const active = index > lastUserIndex && entry.status === "streaming" &&
              ["generating", "waiting-approval", "cancelling"].includes(state.status);
            const previous = sameTranscript ? viewport.thoughts.get(entryKey) : null;
            details.dataset.thoughtActive = String(active);
            details.open = previous && previous.active === active ? previous.open : active;
          }
          const summary = doc.createElement("summary");
          const toolPresentation = entry.kind === "tool"
            ? describeToolEntry(entry, state.record.session.workspacePath)
            : null;
          const eventIcon = doc.createElement("span");
          eventIcon.className = "spt-codex-event-icon";
          eventIcon.textContent = toolPresentation?.icon || (entry.kind === "plan" ? "☷" : "✦");
          eventIcon.setAttribute("aria-hidden", "true");
          const eventTitle = doc.createElement("span");
          eventTitle.className = "spt-codex-event-title";
          eventTitle.textContent = entry.kind === "tool"
            ? toolPresentation.summary
            : entry.kind === "plan" ? "计划" : "思考过程";
          summary.append(eventIcon, eventTitle);
          if (entry.kind === "tool" && entry.status) {
            const imageStatus = entry.imageSnapshot?.status;
            const visibleStatus = imageStatus === "error"
              ? "failed"
              : imageStatus === "copying" ? "in_progress" : entry.status;
            const eventStatus = doc.createElement("span");
            eventStatus.className = `spt-codex-event-status spt-codex-event-status-${visibleStatus}`;
            eventStatus.textContent = imageStatus === "error"
              ? "图片失败"
              : imageStatus === "copying" ? "复制中" : ({
              completed: "完成", failed: "失败", pending: "等待", in_progress: "进行中"
            }[entry.status] || entry.status);
            summary.append(eventStatus);
          }
          const eventContent = doc.createElement("div");
          eventContent.className = "spt-codex-event-content";
          let populateWhenExpanded = null;
          if (entry.kind === "tool") {
            let populated = false;
            populateWhenExpanded = () => {
              if (!current() || details.parentNode !== container || !details.open || populated) return;
              populated = true;
              let loadDeferredImage = null;
              appendToolDetails(
                doc,
                eventContent,
                entry,
                state.record.session.workspacePath,
                {
                  ...this._externalLinkOptions(view),
                  mermaidRenderer: this.mermaidRenderer,
                  onMermaidError: (error) => this.log("Mermaid rendering failed", error),
                  deferImageLoad: true,
                  registerDeferredImageLoader: (loader) => { loadDeferredImage = loader; },
                  onImagePreview: (image) => current() && details.isConnected !== false && this._openImageLightbox(view, image)
                }
              );
              eventContent.scrollTop = viewport.innerScroll.get(entryKey) || 0;
              loadDeferredImage?.();
            };
            details.addEventListener("toggle", populateWhenExpanded);
          }
          else if (entry.kind === "thought") {
            const text = doc.createElement("div");
            text.className = "spt-codex-thought-text";
            text.textContent = String(entry.text || "");
            eventContent.append(text);
          }
          else if (entry.kind === "plan" && Array.isArray(entry.entries)) {
            const list = doc.createElement("ol");
            for (const item of entry.entries) {
              const listItem = doc.createElement("li");
              listItem.textContent = typeof item === "string"
                ? item
                : String(item?.content || item?.text || item?.description || stringifyDetails(item));
              list.append(listItem);
            }
            eventContent.append(list);
          }
          else {
            const pre = doc.createElement("pre");
            pre.textContent = stringifyDetails(entry);
            eventContent.append(pre);
          }
          details.append(summary, eventContent);
          container.append(details);
          // An expanded card needs a mounted, populated CSS box before its
          // inner scroll position can be restored. Collapsed tools stay lazy.
          if (populateWhenExpanded) populateWhenExpanded();
          else eventContent.scrollTop = viewport.innerScroll.get(entryKey) || 0;
        }
      }
      view.transcriptRendered = true;
      restoreTranscriptViewport(container, viewport, renderedBefore);
    }

    _updateView(view, state) {
      if (state.agentId && state.agentId !== (view.agentId || "codex")) return;
      if (state.attachmentID && state.attachmentID !== view.attachmentID) return;
      const label = Agents.getProvider(view.agentId || "codex").label;
      view.state = state;
      if (view.elements.detach) view.elements.detach.disabled = !this._canAct(view);
      const busy = ["connecting", "generating", "cancelling"].includes(state.status);
      const waiting = state.status === "waiting-approval";
      view.elements.status.textContent = {
        idle: "本地历史",
        ready: "已连接",
        connecting: "正在连接…",
        generating: `${label} 正在生成…`,
        cancelling: "正在停止…",
        cancelled: "已停止",
        error: "连接异常",
        "thread-missing": "thread 缺失",
        "waiting-approval": "等待授权"
      }[state.status] || state.status;
      view.root.dataset.status = state.status;
      view.setSectionSummary?.(waiting ? "等待授权" : (state.record.session.id ? "已绑定会话" : "未创建会话"));
      const thinkingText = thinkingActivityText(state);
      const activityLabel = {
        connecting: `正在连接本地 ${label}…`,
        generating: thinkingText || `${label} 正在思考…`,
        cancelling: "正在停止当前任务…",
        "waiting-approval": "等待你的授权…"
      }[state.status] || "";
      view.elements.input.setAttribute("data-l10n-id", "smart-paper-translator-agents-input");
      view.elements.input.setAttribute("data-l10n-args", JSON.stringify({ agent: label }));
      view.elements.input.placeholder = `围绕当前 PDF 向本机 ${label} 提问…`;
      view.elements.activity.hidden = !activityLabel;
      view.elements.activity.dataset.status = state.status;
      view.elements.activityText.removeAttribute?.("data-l10n-id");
      view.elements.activityText.textContent = activityLabel;
      if (state.status === "connecting" || (state.status === "generating" && !thinkingText)) {
        setLocalizedText(view.elements.activityText, `smart-paper-translator-agents-${state.status === "connecting" ? "connecting" : "thinking"}`, activityLabel, { agent: label });
      }
      view.elements.status.removeAttribute?.("data-l10n-id");
      if (state.status === "generating") setLocalizedText(view.elements.status, "smart-paper-translator-agents-generating", `${label} 正在生成…`, { agent: label });
      view.elements.stop.hidden = state.status !== "generating" && !waiting;
      view.elements.reset.disabled = busy || waiting;
      if (view.elements.reload) view.elements.reload.disabled = busy || waiting;
      if (view.elements.copyLog) {
        const eventCount = Number(state.diagnosticEventCount) || 0;
        view.elements.copyLog.hidden = !state.developerMode;
        view.elements.copyLog.disabled = !state.developerMode;
        if (view.elements.copyLog.dataset.copiedCount !== String(eventCount)) {
          delete view.elements.copyLog.dataset.copiedCount;
          view.elements.copyLog.textContent = eventCount
            ? `复制日志 (${eventCount})`
            : "复制日志";
        }
      }
      this._renderConfig(view, state);
      this._renderNotices(view, state);
      this._renderTranscript(view, state);
      this._renderDraftContexts(view);
      this._updateComposerAvailability(view);
      this._updateBranchButton(view);
    }

    async shutdown() {
      this.stopped = true;
      this.sendingScreenshotIDs.clear();
      for (const body of [...this.views.keys(), ...this.placeholders.keys()]) this._destroyView(body);
      if (this.paneID) global.Zotero.ItemPaneManager.unregisterSection(this.paneID);
      this.paneID = null;
      this.selectionCleanup?.();
      this.drafts.clear();
      this.pendingDraftFocus.clear();
      this.mermaidRenderer?.shutdown?.();
      this.visualizeRenderer?.shutdown?.();
      for (const cleanup of this.windowCleanups.values()) cleanup();
      this.windowCleanups.clear();
    }
  }

  modules.CodexChatUI = {
    CodexChatUI,
    CODEX_L10N_RESOURCE,
    CODEX_HEADER_L10N_ID,
    CODEX_SIDENAV_L10N_ID,
    ensureCodexLocalization,
    resolveReaderAttachmentID,
    selectionPageLabel,
    screenshotPageLabel,
    screenshotPositionSummary,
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
    appendToolImageDetails,
    appendToolDetails,
    copyTextToClipboard
  };
  if (typeof module !== "undefined" && module.exports) module.exports = modules.CodexChatUI;
})(typeof globalThis !== "undefined" ? globalThis : this);
