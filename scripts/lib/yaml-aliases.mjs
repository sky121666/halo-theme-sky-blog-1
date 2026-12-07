/**
 * 统计 YAML 文本中指向非标量节点（mapping / sequence）的别名引用次数，
 * 对齐 Halo 内置 SnakeYAML 的 `LoaderOptions.maxAliasesForCollections = 50` 限制。
 *
 * 正确忽略：整行注释、行尾注释（引号外 `#`）、单/双引号字符串字面量、
 * 以及多行块标量（`|` / `>` 及其缩进/chomp 修饰符）正文中的 `&anchor` / `*alias`。
 */
function stripQuotesAndComments(line) {
  let out = "";
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote === "'") {
      if (ch === "'" && line[i + 1] === "'") {
        out += "  ";
        i += 1;
      } else if (ch === "'") {
        quote = null;
        out += " ";
      } else {
        out += " ";
      }
      continue;
    }
    if (quote === '"') {
      if (ch === "\\" && i + 1 < line.length) {
        out += "  ";
        i += 1;
      } else if (ch === '"') {
        quote = null;
        out += " ";
      } else {
        out += " ";
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += "S";
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      break;
    }
    out += ch;
  }
  return out;
}

function indentOf(line) {
  let n = 0;
  while (n < line.length && line[n] === " ") n += 1;
  return n;
}

function startsBlockScalar(cleanLine) {
  return /(?:^|[:\-,\s])[|>](?:[+-]|\d|[+-]\d|\d[+-])?\s*$/.test(cleanLine);
}

export function countNonScalarYamlAliases(yamlText) {
  const lines = String(yamlText).split(/\r?\n/);
  const cleanedLines = [];
  let blockParentIndent = null;

  for (const raw of lines) {
    if (blockParentIndent !== null) {
      if (raw.trim() === "") {
        cleanedLines.push("");
        continue;
      }
      if (indentOf(raw) > blockParentIndent) {
        cleanedLines.push("");
        continue;
      }
      blockParentIndent = null;
    }
    const clean = stripQuotesAndComments(raw);
    cleanedLines.push(clean);
    if (clean.trim() !== "" && startsBlockScalar(clean)) {
      blockParentIndent = indentOf(raw);
    }
  }

  const nonScalarAnchors = new Set();
  const scalarAnchors = new Set();
  let nonScalarAliases = 0;
  let scalarAliases = 0;

  function nextNonEmptyClean(startIndex) {
    for (let j = startIndex + 1; j < cleanedLines.length; j += 1) {
      const candidate = cleanedLines[j];
      if (candidate.trim() !== "") return candidate;
    }
    return null;
  }

  for (let i = 0; i < cleanedLines.length; i += 1) {
    const clean = cleanedLines[i];
    const trimmed = clean.trim();
    if (!trimmed) continue;
    const currentIndent = indentOf(clean);
    for (const match of clean.matchAll(/(?:^|[\s:[\],{-])([&*])([A-Za-z0-9_-]+)/g)) {
      const sigil = match[1];
      const name = match[2];
      if (sigil === "&") {
        const afterIndex = match.index + match[0].length;
        const rest = clean.slice(afterIndex).trim();
        let isScalar;
        if (rest.startsWith("|") || rest.startsWith(">")) {
          isScalar = true;
        } else if (rest.startsWith("{") || rest.startsWith("[")) {
          isScalar = false;
        } else if (rest.length > 0) {
          // Includes plain scalars, quoted scalar placeholders ("S"), and flow empty scalars (",", "}", "]").
          isScalar = true;
        } else {
          const next = nextNonEmptyClean(i);
          if (!next) {
            isScalar = true;
          } else {
            const nextIndent = indentOf(next);
            const nextTrimmed = next.trim();
            const isSeqItem = nextTrimmed === "-" || nextTrimmed.startsWith("- ");
            const isCurrentSeq = trimmed === "-" || trimmed.startsWith("- ");
            const isNextBlockCollection =
              isSeqItem ||
              nextTrimmed.startsWith("{") ||
              nextTrimmed.startsWith("[") ||
              /:(?:\s|$)/.test(nextTrimmed);
            if (nextIndent > currentIndent) {
              isScalar = !isNextBlockCollection;
            } else if (nextIndent === currentIndent && isSeqItem && !isCurrentSeq) {
              isScalar = false;
            } else {
              isScalar = true;
            }
          }
        }
        if (isScalar) {
          scalarAnchors.add(name);
          nonScalarAnchors.delete(name);
        } else {
          nonScalarAnchors.add(name);
          scalarAnchors.delete(name);
        }
      } else if (nonScalarAnchors.has(name)) {
        nonScalarAliases += 1;
      } else if (scalarAnchors.has(name)) {
        scalarAliases += 1;
      }
    }
  }

  return { nonScalarAliases, scalarAliases, nonScalarAnchors, scalarAnchors };
}
