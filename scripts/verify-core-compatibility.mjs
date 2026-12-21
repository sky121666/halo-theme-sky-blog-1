#!/usr/bin/env node

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const readTemplate = (name) => readFileSync(new URL(`../templates/${name}`, import.meta.url), "utf8");
const common = readTemplate("gateway_fragments/common.html");
const login = readTemplate("gateway_fragments/login.html");
const signup = readTemplate("gateway_fragments/signup.html");
const logo = readTemplate("modules/logo.html");
const gatewayLayout = readTemplate("gateway_fragments/layout.html");
const loginPage = readTemplate("login.html");
const authScript = readFileSync(new URL("../src/pages/auth/auth-common.js", import.meta.url), "utf8");
const illustrationScript = readFileSync(new URL("../src/pages/auth/themes/illustration.js", import.meta.url), "utf8");
const authCommonCss = readFileSync(new URL("../src/pages/auth/auth-common.css", import.meta.url), "utf8");
const settingsArraysScript = readFileSync(new URL("../src/console/settings-arrays.js", import.meta.url), "utf8");
const pluginPage = readFileSync(new URL("../src/common/js/plugin-page.js", import.meta.url), "utf8");
const articleCss = readFileSync(new URL("../src/static/css/article-content.css", import.meta.url), "utf8");
const articleScript = readFileSync(new URL("../src/static/js/article-content.js", import.meta.url), "utf8");
const socialScript = [...common.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1])
  .find((script) => script.includes('document.querySelectorAll(".social-auth-provider-form")'));

function socialLogin(checked, count = 2) {
  const checkbox = checked === null ? null : Object.assign(new EventTarget(), { checked });
  const forms = Array.from({ length: count }, (_, index) =>
    Object.assign(new EventTarget(), {
      action: `https://halo.test/login/social/provider-${index}?remember-me=false&source=login`,
    }),
  );
  const document = Object.assign(new EventTarget(), {
    getElementById: (id) => (id === "remember-me" ? checkbox : null),
    querySelectorAll: () => forms,
  });
  assert.ok(socialScript, "社交登录脚本应存在于实际模板中");
  runInNewContext(socialScript, { document, window: { location: { origin: "https://halo.test" } }, URL });
  document.dispatchEvent(new Event("DOMContentLoaded"));
  return { checkbox, forms };
}

function submit(form) {
  form.dispatchEvent(new Event("submit", { cancelable: true }));
  return new URL(form.action, "https://halo.test");
}

function attribute(tag, name) {
  return tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
}

// Evaluate the resource attributes used here; a real Halo render remains the integration check.
function evaluateAttribute(value, variables) {
  if (value.startsWith("|") && value.endsWith("|")) {
    return value.slice(1, -1).replace(/\$\{([^}]+)\}/g, (_, expression) =>
      runInNewContext(expression, variables),
    );
  }
  if (value.startsWith("${") && value.endsWith("}")) {
    return runInNewContext(value.slice(2, -1).replaceAll("#strings.", "strings."), {
      ...variables,
      strings: { startsWith: (value, prefix) => value.startsWith(prefix) },
    });
  }
  return value;
}

function altchaSources(version) {
  const variables = { site: { version } };
  return [...common.matchAll(/<script\b((?:[^"'>]|"[^"]*"|'[^']*')*)>/g)]
    .map((match) => match[1])
    .filter((tag) => tag.includes("altcha"))
    .filter((tag) => {
      const condition = attribute(tag, "th:if");
      const unless = attribute(tag, "th:unless");
      return (
        (!condition || evaluateAttribute(condition, variables)) &&
        (!unless || !evaluateAttribute(unless, variables))
      );
    })
    .map((tag) => evaluateAttribute(attribute(tag, "th:src") ?? attribute(tag, "src"), variables));
}

function oauthFailureAlert(search) {
  const alert = [...login.matchAll(/<div\b((?:[^"'>]|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/div>/g)]
    .find((match) => attribute(match[1], "role") === "alert" && match[1].includes("param.oauth2_error"));
  if (!alert) return "";
  const values = new URLSearchParams(search).getAll("oauth2_error");
  const visible = evaluateAttribute(attribute(alert[1], "th:if"), {
    param: { oauth2_error: { size: () => values.length } },
  });
  return visible ? alert[2].replace(/<[^>]+>/g, "").trim() : "";
}

function passwordControl({ illustration = false, error = false } = {}) {
  const input = Object.assign(new EventTarget(), { type: "password", tagName: "INPUT" });
  const textInput = Object.assign(new EventTarget(), { type: "text", tagName: "INPUT" });
  const body = { tagName: "BODY" };
  const scene = { className: "art-scene state-idle" };
  const deferred = [];
  const displayIcon = { style: { display: "block" } };
  const hiddenIcon = { style: { display: "none" } };
  const button = new EventTarget();
  const elements = {
    input,
    'input[type="password"]': input,
    ".toggle-password-button": button,
    ".password-display-icon": displayIcon,
    ".password-hidden-icon": hiddenIcon,
  };
  const container = { dataset: {}, querySelector: (selector) => elements[selector] ?? null };
  button.closest = (selector) => (selector === ".toggle-password-display-flag" ? container : null);
  const document = Object.assign(new EventTarget(), {
    activeElement: body,
    getElementById: (id) => (illustration && id === "art-scene" ? scene : null),
    querySelector: () => null,
    querySelectorAll: (selector) => {
      if (selector === ".toggle-password-button") return [button];
      if (selector === ".toggle-password-display-flag") return [container];
      if (selector === 'input[type="text"], input[type="email"], input[type="tel"]') return [textInput];
      if (selector === 'input[type="password"], input.password-field') return [input];
      return [];
    },
  });

  // Halo v2.27.1 application/src/main/resources/static/js/main.js owns this behavior.
  document.addEventListener("DOMContentLoaded", () => {
    button.addEventListener("click", () => {
      if (input.type === "password") {
        input.type = "text";
        displayIcon.style.display = "none";
        hiddenIcon.style.display = "block";
      } else {
        input.type = "password";
        displayIcon.style.display = "block";
        hiddenIcon.style.display = "none";
      }
    });
  });
  runInNewContext(authScript, { document, window: {} });
  if (illustration) {
    runInNewContext(illustrationScript, {
      document,
      window: { innerWidth: 1440, innerHeight: 900, location: { search: error ? "?error" : "" } },
      URLSearchParams,
      requestAnimationFrame: () => {},
      setTimeout: (callback, delay) => deferred.push({ callback, delay }),
    });
  }
  document.dispatchEvent(new Event("DOMContentLoaded"));
  const flushTimers = (maxDelay) => {
    let index;
    while ((index = deferred.findIndex(({ delay }) => delay <= maxDelay)) !== -1) {
      deferred.splice(index, 1)[0].callback();
    }
  };
  return {
    click: () => {
      button.dispatchEvent(new Event("click"));
      flushTimers(10);
    },
    focus: (kind = "password") => {
      const target = kind === "text" ? textInput : input;
      document.activeElement = target;
      target.dispatchEvent(new Event("focus"));
    },
    blur: () => {
      const target = document.activeElement;
      document.activeElement = body;
      target.dispatchEvent(new Event("blur"));
    },
    scene: () => scene.className,
    state: () => [input.type, displayIcon.style.display, hiddenIcon.style.display],
    flushTimers,
  };
}

function signupNoticeVisible(allowRegistration) {
  const notice = [...loginPage.matchAll(/<div\b((?:[^"'>]|"[^"]*"|'[^']*')*)>((?:(?!<div\b)[\s\S])*?)<\/div>/g)]
    .find((match) => match[2].includes('th:href="@{/signup}"'));
  assert.ok(notice, "登录页应保留受注册开关控制的注册提示");
  const condition = attribute(notice[1], "th:if");
  return condition ? evaluateAttribute(condition, { globalInfo: { allowRegistration } }) : true;
}

test("密码显隐首次点击显示明文，再次点击隐藏，图标状态保持一致", () => {
  const control = passwordControl();
  assert.deepEqual(control.state(), ["password", "block", "none"]);
  control.click();
  assert.deepEqual(control.state(), ["text", "none", "block"]);
  control.click();
  assert.deepEqual(control.state(), ["password", "block", "none"]);
});

test("动态插画跟随 Halo 密码显隐，每次点击仅切换一次并在隐藏后恢复输入状态", () => {
  const control = passwordControl({ illustration: true });
  control.focus();
  assert.equal(control.scene(), "art-scene state-typing");
  control.click();
  assert.deepEqual(control.state(), ["text", "none", "block"]);
  assert.equal(control.scene(), "art-scene state-peeking");
  control.click();
  assert.deepEqual(control.state(), ["password", "block", "none"]);
  assert.equal(control.scene(), "art-scene state-typing");
});

test("动态插画在输入框未聚焦时隐藏密码恢复空闲状态", () => {
  const control = passwordControl({ illustration: true });
  control.click();
  assert.equal(control.scene(), "art-scene state-peeking");
  control.click();
  assert.deepEqual(control.state(), ["password", "block", "none"]);
  assert.equal(control.scene(), "art-scene state-idle");
});

test("动态插画保留文本和密码输入框的聚焦与失焦反馈", () => {
  const control = passwordControl({ illustration: true });
  for (const kind of ["text", "password"]) {
    control.focus(kind);
    assert.equal(control.scene(), "art-scene state-typing");
    control.blur();
    assert.equal(control.scene(), "art-scene state-idle");
  }
});

test("明文密码重新聚焦仍保持偷看状态，隐藏后重新聚焦恢复输入状态", () => {
  const control = passwordControl({ illustration: true });
  control.focus();
  control.click();
  control.blur();
  assert.equal(control.scene(), "art-scene state-idle");
  control.focus("text");
  assert.equal(control.scene(), "art-scene state-typing");
  control.blur();
  control.focus();
  assert.deepEqual(control.state(), ["text", "none", "block"]);
  assert.equal(control.scene(), "art-scene state-peeking");
  control.click();
  control.blur();
  control.focus();
  assert.deepEqual(control.state(), ["password", "block", "none"]);
  assert.equal(control.scene(), "art-scene state-typing");
});

test("动态插画错误态优先于聚焦、失焦与密码显隐，结束后恢复空闲", () => {
  const control = passwordControl({ illustration: true, error: true });
  assert.equal(control.scene(), "art-scene state-error");
  control.focus();
  control.click();
  control.blur();
  control.focus();
  assert.deepEqual(control.state(), ["text", "none", "block"]);
  assert.equal(control.scene(), "art-scene state-error");
  control.click();
  control.blur();
  assert.equal(control.scene(), "art-scene state-error");
  control.flushTimers(2500);
  assert.equal(control.scene(), "art-scene state-idle");
});

test("登录页仅在允许注册时展示注册入口", () => {
  assert.equal(signupNoticeVisible(false), false);
  assert.equal(signupNoticeVisible(true), true);
});

test("认证页三种布局都保留样式，仅加载有交互的布局脚本", () => {
  const layout = readTemplate("gateway_fragments/layout.html");
  const resources = [...layout.matchAll(/<(link|script)\b([^>]*)>/g)]
    .filter(([, , tag]) => tag.includes("${authLayout}") && tag.includes("/auth-"));
  for (const authLayout of ["default", "centered", "split"]) {
    const visible = resources.filter(([, , tag]) => {
      const condition = attribute(tag, "th:if");
      return !condition || evaluateAttribute(condition, { authLayout });
    });
    assert.deepEqual(visible.map(([, type]) => type), authLayout === "default" ? ["link"] : ["link", "script"], authLayout);
  }
});

test("核心认证脚本使用 Halo 版本更新缓存键", () => {
  assert.match(common, /<script\b[^>]*th:src="\|\/js\/main\.js\?v=\$\{site\.version\}\|"/);
  assert.doesNotMatch(common, /\ssrc="\/js\/main\.js"/);
});

test("Halo 2.27 使用随核心提供的新 ALTCHA 组件，工具脚本随升级刷新", () => {
  for (const version of ["2.27.0", "2.27.1"]) {
    assert.deepEqual(altchaSources(version), [
      "/webjars/altcha/3.2.3/dist/main/altcha.i18n.min.js",
      `/js/altcha-utils.js?v=${version}`,
    ]);
  }
});

test("Halo 2.26 保留官方旧 ALTCHA 组件与计算库，不加载新版资源", () => {
  for (const version of ["2.26.0", "2.26.1"]) {
    assert.deepEqual(altchaSources(version), [
      "/webjars/altcha/2.3.0/dist/altcha.i18n.js",
      `/js/altcha-lib.iife.js?v=${version}`,
      `/js/altcha-utils.js?v=${version}`,
    ]);
  }
});

test("OAuth 失败重定向即使参数为空也显示可重试的中文提示", () => {
  const message = oauthFailureAlert("?oauth2_error");
  assert.match(message, /登录.*失败/);
  assert.match(message, /重试/);
  assert.equal(oauthFailureAlert("?oauth2_error=access_denied"), message);
  assert.equal(oauthFailureAlert(""), "");
  assert.equal(oauthFailureAlert("?oauth2_bind"), "");
});

test("服务端默认选中或浏览器恢复的保持登录状态随首次提交发送", () => {
  const { forms } = socialLogin(true);
  for (const form of forms) {
    assert.equal(submit(form).searchParams.get("remember-me"), "true");
  }
});

test("未选中保持登录时仍发送 false，并保留其他查询参数与提供方路由", () => {
  const { forms } = socialLogin(false);
  forms.forEach((form, index) => {
    const url = submit(form);
    assert.equal(url.searchParams.get("remember-me"), "false");
    assert.equal(url.searchParams.get("source"), "login");
    assert.equal(url.pathname, `/login/social/provider-${index}`);
  });
});

test("每次提交读取最新状态，不依赖 change 事件", () => {
  const { checkbox, forms } = socialLogin(false);
  checkbox.checked = true;
  assert.equal(submit(forms[0]).searchParams.get("remember-me"), "true");
  checkbox.checked = false;
  assert.equal(submit(forms[0]).searchParams.get("remember-me"), "false");
});

test("不支持保持登录的提供方保持默认值", () => {
  const { forms } = socialLogin(null);
  assert.equal(submit(forms[0]).searchParams.get("remember-me"), "false");
});

test("未配置社交登录提供方时可以初始化", () => {
  assert.equal(socialLogin(true, 0).forms.length, 0);
});

test("核心登录错误都有可见提示，包括 OAuth 过期和 Halo 2.27 身份切换失败", () => {
  for (const error of [
    "invalid-credential",
    "rate-limit-exceeded",
    "account-disabled",
    "oauth2-flow-expired",
    "impersonate",
  ]) {
    assert.match(login, new RegExp(`th:if="\\$\\{error == '${error}'\\}"[^>]*>[^<\\s][^<]*<`));
  }
});

test("注册页兼容 Halo 2.28 注册协议、安全外链、校验提示与字段去空白", () => {
  assert.match(signup, /th:if="\$\{agreementPages != null and !agreementPages\.isEmpty\(\)\}"/);
  assert.match(signup, /id="agreedToTerms"[^>]*name="agreedToTerms"[^>]*value="true"[^>]*required/);
  assert.match(signup, /th:href="@\{\$\{safeAgreementHref\}\}"/);
  assert.match(signup, /target="_blank"\s+rel="noopener noreferrer"/);
  assert.match(signup, /th:if="\$\{#strings\.isEmpty\(safeAgreementHref\)\}"/);
  assert.match(
    signup,
    /id="agreedToTerms-error"[^>]*role="alert"[^>]*th:if="\$\{#fields\.hasErrors\('agreedToTerms'\)\}"[^>]*th:text="\$\{#messages\.msgOrNull\('signup\.error\.agreed-to-terms\.required'\)\s*\?:\s*#fields\.errors\('agreedToTerms'\)\[0\]\}"/,
  );
  assert.match(signup, /th:if="\$\{error == 'unknown' and not #fields\.hasAnyErrors\(\)\}"/);
  assert.doesNotMatch(signup, /th:text="\$\{!#strings\.isEmpty\(errorMessage\)/);

  const agreedIndex = signup.indexOf('id="agreedToTerms"');
  const errorIndex = signup.indexOf('id="agreedToTerms-error"');
  const captchaIndex = signup.indexOf("halo:captcha");
  assert.ok(agreedIndex > 0 && errorIndex > agreedIndex && captchaIndex > errorIndex);

  // 客户端协议校验提示与用户名/显示名称 trim 行为
  const signupScript = [...signup.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1])
    .find((script) => script.includes("setupPasswordConfirmation"));
  assert.ok(signupScript, "注册页应包含协议校验与去空白脚本");
  assert.match(signup, /form\.reportValidity\(\)/);
  assert.match(signup, /event\.preventDefault\(\)/);
  let customMessage = "";
  const agreedInput = Object.assign(new EventTarget(), {
    validity: { valueMissing: true },
    setCustomValidity(msg) {
      customMessage = msg;
    },
  });
  let usernameMessage = "";
  const usernameInput = Object.assign(new EventTarget(), {
    value: "  alice  ",
    minLength: 4,
    setCustomValidity(msg) {
      usernameMessage = msg;
    },
  });
  const displayNameInput = { value: "  Alice Wang  " };
  const form = Object.assign(new EventTarget(), {
    reportValidity: () => !agreedInput.validity.valueMissing && !usernameMessage,
  });
  const doc = Object.assign(new EventTarget(), {
    getElementById: (id) =>
      id === "agreedToTerms"
        ? agreedInput
        : id === "signup-form"
          ? form
          : id === "username"
            ? usernameInput
            : id === "displayName"
              ? displayNameInput
              : null,
  });
  runInNewContext(signupScript, { document: doc, setupPasswordConfirmation: () => {} });
  doc.dispatchEvent(new Event("DOMContentLoaded"));
  agreedInput.dispatchEvent(new Event("invalid"));
  assert.match(customMessage, /请阅读并同意/);
  agreedInput.dispatchEvent(new Event("change"));
  assert.equal(customMessage, "");
  assert.equal(form.dispatchEvent(new Event("submit", { cancelable: true })), false);
  agreedInput.validity.valueMissing = false;
  usernameInput.value = "  a  ";
  assert.equal(form.dispatchEvent(new Event("submit", { cancelable: true })), false);
  assert.equal(usernameInput.value, "a");
  assert.match(usernameMessage, /4/);
  usernameInput.dispatchEvent(new Event("input"));
  assert.equal(usernameMessage, "");
  usernameInput.value = "  abcd  ";
  displayNameInput.value = "  Alice Wang  ";
  assert.equal(form.dispatchEvent(new Event("submit", { cancelable: true })), true);
  assert.equal(usernameInput.value, "abcd");
  assert.equal(displayNameInput.value, "Alice Wang");
});

test("站点与网关 Logo 在 Halo 2.28.0 下短路保护，在 2.28.1 下支持独立深色 Logo", () => {
  assert.ok(logo.includes('th:fragment="system-image('), "modules/logo.html 应提供统一的 system-image 片段");
  assert.ok(
    logo.includes("#strings.contains(site.toString(), 'darkLogo=')"),
    "modules/logo.html 必须先检查 darkLogo 字段是否存在，避免 Halo 2.28.0 报 EL1008E",
  );
  assert.ok(logo.includes("sky-logo-light") && logo.includes("sky-logo-dark"), "modules/logo.html 应输出明暗双 Logo");
  for (const [name, template] of [
    ["gateway_fragments/common.html", common],
    ["gateway_fragments/layout.html", gatewayLayout],
    ["modules/widgets/author-card.html", readTemplate("modules/widgets/author-card.html")],
  ]) {
    assert.ok(
      template.includes("modules/logo :: system-image("),
      `${name} 应复用 modules/logo :: system-image，避免重复拷贝 darkLogo 探测逻辑`,
    );
    assert.ok(
      !template.includes("#strings.contains(site.toString(), 'darkLogo=')"),
      `${name} 不应内联复制 darkLogo 探测逻辑`,
    );
    assert.ok(!template.includes('th:src="${site.logo}"'), `${name} 不应绕过 system-image 直接输出 site.logo`);
  }
});

test("认证网关样式兼容 Halo 2.28 未覆写内置片段变量与告警/取消样式", () => {
  for (const token of ["--color-text:", "--color-border:", "--color-link:", "--rounded-lg:", "--text-sm:"]) {
    assert.ok(authCommonCss.includes(token), `auth-common.css 应定义 ${token} 以兼容内置网关片段`);
  }
  assert.match(authCommonCss, /\.auth-form-container\s*\{[\s\S]*--color-text:/);
  assert.match(authCommonCss, /\.halo-form \.alert-warning\s*\{[\s\S]*var\(--color-warning\)/);
  assert.match(authCommonCss, /\.halo-form a\.cancel-link\s*\{/);
});

test("online-stats 共享请求在写入缓存和记录失败前均检查 abort 与 flight 归属", () => {
  const onlineStats = readFileSync(new URL("../src/common/js/online-stats.js", import.meta.url), "utf8");
  const guards = onlineStats.match(/if \(flight\.controller\?\.signal\.aborted \|\| entry\.flight !== flight\) return;/g) || [];
  assert.ok(guards.length >= 2, "online-stats.js 成功和失败路径均需校验 flight 归属与 abort 状态");
});

test("首屏带 comment-page 参数时交由主题立即挂载评论组件", () => {
  assert.match(pluginPage, /const hasCommentPage = new URLSearchParams\(location\.search\)\.has\("comment-page"\);/);
  assert.match(
    pluginPage,
    /const nativeComments = initial && typeof IntersectionObserver === "function" && !hasCommentPage;/,
  );
});

test("认证方式入口保留 Passkey 2.0 选择器和 Halo 预览链接", () => {
  const providers = common.slice(common.indexOf('th:fragment="formAuthProviders"'));
  assert.match(providers, /class="auth-provider-grid pill-items"/);
  assert.ok(providers.includes('th:href="@{/login(method=${provider.metadata.name})}"'));
  assert.match(login, /delegatedPasskey=.*pluginFinder\.available\('auth-passkey', '2\.0\.0'\)/);
  assert.match(login, /class="pill-items auth-passkey-action pt-2" th:if="\$\{delegatedPasskey\}"/);
  assert.match(login, /class="premium-btn auth-passkey-trigger"/);
  assert.match(login, /typeof window\.PublicKeyCredential !== "undefined"/);
  assert.match(login, /id="passkey-warn"|getElementById\("passkey-warn"\)/);
  assert.match(login, /class="pt-2" th:unless="\$\{delegatedPasskey\}"/);
  assert.match(authCommonCss, /\.pill-items\.auth-passkey-action\s*\{\s*display:\s*block;/);
  assert.match(authCommonCss, /\.halo-form \.pill-items\.auth-passkey-action a\.auth-passkey-trigger\s*\{/);
  assert.match(authCommonCss, /a\.auth-passkey-trigger\[aria-disabled="true"\]\s*\{/);
});

test("设置数组删除按钮避免 aria-disabled 自锁并兼容 Halo 2.27 svg[disabled=false]", () => {
  assert.doesNotMatch(settingsArraysScript, /remove\.getAttribute\("aria-disabled"\)\s*===\s*"true"/);
  assert.doesNotMatch(settingsArraysScript, /remove\.hasAttribute\("disabled"\)/);
  assert.match(settingsArraysScript, /remove\.localName\s*===\s*"button"/);
  assert.match(settingsArraysScript, /remove\.getAttribute\("disabled"\)\s*===\s*"true"/);
  assert.match(settingsArraysScript, /if \(!isNativeButton\) remove\.setAttribute\("role", "button"\);/);
});

test("Vote 全局宿主在 Swup 离页时关闭并移除，且仅监听 body 直接子节点", () => {
  assert.match(pluginPage, /const voteHosts = \["vote-user-modal", "vote-toast-container"\]/);
  assert.match(pluginPage, /\.map\(\(tag\) => `body > \$\{tag\}`\)/);
  assert.doesNotMatch(pluginPage, /body :is\(\$\{tag\}\)/);
  assert.doesNotMatch(pluginPage, /observe\(document\.body,\s*\{\s*childList:\s*true,\s*subtree:\s*true\s*\}\)/);
  const cleanup = pluginPage.slice(pluginPage.lastIndexOf("return () => {"));
  assert.match(cleanup, /querySelectorAll\(voteHosts\)/);
  assert.match(cleanup, /host\.close\?\.\(\)/);
  assert.match(cleanup, /host\.remove\(\)/);
});

test("Vote 1.1.3 配色变量覆盖暗色、显式暗色和跟随系统入口且无硬编码色值", () => {
  assert.match(articleCss, /:is\(\.dark, \.color-scheme-dark, \[data-color-scheme="dark"\]\)/);
  const autoBlock = articleCss.match(/@media \(prefers-color-scheme: dark\)\s*\{[\s\S]*?:is\(\.color-scheme-auto, \[data-color-scheme="auto"\]\)\s*\{([\s\S]*?)\}/);
  assert.ok(autoBlock, "应保留 .color-scheme-auto 暗色媒体查询入口");
  assert.doesNotMatch(autoBlock[1], /#[0-9a-fA-F]{3,8}\b/, "Vote 暗色覆写不得硬编码十六进制色值");
  assert.match(articleCss, /--vote-text-title-color:/);
  assert.match(articleCss, /--vote-background-primary-color:/);
  assert.match(articleCss, /--halo-hyperlink-card-bg-gradient:/);
  assert.match(articleCss, /\[data-theme="dark"\][\s\S]*hyperlink-card/);
  assert.match(articleCss, /\[data-theme="dark"\][\s\S]*lottery-card/);
});

test("Text Diagram 1.5.2 采用插件注入的 mermaid_selector，仅主题不一致时重绘且不破坏无 data-content 的 SVG", () => {
  assert.match(articleScript, /readTextDiagramSelector/);
  assert.match(articleScript, /readTextDiagramSource/);
  assert.match(articleScript, /pluginMatchedDarkTheme/);
  assert.match(articleScript, /if \(node\.getAttribute\('data-processed'\) \|\| node\.querySelector\('svg'\)\) return null;/);
  assert.match(articleScript, /processedDiagram && isDarkTextDiagramTheme\(\) !== pluginMatchedDarkTheme\(articleContent\)/);
  const helpers = articleScript.match(/ {2}function pluginMatchedDarkTheme\(content\)[\s\S]*?function readTextDiagramSelector\(content\)[\s\S]*?\n {2}\}/)?.[0];
  assert.ok(helpers);
  assert.equal(helpers.split(String.raw`(['"])((?:\\.|(?!\1).)+)\1`).length - 1, 2);
  assert.equal(helpers.split(String.raw`match[2].replace(/\\(['"])/g, '$1')`).length - 1, 2);
  for (const [literal, expected] of [
    [`'html[data-theme="night"]'`, 'html[data-theme="night"]'],
    [`"html[data-theme='dark']"`, "html[data-theme='dark']"],
    [String.raw`"html[data-theme=\"night\"]"`, 'html[data-theme="night"]'],
    [String.raw`'html[data-theme=\'dark\']'`, "html[data-theme='dark']"],
  ]) {
    const textContent = `document.querySelector(${literal}); mermaid.run({querySelector: ${literal}});`;
    const content = {
      querySelectorAll: () => [{ textContent }],
      querySelector: (selector) => selector === expected,
    };
    const { pluginMatchedDarkTheme, readTextDiagramSelector } = runInNewContext(
      `${helpers}\n({ pluginMatchedDarkTheme, readTextDiagramSelector })`,
      { document: content },
    );
    assert.equal(pluginMatchedDarkTheme(content), true, literal);
    assert.equal(readTextDiagramSelector(content), expected, literal);
  }
  assert.match(articleScript, /mermaid\.run/);
  assert.match(articleScript, /\[data-processed\]/);
  assert.match(articleScript, /rerenderTextDiagramsForTheme\(\)/);
  assert.match(articleScript, /isDarkTextDiagramTheme/);
  assert.match(articleScript, /attributeFilter: \['data-color-scheme', 'data-theme', 'class'\]/);
});

test("主题页面链接交给 Halo LinkBuilder，以保留请求级预览身份", () => {
  const templateRoot = new URL("../templates/", import.meta.url);
  const pageRoutes = new Set([
    "/",
    "/about",
    "/archives",
    "/categories",
    "/tags",
    "/moments",
    "/links",
    "/photos",
    "/docs",
    "/bangumis",
    "/douban",
    "/equipments",
    "/steam",
    "/shop",
    "/shop/products",
    "/shop/cart",
    "/shop/checkout",
    "/shop/orders",
    "/login",
    "/logout",
    "/signup",
    "/password-reset",
    "/password-reset/email",
  ]);
  const failures = [];
  for (const file of readdirSync(templateRoot, { recursive: true })) {
    if (!file.endsWith(".html") || file.startsWith("assets/")) continue;
    const html = readFileSync(new URL(file, templateRoot), "utf8");
    for (const match of html.matchAll(/<a\b(?:[^"'>]|"[^"]*"|'[^']*')*>/g)) {
      const anchor = match[0];
      const plainHref = anchor.match(/\shref="([^"]*)"/)?.[1];
      const dynamicHref = anchor.match(/\sth:href="([^"]*)"/)?.[1];
      let plainRoute = null;
      if (plainHref && plainHref.startsWith("/") && !plainHref.startsWith("//")) {
        try {
          const parsed = new URL(plainHref, "https://halo.test");
          if (parsed.origin === "https://halo.test") plainRoute = parsed.pathname.replace(/\/+$/, "") || "/";
        } catch {
          plainRoute = null;
        }
      }
      const isPageModel =
        dynamicHref &&
        /^\$\{/.test(dynamicHref) &&
        /(?:\.status\.permalink|\.prevUrl|\.nextUrl|photoUrl\.(?:list|detail)\(|^\$\{backUrl \?: '\/photos'|^\$\{language\.link\}|^\$\{linkNavigation\.(?:previous|next)\.link\}|^\$\{(?:legal\.url|safeLegalUrl|primaryBtnLink|secondaryActionLink|ctaBtnLink)\}|^\$\{secondaryBtnLink\b)/.test(
          dynamicHref,
        );
      if ((plainRoute && pageRoutes.has(plainRoute) && !dynamicHref?.startsWith("@{")) || isPageModel) {
        failures.push(`${file}: ${plainHref || dynamicHref}`);
      }
    }
  }
  assert.deepEqual(failures, [], "页面链接必须使用 th:href=@{...}，不能跳回活动主题");
});
