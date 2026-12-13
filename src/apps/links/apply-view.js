import { readSubscriptionUrls, requestLinkCaptcha, submitLinkApplication } from "./application.js";
import { fillApplySubscriptions, saveApplyFields } from "./application-fields.js";
import {
  fetchOfficialSiteMetadata,
  fetchPublicSiteMetadata,
  formatMetadataFailure,
  hasSiteMetadata,
} from "./catalog.js";
import { LINK_CORE_API } from "./constants.js";
import {
  buildCsrfHeaders,
  buildPluginLinkPayload,
  createTaskSignal,
  formatDate,
  httpError,
  normalizeHttpUrl,
  resolveTaskError,
  responseMessage,
  safeJsonResponse,
  sanitizePlainText,
  stringValue,
} from "./format.js";

export function createLinksApplyController({
  root,
  signal,
  applyDialog,
  capabilities,
  state,
  manualSubmitLabel,
  updateApplyAvatar,
  setText,
}) {
  function canSubmitGuestApplication(type) {
    return (
      type === "add" &&
      !capabilities.canManage &&
      capabilities.status !== "checking" &&
      root.dataset.linkApplicationEnabled === "true"
    );
  }

  function showCaptchaError(message) {
    const error = root.querySelector("[data-apply-captcha-error]");
    const input = root.querySelector('[name="captchaCode"]');
    if (error) {
      error.textContent = message;
      error.hidden = !message;
    }
    if (message) input?.setAttribute("aria-invalid", "true");
    else input?.removeAttribute("aria-invalid");
  }

  async function refreshApplyCaptcha({ preserveError = false } = {}) {
    if (!applyDialog?.open || state.applyComplete || state.applyBusy) return;
    state.captchaAttempted = true;
    state.captchaController?.abort();
    state.captchaId = "";
    const task = createTaskSignal(10000, signal);
    state.captchaController = task.controller;
    const ownsRequest = () =>
      !signal.aborted && !task.controller.signal.aborted && state.captchaController === task.controller;
    const image = root.querySelector("[data-apply-captcha-image]");
    const status = root.querySelector("[data-apply-captcha-status]");
    const input = root.querySelector('[name="captchaCode"]');
    if (input) input.value = "";
    if (image) {
      image.hidden = true;
      image.removeAttribute("src");
    }
    if (!preserveError) showCaptchaError("");
    if (status) status.textContent = "正在加载验证码…";
    try {
      const captcha = await requestLinkCaptcha({ signal: task.signal });
      if (!ownsRequest()) return;
      if (task.isTimedOut()) throw task.timeoutError();
      state.captchaId = captcha.challengeId;
      if (image) {
        image.src = captcha.image;
        image.hidden = false;
      }
      if (status) status.textContent = "";
    } catch (error) {
      if (!ownsRequest()) return;
      const failure = resolveTaskError(error, task);
      if (failure?.name === "AbortError") return;
      if (failure?.type === "link-application-disabled" || failure?.status === 404) {
        root.dataset.linkApplicationEnabled = "false";
        renderApplyCapability();
      } else if (status) {
        status.textContent =
          failure?.name === "TimeoutError"
            ? "验证码加载超时，请点击换一张重试。"
            : "验证码加载失败，请点击换一张重试。";
      }
    } finally {
      task.dispose();
      if (state.captchaController === task.controller) state.captchaController = null;
    }
  }

  function renderApplyReceipt() {
    const form = root.querySelector("[data-link-apply-form]");
    const receipt = root.querySelector("[data-apply-receipt]");
    if (!form || !receipt) return;
    const newlyVisible = state.applyComplete && receipt.hidden;
    form.hidden = state.applyComplete || state.applyDraft;
    const draft = root.querySelector("[data-apply-output]");
    if (draft) draft.hidden = !state.applyDraft;
    receipt.hidden = !state.applyComplete;
    setText(
      "[data-apply-open-label]",
      state.applyComplete ? "查看申请结果" : state.applyDraft ? "继续填写" : "填写申请",
    );
    setText("[data-apply-entry-label]", state.applyComplete ? "查看申请结果" : "申请友链");
    const again = receipt.querySelector("[data-apply-again-label]");
    if (again) again.textContent = state.applyResult === "added" ? "继续添加" : "继续申请";
    if (newlyVisible && applyDialog?.open) receipt.focus({ preventScroll: true });
  }

  function completeApplication(form, values, result) {
    const added = result === "added";
    const copy = {
      title: added ? "友链已添加" : "申请已提交",
      description: added ? "网站资料已保存到友链目录。" : "站长审核通过后，站点会显示在友链目录。",
      name: values.displayName,
      url: values.url,
      time: formatDate(new Date()),
      state: added ? "已添加" : "待审核",
    };
    for (const [field, value] of Object.entries(copy)) setText(`[data-apply-receipt-${field}]`, value);
    state.applyComplete = true;
    state.applyResult = result;
    form.reset();
    renderApplyReceipt();
  }

  function renderApplyCapability() {
    const form = root.querySelector("[data-link-apply-form]");
    const primaryLabel = form?.querySelector("[data-apply-submit-label]");
    const submit = form?.querySelector("[data-apply-submit]");
    const actionHint = form?.querySelector("[data-apply-action-hint]");
    const type = form ? new FormData(form).get("type") || "add" : "add";
    const updating = type === "update";
    const guestApplication = canSubmitGuestApplication(type);
    const adminApplication = capabilities.canManage && !updating;
    const checking = !updating && capabilities.status === "checking";
    if (submit) submit.disabled = state.applyBusy || checking;
    if (primaryLabel) {
      primaryLabel.textContent = updating
        ? "生成更新内容"
        : adminApplication
          ? "直接添加"
          : guestApplication || checking
            ? "提交申请"
            : "生成申请草稿";
    }
    const submission = form?.querySelector("[data-apply-submission]");
    if (submission) submission.dataset.role = guestApplication ? "visitor" : adminApplication ? "admin" : "manual";
    const heading = root.querySelector("[data-apply-dialog-title]");
    if (heading) {
      const resultTitle = state.applyComplete
        ? root.querySelector("[data-apply-receipt-title]")
        : state.applyDraft
          ? root.querySelector("[data-apply-draft-title]")
          : null;
      heading.textContent = resultTitle?.textContent || (updating ? "更新已有友链" : heading.dataset.applyDialogTitle);
    }
    const urlLabel = form?.querySelector("[data-apply-url-label]");
    if (urlLabel) urlLabel.textContent = updating ? "原网站地址" : "网站地址";
    const identify = form?.querySelector("[data-apply-identify]");
    if (identify) {
      identify.hidden = !adminApplication;
      identify.disabled = !adminApplication || state.applyBusy || Boolean(state.identifyController);
    }
    const edit = form?.querySelector("[data-apply-admin-edit]");
    if (edit) edit.hidden = !capabilities.canManage || !updating;
    if (actionHint) {
      actionHint.textContent = checking
        ? "正在确认申请方式"
        : adminApplication
          ? ""
          : guestApplication
            ? "由站长审核"
            : manualSubmitLabel
              ? `生成后前往${manualSubmitLabel}`
              : "生成后可复制保存";
      actionHint.hidden = !actionHint.textContent;
    }
    const switchType = form?.querySelector("[data-apply-switch-type]");
    if (switchType) {
      switchType.dataset.applySwitchType = updating ? "add" : "update";
      switchType.textContent = updating ? "申请新友链" : "更新已有友链";
      switchType.disabled = state.applyBusy;
    }
    for (const [selector, visible] of [
      ["[data-apply-create-fields], [data-apply-intro]", !updating],
      ["[data-apply-update-field]", updating],
      ["[data-apply-guest-field]", guestApplication],
      ["[data-apply-group-field]", adminApplication],
      [
        "[data-apply-email-field]",
        !updating && !adminApplication && (guestApplication || manualSubmitLabel === "提交入口"),
      ],
    ]) {
      for (const field of form?.querySelectorAll(selector) || []) {
        field.hidden = !visible;
        if (field.tagName === "FIELDSET") field.disabled = !visible;
        else for (const input of field.querySelectorAll("input, select, textarea")) input.disabled = !visible;
      }
    }
    updateApplyAvatar();
    if (guestApplication && applyDialog?.open && !state.applyComplete && !state.applyDraft && !state.captchaAttempted) {
      void refreshApplyCaptcha();
    }
  }

  function applyFormValues(form) {
    const data = new FormData(form);
    return {
      type: data.get("type") === "update" ? "update" : "add",
      displayName: stringValue(data.get("displayName")),
      url: stringValue(data.get("url")),
      logo: stringValue(data.get("logo")),
      description: stringValue(data.get("description")),
      groupName: stringValue(data.get("groupName")),
      rssUrl: stringValue(data.get("rssUrl")),
      email: stringValue(data.get("email")),
      updateDescription: stringValue(data.get("updateDescription")),
      backlink: stringValue(data.get("backlink")),
      captchaCode: stringValue(data.get("captchaCode")),
    };
  }

  function validateApplyForm(values, form) {
    if (!normalizeHttpUrl(values.url)) return { field: "url", message: "请填写有效的 HTTP 或 HTTPS 网站地址。" };
    if (values.type === "update") {
      return values.updateDescription ? null : { field: "updateDescription", message: "请填写修改说明。" };
    }
    if (!values.displayName) return { field: "displayName", message: "请填写站点名称。" };
    if (values.logo && !normalizeHttpUrl(values.logo)) {
      return { field: "logo", message: "Logo 必须是有效的 HTTP 或 HTTPS 地址。" };
    }
    if (values.email && form.elements.email?.validity.typeMismatch) {
      return { field: "email", message: "请检查联系邮箱格式。" };
    }
    if (readSubscriptionUrls(values.rssUrl).some((url) => !normalizeHttpUrl(url))) {
      return { field: "rssUrl", message: "每行填写一个有效的 HTTP 或 HTTPS 订阅地址。" };
    }
    if (values.backlink && !normalizeHttpUrl(values.backlink)) {
      return { field: "backlink", message: "反链必须是有效的 HTTP 或 HTTPS 地址。" };
    }
    return null;
  }

  function buildApplyMarkdown(values, { includeEmail = manualSubmitLabel !== "留言板" } = {}) {
    const url = normalizeHttpUrl(values.url) || values.url;
    if (values.type === "update") {
      return ["申请更新友链", "", `- 原网站地址：${url}`, `- 修改说明：${values.updateDescription}`].join("\n");
    }
    const lines = ["申请交换友链", "", `- 网站名称：${values.displayName}`, `- 网站地址：${url}`];
    if (values.logo) lines.push(`- Logo：${normalizeHttpUrl(values.logo)}`);
    if (values.description) lines.push(`- 网站描述：${values.description}`);
    if (values.groupName) {
      const group = Array.from(root.querySelectorAll('[data-link-apply-form] [name="groupName"] option')).find(
        (option) => option.value === values.groupName,
      );
      lines.push(`- 申请分组：${group?.textContent?.trim() || values.groupName}`);
    }
    for (const feedUrl of readSubscriptionUrls(values.rssUrl)) {
      lines.push(`- RSS 链接：${normalizeHttpUrl(feedUrl) || feedUrl}`);
    }
    if (values.backlink) lines.push(`- 反链地址：${normalizeHttpUrl(values.backlink)}`);
    if (includeEmail && values.email) lines.push(`- 联系邮箱：${values.email}`);
    return lines.join("\n");
  }

  function applyStatus(message, type = "info") {
    const status = root.querySelector(state.applyDraft ? "[data-apply-draft-status]" : "[data-apply-status]");
    if (!status) return;
    status.hidden = !message;
    status.dataset.applyTone = type;
    status.textContent = message;
  }

  function applyIdentificationStatus(message = "", type = "info", { invalid = false, busy = false } = {}) {
    const status = root.querySelector("[data-apply-identify-status]");
    if (status) {
      status.hidden = !message;
      status.dataset.applyTone = type;
      status.textContent = message;
    }
    const input = root.querySelector('[data-link-apply-form] [name="url"]');
    if (invalid) input?.setAttribute("aria-invalid", "true");
    else input?.removeAttribute("aria-invalid");
    const button = root.querySelector("[data-apply-identify]");
    if (button) {
      button.disabled = busy;
      button.setAttribute("aria-busy", String(busy));
    }
  }

  function cancelApplyIdentification() {
    state.identifyController?.abort();
    state.identifyController = null;
    applyIdentificationStatus();
  }

  async function identifyApplySite() {
    const form = root.querySelector("[data-link-apply-form]");
    const button = form?.querySelector("[data-apply-identify]");
    if (!form || !button) return;
    const values = applyFormValues(form);
    const url = normalizeHttpUrl(values.url);
    cancelApplyIdentification();
    if (!url) {
      applyIdentificationStatus("请先输入有效的 HTTP 或 HTTPS 网站地址。", "error", { invalid: true });
      form.elements.url?.focus();
      return;
    }
    const task = createTaskSignal(8000, signal);
    state.identifyController = task.controller;
    applyIdentificationStatus("正在识别…", "info", { busy: true });
    const ownsRequest = () =>
      !signal.aborted &&
      !task.controller.signal.aborted &&
      state.identifyController === task.controller &&
      normalizeHttpUrl(form.elements.url?.value) === url;
    try {
      // A capability lookup failure leaves public/manual identification available.
      if (state.capabilityPromise) await state.capabilityPromise.catch(() => {});
      if (!ownsRequest()) return;
      if (task.isTimedOut()) throw task.timeoutError();
      let metadata = null;
      if (capabilities.canManage) {
        metadata = await fetchOfficialSiteMetadata(url, task.signal);
        if (!ownsRequest()) return;
        if (task.isTimedOut()) throw task.timeoutError();
        const status = Number(metadata.detailError?.status || 0);
        if (status === 401 || status === 403) {
          capabilities.canManage = false;
          capabilities.canReadFeed = false;
          capabilities.status = status === 401 ? "guest" : "denied";
          throw metadata.detailError;
        }
      }
      if (!hasSiteMetadata(metadata) && !metadata?.rssUrl) {
        if (task.isTimedOut()) throw task.timeoutError();
        if (metadata && capabilities.canManage && new URL(url).origin !== window.location.origin) {
          throw metadata.detailError || metadata.discoveryError || new Error("未找到站点资料");
        }
        metadata = await fetchPublicSiteMetadata(url, task.signal);
        if (!ownsRequest()) return;
        if (task.isTimedOut()) throw task.timeoutError();
      }
      if (!ownsRequest()) return;
      if (task.isTimedOut()) throw task.timeoutError();
      const assignments = {
        displayName: metadata.title,
        description: metadata.description,
        logo: metadata.logo,
      };
      for (const [name, value] of Object.entries(assignments)) {
        const field = form.elements[name];
        if (field && value && !stringValue(field.value)) field.value = value;
      }
      fillApplySubscriptions(form, metadata.rssUrl);
      saveApplyFields(form);
      if (!hasSiteMetadata(metadata)) {
        applyIdentificationStatus("已找到订阅，请补写网站资料。");
      } else if (metadata.discoveryError) {
        applyIdentificationStatus("已识别网站资料，订阅可手动填写。");
      } else {
        applyIdentificationStatus("识别完成", "success");
      }
    } catch (error) {
      if (!ownsRequest()) return;
      const failure = resolveTaskError(error, task);
      if (failure?.name === "AbortError") return;
      applyIdentificationStatus(`${formatMetadataFailure(failure)}，可重试或手动填写。`, "error");
    } finally {
      task.dispose();
      if (state.identifyController === task.controller) {
        if (!signal.aborted && !ownsRequest()) applyIdentificationStatus();
        state.identifyController = null;
        if (!signal.aborted) {
          button.disabled = false;
          button.setAttribute("aria-busy", "false");
          renderApplyCapability();
        }
      }
    }
  }

  function revealApplyDraft(values) {
    const markdown = buildApplyMarkdown(values);
    const output = root.querySelector("[data-apply-markdown]");
    const outputPanel = root.querySelector("[data-apply-output]");
    const boardPanel = root.querySelector("[data-links-board-draft]");
    const boardOutput = root.querySelector("[data-links-board-markdown]");
    const boardCopy = root.querySelector("[data-links-board-copy]");
    if (output) output.value = markdown;
    state.applyDraft = true;
    setText("[data-apply-draft-title]", values.type === "update" ? "友链更新内容" : "友链申请草稿");
    renderApplyReceipt();
    renderApplyCapability();
    const emailNote = root.querySelector("[data-apply-draft-email-note]");
    if (emailNote) emailNote.hidden = !values.email || manualSubmitLabel === "留言板";
    const fallbackLink = root.querySelector("[data-apply-destination-fallback]");
    if (fallbackLink) fallbackLink.hidden = true;
    if (boardPanel && boardOutput && boardCopy) {
      const boardText = buildApplyMarkdown(values, { includeEmail: false }).slice(0, 8000);
      boardPanel.hidden = !boardText;
      boardOutput.textContent = boardText;
      boardCopy.dataset.linksCopy = boardText;
    }
    applyStatus(manualSubmitLabel ? `复制后到${manualSubmitLabel}提交。` : "可以复制内容，交给站长处理。");
    if (applyDialog?.open) outputPanel?.focus();
  }

  async function submitApplyForm(form) {
    if (state.applyBusy || state.applyComplete || state.applyDraft) return;
    // Capability failures already clear elevated permissions in resolveCapabilities.
    // Continue with the existing public/draft flow instead of rejecting the first submit.
    if (state.capabilityPromise && form.elements.type?.value !== "update") {
      await state.capabilityPromise.catch(() => {});
    }
    if (state.applyBusy || state.applyComplete || state.applyDraft || signal.aborted) return;
    const values = applyFormValues(form);
    const validation = validateApplyForm(values, form);
    if (validation) {
      const input = form.elements.namedItem(validation.field);
      state.applyInvalidField = validation.field;
      input?.setAttribute("aria-invalid", "true");
      const error = form.querySelector(`[data-apply-field-error="${validation.field}"]`);
      if (error) {
        error.textContent = validation.message;
        applyStatus("");
      } else applyStatus(validation.message, "error");
      input?.focus();
      return;
    }
    const guestApplication = canSubmitGuestApplication(values.type);
    if (!guestApplication && (values.type !== "add" || !capabilities.canManage)) {
      revealApplyDraft(values);
      return;
    }
    if (guestApplication && (!state.captchaId || values.captchaCode.length !== 5)) {
      showCaptchaError(state.captchaId ? "请输入图片中的五位字符。" : "请先加载验证码。");
      form.elements.captchaCode?.focus();
      return;
    }
    const button = form.querySelector("[data-apply-submit]");
    state.applyBusy = true;
    if (button) button.disabled = true;
    renderApplyCapability();
    if (guestApplication) {
      applyStatus("正在提交友链申请…");
      const task = createTaskSignal(10000, signal);
      let invalidCaptcha = false;
      try {
        await submitLinkApplication(values, state.captchaId, { signal: task.signal });
        if (signal.aborted || task.controller.signal.aborted) return;
        if (task.isTimedOut()) throw task.timeoutError();
        completeApplication(form, values, "pending");
      } catch (error) {
        if (signal.aborted || task.controller.signal.aborted) return;
        const failure = resolveTaskError(error, task);
        if (failure?.name === "AbortError") return;
        invalidCaptcha = failure?.type === "invalid-link-application-captcha";
        if (invalidCaptcha) {
          applyStatus("");
          showCaptchaError("验证码错误或已过期，请输入新的验证码。");
          if (applyDialog?.open) form.elements.captchaCode?.focus();
        } else if (failure?.type === "link-application-disabled") {
          root.dataset.linkApplicationEnabled = "false";
          revealApplyDraft(values);
        } else {
          applyStatus(
            failure?.name === "TimeoutError"
              ? "提交超时，申请可能已送达，请先确认申请结果后再重试。"
              : failure?.message || "提交失败，请稍后重试。",
            "error",
          );
        }
      } finally {
        task.dispose();
        state.applyBusy = false;
        // Every decoded attempt consumes the challenge, including validation failures.
        state.captchaId = "";
        if (!signal.aborted) {
          if (!state.applyComplete && canSubmitGuestApplication(values.type)) {
            void refreshApplyCaptcha({ preserveError: invalidCaptcha });
          }
          renderApplyCapability();
        }
      }
      return;
    }
    applyStatus("正在添加友链…");
    const adminTask = createTaskSignal(15000, signal);
    try {
      const response = await fetch(LINK_CORE_API, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...buildCsrfHeaders(),
        },
        body: JSON.stringify(buildPluginLinkPayload(values)),
        signal: adminTask.signal,
      });
      if (signal.aborted || adminTask.controller.signal.aborted) return;
      if (adminTask.isTimedOut()) throw adminTask.timeoutError();
      if (!response.ok) throw httpError(response, await responseMessage(response));
      if (!safeJsonResponse(response)) throw httpError(response, "添加友链接口没有返回 JSON");
      const created = await response.json();
      if (signal.aborted || adminTask.controller.signal.aborted) return;
      if (adminTask.isTimedOut()) throw adminTask.timeoutError();
      if (!created?.metadata?.name) throw new Error("未获得新友链的保存结果，请到后台确认。");
      completeApplication(form, values, "added");
    } catch (error) {
      if (signal.aborted || adminTask.controller.signal.aborted) return;
      const failure = resolveTaskError(error, adminTask);
      if (failure?.name === "AbortError") return;
      const status = Number(failure?.status || 0);
      if (status === 401 || status === 403) {
        capabilities.canManage = false;
        capabilities.canReadFeed = false;
        capabilities.status = status === 401 ? "guest" : "denied";
        if (canSubmitGuestApplication(values.type)) applyStatus("权限已变化，请完成验证码后提交申请。");
        else revealApplyDraft(values);
      } else {
        const detail = sanitizePlainText(failure?.message);
        applyStatus(
          failure?.name === "TimeoutError"
            ? "添加友链超时，记录可能已写入，请先到后台确认后再重试。"
            : status === 409
              ? "该网址或友链已经存在，请选择「更新已有友链」。"
              : status >= 500
                ? "链接管理服务暂时异常，请稍后重试。"
                : detail || "友链创建失败，请检查填写内容。",
          "error",
        );
      }
    } finally {
      adminTask.dispose();
      state.applyBusy = false;
      if (!signal.aborted) {
        if (button) button.disabled = false;
        renderApplyCapability();
      }
    }
  }

  return {
    showCaptchaError,
    refreshApplyCaptcha,
    renderApplyReceipt,
    renderApplyCapability,
    applyStatus,
    cancelApplyIdentification,
    identifyApplySite,
    submitApplyForm,
  };
}
