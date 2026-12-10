import { execFileSync } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const developerApi = "https://www.halo.run/apis/uc.api.developer.store.halo.run/v1alpha1";
const retryDelays = [0, 1000, 4000, 12000];

export class RequestFailure extends Error {
  constructor(method, status, retryAfter = 0) {
    super(`${method} 请求失败（${status ?? "网络中断或超时"}）`);
    this.status = status;
    this.retryable = status === undefined || [408, 409, 429].includes(status) || status >= 500;
    this.retryAfter = retryAfter;
  }
}

async function request(base, token, method, endpoint, body, readJson = method === "GET") {
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const multipart = body instanceof FormData;
  if (body && !multipart) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(`${base}${endpoint}`, {
      method,
      headers,
      body: multipart ? body : JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new RequestFailure(method);
  }

  if (!response.ok) {
    const header = response.headers.get("Retry-After");
    const milliseconds = /^\d+$/.test(header ?? "") ? Number(header) * 1000 : Date.parse(header) - Date.now();
    const retryAfter = Number.isFinite(milliseconds) ? Math.min(120000, Math.max(0, milliseconds)) : 0;
    await response.body?.cancel().catch(() => {});
    throw new RequestFailure(method, response.status, retryAfter);
  }

  if (!readJson) {
    await response.body?.cancel().catch(() => {});
    return;
  }
  try {
    return await response.json();
  } catch {
    throw new RequestFailure(method);
  }
}

// Poll writes by reading state. A timeout does not establish whether the write took effect.
async function observe(read, ready, wait, failureMessage, initialError) {
  let lastError = initialError;
  for (const delay of retryDelays) {
    await wait(Math.max(delay, lastError?.retryAfter ?? 0));
    try {
      const state = await read();
      if (ready(state)) return state;
      lastError = undefined;
    } catch (error) {
      if (!error.retryable) throw error;
      lastError = error;
    }
  }
  throw new Error(failureMessage, { cause: lastError });
}

async function findRelease(halo, appId, version) {
  let matched;
  for (let page = 1; page <= 1000; page++) {
    const query = new URLSearchParams({ applicationName: appId, page: String(page), size: "1000" });
    const result = await halo("GET", `/releases?${query}`);
    if (!Array.isArray(result?.items) || result.page !== page || typeof result.hasNext !== "boolean") {
      throw new Error("Halo 版本列表的分页响应无效，无法排除已有草稿");
    }
    for (const item of result.items) {
      if (item.spec?.applicationName !== appId || item.spec.version !== version) continue;
      if (matched) throw new Error(`Halo ${version} 有多条同版本记录，请在开发者后台核对`);
      if (!item.metadata?.name) throw new Error(`Halo ${version} 的版本记录缺少标识`);
      matched = item;
    }
    if (!result.hasNext) return matched;
    if (!result.items.length) break;
  }
  throw new Error("Halo 版本列表未能完整读取，无法排除已有草稿");
}

async function readAsset(halo, theme, releaseName) {
  const query = new URLSearchParams({ releaseName });
  const assets = await halo("GET", `/assets?${query}`);
  if (!Array.isArray(assets)) throw new Error("Halo 返回的版本附件列表无效");
  if (!assets.length) return "missing";

  const { spec } = assets[0];
  if (assets.length !== 1 || spec?.releaseName !== releaseName || spec.name !== theme.filename) {
    throw new Error(`Halo 版本 ${releaseName} 的附件与预期 ZIP 冲突`);
  }
  if (spec.state !== "UPLOADED") return "pending";
  if (
    spec.size !== theme.file.size ||
    spec.artifact?.type !== "THEME" ||
    spec.artifact.state !== "RECOGNIZED" ||
    spec.artifact.metadataName !== theme.name ||
    spec.artifact.version !== theme.version ||
    spec.artifact.requires !== theme.requires
  ) {
    throw new Error(`Halo 附件 ${theme.filename} 的大小或主题清单不一致`);
  }
  return "ready";
}

async function ensureAsset({ halo, theme, current, afterAttempt, wait }) {
  const releaseName = current.metadata.name;
  const read = () => readAsset(halo, theme, releaseName);
  const state = await observe(read, Boolean, wait, "无法确认 Halo 附件状态");
  if (state === "ready") return;

  let uploadError;
  if (state === "missing" && current.spec.draft && !afterAttempt) {
    const form = new FormData();
    form.set("releaseName", releaseName);
    form.set("file", theme.file, theme.filename);
    try {
      await halo("POST", "/assets", form);
    } catch (error) {
      if (!error.retryable) throw error;
      uploadError = error;
    }
  }
  await observe(read, (value) => value === "ready", wait, `Halo 附件 ${theme.filename} 未确认上传完成`, uploadError);
}

export async function syncApplicationReadme({ halo, appId, wait = sleep, log = console.log }) {
  const endpoint = `/applications/${encodeURIComponent(appId)}/sync-readme-from-github`;
  let lastError;
  for (const delay of retryDelays) {
    await wait(Math.max(delay, lastError?.retryAfter ?? 0));
    try {
      await halo("POST", endpoint, undefined, false);
      log(`已同步 ${appId} 的 GitHub README 到 Halo 应用市场`);
      return true;
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        throw new Error(
          `Halo README 同步鉴权失败（${error.status}）：请确认 HALO_PAT 包含 app-store-developer-sync-github-readme-role 权限，且应用已关联公开 GitHub 仓库`,
          { cause: error },
        );
      }
      if (!error.retryable) throw error;
      lastError = error;
    }
  }
  throw new Error(`Halo ${appId} README 同步未确认成功，可重跑工作流恢复`, { cause: lastError });
}

export async function resumeAppStoreRelease({
  halo,
  appId,
  theme,
  githubRelease,
  isLatest,
  afterAttempt = false,
  syncReadme = false,
  wait = sleep,
  log = console.log,
}) {
  const find = () => findRelease(halo, appId, theme.version);
  const matched = await observe(find, afterAttempt ? Boolean : () => true, wait, "未能在 Halo 确认该版本记录");
  if (!matched) return false;

  const releaseName = matched.metadata.name;
  const endpoint = `/releases/${encodeURIComponent(releaseName)}`;
  log(`找到 Halo 版本 ${theme.version}（${releaseName}）`);
  const read = async () => {
    const current = await halo("GET", endpoint);
    if (
      current.metadata?.name !== releaseName ||
      current.spec?.applicationName !== appId ||
      current.spec.version !== theme.version ||
      current.spec.requires !== theme.requires ||
      current.spec.preRelease !== githubRelease.prerelease ||
      typeof current.spec.draft !== "boolean"
    ) {
      throw new Error(`Halo 版本 ${releaseName} 与当前发布清单不一致`);
    }
    return current;
  };

  const published = (record) => record.spec.draft === false && record.status?.published === true;
  const source = `*Generated from [${githubRelease.tag_name}](${githubRelease.html_url})*`;
  const readNotes = async (record) => {
    const notes = await observe(() => halo("GET", `${endpoint}/readme`), Boolean, wait, "无法读取 Halo 版本说明");
    if (
      !record.spec.notesName ||
      notes.metadata?.name !== record.spec.notesName ||
      notes.rawType !== "MARKDOWN" ||
      typeof notes.html !== "string" ||
      typeof notes.raw !== "string" ||
      !notes.raw.trimEnd().endsWith(source)
    ) {
      throw new Error(`Halo 版本 ${releaseName} 的说明未关联当前 GitHub Release`);
    }
    return notes;
  };

  const current = await observe(read, Boolean, wait, `无法读取 Halo 版本 ${releaseName}`);
  await readNotes(current);
  await ensureAsset({ halo, theme, current, afterAttempt, wait });

  const ensurePublished = async () => {
    if (published(current)) return;

    let publishError;
    for (const delay of retryDelays) {
      await wait(Math.max(delay, publishError?.retryAfter ?? 0));
      const record = await observe(read, Boolean, wait, `无法读取 Halo 版本 ${releaseName}`);
      if (published(record)) return;
      if (!record.spec.draft) break;

      try {
        const notes = await readNotes(record);
        await halo("PUT", endpoint, {
          release: { ...record, spec: { ...record.spec, draft: false } },
          notes: {
            apiVersion: notes.apiVersion,
            kind: notes.kind,
            metadata: { name: record.spec.notesName },
            rawType: notes.rawType,
            raw: notes.raw,
            html: notes.html,
          },
          makeLatest: await isLatest(),
        });
        publishError = undefined;
        break;
      } catch (error) {
        if (!error.retryable) throw error;
        publishError = error;
        log(`Halo ${theme.version} 发布响应未确认：${error.message}。将读取同一版本的状态`);
      }
    }
    await observe(read, published, wait, `Halo 版本 ${releaseName} 发布状态未确认，可重跑失败任务`, publishError);
  };

  await ensurePublished();
  if (syncReadme) {
    await syncApplicationReadme({ halo, appId, wait, log });
  }
  return true;
}

async function run() {
  const args = process.argv.slice(2);
  const flags = args.filter((arg) => arg.startsWith("-"));
  const positional = args.filter((arg) => !arg.startsWith("-"));
  const allowedFlags = new Set(["--after-attempt", "--sync-readme"]);
  if (positional.length !== 1 || flags.some((flag) => !allowedFlags.has(flag))) {
    throw new Error("缺少或包含无效的发布工作流参数");
  }
  const [filename] = positional;
  const afterAttempt = flags.includes("--after-attempt");
  const syncReadme = flags.includes("--sync-readme") || process.env.SYNC_GITHUB_README === "true";
  const { GITHUB_EVENT_PATH, GITHUB_OUTPUT, GITHUB_REPOSITORY, GH_TOKEN, HALO_PAT, HALO_APP_ID, RELEASE_TAG } =
    process.env;
  if (!filename || !GITHUB_EVENT_PATH || !GITHUB_OUTPUT || !GH_TOKEN || !HALO_PAT) {
    throw new Error("缺少发布工作流参数或凭证");
  }
  const { action, release } = JSON.parse(await readFile(GITHUB_EVENT_PATH, "utf8"));
  if (
    action !== "published" ||
    release?.draft !== false ||
    typeof release.prerelease !== "boolean" ||
    release.tag_name !== RELEASE_TAG ||
    !Number.isSafeInteger(release.id) ||
    !/^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPOSITORY ?? "") ||
    release.html_url !== `https://github.com/${GITHUB_REPOSITORY}/releases/tag/${encodeURIComponent(RELEASE_TAG)}` ||
    !/^app-[a-zA-Z0-9]+$/.test(HALO_APP_ID ?? "")
  )
    throw new Error("仅支持已发布的 GitHub Release 及其对应的 Halo 应用");

  const yaml = execFileSync("unzip", ["-p", path.resolve(filename), "theme.yaml"], { encoding: "utf8" });
  const name = yaml.match(/^ {2}name:\s*["']?([^\s"'#]+)["']?\s*$/m)?.[1];
  const version = yaml.match(/^ {2}version:\s*["']?([^\s"'#]+)["']?\s*$/m)?.[1];
  const requires = yaml.match(/^ {2}requires:\s*["']?([^"'\r\n#]+)["']?\s*$/m)?.[1]?.trim();
  const appId = yaml.match(/^ {4}["']store\.halo\.run\/app-id["']:\s*["']?([\w-]+)["']?\s*$/m)?.[1];
  if (
    !name ||
    !version ||
    !requires ||
    appId !== HALO_APP_ID ||
    `v${version}` !== RELEASE_TAG ||
    path.basename(filename) !== `${name}-${version}.zip`
  ) {
    throw new Error("ZIP 中的主题标识、应用 ID 或版本与发布事件不一致");
  }

  const found = await resumeAppStoreRelease({
    halo: (...args) => request(developerApi, HALO_PAT, ...args),
    appId,
    theme: { name, version, requires, filename: path.basename(filename), file: new Blob([await readFile(filename)]) },
    githubRelease: release,
    afterAttempt,
    syncReadme,
    async isLatest() {
      if (release.prerelease) return false;
      const latest = await request(
        "https://api.github.com",
        GH_TOKEN,
        "GET",
        `/repos/${GITHUB_REPOSITORY}/releases/latest`,
      );
      return latest.id === release.id;
    },
  });
  await appendFile(GITHUB_OUTPUT, `found=${found}\n`);
  console.log(
    found
      ? `Halo ${version} 已发布，附件${syncReadme ? "与 README " : ""}已核对`
      : `Halo ${version} 没有现有版本，允许创建`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error(error.message);
    if (error.cause instanceof RequestFailure) console.error(error.cause.message);
    process.exitCode = 1;
  });
}
