import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export { fetchWithTimeout } from "../../src/common/js/http.js";

export const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export function resolveSeed(defaultSeed) {
  const parsed = process.env.PBT_SEED ? Number.parseInt(process.env.PBT_SEED, 0) : defaultSeed;
  return Number.isFinite(parsed) ? parsed >>> 0 : defaultSeed >>> 0;
}

/** Deterministic Mulberry32 PRNG for reproducible property-based tests. */
export function createRng(seed) {
  let state = seed >>> 0;
  return {
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    bool(probability = 0.5) {
      return this.next() < probability;
    },
    pick(items) {
      return items[Math.floor(this.next() * items.length)];
    },
  };
}

export function walk(relDir, predicate) {
  const base = join(ROOT, relDir);
  if (!existsSync(base)) return [];
  const out = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (predicate(full)) out.push(full);
    }
  };
  visit(base);
  return out.sort();
}

export function walkFiles(relDir, { filter, skipDir } = {}) {
  const base = join(ROOT, relDir);
  if (!existsSync(base)) return [];
  const results = [];
  const visit = (dir, relPrefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relPath = posix.join(relPrefix, entry.name);
      if (entry.isDirectory()) {
        if (skipDir?.(relPath, entry.name)) continue;
        visit(join(dir, entry.name), relPath);
      } else if (entry.isFile()) {
        if (!filter || filter(relPath, entry.name)) results.push(relPath);
      }
    }
  };
  visit(base, relDir.replaceAll("\\", "/"));
  return results.sort();
}

export function rel(absPath) {
  return absPath.slice(ROOT.length + 1);
}

export function readText(relPath) {
  return readFileSync(join(ROOT, relPath), "utf8");
}

export function readThemeMeta(yamlSource = readText("theme.yaml")) {
  const metadataStart = yamlSource.search(/^metadata:\s*$/m);
  const specStart = yamlSource.search(/^spec:\s*$/m);
  if (metadataStart === -1 || specStart === -1 || metadataStart > specStart) {
    throw new Error("theme.yaml 缺少 metadata/spec");
  }
  const metadata = yamlSource.slice(metadataStart, specStart);
  const spec = yamlSource.slice(specStart);
  const name = metadata.match(/^\s{2}name:\s*["']?([^\s"'#]+)["']?\s*(?:#.*)?$/m)?.[1];
  const version = spec.match(/^\s{2}version:\s*["']?([^\s"'#]+)["']?\s*(?:#.*)?$/m)?.[1];
  const requires = spec.match(/^\s{2}requires:\s*["']?([^"'\r\n#]+)["']?\s*(?:#.*)?$/m)?.[1]?.trim();
  const appId = metadata.match(/^\s{4}["']?store\.halo\.run\/app-id["']?:\s*["']?([\w-]+)["']?\s*(?:#.*)?$/m)?.[1];
  if (!name || !version) {
    throw new Error("theme.yaml 缺少有效的 metadata.name 或 spec.version");
  }
  return { name, version, requires, appId };
}

export function loadEnvFile(file) {
  const resolved = resolve(process.cwd(), file);
  if (!existsSync(resolved)) return;
  for (const rawLine of readFileSync(resolved, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const withoutExport = line.startsWith("export ") ? line.slice("export ".length).trim() : line;
    const index = withoutExport.indexOf("=");
    if (index === -1) continue;
    const key = withoutExport.slice(0, index).trim();
    let value = withoutExport.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const commentIndex = value.search(/\s+#/);
      if (commentIndex !== -1) value = value.slice(0, commentIndex).trim();
    }
    if (key && process.env[key] == null) process.env[key] = value;
  }
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

export function sliceBetween(source, start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  if (first < 0 || last <= first) {
    throw new Error(`Missing production function boundary: ${start}`);
  }
  return source.slice(first, last);
}
