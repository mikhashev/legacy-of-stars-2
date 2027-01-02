import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseAst } from "rolldown/parseAst";

const ROOT = join(import.meta.dirname, "../../../..");
const CORE = join(ROOT, "web/src/core");
export const LIST = join(ROOT, "spec/numbers.json");

/** Generators, hashes and Python's way of printing: none of their numbers is a rule of the game. */
const MACHINERY = new Set(["random.ts", "sha512.ts", "python.ts"]);
/** Too common to tell anything: beginnings, ends, doubles. */
const PLAIN = new Set([0, 1, 2]);

type Node = { type?: string; [key: string]: unknown };

/** Every number the core writes, by the declaration it stands in: `star.ts BASE_CIV_CHANCE` -> [0.32]. */
export function writtenNumbers(): Map<string, number[]> {
  const found = new Map<string, number[]>();
  for (const file of readdirSync(CORE).filter((name) => name.endsWith(".ts") && !MACHINERY.has(name))) {
    const visit = (node: unknown, owner: string): void => {
      if (Array.isArray(node)) return node.forEach((child) => visit(child, owner));
      if (!node || typeof node !== "object") return;
      const { type, ...rest } = node as Node;
      const { value, id } = rest as { value?: unknown; id?: { name?: string } };
      if (type === "Literal" && typeof value === "number") {
        if (!PLAIN.has(value)) found.set(owner, [...(found.get(owner) ?? []), value]);
        return;
      }
      const named = (type === "FunctionDeclaration" || (type === "VariableDeclarator" && owner === file)) && id?.name;
      for (const child of Object.values(rest)) visit(child, named ? `${file} ${named}` : owner);
    };
    visit(parseAst(readFileSync(join(CORE, file), "utf8"), { lang: "ts" }).body, file);
  }
  return found;
}

/** The number fields of the technologies, one row for a field: `tech_tree.json cost`. */
export function technologyFields(): Set<string> {
  const { technologies } = JSON.parse(readFileSync(join(ROOT, "data/tech_tree.json"), "utf8")) as { technologies: Record<string, unknown>[] };
  const fields = technologies.flatMap((tech) => Object.entries(tech).filter(([, value]) => typeof value === "number"));
  return new Set(fields.map(([name]) => `tech_tree.json ${name}`));
}

export interface Row {
  values?: number[];
  kind: "measured" | "physics" | "model" | "invented" | "technical";
  what: string;
  source?: string;
}
export const rows = (): Record<string, Row[]> => JSON.parse(readFileSync(LIST, "utf8")) as Record<string, Row[]>;
