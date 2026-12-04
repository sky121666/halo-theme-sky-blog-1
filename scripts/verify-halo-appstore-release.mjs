import assert from "node:assert/strict";
import test from "node:test";
import { RequestFailure, resumeAppStoreRelease } from "./resume-halo-appstore-release.mjs";

const appId = "app-theme";
const releaseName = "app-release-draft";
const endpoint = `/releases/${releaseName}`;
const githubRelease = {
  tag_name: "v3.0.4",
  html_url: "https://github.com/example/theme/releases/tag/v3.0.4",
  prerelease: false,
};
const theme = {
  name: "theme-sky-blog-1",
  version: "3.0.4",
  requires: ">=2.27.0",
  filename: "theme-sky-blog-1-3.0.4.zip",
  file: new Blob(["theme package"]),
};

function fixture() {
  const record = {
    metadata: { name: releaseName, version: 5 },
    spec: {
      applicationName: appId,
      version: theme.version,
      draft: true,
      preRelease: false,
      requires: theme.requires,
      notesName: "notes-id",
    },
    status: { published: false },
  };
  const notes = {
    apiVersion: "store.halo.run/v1alpha1",
    kind: "Content",
    metadata: { name: "notes-id" },
    rawType: "MARKDOWN",
    html: "<p>维护更新</p>",
    raw: `维护更新\n\n---\n\n*Generated from [${githubRelease.tag_name}](${githubRelease.html_url})*`,
  };
  const asset = {
    spec: {
      releaseName,
      name: theme.filename,
      size: theme.file.size,
      state: "UPLOADED",
      artifact: {
        state: "RECOGNIZED",
        type: "THEME",
        metadataName: theme.name,
        version: theme.version,
        requires: theme.requires,
      },
    },
  };
  const calls = [];
  const waits = [];
  const state = {
    record,
    notes,
    asset,
    assets: [asset],
    pages: [[record]],
    calls,
    waits,
    listErrors: [],
    put(body) {
      assert.equal(body.release.metadata.name, releaseName);
      assert.equal(body.release.metadata.version, record.metadata.version);
      assert.equal(body.release.spec.draft, false);
      assert.equal(body.notes.raw, notes.raw);
      assert.equal(body.notes.html, notes.html);
      record.spec.draft = false;
      record.status.published = true;
    },
    upload(body) {
      assert.equal(body.get("releaseName"), releaseName);
      assert.equal(body.get("file").name, theme.filename);
      assert.equal(body.get("file").size, theme.file.size);
      state.assets = [asset];
    },
    writes() {
      return calls.filter(({ method }) => method !== "GET");
    },
    async run(options) {
      return resumeAppStoreRelease({
        appId,
        theme,
        githubRelease,
        isLatest: async () => true,
        wait: async (delay) => {
          waits.push(delay);
        },
        log: () => {},
        async halo(method, url, body) {
          calls.push({ method, url, body });
          const target = new URL(url, "https://halo.test");
          if (method === "GET" && target.pathname === "/releases") {
            assert.equal(target.searchParams.get("applicationName"), appId);
            if (state.listErrors.length) throw state.listErrors.shift();
            const page = Number(target.searchParams.get("page"));
            return { page, hasNext: page < state.pages.length, items: structuredClone(state.pages[page - 1]) };
          }
          if (method === "GET" && target.pathname === "/assets") {
            assert.equal(target.searchParams.get("releaseName"), releaseName);
            return structuredClone(state.assets);
          }
          if (method === "GET" && url === `${endpoint}/readme`) return structuredClone(notes);
          if (method === "GET" && url === endpoint) return structuredClone(record);
          if (method === "PUT" && url === endpoint) return state.put(body);
          if (method === "POST" && url === "/assets") return state.upload(body);
          assert.fail(`unexpected ${method} ${url}`);
        },
        ...options,
      });
    },
  };
  return state;
}

test("preflight allows creation only after a complete app-scoped read finds no version", async () => {
  const state = fixture();
  state.pages = [[{ ...state.record, spec: { ...state.record.spec, applicationName: "app-other" } }], []];
  assert.equal(await state.run(), false);
  assert.equal(state.calls.length, 2);
  assert.equal(state.writes().length, 0);
});

test("522 retries publication of the same draft with refreshed metadata and respects Retry-After", async () => {
  const state = fixture();
  state.pages = [[{ ...state.record, spec: { ...state.record.spec, version: "3.0.3" } }], [state.record]];
  const put = state.put;
  state.put = (body) => {
    if (state.writes().length === 1) {
      state.record.metadata.version++;
      throw new RequestFailure("PUT", 522, 8000);
    }
    put(body);
  };
  assert.equal(await state.run({ afterAttempt: true }), true);
  assert.deepEqual(
    state.writes().map(({ url, body }) => [url, body.release.metadata.version]),
    [
      [endpoint, 5],
      [endpoint, 6],
    ],
  );
  assert.ok(state.waits.includes(8000));
});

test("522 after the server published is confirmed without a second write", async () => {
  const state = fixture();
  const put = state.put;
  state.put = (body) => {
    put(body);
    throw new RequestFailure("PUT", 522);
  };
  assert.equal(await state.run({ afterAttempt: true }), true);
  assert.equal(await state.run(), true);
  assert.deepEqual(
    state.writes().map(({ method }) => method),
    ["PUT"],
  );
});

test("a failed upload does not cause a blind POST in the same attempt, then resumes the same draft", async () => {
  const state = fixture();
  state.assets = [];
  await assert.rejects(state.run({ afterAttempt: true }), /未确认上传完成/);
  assert.deepEqual(state.writes(), []);
  const upload = state.upload;
  state.upload = (body) => {
    upload(body);
    throw new RequestFailure("POST", 522);
  };
  assert.equal(await state.run(), true);
  assert.deepEqual(
    state.writes().map(({ method, url }) => [method, url]),
    [
      ["POST", "/assets"],
      ["PUT", endpoint],
    ],
  );
});

test("postflight confirms a late-created version but never authorizes fresh creation", async () => {
  const state = fixture();
  state.pages = [[]];
  await assert.rejects(state.run({ afterAttempt: true }), /未能在 Halo 确认该版本记录/);
  assert.equal(state.writes().length, 0);
  state.pages = [[state.record]];
  assert.equal(await state.run({ afterAttempt: true }), true);
  assert.equal(state.writes().length, 1);
});

test("a superseded GitHub release can complete without marking itself as latest", async () => {
  const state = fixture();
  assert.equal(await state.run({ isLatest: async () => false }), true);
  assert.equal(state.writes()[0].body.makeLatest, false);
});

test("unavailable or conflicting remote state never falls through to a new draft", async (t) => {
  for (const [label, prepare, error] of [
    [
      "permission failure",
      (s) => {
        s.listErrors = [new RequestFailure("GET", 403)];
      },
      /403/,
    ],
    [
      "read timeout",
      (s) => {
        s.listErrors = Array.from({ length: 4 }, () => new RequestFailure("GET", 522));
      },
      /未能在 Halo 确认该版本记录/,
    ],
    [
      "duplicate versions",
      (s) => {
        s.pages = [[s.record, { ...s.record, metadata: { name: "other-draft" } }]];
      },
      /多条同版本记录/,
    ],
    [
      "different release source",
      (s) => {
        s.notes.raw = " unrelated notes";
      },
      /未关联/,
    ],
    [
      "mismatched ZIP",
      (s) => {
        s.asset.spec.size++;
      },
      /清单不一致/,
    ],
  ]) {
    await t.test(label, async () => {
      const state = fixture();
      prepare(state);
      await assert.rejects(state.run(), error);
      assert.deepEqual(state.writes(), []);
    });
  }
});

test("permanent publication timeout stops with the same draft and a bounded number of writes", async () => {
  const state = fixture();
  state.put = () => {
    throw new RequestFailure("PUT", 522);
  };
  await assert.rejects(state.run(), /发布状态未确认/);
  assert.ok(state.record.spec.draft);
  assert.deepEqual(
    state.writes().map(({ method, url }) => [method, url]),
    Array.from({ length: 4 }, () => ["PUT", endpoint]),
  );
});
