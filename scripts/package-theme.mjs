#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const RELEASE_DIRS = ["templates", "ui-plugin/dist", "i18n"];
const RELEASE_ROOT_FILES = [
  "theme.yaml",
  "settings.yaml",
  "annotation-setting.yaml",
  "README.md",
  "LICENSE",
  "screenshot.png",
  "screenshot.jpeg",
  "screenshot.jpg",
  "screenshot.webp",
];

function parseThemeIdentity() {
  const source = fs.readFileSync(path.join(rootDir, "theme.yaml"), "utf8");
  const metadataStart = source.search(/^metadata:\s*$/m);
  const specStart = source.search(/^spec:\s*$/m);
  if (metadataStart === -1 || specStart === -1 || metadataStart > specStart) {
    throw new Error("theme.yaml 缺少 metadata/spec");
  }
  const name = source.slice(metadataStart, specStart).match(/^\s{2}name:\s*["']?([^\s"'#]+)["']?\s*(?:#.*)?$/m)?.[1];
  const version = source.slice(specStart).match(/^\s{2}version:\s*["']?([^\s"'#]+)["']?\s*(?:#.*)?$/m)?.[1];
  if (!name || !version) {
    throw new Error("theme.yaml 缺少有效的 metadata.name 或 spec.version");
  }
  return { name, version };
}

function walkFiles(relativeDir) {
  const absDir = path.join(rootDir, relativeDir);
  if (!fs.existsSync(absDir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name === ".DS_Store") continue;
    const relPath = path.posix.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(relPath));
    } else if (entry.isFile() && !entry.name.endsWith(".map")) {
      results.push(relPath);
    }
  }
  return results;
}

const { name, version } = parseThemeIdentity();
const distDir = path.join(rootDir, "dist");
fs.mkdirSync(distDir, { recursive: true });

const zipPath = path.join(distDir, `${name}-${version}.zip`);
fs.rmSync(zipPath, { force: true });

const files = [
  ...RELEASE_ROOT_FILES.filter((file) => fs.existsSync(path.join(rootDir, file))),
  ...RELEASE_DIRS.flatMap(walkFiles),
].sort();

execFileSync("zip", ["-9", "-q", "-@", zipPath], {
  cwd: rootDir,
  input: `${files.join("\n")}\n`,
  stdio: ["pipe", "inherit", "inherit"],
});

const sizeMb = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(2);
console.log(`✅ 主题打包完成：${path.relative(rootDir, zipPath)}（${files.length} 个文件，${sizeMb} MB）`);
