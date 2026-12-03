"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CodexChatService } = require("../plugin/content/codex-chat.js");
const { CodexChatCache } = require("../plugin/content/chat-cache.js");
const { getProvider } = require("../plugin/content/agent-providers.js");
const { MemoryIO, makePreferenceStore } = require("./helpers.js");

const models = ["provider/main", "another/main", "provider/no-effort"];
const values = option => option.options.map(entry => typeof entry === "string" ? entry : entry.value);
const option = (options, id) => options.find(item => item.id === id);

// No real CLI, paper repository, or API client. Unexpected RPCs fail the test.
function probe(id) {
  const io = new MemoryIO();
  const prefs = makePreferenceStore();
  const cache = new CodexChatCache({ agentId: id, rootPath: `/${id}`, io });
  const calls = [];
  const optionsFor = model => [
    { id: "model", currentValue: model, headers: "private-header", options: [
      { group: "group-a", options: [{ value: models[0], name: "Main", providerOptions: "private-field" }] },
      ...models.slice(1)
    ] },
    ...(id === "opencode" && model === models[2] ? [] : [{ id: getProvider(id).reasoningID,
      currentValue: model === models[0] ? "max" : "off", options: model === models[0] ? ["medium", "max"] : ["off"] }]),
    { id: "mode", currentValue: id === "codex" ? "agent" : "build", options: id === "codex" ? ["agent"] : ["build", "plan"] }
  ];
  const acp = {
    subscribe: () => () => {}, onRequest: () => () => {},
    async start(...args) { assert.deepEqual(args, []); calls.push("start"); },
    async refreshAuthenticationStatus() { assert.equal(id, "codex"); calls.push("auth"); },
    async stop() { calls.push("stop"); },
    async shutdown() { calls.push("shutdown"); },
    async request(method, params) {
      calls.push(method);
      if (method === "session/new") {
        assert.deepEqual(params, { cwd: id === "opencode" ? "/probe-db-workspace" : cache.configurationWorkspacePath, mcpServers: [] });
        return { sessionId: "probe", configOptions: optionsFor(models[0]) };
      }
      assert.equal(params.sessionId, "probe");
      if (method === "session/set_config_option") {
        assert.equal(params.configId, "model");
        assert.ok(models.includes(params.value));
        return { configOptions: optionsFor(params.value) };
      }
      if (method === "session/close" && id !== "pi") return {};
      assert.fail(`Unexpected ${id} request: ${method}`);
    },
    ...(id === "opencode" ? { nativeRuntime: {
      getWorkingDirectory: () => "/probe-db-workspace",
      async readModelCatalog() {
        calls.push("models --verbose");
        return { [models[0]]: { image: true, pdf: "true", token: "private-token" },
          [models[1]]: { image: 1, pdf: true }, "not/advertised": { image: true, pdf: true } };
      }
    } } : {})
  };
  const service = new CodexChatService({ agentId: id, cache, acpClient: acp, getPreference: prefs.get });
  return { service, cache, calls, acp, io, prefs };
}

for (const id of ["codex", "pi", "opencode"]) {
  for (const selected of [null, models[0], models[1]]) {
    test(`${id}: light catalog ${selected || "IDs only"} uses one empty session and at most one switch`, async () => {
      const { service, cache, calls, io } = probe(id);
      const snapshot = await service.refreshModelCatalog(selected);
      assert.deepEqual(calls, ["start", ...(id === "codex" ? ["auth"] : []), "session/new",
        ...(selected === models[1] ? ["session/set_config_option"] : []), ...(id === "opencode" ? ["models --verbose"] : []),
        ...(id === "pi" ? [] : ["session/close"]), "stop"]);
      assert.deepEqual(values(option(snapshot.configOptions, "model")), models);
      assert.deepEqual(Object.keys(snapshot.configOptionsByModel), selected === models[1] ? models.slice(0, 2) : [models[0]]);
      assert.deepEqual(values(option(snapshot.configOptionsByModel[models[0]], "reasoning_effort")), ["medium", "max"]);
      if (selected === models[1]) assert.deepEqual(values(option(snapshot.configOptionsByModel[selected], "reasoning_effort")), ["off"]);
      if (id === "opencode") assert.deepEqual(snapshot.modelCapabilities, {
        [models[0]]: { image: true, pdf: false }, [models[1]]: { image: false, pdf: true }, [models[2]]: { image: false, pdf: false }
      });
      assert.deepEqual(snapshot, service.getConfigurationCatalog());
      assert.deepEqual(await cache.loadConfigurationCatalog(), service.configurationCatalog);
      assert.doesNotMatch(new TextDecoder().decode(io.files.get(cache.configurationCatalogPath)), /private-|not\/advertised/);
      assert.deepEqual(service._catalogOptionsForModel(models[2]).map(item => item.id), ["model"]);
      assert.deepEqual(service._catalogOptionsForModel("constructor").map(item => item.id), ["model"]);
      snapshot.configOptions.length = 0;
      assert.ok(service.getConfigurationCatalog().configOptions.length);
    });
  }

  test(`${id}: preferred model keeps its own effort when present, publishes IDs without switching when missing`, async () => {
    const { service, cache, calls } = probe(id);
    const withPreferred = await service.refreshModelCatalog(models[1], { allowMissing: true });
    assert.deepEqual(values(option(withPreferred.configOptionsByModel[models[1]], "reasoning_effort")), ["off"]);
    assert.equal(calls.filter(call => call === "session/set_config_option").length, 1);
    const prior = service.configurationCatalog;
    calls.length = 0;
    const missing = await service.refreshModelCatalog("removed/main", { allowMissing: true });
    assert.notEqual(service.configurationCatalog, prior);
    assert.deepEqual(missing, service.getConfigurationCatalog());
    assert.deepEqual(values(option(missing.configOptions, "model")), models);
    assert.deepEqual(Object.keys(missing.configOptionsByModel), [models[0]]);
    assert.ok(!calls.includes("session/set_config_option"));
    assert.deepEqual(await cache.loadConfigurationCatalog(), service.configurationCatalog);
  });

  test(`${id}: unknown requested model does not replace a good catalog or select a fallback`, async () => {
    const { service, cache, calls } = probe(id);
    await service.refreshModelCatalog(models[1]);
    const old = service.configurationCatalog;
    calls.length = 0;
    await assert.rejects(service.refreshModelCatalog("removed/main"), { code: "CONFIG_UNAVAILABLE" });
    assert.ok(!calls.includes("session/set_config_option"));
    assert.deepEqual(calls.slice(id === "pi" ? -1 : -2), id === "pi" ? ["stop"] : ["session/close", "stop"]);
    assert.equal(service.configurationCatalog, old);
    assert.deepEqual(await cache.loadConfigurationCatalog(), old);
  });
}

test("absent per-model options never inherit the default model's effort before or after restart", async () => {
  const { service, cache } = probe("pi");
  await service.refreshConfigurationCatalog();
  assert.deepEqual(Object.keys(service.configurationCatalog.configOptionsByModel), models);
  await service.refreshModelCatalog();
  service.configurationCatalog = await cache.loadConfigurationCatalog();
  const config = { model: models[1], reasoningEffort: "max" };
  const state = { configOptions: [], record: { session: { config } } };
  const partial = service._effectiveConfigurationOptions(state);
  assert.deepEqual(partial.map(entry => entry.id), ["model"]);
  assert.equal(option(partial, "model").currentValue, models[1]);
  await service.refreshModelCatalog(models[1]);
  assert.equal(option(service._effectiveConfigurationOptions(state), "reasoning_effort").currentValue, "off");
});

test("OpenCode can confirm that one observed model has no effort selector without granting media", async () => {
  const { service } = probe("opencode");
  const snapshot = await service.refreshModelCatalog(models[2]);
  assert.deepEqual(snapshot.configOptionsByModel[models[2]].map(entry => entry.id), ["model", "mode"]);
  assert.deepEqual(snapshot.modelCapabilities[models[2]], { image: false, pdf: false });
});

for (const failure of ["no-models", "wrong-ack", "no-levels", "capabilities", "close", "stop", "path-change", "shutdown", "disk"]) {
  test(`probe ${failure}: failed results do not publish partial state`, async () => {
    const id = failure === "capabilities" ? "opencode" : failure === "no-levels" ? "pi" : "codex";
    const { service, cache, acp, prefs, calls, io } = probe(id);
    await service.refreshModelCatalog();
    const old = service.configurationCatalog;
    calls.length = 0;
    const original = acp.request.bind(acp);
    acp.request = async (method, params) => {
      const result = await original(method, params);
      if (method === "session/new" && failure === "no-models") result.configOptions = [];
      if (method === "session/set_config_option") {
        if (failure === "wrong-ack") option(result.configOptions, "model").currentValue = models[0];
        if (failure === "no-levels") result.configOptions = [option(result.configOptions, "model")];
        if (failure === "path-change") prefs.set(service.provider.executablePref, "/other/path");
        if (failure === "shutdown") service.stopped = true;
      }
      if (method === "session/close" && failure === "close") throw new Error("close failed");
      return result;
    };
    if (failure === "capabilities") acp.nativeRuntime.readModelCatalog = async () => { throw new Error("bad catalog"); };
    if (failure === "stop") acp.stop = async () => { calls.push("stop"); throw new Error("stop failed"); };
    if (failure === "disk") io.writeJSON = async () => { throw new Error("disk full"); };
    await assert.rejects(service.refreshModelCatalog(models[1]));
    assert.equal(calls.at(-1), "stop");
    assert.equal(service.configurationCatalog, old);
    assert.deepEqual(await cache.loadConfigurationCatalog(), old);
  });
}

test("shutdown drains an in-flight catalog commit and rollback before it resolves", async () => {
  const { service, io, cache, calls } = probe("codex");
  await service.refreshModelCatalog();
  const prior = service.configurationCatalog;
  let inWrite, finishWrite;
  const writing = new Promise(resolve => { inWrite = resolve; });
  const gate = new Promise(resolve => { finishWrite = resolve; });
  const write = io.writeJSON.bind(io);
  io.writeJSON = async (...args) => { inWrite(); await gate; return write(...args); };
  const failing = assert.rejects(service.refreshModelCatalog(models[1]), { code: "CHAT_STOPPED" });
  await writing;
  let closed = false;
  const closing = service.shutdown().then(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(calls.includes("shutdown"));
  assert.equal(closed, false);
  finishWrite();
  await Promise.all([closing, failing]);
  assert.equal(service.configurationCatalog, prior);
  assert.deepEqual(await cache.loadConfigurationCatalog(), prior);
});

for (const hasPrior of [false, true]) {
  test(`path change during atomic save restores ${hasPrior ? "previous snapshot" : "absent file"}`, async () => {
    const { service, cache, io, prefs } = probe("pi");
    await service.initialize();
    if (hasPrior) await service.refreshModelCatalog();
    const old = service.configurationCatalog;
    const write = io.writeJSON.bind(io);
    io.writeJSON = async (...args) => {
      await write(...args);
      prefs.set(service.provider.executablePref, "/changed/during/write");
    };
    await assert.rejects(service.refreshModelCatalog(models[1]), { code: "CONFIG_CATALOG_STALE" });
    assert.equal(service.configurationCatalog, old);
    assert.equal(await io.exists(cache.configurationCatalogPath), hasPrior);
    assert.deepEqual(await cache.loadConfigurationCatalog(), old);
  });
}
