var SmartPaperTranslatorPlugin;
var SmartPaperTranslatorChromeHandle;

function log(message, error) {
  Zotero.debug("Smart Paper Translator: " + message);
  if (error) Zotero.logError(error);
}

function install({ version }) {
  log("Installed " + version);
}

async function startup({ id, version, rootURI }) {
  await Zotero.uiReadyPromise;

  const scripts = [
    "content/constants.js",
    "content/agent-providers.js",
    "content/vendor/katex/katex.min.js",
    "content/math-renderer.js",
    "content/mermaid-renderer.js",
    "content/visualize-renderer.js",
    "content/logic.js",
    "content/credentials.js",
    "content/cache.js",
    "content/pdf-screenshot.js",
    "content/chat-cache.js",
    "content/api.js",
    "content/service.js",
    "content/pi-acp-compat.js",
    "content/opencode-acp.js",
    "content/acp-client.js",
    "content/codex-chat.js",
    "content/branch-chat.js",
    "content/agents-chat.js",
    "content/item-tree-ui.js",
    "content/reader-ui.js",
    "content/codex-chat-ui.js",
    "content/branch-chat-ui.js",
    "content/detached-chat-window.js",
    "content/fulltext-markdown.js",
    "content/fulltext-image-network.js",
    "content/fulltext-images.js",
    "content/fulltext-service.js",
    "content/fulltext-runtime.js",
    "content/fulltext-ui.js",
    "content/main.js"
  ];
  for (const script of scripts) {
    Services.scriptloader.loadSubScript(rootURI + script);
  }

  const startupService = Cc["@mozilla.org/addons/addon-manager-startup;1"].getService(Ci.amIAddonManagerStartup);
  SmartPaperTranslatorChromeHandle = startupService.registerChrome(Services.io.newURI(rootURI + "manifest.json"), [
    ["content", "smart-paper-translator", "content/"]
  ]);
  try {
    await SmartPaperTranslatorPlugin.init({ id, version, rootURI });
    SmartPaperTranslatorPlugin.addToAllWindows();
  }
  catch (error) {
    SmartPaperTranslatorChromeHandle.destruct();
    SmartPaperTranslatorChromeHandle = null;
    throw error;
  }
}

function onMainWindowLoad({ window }) {
  SmartPaperTranslatorPlugin?.addToWindow(window);
}

function onMainWindowUnload({ window }) {
  SmartPaperTranslatorPlugin?.removeFromWindow(window);
}

async function shutdown() {
  try {
    await SmartPaperTranslatorPlugin?.shutdown();
  }
  catch (error) {
    log("Shutdown failed", error);
  }
  finally {
    // Local chrome documents must close before their runtime mapping disappears.
    SmartPaperTranslatorChromeHandle?.destruct();
    SmartPaperTranslatorChromeHandle = null;
    SmartPaperTranslatorPlugin = undefined;
  }
}

function uninstall({ version }) {
  // Translation records and credentials are intentionally not deleted automatically.
  log("Uninstalled " + version);
}
