#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
const themeName = "theme-sky-blog-1";
const version = String(pkg.version || "").trim();
if (!version) {
  console.error("prune-theme-package: package.json 缺少 version 字段");
  process.exit(1);
}

const zipPath = path.join(rootDir, "dist", `${themeName}-${version}.zip`);
if (!fs.existsSync(zipPath)) {
  console.error(`prune-theme-package: 未找到主题包 ${path.relative(rootDir, zipPath)}`);
  process.exit(1);
}

// @halo-dev/theme-package-cli 会自动打入根目录 *.yaml，这里兜底剔除开发元数据及 macOS .DS_Store。
const disallowedEntries = [".cnb.yml", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".DS_Store", "*/.DS_Store"];

try {
  execFileSync("zip", ["-qd", zipPath, ...disallowedEntries], { stdio: "pipe" });
} catch (error) {
  // zip -d 返回 12 表示归档中本就不包含目标条目，无需视为失败。
  if (error?.status !== 12) {
    throw error;
  }
}

console.log(`已清理主题包开发期 YAML 与 .DS_Store：${path.relative(rootDir, zipPath)}`);
