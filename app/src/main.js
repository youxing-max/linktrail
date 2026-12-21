import "./styles.css";
import qrcode from "qrcode-generator";

const ORIGIN = window.location.origin;
const SHARE_BASE = (window.__LINKTRAIL_SHARE_BASE__ || "https://youxing-max.github.io/linktrail/").replace(/\/?$/, "/");
const OWNED_STORAGE_KEY = "linktrail.owned.v1";
const shareUrlFor = (code) => `${SHARE_BASE}?go=${encodeURIComponent(code)}`;
const numberFormatter = new Intl.NumberFormat("zh-CN");
const COPY_ICON = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="9" height="10"/><path d="M13 7V3H4v10h3"/></svg>';
const OPEN_ICON = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4H4v12h12v-4"/><path d="M11 3h6v6"/><path d="M17 3l-8 8"/></svg>';
const CHART_ICON = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 16h14"/><path d="M5 13V9"/><path d="M9.5 13V5"/><path d="M14 13V7.5"/></svg>';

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

const state = { overview: null, creating: false, refreshing: false, highlightCode: null, owned: loadOwnedLinks(), searchQuery: "" };
let toastTimer = null;
let editingCode = null;
let qrCurrent = null;
let detailCurrentCode = null;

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

function loadOwnedLinks() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(OWNED_STORAGE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && typeof item.code === "string" && typeof item.manageToken === "string" && item.manageToken.length >= 16).slice(0, 80);
  } catch {
    return [];
  }
}

function persistOwnedLinks() {
  try {
    window.localStorage.setItem(OWNED_STORAGE_KEY, JSON.stringify(state.owned));
  } catch {
    // Private browsing can disable storage; management then only lasts for this page session.
  }
}

function rememberOwnedLink(link) {
  if (!link || !link.manageToken) return;
  const record = {
    code: link.code,
    manageToken: link.manageToken,
    title: link.title,
    targetUrl: link.targetUrl,
    expiry: link.expiry || null,
    active: link.active !== false,
    singleUse: Boolean(link.singleUse),
    usedAt: link.usedAt || null,
    createdAt: link.createdAt || new Date().toISOString()
  };
  state.owned = [record, ...state.owned.filter((item) => item.code !== record.code)].slice(0, 80);
  persistOwnedLinks();
}

function updateOwnedRecord(code, patch) {
  state.owned = state.owned.map((item) => item.code === code ? { ...item, ...patch } : item);
  persistOwnedLinks();
}

function forgetOwnedRecord(code) {
  state.owned = state.owned.filter((item) => item.code !== code);
  persistOwnedLinks();
}

async function manageLinkRequest(method, code, token, body = {}) {
  return api("/api/manage-link", { method, body: { code, ...body }, headers: { "X-Link-Manage-Token": token } });
}

function showResult(link) {
  const shortUrl = shareUrlFor(link.code);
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
  const metaItems = [
    el("span", { text: link.isDemo === false ? "管理员链接" : (link.manageToken ? "公开短链 · 可管理" : "公开短链") }),
    el("span", { text: expiryText })
  ];
  if (link.singleUse) metaItems.push(el("span", { text: "一次性 · 首跳后失效" }));
  metaItems.push(el("span", { text: "302 · Edge Redirect" }));
  meta.replaceChildren(...metaItems);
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
  if (link.singleUse) return link.usedAt ? "一次性 · 已用" : link.active ? "一次性 · 待用" : "一次性 · 已停用";
  if (!link.expiresAt) return "公开 · 永久";
  const date = parseIso(link.expiresAt);
  if (!date) return "公开";
  const day = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit" }).format(date);
  return `公开 · 至 ${day}`;
}

function renderLinks(data) {
  const container = $("#links-list");
  container.replaceChildren();
  const activeAll = data.links.filter((link) => link.active);
  const query = state.searchQuery.trim().toLowerCase();
  const active = query ? activeAll.filter((link) => `${link.title} ${link.code} ${link.targetUrl}`.toLowerCase().includes(query)) : activeAll;
  const owners = active.filter((link) => !link.isDemo).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const demos = active.filter((link) => link.isDemo).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  let ordered = [...owners, ...demos];
  if (state.highlightCode) {
    const highlighted = ordered.find((link) => link.code === state.highlightCode);
    if (highlighted) ordered = [highlighted, ...ordered.filter((link) => link.code !== state.highlightCode)];
  }
  const shown = ordered.slice(0, 12);
  $("#links-count").textContent = query ? `${fmt(active.length)} / ${fmt(activeAll.length)} 条` : `${fmt(activeAll.length)} 条`;
  const clearButton = $("#link-search-clear");
  if (clearButton) clearButton.hidden = !query;

  if (shown.length === 0) {
    container.append(el("p", { class: "empty-row", text: activeAll.length === 0 ? "账本还是空的。生成第一条公开短链，它就会出现在这里。" : "没有匹配的生效短链，换个关键词试试。" }));
  }

  shown.forEach((link, index) => {
    const shortPath = `/go/${link.code}`;
    const shortUrl = shareUrlFor(link.code);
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
      showToast(`已复制 ${shortPath} 的公开短链`);
      window.setTimeout(() => {
        copyButton.innerHTML = original;
        copyButton.style.background = "";
        copyButton.style.color = "";
      }, 1400);
    });
    const detailButton = el("button", { type: "button", class: "icon-btn", title: "查看单链数据", "aria-label": `查看 ${shortPath} 数据`, html: CHART_ICON });
    detailButton.addEventListener("click", () => openDetailDialog(link.code));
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
      el("div", { class: "link-actions" }, [detailButton, copyButton, openLink])
    ]);
    container.append(row);
  });

  const foot = $("#links-foot");
  if (query) {
    foot.textContent = `搜索“${state.searchQuery.trim()}”命中 ${fmt(active.length)} 条（共 ${fmt(activeAll.length)} 条生效）。${active.length > shown.length ? `先展示前 ${shown.length} 条。` : ""}`;
  } else if (activeAll.length > shown.length) {
    foot.textContent = `展示 ${shown.length} 条（管理员链接优先 + 最近公开短链），共 ${fmt(activeAll.length)} 条正在生效。公开短链最多同时生效 200 条，过期后自动释放。`;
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

function renderOwnedLinks() {
  const panel = $("#mine-panel");
  const list = $("#owned-list");
  if (!panel || !list) return;
  if (!state.owned.length) {
    panel.hidden = true;
    list.replaceChildren();
    return;
  }
  panel.hidden = false;
  list.replaceChildren();
  const hasOverview = Boolean(state.overview);
  state.owned.forEach((item) => {
    const live = state.overview?.links?.find((link) => link.code === item.code) || null;
    const used = Boolean((live?.singleUse && live?.usedAt) || (item.singleUse && item.usedAt));
    const expired = live
      ? Boolean(!live.active && live.expiresAt && Date.parse(live.expiresAt) <= Date.now())
      : Boolean(item.expiresAt && Date.parse(item.expiresAt) <= Date.now());
    const active = live ? Boolean(live.active) : !expired && item.active !== false;
    const statusText = !hasOverview || !live ? "同步中" : used ? "已使用" : active ? "生效中" : expired ? "已过期" : "已停用";
    const statusOff = !hasOverview || !live ? true : (!active || used);
    const title = live?.title || item.title || item.code;
    const targetUrl = live?.targetUrl || item.targetUrl || "";
    const shortPath = `/go/${item.code}`;
    const expiry = !hasOverview ? "读取中" : !live ? (item.expiresAt ? `至 ${formatDateTimeCST(item.expiresAt)}` : "—") : !live.isDemo ? "长期有效" : !live.expiresAt ? "永久有效" : `至 ${formatDateTimeCST(live.expiresAt)}`;
    const buttons = [];
    const makeButton = (label, className, handler) => {
      const button = el("button", { type: "button", class: `owned-btn${className ? " " + className : ""}`, text: label });
      button.addEventListener("click", () => handler(button));
      buttons.push(button);
    };
    makeButton("数据", "", () => openDetailDialog(item.code));
    if (!used) {
    makeButton("复制短链", "primary", async () => {
      const ok = await copyText(shareUrlFor(item.code));
      showToast(ok ? `已复制 ${shortPath} 的公开短链` : "复制失败，请手动复制。");
    });
    makeButton("二维码 / 海报", "", () => openQrDialog(item.code));
    makeButton("编辑", "", () => openEditDialog(item.code));
    if (expired) {
      makeButton("续期", "", () => openEditDialog(item.code));
    } else {
      makeButton(active ? "暂停" : "启用", "", async (button) => {
        button.disabled = true;
        try {
          const payload = await manageLinkRequest("PATCH", item.code, item.manageToken, { active: !active });
          const liveEntry = state.overview?.links?.find((link) => link.code === item.code);
          if (liveEntry) liveEntry.active = payload.link.active;
          updateOwnedRecord(item.code, { active: payload.link.active });
          renderOwnedLinks();
          showToast(!payload.link.active ? "短链已暂停，边缘快照最多 30 秒内生效。" : "短链已启用。");
          await refreshOverview({ quiet: true });
        } catch (error) {
          button.disabled = false;
          if (error.status === 404) showToast("这条短链已经不存在，可以删除本机记录。");
          else showToast(error.status === 401 || error.status === 403 ? "管理凭据无效，无法操作这条短链。" : `操作失败：${error.message}`);
        }
      });
    }
    }
    makeButton("删除", "danger", async (button) => {
      if (!window.confirm(`确定删除 ${shortPath}？短链会立即失效，它的点击记录也会从账本移除，无法恢复。`)) return;
      button.disabled = true;
      try {
        const result = await manageLinkRequest("DELETE", item.code, item.manageToken);
        forgetOwnedRecord(item.code);
        if (state.overview?.links) {
          const index = state.overview.links.findIndex((link) => link.code === item.code);
          if (index >= 0) state.overview.links.splice(index, 1);
        }
        if (state.highlightCode === item.code) state.highlightCode = null;
        renderOwnedLinks();
        showToast(`已删除 ${shortPath}${result.deletedClicks ? ` 和 ${result.deletedClicks} 条点击记录` : ""}。`);
        await refreshOverview({ quiet: true });
      } catch (error) {
        button.disabled = false;
        if (error.status === 404) {
          forgetOwnedRecord(item.code);
          renderOwnedLinks();
          showToast("这条短链已经不存在，已从本机列表移除。");
        } else {
          showToast(error.status === 401 || error.status === 403 ? "管理凭据无效，无法删除这条短链。" : `删除失败：${error.message}`);
        }
      }
    });
    const card = el("article", { class: `owned-card${statusOff && hasOverview ? " is-paused" : ""}` }, [
      el("div", { class: "owned-top" }, [
        el("div", {}, [el("p", { class: "owned-code", text: shortPath }), el("h3", { class: "owned-title", text: title })]),
        el("span", { class: `owned-status${statusOff ? " is-off" : ""}`, text: statusText })
      ]),
      el("p", { class: "owned-target", text: targetUrl, title: targetUrl }),
      el("div", { class: "owned-meta" }, [
        el("span", { html: `累计点击 <b>${fmt(live?.clicks || 0)}</b>` }),
        el("span", { text: used ? "一次性短链 · 已使用，不可复用" : live?.singleUse || item.singleUse ? `一次性 · ${expiry}` : `有效期 ${expiry}` })
      ]),
      el("div", { class: "owned-actions" }, buttons)
    ]);
    list.append(card);
  });
}

function openEditDialog(code) {
  const item = state.owned.find((entry) => entry.code === code);
  if (!item) return;
  const live = state.overview?.links?.find((link) => link.code === code) || null;
  editingCode = code;
  $("#edit-code").value = code;
  $("#edit-code-label").textContent = `/go/${code}`;
  $("#edit-target").value = live?.targetUrl || item.targetUrl || "";
  $("#edit-title").value = live?.title || item.title || "";
  $("#edit-expiry").value = "keep";
  $("#edit-message").textContent = "";
  const dialog = $("#edit-dialog");
  if (dialog && typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else if (dialog) {
    dialog.setAttribute("open", "");
  }
}

function closeEditDialog() {
  editingCode = null;
  const dialog = $("#edit-dialog");
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
}

function openDetailDialog(code) {
  const overview = state.overview;
  const live = overview?.links?.find((link) => link.code === code);
  if (!overview || !live) {
    showToast("暂时没有这条短链的统计数据，稍后刷新再试。");
    return;
  }
  detailCurrentCode = code;
  const status = live.active ? "生效中" : (live.expiresAt && Date.parse(live.expiresAt) <= Date.now() ? "已过期" : "已停用");
  $("#detail-dialog-title").textContent = live.title || code;
  $("#detail-code").textContent = `/go/${code} · ${status}`;
  $("#detail-target").textContent = live.targetUrl;
  const stats = [
    ["累计点击", fmt(live.clicks)],
    ["今日点击", fmt(live.clicksToday)],
    ["近 7 天", fmt((live.last7 || []).reduce((sum, value) => sum + value, 0))],
    ["最近点击", live.lastClickAt ? formatDateTimeCST(live.lastClickAt) : "暂无"]
  ];
  $("#detail-stats").replaceChildren(...stats.map(([label, value]) => el("div", { class: "detail-stat" }, [el("span", { text: label }), el("strong", { text: value })])));

  const chart = $("#detail-chart");
  chart.replaceChildren();
  const values = live.last7 || new Array(7).fill(0);
  const max = Math.max(1, ...values);
  const dates = overview.series?.map((item) => item.date) || [];
  values.forEach((value, index) => {
    const fill = el("div", { class: "detail-bar-fill" });
    fill.style.height = `${Math.max(2, Math.round((Number(value) / max) * 100))}%`;
    const label = dates[index] ? dates[index].slice(5) : String(index + 1);
    chart.append(el("div", { class: `detail-bar-col${index === 6 ? " is-today" : ""}`, title: `${dates[index] || ""}：${value} 次点击` }, [
      el("span", { class: "detail-bar-value", text: fmt(value) }),
      el("div", { class: "detail-bar-track" }, [fill]),
      el("span", { class: "detail-bar-label", text: index === 6 ? "今天" : label })
    ]));
  });

  const renderDetailRows = (selector, items, labelFor) => {
    const holder = $(selector);
    holder.replaceChildren();
    if (!items || items.length === 0) {
      holder.append(el("p", { class: "detail-empty", text: "还没有相关数据。等下一次点击进来就会出现在这里。" }));
      return;
    }
    items.forEach((item) => holder.append(el("div", { class: "detail-row" }, [el("span", { text: labelFor(item.name) }), el("b", { text: fmt(item.count) })])));
  };
  renderDetailRows("#detail-sources", live.sourcesTop, sourceLabel);
  renderDetailRows("#detail-countries", live.countriesTop, countryLabel);
  const devices = $("#detail-devices");
  devices.replaceChildren();
  if (!live.devices || live.devices.length === 0) {
    devices.append(el("p", { class: "detail-empty", text: "还没有设备类型数据。" }));
  } else {
    live.devices.slice().sort((a, b) => b.count - a.count).forEach((item) => devices.append(el("span", { class: "detail-device" }, [DEVICE_LABELS[item.name] || item.name || "未知", el("b", { text: fmt(item.count) })])));
  }

  const dialog = $("#detail-dialog");
  if (dialog && typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else if (dialog) {
    dialog.setAttribute("open", "");
  }
}

function closeDetailDialog() {
  detailCurrentCode = null;
  const dialog = $("#detail-dialog");
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
}

function wrapCanvasLines(ctx, text, maxWidth, maxLines) {
  const chars = Array.from(String(text || ""));
  const lines = [];
  let current = "";
  for (const ch of chars) {
    if (ctx.measureText(current + ch).width > maxWidth && current) {
      lines.push(current);
      current = ch;
      if (lines.length === maxLines) break;
    } else {
      current += ch;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines) {
    const shown = lines.join("").length;
    if (shown < chars.length) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + "…").width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = last + "…";
    }
  }
  return lines.length ? lines : [""];
}

async function drawSharePoster(canvas, { title, url, clicks, code, qrDataUrl }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#11221d";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(243,239,228,0.1)";
  for (let y = 18; y < H; y += 28) {
    for (let x = 18; x < W; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = "#f0502d";
  ctx.fillRect(64, 61, 38, 4);
  ctx.textAlign = "left";
  ctx.fillStyle = "#f4c95d";
  ctx.font = '700 20px "SF Mono", Menlo, monospace';
  ctx.fillText("LINKTRAIL / SHARE CARD", 120, 71);
  ctx.textAlign = "right";
  ctx.fillStyle = "#bfead7";
  ctx.font = '700 17px "SF Mono", Menlo, monospace';
  ctx.fillText("EDGEONE MAKERS · FREE", W - 64, 71);
  ctx.textAlign = "left";
  ctx.fillStyle = "#f3efe4";
  ctx.font = '900 66px "Songti SC", "STSong", "Noto Serif SC", Georgia, serif';
  const titleLines = wrapCanvasLines(ctx, title, 772, 3);
  let titleY = 178;
  for (const line of titleLines) {
    ctx.fillText(line, 64, titleY);
    titleY += 86;
  }
  ctx.fillStyle = "#f4c95d";
  ctx.font = '700 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText("扫码打开我的短链，点击会记进账本。", 64, Math.min(488, titleY + 26));

  const cardX = 64;
  const cardY = 532;
  const cardW = 772;
  const cardH = 540;
  ctx.fillStyle = "#f0502d";
  ctx.fillRect(cardX + 14, cardY + 14, cardW, cardH);
  ctx.fillStyle = "#fffdf7";
  ctx.fillRect(cardX, cardY, cardW, cardH);

  const qrImg = new Image();
  qrImg.src = qrDataUrl;
  try {
    if (typeof qrImg.decode === "function") await qrImg.decode();
    else await new Promise((resolve) => { qrImg.onload = resolve; qrImg.onerror = resolve; });
  } catch {}
  if (qrImg.naturalWidth > 0) ctx.drawImage(qrImg, cardX + 38, cardY + 44, 360, 360);
  ctx.fillStyle = "#11221d";
  ctx.font = '700 18px "SF Mono", Menlo, monospace';
  ctx.fillText("SCAN TO OPEN", cardX + 40, cardY + 448);
  ctx.fillStyle = "#607168";
  ctx.font = '500 19px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText("微信 / 相机 扫一扫", cardX + 40, cardY + 483);

  const rx = cardX + 438;
  ctx.fillStyle = "#607168";
  ctx.font = '700 18px "SF Mono", Menlo, monospace';
  ctx.fillText("TOTAL CLICKS", rx, cardY + 88);
  ctx.fillStyle = "#11221d";
  ctx.font = '900 108px "Songti SC", "STSong", Georgia, serif';
  ctx.fillText(String(clicks || 0), rx, cardY + 192);
  ctx.fillStyle = "#c93d1e";
  ctx.font = '700 24px "SF Mono", Menlo, monospace';
  ctx.fillText(`/go/${code}`, rx, cardY + 250);
  ctx.fillStyle = "#31453c";
  ctx.font = '600 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText("把每一次点击，记进账本。", rx, cardY + 306);
  ctx.fillStyle = "#607168";
  ctx.font = '500 15px "SF Mono", Menlo, monospace';
  const urlLines = wrapCanvasLines(ctx, url.replace(/^https:\/\//, ""), 292, 4);
  let urlY = cardY + 352;
  for (const line of urlLines) {
    ctx.fillText(line, rx, urlY);
    urlY += 25;
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "#607168";
  ctx.font = '600 16px "SF Mono", Menlo, monospace';
  ctx.fillText("0 台服务器 · 3 层 Serverless", cardX + cardW - 36, cardY + 503);
  ctx.textAlign = "left";
  ctx.fillStyle = "#8fa59a";
  ctx.font = '600 17px "SF Mono", Menlo, monospace';
  ctx.fillText("LINKTRAIL.EDGEONE.RUN", 64, H - 42);
  ctx.textAlign = "right";
  ctx.fillText("点击有迹 · 跳转无声", W - 64, H - 42);
  ctx.textAlign = "left";
}

async function openQrDialog(code) {
  const url = shareUrlFor(code);
  const live = state.overview?.links?.find((link) => link.code === code);
  const owned = state.owned.find((item) => item.code === code);
  const title = live?.title || owned?.title || code;
  const clicks = live?.clicks || 0;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  qrCurrent = {
    code,
    url,
    title,
    clicks,
    svg: qr.createSvgTag({ cellSize: 5, margin: 12, scalable: true, alt: { text: `打开短链 ${url}` }, title: { text: "链迹短链二维码" } }),
    posterReady: false
  };
  $("#qr-holder").innerHTML = qrCurrent.svg;
  $("#qr-url").textContent = url;
  const poster = $("#qr-poster");
  const posterCtx = poster?.getContext("2d");
  if (poster && posterCtx) {
    posterCtx.clearRect(0, 0, poster.width, poster.height);
    posterCtx.fillStyle = "#11221d";
    posterCtx.fillRect(0, 0, poster.width, poster.height);
    posterCtx.fillStyle = "rgba(243,239,228,0.45)";
    posterCtx.font = '600 28px sans-serif';
    posterCtx.textAlign = "center";
    posterCtx.fillText("分享海报生成中…", poster.width / 2, poster.height / 2);
    posterCtx.textAlign = "left";
  }
  const dialog = $("#qr-dialog");
  if (dialog && typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else if (dialog) {
    dialog.setAttribute("open", "");
  }
  try {
    await drawSharePoster(poster, { title, url, clicks, code, qrDataUrl: qr.createDataURL(10, 32) });
    if (qrCurrent && qrCurrent.code === code) qrCurrent.posterReady = true;
  } catch (error) {
    console.error("poster render failed", error);
  }
}

function closeQrDialog() {
  const dialog = $("#qr-dialog");
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
}

function withUtmParams(rawTarget) {
  const source = $("#utm-source")?.value.trim() || "";
  const medium = $("#utm-medium")?.value.trim() || "";
  const campaign = $("#utm-campaign")?.value.trim() || "";
  if (!source && !medium && !campaign) return rawTarget;
  try {
    const url = new URL(rawTarget);
    if (source) url.searchParams.set("utm_source", source);
    if (medium) url.searchParams.set("utm_medium", medium);
    if (campaign) url.searchParams.set("utm_campaign", campaign);
    return url.href;
  } catch {
    return rawTarget;
  }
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
  renderOwnedLinks();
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
  for (const id of ["#utm-source", "#utm-medium", "#utm-campaign"]) $(id).addEventListener("input", () => setFormMessage(""));

  $("#create-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.creating) return;
    const rawTarget = $("#target-url").value.trim();
    const title = $("#link-title").value.trim();
    const code = $("#link-code").value.trim();
    const expiry = $("#link-expiry").value;
    const singleUse = $("#link-single-use").checked;
    if (!rawTarget) {
      setFormMessage("请先填入一条 https 链接，或点上面的例子。");
      $("#target-url").focus();
      return;
    }
    const targetUrl = withUtmParams(rawTarget);
    setFormMessage("");
    setCreating(true);
    try {
      const payload = await api("/api/public-links", { method: "POST", body: { targetUrl, title, code, expiry, singleUse } });
      const link = payload.link;
      rememberOwnedLink(link);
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

  $("#edit-close").addEventListener("click", closeEditDialog);
  $("#edit-cancel").addEventListener("click", closeEditDialog);
  $("#edit-dialog").addEventListener("cancel", () => { editingCode = null; });
  $("#edit-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editingCode) return;
    const item = state.owned.find((entry) => entry.code === editingCode);
    if (!item) { closeEditDialog(); return; }
    const targetInput = $("#edit-target");
    const titleInput = $("#edit-title");
    const expiry = $("#edit-expiry").value;
    const message = $("#edit-message");
    const save = $("#edit-save");
    if (!targetInput.value.trim()) {
      message.textContent = "请填写目标链接，例如 https://example.com/。";
      targetInput.focus();
      return;
    }
    const patch = { targetUrl: targetInput.value.trim(), title: titleInput.value.trim() };
    if (expiry !== "keep") patch.expiry = expiry;
    save.disabled = true;
    message.textContent = "正在保存修改…";
    try {
      const payload = await manageLinkRequest("PATCH", item.code, item.manageToken, patch);
      const updated = payload.link;
      const liveEntry = state.overview?.links?.find((link) => link.code === item.code);
      if (liveEntry) {
        liveEntry.title = updated.title;
        liveEntry.targetUrl = updated.targetUrl;
        liveEntry.expiresAt = updated.expiresAt;
        liveEntry.expiry = updated.expiry;
        liveEntry.active = updated.active;
        liveEntry.usedAt = updated.usedAt || null;
        liveEntry.singleUse = Boolean(updated.singleUse);
      }
      updateOwnedRecord(item.code, { title: updated.title, targetUrl: updated.targetUrl, expiry: updated.expiry, active: updated.active, singleUse: Boolean(updated.singleUse), usedAt: updated.usedAt || null });
      closeEditDialog();
      renderOwnedLinks();
      if (state.highlightCode === item.code) {
        $("#result-title").textContent = updated.title;
        $("#result-target").textContent = updated.targetUrl;
      }
      showToast(updated.active ? "短链已更新，边缘快照最多 30 秒内生效。" : "短链已更新；当前处于停用或已过期状态。");
      await refreshOverview({ quiet: true });
    } catch (error) {
      message.textContent = error.status === 401 || error.status === 403 ? "管理凭据无效，无法保存这条短链。" : (error.message || "保存失败，请稍后再试。");
    } finally {
      if (!save.isConnected) return;
      save.disabled = false;
    }
  });

  $("#qr-close").addEventListener("click", closeQrDialog);
  $("#qr-dialog").addEventListener("close", () => { qrCurrent = null; });
  $("#qr-copy").addEventListener("click", async () => {
    if (!qrCurrent) return;
    const ok = await copyText(qrCurrent.url);
    showToast(ok ? "公开短链已复制。" : "复制失败，请手动选择复制。");
  });
  $("#qr-download-png").addEventListener("click", () => {
    if (!qrCurrent) return;
    if (!qrCurrent.posterReady) {
      showToast("分享海报还在生成中，请稍候再试。");
      return;
    }
    const code = qrCurrent.code;
    $("#qr-poster").toBlob((blob) => {
      if (!blob) {
        showToast("海报导出失败，请重试。");
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `linktrail-${code}-poster.png`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1200);
      showToast("分享海报 PNG 已下载。");
    }, "image/png");
  });
  $("#qr-download").addEventListener("click", () => {
    if (!qrCurrent) return;
    const blob = new Blob([qrCurrent.svg], { type: "image/svg+xml;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `linktrail-${qrCurrent.code}.svg`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    showToast("二维码 SVG 已下载。");
  });

  const searchInput = $("#link-search");
  searchInput.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    if (state.overview) renderLinks(state.overview);
  });
  $("#link-search-clear").addEventListener("click", () => {
    searchInput.value = "";
    state.searchQuery = "";
    if (state.overview) renderLinks(state.overview);
    searchInput.focus();
  });

  $("#detail-close").addEventListener("click", closeDetailDialog);
  $("#detail-close-bottom").addEventListener("click", closeDetailDialog);
  $("#detail-dialog").addEventListener("close", () => { detailCurrentCode = null; });
  $("#detail-copy").addEventListener("click", async () => {
    if (!detailCurrentCode) return;
    const ok = await copyText(shareUrlFor(detailCurrentCode));
    showToast(ok ? "公开短链已复制。" : "复制失败，请手动选择复制。");
  });
  $("#detail-share").addEventListener("click", () => {
    const code = detailCurrentCode;
    closeDetailDialog();
    if (code) openQrDialog(code);
  });

  renderOwnedLinks();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.overview) refreshOverview({ quiet: true });
  });
  window.setInterval(() => {
    if (document.visibilityState === "visible") refreshOverview({ quiet: true });
  }, 30000);

  refreshOverview({ quiet: true });
}

init();
