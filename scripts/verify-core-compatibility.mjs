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
const lotteryCss = readFileSync(new URL("../src/common/css/plugins/lottery.css", import.meta.url), "utf8");
const voteCss = readFileSync(new URL("../src/common/css/plugins/vote.css", import.meta.url), "utf8");
const hyperlinkCardCss = readFileSync(new URL("../src/common/css/plugins/hyperlink-card.css", import.meta.url), "utf8");
const votePageJs = readFileSync(new URL("../src/common/js/plugins/vote-page.js", import.meta.url), "utf8");
const restrictedReadingJs = readFileSync(new URL("../src/common/js/plugins/restricted-reading.js", import.meta.url), "utf8");
const textDiagramJs = readFileSync(new URL("../src/common/js/plugins/text-diagram.js", import.meta.url), "utf8");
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

function altchaSources() {
  const variables = { site: { version: "2.28.1" } };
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

  // Halo v2.28.1 application/src/main/resources/static/js/main.js owns this behavior.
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

test("Halo 2.28.1 仅加载 ALTCHA 3.2.3 与核心工具脚本，浮层样式使用新版选择器", () => {
  assert.doesNotMatch(common, /2\.3\.0|altcha-lib\.iife\.js/);
  assert.deepEqual(altchaSources(), [
    "/webjars/altcha/3.2.3/dist/main/altcha.i18n.min.js",
    "/js/altcha-utils.js?v=2.28.1",
  ]);
  assert.match(authCommonCss, /\[data-display="floating"\]/);
  assert.match(authCommonCss, /\.altcha-floating-arrow/);
  assert.doesNotMatch(authCommonCss, /\.altcha-anchor-arrow/);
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

test("核心登录错误都有可见提示，包括 OAuth 过期和 Halo 2.28.1 身份切换失败", () => {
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

test("Halo 2.28.1 直接读取深色 Logo，未配置浅色 Logo 时回退到深色图", () => {
  assert.ok(logo.includes('th:fragment="system-image('), "modules/logo.html 应提供统一的 system-image 片段");
  const nav = readTemplate("modules/nav.html");
  for (const template of [logo, nav]) {
    assert.doesNotMatch(template, /site\.toString\(\)/);
    assert.match(template, /site\?\.darkLogo/);
  }
  assert.match(logo, /lightSrc=.*!#strings\.isEmpty\(site\?\.logo\)\s*\?\s*site\.logo\s*:\s*site\?\.darkLogo/);
  assert.match(nav, /hasGuestLogo\s*=.*!#strings\.isEmpty\(site\?\.logo\) or !#strings\.isEmpty\(site\?\.darkLogo\)/);
  assert.ok(logo.includes("sky-logo-light") && logo.includes("sky-logo-dark"), "modules/logo.html 应输出明暗双 Logo");
  for (const [name, template] of [
    ["gateway_fragments/common.html", common],
    ["gateway_fragments/layout.html", gatewayLayout],
    ["modules/widgets/author-card.html", readTemplate("modules/widgets/author-card.html")],
  ]) {
    assert.ok(
      template.includes("modules/logo :: system-image("),
      `${name} 应复用 modules/logo :: system-image，统一处理深色 Logo`,
    );
    assert.ok(
      !template.includes("site.toString()"),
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
  assert.match(authCommonCss, /\.halo-form \.alert-warning(?:,\s*\.halo-form #passkey-warn)?\s*\{[\s\S]*var\(--color-warning\)/);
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

test("认证方式入口保留 Passkey 3.0 必保钩子、原生提交按钮与 @layer 优先级对齐", () => {
  const providers = common.slice(common.indexOf('th:fragment="formAuthProviders"'));
  assert.match(providers, /class="auth-provider-grid pill-items"/);
  assert.ok(providers.includes('th:href="@{/login(method=${provider.metadata.name})}"'));
  assert.match(login, /passkeyAvailable=\$\{pluginFinder\.available\('auth-passkey', '>=3\.0\.0'\)\}/);
  assert.match(login, /class="halo-form space-y-5"/);
  assert.match(login, /id="passkey-error"/);
  assert.match(login, /id="passkey-warn"/);
  assert.match(login, /<button type="submit" class="premium-btn">/);
  assert.doesNotMatch(login, /delegatedPasskey|auth-passkey-trigger/);
  const submitBlock = authCommonCss.match(/\.halo-form button\[type="submit"\]\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(submitBlock, /display:\s*flex\b/);
  assert.match(submitBlock, /align-items:\s*center\b/);
  assert.match(submitBlock, /justify-content:\s*center\b/);
  assert.match(submitBlock, /gap:\s*0\.5rem\b/);
  assert.match(authCommonCss, /\.halo-form \.alert-warning,\s*\.halo-form #passkey-warn\s*\{/);
  assert.doesNotMatch(authCommonCss, /auth-passkey-action|auth-passkey-trigger/);
});

test("Lottery 1.1.1 零消费已剥离脱敏字段与无验证码恢复接口，保留宿主布局与明暗变量", () => {
  const scanRoots = ["src", "templates"];
  const offenders = [];
  const walk = (dirUrl) => {
    for (const entry of readdirSync(dirUrl, { withFileTypes: true })) {
      if (entry.name === "assets" && dirUrl.pathname.endsWith("/templates/")) continue;
      const next = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dirUrl);
      if (entry.isDirectory()) walk(next);
      else if (/\.(?:html|js|ts|mjs|cjs|css)$/.test(entry.name)) {
        const text = readFileSync(next, "utf8");
        if (/\bsourceToken\b|\bdrawSource\b|api\.lottery\.xhhao\.com|\/lotteries\/[^'"`\s]+\/recover/.test(text)) {
          offenders.push(next.pathname);
        }
      }
    }
  };
  for (const root of scanRoots) walk(new URL(`../${root}/`, import.meta.url));
  assert.deepEqual(offenders, [], "主题不应消费 Lottery 1.1.1 已剥离字段或绕过验证码调用 recover");
  assert.match(lotteryCss, /#article-content lottery-card\s*\{[\s\S]*--lottery-bg:/);
  assert.match(lotteryCss, /#article-content lottery-card\s*\{[\s\S]*--lottery-text:/);
  assert.match(lotteryCss, /\[data-theme="dark"\][\s\S]*#article-content lottery-card[\s\S]*--lottery-bg:/);
});

test("Halo 2.28.1 设置数组使用原生删除按钮和禁用状态", () => {
  assert.match(settingsArraysScript, /\.drag-handle\s*\+\s*button/);
  assert.match(settingsArraysScript, /remove\.disabled\s*===\s*true/);
  assert.doesNotMatch(settingsArraysScript, /addEventListener\(["']keydown["']/);
});

test("Vote 全局宿主在 Swup 离页时关闭并移除，且仅监听 body 直接子节点", () => {
  assert.match(votePageJs, /const voteHosts = \["vote-user-modal", "vote-toast-container"\]/);
  assert.match(votePageJs, /\.map\(\(tag\) => `body > \$\{tag\}`\)/);
  assert.doesNotMatch(votePageJs, /body :is\(\$\{tag\}\)/);
  assert.match(votePageJs, /querySelectorAll\(voteHosts\)/);
  assert.match(votePageJs, /host\.close\?\.\(\)/);
  assert.match(votePageJs, /host\.remove\(\)/);
  assert.doesNotMatch(pluginPage, /observe\(document\.body,\s*\{\s*childList:\s*true,\s*subtree:\s*true\s*\}\)/);
  assert.doesNotMatch(restrictedReadingJs, /observe\(document\.body,\s*\{\s*childList:\s*true,\s*subtree:\s*true\s*\}\)/);
  const cleanup = pluginPage.slice(pluginPage.lastIndexOf("return () => {"));
  assert.match(cleanup, /cleanupVoteHosts\(\)/);
});

test("Vote 1.1.3 配色变量覆盖暗色、显式暗色和跟随系统入口且无硬编码色值", () => {
  assert.match(voteCss, /:is\(\.dark, \.color-scheme-dark, \[data-color-scheme="dark"\]\)/);
  const autoBlock = voteCss.match(/@media \(prefers-color-scheme: dark\)\s*\{[\s\S]*?:is\(\.color-scheme-auto, \[data-color-scheme="auto"\]\)\s*\{([\s\S]*?)\}/);
  assert.ok(autoBlock, "应保留 .color-scheme-auto 暗色媒体查询入口");
  assert.doesNotMatch(autoBlock[1], /#[0-9a-fA-F]{3,8}\b/, "Vote 暗色覆写不得硬编码十六进制色值");
  assert.match(voteCss, /--vote-text-title-color:/);
  assert.match(voteCss, /--vote-background-primary-color:/);
  assert.match(hyperlinkCardCss, /--halo-hyperlink-card-bg-gradient:/);
  assert.match(hyperlinkCardCss, /\[data-theme="dark"\][\s\S]*hyperlink-card/);
  assert.match(lotteryCss, /\[data-theme="dark"\][\s\S]*lottery-card/);
});

test("Text Diagram 1.6.0 支持 data-theme 优先暗色判定、无单引号选择器与原子串行化重绘", () => {
  const baseJs = readFileSync(new URL("../src/common/js/base.js", import.meta.url), "utf8");
  assert.match(textDiagramJs, /const DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR = 'text-diagram\[data-type="mermaid"\]';/);
  assert.match(baseJs, /const diagram = 'text-diagram\[data-type="mermaid"\]';/);
  assert.match(articleScript, /export\s*\{\s*prepareTextDiagramSources\s*\}/);
  assert.match(textDiagramJs, /export function prepareTextDiagramSources/);
  assert.match(textDiagramJs, /new WeakMap\(\)/);
  assert.match(textDiagramJs, /removeAttribute\('data-processed'\)/);
  assert.match(textDiagramJs, /window\.__skyTextDiagramRenderQueue = currentTask;/);
  assert.match(textDiagramJs, /if \(initial && findInjectedTextDiagramScript\(articleContent\)\)/);
  assert.match(textDiagramJs, /if \(node\.getAttribute\('data-processed'\) \|\| node\.querySelector\('svg'\)\) return null;/);

  const helpers = textDiagramJs.match(
    /const DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR[\s\S]*?function readTextDiagramSelector\(content\)[\s\S]*?\n\}/,
  )?.[0];
  assert.ok(helpers, "应能提取 Text Diagram 1.6.0 辅助函数");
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

  const v16Cases = [
    { name: "1.6.0 data-theme=dark 优先为暗色", dataTheme: "dark", matchesDark: false, expected: true },
    { name: "1.6.0 data-theme=light 覆写暗色选择器", dataTheme: "light", matchesDark: true, expected: false },
    { name: "1.6.0 其他 data-theme 回退选择器命中", dataTheme: "night", matchesDark: true, expected: true },
    { name: "1.6.0 其他 data-theme 回退选择器未命中", dataTheme: "cupcake", matchesDark: false, expected: false },
    { name: "1.6.0 无 data-theme 回退选择器命中", dataTheme: undefined, matchesDark: true, expected: true },
  ];
  for (const testCase of v16Cases) {
    const textContent =
      "const dataTheme = document.documentElement.dataset.theme; const darkModel = dataTheme === 'dark' || (dataTheme !== 'light' && Boolean(document.querySelector('html[class~=dark]'))); mermaid.run({querySelector: 'text-diagram[data-type=mermaid]'});";
    const doc = {
      documentElement: { dataset: testCase.dataTheme ? { theme: testCase.dataTheme } : {} },
      querySelectorAll: () => [{ textContent }],
      querySelector: () => testCase.matchesDark,
    };
    const { pluginMatchedDarkTheme } = runInNewContext(`${helpers}\n({ pluginMatchedDarkTheme })`, { document: doc });
    assert.equal(pluginMatchedDarkTheme(doc), testCase.expected, testCase.name);
  }

  const v152Doc = {
    documentElement: { dataset: { theme: "light" } },
    querySelectorAll: () => [{ textContent: "const darkModel = Boolean(document.querySelector('html[class~=dark]')); mermaid.run({querySelector: 'text-diagram[data-type=mermaid]'});" }],
    querySelector: () => true,
  };
  assert.equal(
    runInNewContext(`${helpers}\npluginMatchedDarkTheme(document)`, { document: v152Doc }),
    true,
    "1.5.2 无 dataset.theme 的注入脚本应保持 dark_class_selector 判定",
  );
  assert.match(textDiagramJs, /mermaid\.run/);
  assert.match(textDiagramJs, /\[data-processed\]/);
  assert.match(textDiagramJs, /rerenderTextDiagramsForTheme\(\)/);
  assert.match(textDiagramJs, /isDarkTextDiagramTheme/);
  assert.match(textDiagramJs, /attributeFilter: \['data-color-scheme', 'data-theme', 'class'\]/);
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
