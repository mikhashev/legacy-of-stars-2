/**
 * The parsing half of `scan_ui.py` (L2, static): finds text a player would read that is
 * written into the interface's JSX instead of going through `t()`.
 *
 *   node tools/i18n/scan_ui.mjs <root> [<fallback root>]
 *
 * Prints one JSON object: {parser, files, findings: [{file, line, what}], ignored, parseErrors}.
 * Exit 0 when the scan ran (whatever it found), 2 when it could not run at all.
 *
 * The parser is `rolldown/parseAst` (oxc), which the web build already installs as Vite's own
 * dependency. The `typescript` package of this tree is the native compiler (7.x): it has no
 * in-process parser to call, only an unstable API that talks to a compiler process and wants
 * a whole project.
 */
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Attributes whose value a player reads or hears. */
const TEXT_ATTRIBUTES = new Set([
  "title",
  "aria-label",
  "placeholder",
  "alt",
  "label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
]);
const LETTER = /\p{L}/u;
/** `&middot;`, `&#183;`: a character reference is spelled with letters and is not text. */
const ENTITY = /&(?:#\d+|#x[0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/g;
/** `i18n-ignore: reason` in a comment; the reason is what makes the exemption reviewable. */
const IGNORE = /i18n-ignore:([^\n]*)/;
const MIN_REASON = 3;

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

async function loadParser(roots) {
  const tried = [];
  for (const root of roots) {
    const anchor = join(root, "web", "package.json");
    tried.push(join(root, "web", "node_modules"));
    try {
      const found = createRequire(anchor).resolve("rolldown/parseAst");
      const module = await import(pathToFileURL(found).href);
      if (typeof module.parseAst === "function") return module.parseAst;
    } catch {
      // Not installed under this root; the next one may have it.
    }
  }
  return fail(`no parser: rolldown/parseAst was not found in ${tried.join(" or ")} (run npm ci in web/)`);
}

function tsxFiles(root) {
  const files = [];
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".tsx")) files.push(path);
    }
  };
  const ui = join(root, "web", "src", "ui");
  if (existsSync(ui) && statSync(ui).isDirectory()) walk(ui);
  for (const name of ["app.tsx", "main.tsx"]) {
    const path = join(root, "web", "src", name);
    if (existsSync(path)) files.push(path);
  }
  return files.sort();
}

/** A short, one-line quotation of the offending text for the report. */
function quote(text) {
  const flat = text.replace(/\s+/g, " ").trim();
  return JSON.stringify(flat.length > 60 ? `${flat.slice(0, 57)}...` : flat);
}

/**
 * The string literals an expression can evaluate to, without following calls: `t("key")`
 * holds a key, not text, and a helper's arguments are not ours to judge.
 */
function literalLeaves(node, out = []) {
  if (!node) return out;
  switch (node.type) {
    case "Literal":
      if (typeof node.value === "string") out.push({ text: node.value, at: node.start });
      break;
    case "TemplateLiteral":
      for (const quasi of node.quasis) {
        const text = quasi.value.cooked ?? quasi.value.raw;
        if (LETTER.test(text)) {
          out.push({ text, at: quasi.start });
          break;
        }
      }
      break;
    case "ConditionalExpression":
      literalLeaves(node.consequent, out);
      literalLeaves(node.alternate, out);
      break;
    case "LogicalExpression":
      // The left of `&&` is a condition; the left of `||` and `??` is a value that can be shown.
      if (node.operator !== "&&") literalLeaves(node.left, out);
      literalLeaves(node.right, out);
      break;
    case "BinaryExpression":
      if (node.operator === "+") {
        literalLeaves(node.left, out);
        literalLeaves(node.right, out);
      }
      break;
    case "ParenthesizedExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
      literalLeaves(node.expression, out);
      break;
    default:
      break;
  }
  return out;
}

function scanFile(parseAst, path, shown) {
  const source = readFileSync(path, "utf8");
  const lines = source.split("\n");
  // Offsets are UTF-16 code units, the same units `source` is indexed in.
  const lineStarts = [0];
  for (let i = 0; i < source.length; i += 1) if (source[i] === "\n") lineStarts.push(i + 1);
  const lineOf = (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };

  const found = [];
  const report = (offset, what) => found.push({ file: shown, line: lineOf(offset), what });

  /** `asChild`: the node is a child of an element, where a bare string would be shown. */
  const visit = (node, asChild) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "JSXText") {
      // `raw` is the source as written, so an offset in it is an offset in the file.
      const raw = node.raw ?? node.value;
      const letter = raw.replace(ENTITY, (entity) => " ".repeat(entity.length)).search(LETTER);
      if (letter >= 0) report(node.start + letter, `text in JSX: ${quote(raw)}`);
    } else if (node.type === "JSXAttribute") {
      const name = node.name.type === "JSXIdentifier" ? node.name.name : null;
      if (name && TEXT_ATTRIBUTES.has(name) && node.value) {
        const leaves =
          node.value.type === "JSXExpressionContainer" ? literalLeaves(node.value.expression) : literalLeaves(node.value);
        for (const leaf of leaves) {
          if (LETTER.test(leaf.text)) report(leaf.at, `${name} is a literal: ${quote(leaf.text)}`);
        }
      }
    } else if (node.type === "JSXExpressionContainer" && asChild) {
      for (const leaf of literalLeaves(node.expression)) {
        if (LETTER.test(leaf.text)) report(leaf.at, `string literal as a JSX child: ${quote(leaf.text)}`);
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "type" || value === null || typeof value !== "object") continue;
      const children = Array.isArray(value) ? value : [value];
      // Whether a container is a child or an attribute's value decides which rule reads it.
      for (const child of children) visit(child, key === "children");
    }
  };

  let program;
  try {
    program = parseAst(source, { lang: "tsx", sourceType: "module" });
  } catch (error) {
    // The parser's message is a headline and then the error itself; both fit on one line.
    const said = String(error?.message ?? error).split("\n").map((line) => line.trim()).filter(Boolean);
    return { findings: [], ignored: 0, parseError: { file: shown, line: 1, what: `does not parse: ${said.slice(0, 2).join(" ")}` } };
  }
  visit(program, false);

  /** The exemption on a line or on the line above it: a reason, an empty one, or none. */
  const exemption = (line) => {
    for (const index of [line - 1, line - 2]) {
      const match = index >= 0 ? IGNORE.exec(lines[index] ?? "") : null;
      if (match) return (match[1] ?? "").replace(/\*\/|\}/g, "").trim();
    }
    return null;
  };

  const findings = [];
  const usedIgnores = new Set();
  for (const finding of found) {
    const reason = exemption(finding.line);
    if (reason !== null && reason.length >= MIN_REASON) {
      usedIgnores.add(finding.line);
      continue;
    }
    findings.push(reason === null ? finding : { ...finding, what: `${finding.what} (its i18n-ignore gives no reason)` });
  }
  return { findings, ignored: usedIgnores.size, parseError: null };
}

const [rootArg, fallbackArg] = process.argv.slice(2);
if (!rootArg) fail("usage: node scan_ui.mjs <root> [<fallback root>]");
const root = resolve(rootArg);
const parseAst = await loadParser(fallbackArg ? [root, resolve(fallbackArg)] : [root]);

const result = { parser: "rolldown/parseAst", files: 0, findings: [], ignored: 0 };
for (const path of tsxFiles(root)) {
  const shown = relative(root, path).split("\\").join("/");
  const scanned = scanFile(parseAst, path, shown);
  result.files += 1;
  result.ignored += scanned.ignored;
  result.findings.push(...scanned.findings);
  // A file that cannot be read as TSX was not checked, and that is a failure, not a pass.
  if (scanned.parseError) result.findings.push(scanned.parseError);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
