import "./styles.css";

const ORIGIN = window.location.origin;
const numberFormatter = new Intl.NumberFormat("zh-CN");
const COPY_ICON = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="9" height="10"/><path d="M13 7V3H4v10h3"/></svg>';
const OPEN_ICON = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4H4v12h12v-4"/><path d="M11 3h6v6"/><path d="M17 3l-8 8"/></svg>';

const DEVICE_LABELS = { mobile: "手机", desktop: "桌面", tablet: "平板", bot: "机器人", unknown: "未知" };
const COUNTRY_LABELS = {
  CN: "中国大陆", HK: "中国香港", MO: "中国澳门", TW: "中国台湾", SG: "新加坡", US: "美国", JP: "日本", KR: "韩国", GB: "英国", DE: "德国", FR: "法国", CA: "加拿大", AU: "澳大利亚", MY: "马来西亚", TH: "泰国", VN: "越南", OTHER: "其他", UNKNOWN: "未知"
};

const $ = (selector) => document.querySelector(selector);
const fmt = (value) => numberFormatter.format(Number(value) || 0);
const el = (tag, props = {}, children = []) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "html") node.innerHTML = value;
    else if (key === "style") Object.assign(node.style, value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
};

const state = { overview: null, creating: false, refreshing: false, highlightCode: null };
let toastTimer = null;

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2700);
}

function setStatus(kind, text) {
  const chip = $("#hero-status");
  chip.classList.toggle("is-online", kind === "online");
  chip.classList.toggle("is-error", kind === "error");
  $("#status-label").textContent = text;
}

function parseIso(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

function formatClockCST(value) {
  const date = parseIso(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date);
}

function formatDateTimeCST(value) {
  const date = parseIso(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

function formatTodayCST(value) {
  const date = parseIso(value) || new Date();
  const parts = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${get("month")}/${get("day")} ${get("weekday")}`;
}

function timeAgo(value) {
  const date = parseIso(value);
  if (!date) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 10) return "刚刚";
  if (seconds < 60) return `${seconds} 秒前`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function sourceLabel(source) {
  return !source || source === "direct" ? "直接访问" : source;
}

function countryLabel(code) {
  return COUNTRY_LABELS[String(code || "").toUpperCase()] || code || "未知";
}

async function api(path, options = {}) {
  const { method = "GET", body, headers = {} } = options;
  const response = await fetch(path, {
    method,
    cache: "no-store",
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = new Error(payload?.message || `请求没有成功（HTTP ${response.status}）`);
    error.code = payload?.error || "HTTP_" + response.status;
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the selection-based fallback.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function setFormMessage(message, kind = "error") {
  const node = $("#form-message");
  node.textContent = message || "";
  node.classList.toggle("is-success", kind === "success");
}

function setCreating(loading) {
  state.creating = loading;
  const button = $("#create-submit");
  button.disabled = loading;
  button.classList.toggle("is-loading", loading);
  $(".btn-label", button).textContent = loading ? "正在写入账本…" : "生成我的短链";
  button.querySelector(".btn-arrow").textContent = loading ? "↻" : "→";
}

function showResult(link) {
  const shortUrl = `${ORIGIN}/go/${link.code}`;
  $("#result-empty").hidden = true;
  $("#result-content").hidden = false;
  $("#result-title").textContent = link.title;
  $("#result-url").textContent = shortUrl;
  $("#copy-result").textContent = "复制短链";
  $("#copy-result").classList.remove("is-copied");
  $("#copy-result").dataset.url = shortUrl;
  $("#result-target").textContent = link.targetUrl;
  const meta = $("#result-meta");
  const expiryText = link.expiresAt ? `有效至 ${formatDateTimeCST(link.expiresAt)}` : "永久有效";
  meta.replaceChildren(
    el("span", { text: link.isDemo === false ? "管理员链接" : "公开短链" }),
    el("span", { text: expiryText }),
    el("span", { text: "302 · Edge Redirect" })
  );
  const open = $("#result-open");
  open.href = syntacticallySafeGoUrl(link.code);
  open.target = "_blank";
  open.rel = "noopener";
}

function syntacticallySafeGoUrl(code) {
  return `/go/${encodeURIComponent(code)}`;
}

function renderChart(series) {
  const container = $("#bar-chart");
  container.replaceChildren();
  const values = series.map((item) => Number(item.clicks) || 0);
  const max = Math.max(1, ...values);
  series.forEach((item, index) => {
    const isToday = index === series.length - 1;
    const value = values[index];
    const ratio = value === 0 ? 0.035 : Math.max(0.08, value / max);
    const fill = el("div", { class: "bar-fill" });
    fill.style.height = `${Math.round(ratio * 100)}%`;
    const track = el("div", { class: "bar-track" }, [fill]);
    const column = el("div", { class: `bar-column${isToday ? " is-today" : ""}`, title: `${item.date}：${fmt(value)} 次点击`, "aria-label": `${item.date} ${value} 次点击` }, [
      el("span", { class: "bar-value", text: fmt(value) }),
      track,
      el("span", { class: "bar-label", text: isToday ? "今天" : item.date.slice(5) })
    ]);
    container.append(column);
  });
  $("#chart-total").textContent = fmt(values.reduce((sum, value) => sum + value, 0));
}

function renderSources(sources) {
  const container = $("#sources-list");
  container.replaceChildren();
  if (!sources || sources.length === 0) {
    container.append(el("p", { class: "empty-inline", text: "还没有来源数据。第一笔点击进来后，这里会按来源域名排出前三名。" }));
    return;
  }
  const max = Math.max(1, ...sources.map((item) => item.count));
  for (const item of sources) {
    const fill = el("span");
    fill.style.setProperty("--w", `${Math.max(6, Math.round((item.count / max) * 100))}%`);
    container.append(el("div", { class: "rank-row", title: `${sourceLabel(item.name)}：${fmt(item.count)} 次点击` }, [
      el("span", { class: "rank-name", text: sourceLabel(item.name) }),
      el("div", { class: "rank-bar" }, [fill]),
      el("span", { class: "rank-count", text: fmt(item.count) })
    ]));
  }
}

function renderDevices(devices) {
  const container = $("#device-strip");
  container.replaceChildren();
  const order = ["mobile", "desktop", "tablet", "bot", "unknown"];
  const map = new Map((devices || []).map((item) => [item.name, item.count]));
  if (!devices || devices.length === 0) {
    container.append(el("span", { class: "device-chip", text: "暂无设备数据" }));
    return;
  }
  for (const key of order) {
    if (!map.has(key)) continue;
    container.append(el("span", { class: "device-chip" }, [DEVICE_LABELS[key] || key, el("span", { text: fmt(map.get(key)) })]));
  }
}

function linkBadge(link) {
  if (!link.isDemo) return "管理员";
  if (!link.expiresAt) return "公开 · 永久";
  const date = parseIso(link.expiresAt);
  if (!date) return "公开";
  const day = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit" }).format(date);
  return `公开 · 至 ${day}`;
}

function renderLinks(data) {
  const container = $("#links-list");
  container.replaceChildren();
  const active = data.links.filter((link) => link.active);
  const owners = active.filter((link) => !link.isDemo).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const demos = active.filter((link) => link.isDemo).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  let ordered = [...owners, ...demos];
  if (state.highlightCode) {
    const highlighted = ordered.find((link) => link.code === state.highlightCode);
    if (highlighted) ordered = [highlighted, ...ordered.filter((link) => link.code !== state.highlightCode)];
  }
  const shown = ordered.slice(0, 12);
  $("#links-count").textContent = `${fmt(active.length)} 条`;

  if (shown.length === 0) {
    container.append(el("p", { class: "empty-row", text: "账本还是空的。生成第一条公开短链，它就会出现在这里。" }));
  }

  shown.forEach((link, index) => {
    const shortPath = `/go/${link.code}`;
    const shortUrl = `${ORIGIN}${shortPath}`;
    const max = Math.max(1, ...link.last7);
    const spark = el("div", { class: "link-spark", "aria-hidden": "true" }, link.last7.map((value) => {
      const bar = el("i");
      bar.style.setProperty("--v", String(value === 0 ? 0.06 : Math.max(0.12, value / max)));
      return bar;
    }));
    const copyButton = el("button", {
      type: "button",
      class: "icon-btn",
      title: "复制短链",
      "aria-label": `复制 ${shortPath} 短链`,
      html: COPY_ICON
    });
    copyButton.addEventListener("click", async () => {
      const ok = await copyText(shortUrl);
      if (!ok) {
        showToast("复制失败，请手动选择短链复制。");
        return;
      }
      const original = COPY_ICON;
      copyButton.innerHTML = '<span aria-hidden="true">✓</span>';
      copyButton.style.background = "#087a58";
      copyButton.style.color = "#fff";
      showToast(`已复制 ${shortPath}`);
      window.setTimeout(() => {
        copyButton.innerHTML = original;
        copyButton.style.background = "";
        copyButton.style.color = "";
      }, 1400);
    });
    const openLink = el("a", { class: "icon-btn", href: syntacticallySafeGoUrl(link.code), target: "_blank", rel: "noopener", title: "打开短链", "aria-label": `打开 ${shortPath}`, html: OPEN_ICON });
    const row = el("div", { class: `link-row${link.code === state.highlightCode ? " is-highlight" : ""}` }, [
      el("span", { class: "link-index", text: String(index + 1).padStart(2, "0") }),
      el("div", { class: "link-main" }, [
        el("strong", { class: "link-title", text: link.title, title: link.title }),
        el("div", { class: "link-path" }, [shortPath, el("span", { class: "link-badge", text: linkBadge(link) })])
      ]),
      el("span", { class: "link-target", text: link.targetUrl.replace(/^https:\/\//, ""), title: link.targetUrl }),
      spark,
      el("div", { class: "link-clicks" }, [el("strong", { text: fmt(link.clicks) }), el("small", { text: "累计点击" })]),
      el("div", { class: "link-actions" }, [copyButton, openLink])
    ]);
    container.append(row);
  });

  const foot = $("#links-foot");
  if (active.length > shown.length) {
    foot.textContent = `展示 ${shown.length} 条（管理员链接优先 + 最近公开短链），共 ${fmt(active.length)} 条正在生效。公开短链最多同时生效 200 条，过期后自动释放。`;
  } else {
    foot.textContent = "管理员链接优先展示，随后是最近创建的公开短链；公开短链到期或过期后自动释放。";
  }
}

function renderRecent(clicks) {
  const list = $("#recent-clicks");
  list.replaceChildren();
  if (!clicks || clicks.length === 0) {
    list.append(el("li", { class: "empty-stream", text: "还没有点击记录。打开名录里的任意一条短链，第一笔就会出现在这里。" }));
    return;
  }
  clicks.forEach((click, index) => {
    const fullTime = formatDateTimeCST(click.clickedAt);
    list.append(el("li", { class: "click-item" }, [
      el("span", { class: "click-dot", text: String(index + 1).padStart(2, "0"), "aria-hidden": "true" }),
      el("div", { class: "click-main" }, [
        el("div", { class: "click-top" }, [
          el("strong", { text: click.title, title: click.title }),
          el("time", { datetime: click.clickedAt, text: formatClockCST(click.clickedAt), title: `${fullTime}（北京时间）` })
        ]),
        el("div", { class: "click-meta" }, [
          el("b", { text: `/go/${click.code}` }),
          el("span", { text: sourceLabel(click.source), title: "来源域名" }),
          el("span", { text: countryLabel(click.country), title: "访问地区" }),
          el("span", { text: DEVICE_LABELS[click.device] || "未知", title: "设备类型" })
        ])
      ])
    ]));
  });
}

function renderOverview(data) {
  const { totals } = data;
  const ownerCount = data.links.filter((link) => link.active && !link.isDemo).length;
  const setText = (selector, value) => { $(selector).textContent = value; };
  setText("#receipt-total", fmt(totals.totalClicks));
  setText("#receipt-today", fmt(totals.todayClicks));
  setText("#receipt-links", fmt(totals.activeLinks));
  setText("#receipt-last", totals.lastClickAt ? timeAgo(totals.lastClickAt) : "等第一笔点击");
  setText("#stat-total", fmt(totals.totalClicks));
  setText("#stat-today", fmt(totals.todayClicks));
  setText("#stat-week", fmt(totals.sevenDayClicks));
  setText("#stat-links", fmt(totals.activeLinks));
  setText("#stat-demo-links", fmt(totals.publicLinks ?? totals.demoLinks));
  setText("#stat-owner-links", fmt(ownerCount));
  setText("#stat-date", formatTodayCST(data.generatedAt));
  renderChart(data.series);
  renderSources(data.sourcesTop);
  renderDevices(data.devices);
  renderLinks(data);
  renderRecent(data.recentClicks);
  const updated = $("#updated-at");
  updated.textContent = `更新于 ${formatClockCST(data.generatedAt)} · 北京时间`;
  updated.title = `服务端生成时间：${data.generatedAt}`;
}

async function refreshOverview({ quiet = false } = {}) {
  if (state.refreshing) return;
  state.refreshing = true;
  const refreshButton = $("#refresh-btn");
  if (!quiet) refreshButton.classList.add("is-spinning");
  try {
    const data = await api("/api/overview");
    state.overview = data;
    renderOverview(data);
    setStatus("online", `账本在线 · ${fmt(data.totals.totalClicks)} 次点击`);
  } catch (error) {
    setStatus("error", "账本暂时离线");
    if (!state.overview) {
      $("#updated-at").textContent = "暂时读不到账本，请稍后刷新";
      $("#sources-list").replaceChildren(el("p", { class: "empty-inline", text: "账本接口暂时不可用，稍后点「刷新账本」再试。" }));
      $("#links-list").replaceChildren(el("p", { class: "empty-row", text: "暂时读不到短链名录，请稍后刷新。" }));
      $("#recent-clicks").replaceChildren(el("li", { class: "empty-stream", text: "暂时读不到点击流，请稍后刷新。" }));
    }
    if (!quiet) showToast(`刷新失败：${error.message}`);
  } finally {
    state.refreshing = false;
    refreshButton.classList.remove("is-spinning");
  }
}

function init() {
  document.querySelectorAll(".preset-chip").forEach((chip) => {
    if (chip.dataset.url?.includes("{{ORIGIN}}")) chip.dataset.url = chip.dataset.url.replace("{{ORIGIN}}", ORIGIN);
    chip.addEventListener("click", () => {
      $("#target-url").value = chip.dataset.url || "";
      $("#link-title").value = chip.dataset.title || "";
      setFormMessage(`已填入「${chip.textContent}」，可再改标题或后缀，然后点生成。`, "success");
      $("#create-submit").focus({ preventScroll: true });
    });
  });

  $("#target-url").addEventListener("input", () => setFormMessage(""));
  $("#link-title").addEventListener("input", () => setFormMessage(""));
  $("#link-code").addEventListener("input", () => setFormMessage(""));
  $("#link-expiry").addEventListener("change", () => setFormMessage(""));

  $("#create-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.creating) return;
    const targetUrl = $("#target-url").value.trim();
    const title = $("#link-title").value.trim();
    const code = $("#link-code").value.trim();
    const expiry = $("#link-expiry").value;
    if (!targetUrl) {
      setFormMessage("请先填入一条 https 链接，或点上面的例子。");
      $("#target-url").focus();
      return;
    }
    setFormMessage("");
    setCreating(true);
    try {
      const payload = await api("/api/public-links", { method: "POST", body: { targetUrl, title, code, expiry } });
      const link = payload.link;
      state.highlightCode = link.code;
      showResult(link);
      $("#create-form").reset();
      setFormMessage("短链已生成，并写入账本。", "success");
      showToast("短链已生成，点开它记下第一笔。");
      await refreshOverview({ quiet: true });
    } catch (error) {
      setFormMessage(error.message || "生成失败，请稍后再试。");
    } finally {
      setCreating(false);
    }
  });

  $("#copy-result").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const url = button.dataset.url || $("#result-url").textContent;
    const ok = await copyText(url);
    if (!ok) {
      showToast("复制失败，请手动选择短链复制。");
      return;
    }
    button.textContent = "已复制 ✓";
    button.classList.add("is-copied");
    showToast("短链已复制，去分享吧。");
    window.setTimeout(() => {
      button.textContent = "复制短链";
      button.classList.remove("is-copied");
    }, 1800);
  });

  $("#result-again").addEventListener("click", () => {
    $("#result-content").hidden = true;
    $("#result-empty").hidden = false;
    $("#create-form").reset();
    setFormMessage("");
    $("#create")?.scrollIntoView({ behavior: "smooth", block: "start" });
    $("#target-url").focus({ preventScroll: true });
  });

  $("#refresh-btn").addEventListener("click", async () => {
    await refreshOverview({ quiet: false });
    if (state.overview) showToast("账本已刷新到最新。");
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.overview) refreshOverview({ quiet: true });
  });
  window.setInterval(() => {
    if (document.visibilityState === "visible") refreshOverview({ quiet: true });
  }, 30000);

  refreshOverview({ quiet: true });
}

init();
