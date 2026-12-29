import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import type { FileDiff } from "./types.ts";
import type { WorkspaceDiff } from "./useWorkspaceDiff.ts";

const dependencies = createRequire(import.meta.url);
const React = dependencies("react");
const { act, create } = dependencies("react-test-renderer");
const ts = dependencies("typescript");
const root = resolve(".");
const allowed = new Set([
  "src/features/diff/useWorkspaceDiff.ts", "src/features/diff/api.ts",
  "src/features/diff/types.ts", "src/features/diff/target.ts", "src/features/diff/nav.ts",
  "src/features/diff/changesTree.ts", "src/features/diff/changesFilter.ts", "src/features/diff/viewed.ts",
  "src/features/files/tree.ts", "src/lib/keyedCache.ts", "src/keybindings/fuzzy.ts",
].map((path) => resolve(root, path)));
const file: FileDiff = {
  path: "src/file.ts", old_path: null, status: "modified", binary: false,
  additions: 0, deletions: 0, hunks: [],
};

async function fixture() {
  const requests: Array<{ finish: (files: FileDiff[]) => void; fail: () => void; settled: boolean }> = [];
  const modules = new Map<string, { exports: Record<string, unknown> }>();
  const storage = new Map<string, string>();
  const timers = new Map<number, () => void>();
  let timerId = 0;
  function load(filename: string): Record<string, unknown> {
    assert.ok(allowed.has(filename), `Unexpected production dependency: ${filename}`);
    const cached = modules.get(filename);
    if (cached) return cached.exports;
    const module = { exports: {} };
    modules.set(filename, module);
    const source = readFileSync(filename, "utf8");
    const javascript = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const require = (name: string) => {
      if (name === "react" || name === "react/jsx-runtime" || name === "fuzzysort") return dependencies(name);
      if (name.endsWith(".css")) return {};
      if (name === "../../backend") return { inTauri: () => true };
      if (name === "@tauri-apps/api/core") return {
        invoke: (command: string, args: { request: { path: string | null; context_lines: number | null } }) => {
          assert.equal(command, "diff_workspace", "no unrelated IPC");
          if (args.request.context_lines === 0) return Promise.resolve({ files: [] });
          assert.equal(args.request.path, null, "only the changed-file list is requested");
          return new Promise((resolve, reject) => {
            const request = {
              finish: (files: FileDiff[]) => { request.settled = true; resolve({ files }); },
              fail: () => { request.settled = true; reject(new Error("git unavailable")); },
              settled: false,
            };
            requests.push(request);
          });
        },
      };
      if (name === "../../keybindings/KeybindingsProvider.tsx") return { useKeybindings: () => undefined };
      if (name === "./wrapLinesPref.ts") return { useWrapLinesPref: () => ({ value: true, save: () => {} }) };
      if (name === "./useChangesPresentation.ts") return { useChangesPresentation: () => ({ presentation: { filePathFilter: "", diffFileListMode: "flat" } }) };
      if (name === "./copyFile.ts") return { newFileText: () => assert.fail("No file-content copy in this fixture") };
      const target = resolve(dirname(filename), name);
      const resolved = [target, `${target}.ts`, `${target}.tsx`].find((path) => allowed.has(path));
      assert.ok(resolved, `Unexpected import: ${name}`);
      return load(resolved);
    };
    runInNewContext(`(function(require, module, exports) {\n${javascript}\n})`, {
      localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
      setTimeout: (callback: () => void) => { const id = ++timerId; timers.set(id, callback); return id; },
      clearTimeout: (id: number) => timers.delete(id),
    }, { filename })(require, module, module.exports);
    return module.exports;
  }
  const { useWorkspaceDiff } = load(resolve(root, "src/features/diff/useWorkspaceDiff.ts"));
  assert.ok(typeof useWorkspaceDiff === "function");
  let state: WorkspaceDiff;
  const Fixture = () => {
    state = useWorkspaceDiff({ workspaceId: "workspace", worktree: "/repo", target: { branch: "main", remote: "origin" } });
    return null;
  };
  let renderer: ReturnType<typeof create>;
  await act(async () => { renderer = create(React.createElement(Fixture)); });
  const pending = () => {
    const request = requests.filter((entry) => !entry.settled).at(-1);
    assert.ok(request, "the real hook has a pending changed-file request");
    return request;
  };
  return {
    state: () => state,
    async finish(files: FileDiff[]) { await act(async () => { pending().finish(files); }); },
    async fail() { await act(async () => { pending().fail(); }); },
    async openTurn() { await act(async () => { state.openTurnFile({ sessionId: "chat", turnId: "turn" }, file.path); }); },
    async refresh() { await act(async () => { state.refresh(); }); },
    async close() { await act(async () => { renderer.unmount(); }); },
  };
}

test("a failed reload keeps the list already on screen", async () => {
  const view = await fixture();
  try {
    await view.finish([file]);
    assert.equal(view.state().load.state, "ready");
    await view.refresh();
    await view.fail();
    const load = view.state().load;
    assert.equal(load.state, "ready", "a reload failure must not replace a loaded list");
    assert.deepEqual(load.state === "ready" ? load.files.map((entry) => entry.path) : [], [file.path]);
  } finally { await view.close(); }
});

test("a failed load with no list cached still reports the failure", async () => {
  const view = await fixture();
  try {
    await view.openTurn();
    assert.equal(view.state().load.state, "loading");
    await view.fail();
    assert.equal(view.state().load.state, "error");
  } finally { await view.close(); }
});
