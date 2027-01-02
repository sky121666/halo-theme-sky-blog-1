import { spawn } from "node:child_process";
import path from "node:path";

const binExt = process.platform === "win32" ? ".cmd" : "";
const bin = (name) => path.resolve("node_modules", ".bin", `${name}${binExt}`);
const nodeBin = process.execPath;

function runTask(label, cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", (err) => reject(new Error(`[${label}] 启动失败：${err.message}`)));
    child.on("close", (code) => {
      if (code === 0) resolve({ label, output });
      else reject(new Error(`[${label}] 失败 (exit ${code})\n${output}`));
    });
  });
}

async function runStage(tasks) {
  const results = await Promise.all(tasks.map(([label, cmd, args]) => runTask(label, cmd, args)));
  for (const { output } of results) {
    if (output) process.stdout.write(output);
  }
}

try {
  // 阶段 1：静态类型/契约校验与前后台独立 Vite 构建无读写依赖，合并为单波次全核并发
  await runStage([
    ["typecheck", bin("tsc6"), ["--project", "tsconfig.json"]],
    ["typecheck:config", bin("tsc6"), ["--project", "tsconfig.node.json"]],
    ["verify:core-compatibility", nodeBin, ["scripts/verify-core-compatibility.mjs"]],
    ["verify:theme-settings", nodeBin, ["scripts/verify-theme-settings.mjs"]],
    ["verify:home-layout-notice", nodeBin, ["scripts/verify-home-layout-notice.mjs"]],
    ["verify:shop", nodeBin, ["--test", "scripts/verify-shop-properties.mjs"]],
    ["verify:seo", nodeBin, ["scripts/verify-seo-contracts.mjs"]],
    ["vite build", bin("vite"), ["build"]],
    ["build:settings", bin("vite"), ["build", "--config", "ui-plugin/vite.config.ts"]],
  ]);

  // 阶段 2：构建产物与全站属性校验并行执行
  await runStage([
    ["verify:build-artifacts", nodeBin, ["scripts/verify-build-artifacts.mjs"]],
    [
      "verify:site",
      nodeBin,
      [
        "--test",
        "scripts/verify-site-properties.mjs",
        "scripts/verify-lifecycle.test.mjs",
        "scripts/verify-ncm-navigation.test.mjs",
      ],
    ],
  ]);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
