/**
 * The import rules of DEMO_PLAN 5.2, enforced: `scene` and `audio` never import `store` or
 * `ui`; `ui` never imports `three`; and the foundation (types, bus, debug, bridge, i18n)
 * imports none of the layers built on it. Checked on the source text, so a type-only import
 * counts too: a layer that needs another layer's types has the wrong seam.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "..", "..", "src");

const IMPORT = /(?:import|export)\s+(?:type\s+)?[^"'`;]*?\bfrom\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Every module a source text imports, statically or with `import()`. */
function importsOf(source: string): string[] {
  return [...source.matchAll(IMPORT)].map((match) => match[1] ?? match[2] ?? match[3] ?? "");
}

/** A relative specifier as a path under `src/` with forward slashes; a package name as it is. */
function target(file: string, specifier: string): string {
  if (!specifier.startsWith(".")) return specifier;
  return relative(SRC, resolve(dirname(file), specifier)).replace(/\\/g, "/");
}

const isStore = (path: string): boolean => /^store(\.tsx?)?$/.test(path);
const isUi = (path: string): boolean => path === "ui" || path.startsWith("ui/");
const isLayer = (name: string) => (path: string): boolean => path === name || path.startsWith(`${name}/`);
const isThree = (path: string): boolean => path === "three" || path.startsWith("three/");

interface Rule {
  name: string;
  /** Paths under `src/`: a directory or a single file. */
  from: string[];
  forbidden: (path: string) => boolean;
}

const RULES: Rule[] = [
  { name: "scene never imports store", from: ["scene"], forbidden: isStore },
  { name: "scene never imports ui", from: ["scene"], forbidden: isUi },
  { name: "audio never imports store", from: ["audio"], forbidden: isStore },
  { name: "audio never imports ui", from: ["audio"], forbidden: isUi },
  { name: "audio never imports scene", from: ["audio"], forbidden: isLayer("scene") },
  { name: "ui never imports three", from: ["ui"], forbidden: isThree },
  { name: "the game core imports nothing but itself", from: ["core"], forbidden: (path) => !isLayer("core")(path) },
  {
    name: "the foundation imports no layer built on it",
    from: ["types.ts", "bus.ts", "debug.ts", "bridge.ts", "worker.ts", "i18n/index.ts"],
    forbidden: (path) => isStore(path) || isUi(path) || isLayer("scene")(path) || isLayer("audio")(path) || isThree(path),
  },
];

function violations(rule: Rule, read: (file: string) => string, files: (path: string) => string[]): string[] {
  const found: string[] = [];
  for (const origin of rule.from) {
    for (const file of files(origin)) {
      for (const specifier of importsOf(read(file))) {
        if (rule.forbidden(target(file, specifier))) {
          found.push(`${relative(SRC, file).replace(/\\/g, "/")} imports "${specifier}"`);
        }
      }
    }
  }
  return found;
}

const filesUnder = (path: string): string[] => {
  const full = join(SRC, path);
  return /\.tsx?$/.test(path) ? [full] : sourceFiles(full);
};

describe("import rules", () => {
  it.each(RULES)("$name", (rule) => {
    expect(violations(rule, (file) => readFileSync(file, "utf8"), filesUnder)).toEqual([]);
  });

  it("every layer the rules name exists, so no rule passes on an empty folder", () => {
    for (const rule of RULES) for (const origin of rule.from) expect(filesUnder(origin).length, origin).toBeGreaterThan(0);
  });
});

describe("the check itself", () => {
  const fake = (path: string, source: string) =>
    violations(
      RULES.find((rule) => rule.from.includes(path.split("/")[0] ?? "") && rule.forbidden(target(join(SRC, path), importsOf(source)[0] ?? ""))) ??
        (RULES[0] as Rule),
      () => source,
      () => [join(SRC, path)],
    );

  it.each([
    ["scene/StarMap.ts", 'import { Store } from "../store";'],
    ["scene/home/bodies.ts", 'import type { UIState } from "../../store";'],
    ["scene/effects.ts", 'import { Term } from "../ui/Term";'],
    ["audio/index.ts", 'const ui = await import("../ui/keys");'],
    ["audio/cues.ts", 'import "../store";'],
    ["ui/Ribbon.tsx", 'import { Vector3 } from "three";'],
    ["ui/Ribbon.tsx", 'import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";'],
    ["ui/Ribbon.tsx", 'export { Color } from "three";'],
  ])("catches %s: %s", (path, source) => {
    expect(fake(path, source)).toHaveLength(1);
  });

  it.each([
    ["scene/StarMap.ts", 'import { register } from "../debug";\nimport { t } from "../i18n/index";\nimport { subscribe } from "../bus";'],
    ["ui/MapPanel.tsx", 'import type { StarMap } from "../scene/StarMap";'],
    ["audio/index.ts", 'import { subscribe } from "../bus";'],
  ])("allows %s", (path, source) => {
    for (const rule of RULES.filter((candidate) => candidate.from.includes(path.split("/")[0] ?? ""))) {
      expect(violations(rule, () => source, () => [join(SRC, path)])).toEqual([]);
    }
  });
});
