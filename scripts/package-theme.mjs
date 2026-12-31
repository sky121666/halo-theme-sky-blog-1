#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readThemeMeta, ROOT as rootDir, walkFiles } from "./lib/test-helpers.mjs";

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

const { name, version } = readThemeMeta();
const distDir = path.join(rootDir, "dist");
fs.mkdirSync(distDir, { recursive: true });

const zipPath = path.join(distDir, `${name}-${version}.zip`);
fs.rmSync(zipPath, { force: true });

const files = [
  ...RELEASE_ROOT_FILES.filter((file) => fs.existsSync(path.join(rootDir, file))),
  ...RELEASE_DIRS.flatMap((dir) =>
    walkFiles(dir, {
      skipDir: (_rel, entryName) => entryName === ".DS_Store",
      filter: (_rel, entryName) => entryName !== ".DS_Store" && !entryName.endsWith(".map"),
    }),
  ),
].sort();

execFileSync("zip", ["-9", "-q", "-@", zipPath], {
  cwd: rootDir,
  input: `${files.join("\n")}\n`,
  stdio: ["pipe", "inherit", "inherit"],
});

const sizeMb = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(2);
console.log(`✅ 主题打包完成：${path.relative(rootDir, zipPath)}（${files.length} 个文件，${sizeMb} MB）`);
