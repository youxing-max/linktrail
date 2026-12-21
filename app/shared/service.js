import {
  CLAIM_PREFIX,
  CLICK_PREFIX,
  CODE_ALPHABET,
  CODE_RE,
  HEALTH_KEY,
  LINK_PREFIX,
  PUBLIC_EXPIRY_OPTIONS,
  PUBLIC_LINK_LIMIT,
  STORE_NAME,
  TZ_OFFSET_MS,
  VERSION
} from "./constants.js";
import {
  AppError,
  normalizeCountry,
  normalizeDevice,
  normalizeSource,
  normalizeTitle,
  validateCode,
  validatePublicExpiry,
  validateTargetUrl
} from "./validation.js";
import { randomBytes } from "./random.js";
import { hashManageToken, isManageTokenValid } from "./manage.js";


export function cstDateKey(ms) {
  return new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 10);
}

export function lastNDays(nowMs, count = 7) {
  const shifted = nowMs + TZ_OFFSET_MS;
  const endOfToday = Math.floor(shifted / 86400000) * 86400000;
  const days = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    days.push(new Date(endOfToday - i * 86400000).toISOString().slice(0, 10));
  }
  return days;
}

export function isLinkActive(link, nowMs) {
  if (!link || link.active === false || link.usedAt) return false;
  if (!link.expiresAt) return true;
  const expires = Date.parse(link.expiresAt);
  return Number.isFinite(expires) && expires > nowMs;
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function sortEntriesDescending(object) {
  return Object.entries(object)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));
}

export { STORE_NAME };

export class LinkTrailService {
  constructor(store, options = {}) {
    this.store = store;
    this.now = options.now || (() => Date.now());
    this.randomHex = options.randomHex || ((bytes) => randomBytes(bytes));
    this.randomCode = options.randomCode || ((length = 6) => this._randomCode(length));
  }

  _randomCode(length = 6) {
    const values = new Uint8Array(length);
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(values);
    } else {
      for (let i = 0; i < length; i += 1) values[i] = Math.floor(Math.random() * 256);
    }
    let out = "";
    for (const value of values) out += CODE_ALPHABET[value % CODE_ALPHABET.length];
    return out;
  }

  _linkKey(code) {
    return `${LINK_PREFIX}${code}.json`;
  }

  async _getLink(code) {
    if (!CODE_RE.test(code)) return null;
    const value = await this.store.get(this._linkKey(code), { type: "json", consistency: "strong" });
    return value && typeof value === "object" ? value : null;
  }

  async listLinks() {
    const listed = await this.store.list({ prefix: LINK_PREFIX, consistency: "strong" });
    const keys = (listed?.blobs || []).map((blob) => blob.key).filter((key) => key.endsWith(".json"));
    const values = await mapLimit(keys, 12, (key) =>
      this.store.get(key, { type: "json", consistency: "strong" }).catch(() => null)
    );
    return values.filter((value) => value && typeof value === "object" && typeof value.code === "string");
  }

  async resolve(rawCode) {
    const code = String(rawCode || "").toLowerCase();
    if (!CODE_RE.test(code)) return null;
    const link = await this._getLink(code);
    return isLinkActive(link, this.now()) ? link : null;
  }

  async createLink(input) {
    // Public links are created without an account. Admin-owned links pass isDemo: false.
    const isDemo = input.isDemo !== false;
    const targetUrl = validateTargetUrl(input.targetUrl);
    let fallback = "未命名短链";
    try {
      fallback = new URL(targetUrl).hostname;
    } catch {}
    const title = normalizeTitle(input.title, fallback);
    const requestedCode = validateCode(input.code);
    const expiry = isDemo ? validatePublicExpiry(input.expiry) : "never";
    const nowMs = this.now();

    let linksBefore = null;
    if (isDemo) {
      linksBefore = await this.listLinks();
      const expired = linksBefore.filter((link) => link.isDemo && !isLinkActive(link, nowMs));
      if (expired.length > 0) {
        await Promise.allSettled(expired.map((link) => this.store.delete(this._linkKey(link.code))));
      }
      const activePublic = linksBefore.filter((link) => link.isDemo && isLinkActive(link, nowMs));
      if (activePublic.length >= PUBLIC_LINK_LIMIT) {
        throw new AppError(
          "PUBLIC_LIMIT_REACHED",
          `公开短链名额已满（${PUBLIC_LINK_LIMIT} 条，过期后自动释放）。已有短链仍可访问，管理员链接不受此限制。`,
          409
        );
      }
    }

    let code = requestedCode;
    if (code) {
      const existingBefore = linksBefore?.some((link) => link.code === code);
      const existing = existingBefore ? true : Boolean(await this._getLink(code));
      if (existing) {
        throw new AppError("CODE_TAKEN", `后缀 “${code}” 已经被使用，换一个试试。`, 409);
      }
    } else {
      let chosen = null;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = this.randomCode();
        const inMemory = linksBefore?.some((link) => link.code === candidate);
        if (inMemory) continue;
        const existing = await this._getLink(candidate);
        if (!existing) {
          chosen = candidate;
          break;
        }
      }
      if (!chosen) {
        throw new AppError("CODE_GENERATION_FAILED", "短链后缀生成失败，请再试一次。", 500);
      }
      code = chosen;
    }

    const ttl = isDemo ? PUBLIC_EXPIRY_OPTIONS[expiry] : null;
    const manageToken = randomBytes(18);
    const link = {
      version: 1,
      code,
      targetUrl,
      title,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: ttl === null ? null : new Date(nowMs + ttl).toISOString(),
      expiry,
      active: true,
      isDemo,
      singleUse: Boolean(input.singleUse),
      usedAt: null,
      manageTokenHash: hashManageToken(manageToken)
    };

    try {
      await this.store.setJSON(this._linkKey(code), link, {
        onlyIfNew: true,
        cacheControl: "no-store"
      });
    } catch (error) {
      if (error?.code === "PRECONDITION_FAILED") {
        throw new AppError("CODE_TAKEN", `后缀 “${code}” 刚刚被使用了，请换一个再试。`, 409);
      }
      throw error;
    }
    // Return the raw credential to the creator exactly once. Only its SHA-256 hash is stored.
    return { ...link, manageToken };
  }

  async _requireOwnedLink(rawCode, manageToken) {
    const code = validateCode(rawCode);
    if (!code) throw new AppError("INVALID_CODE", "请提供要管理的短链后缀。", 400);
    const existing = await this._getLink(code);
    if (!existing) throw new AppError("LINK_NOT_FOUND", "这条短链不存在，可能已经被删除。", 404);
    if (!isManageTokenValid(existing.manageTokenHash, manageToken)) {
      throw new AppError("MANAGE_FORBIDDEN", "管理凭据无效；只能管理创建时拿到凭据的公开短链。", 403);
    }
    return { code, existing };
  }

  async updateLink(rawCode, patch = {}) {
    const code = validateCode(rawCode);
    if (!code) throw new AppError("INVALID_CODE", "请提供要修改的短链后缀。", 400);
    const existing = await this._getLink(code);
    if (!existing) throw new AppError("LINK_NOT_FOUND", "这条短链不存在。", 404);
    const next = { ...existing };
    if (patch.targetUrl !== undefined) {
      next.targetUrl = validateTargetUrl(patch.targetUrl);
    }
    if (patch.title !== undefined) next.title = normalizeTitle(patch.title, existing.title || code);
    if (patch.active !== undefined) next.active = Boolean(patch.active);
    if (patch.active !== undefined && Boolean(patch.active) && existing.singleUse && existing.usedAt) {
      throw new AppError("SINGLE_USE_SPENT", "一次性短链已经使用，不能重新启用，请新建一条。", 409);
    }
    next.updatedAt = new Date(this.now()).toISOString();
    await this.store.setJSON(this._linkKey(code), next, { onlyIfNew: false, cacheControl: "no-store" });
    return next;
  }

  async updateOwnedLink(rawCode, manageToken, patch = {}) {
    const { code, existing } = await this._requireOwnedLink(rawCode, manageToken);
    const next = { ...existing };
    let changed = false;
    if (patch.targetUrl !== undefined) {
      next.targetUrl = validateTargetUrl(patch.targetUrl);
      changed = true;
    }
    if (patch.title !== undefined) {
      next.title = normalizeTitle(patch.title, existing.title || code);
      changed = true;
    }
    if (patch.active !== undefined) {
      next.active = Boolean(patch.active);
      changed = true;
    }
    if (patch.expiry !== undefined) {
      const expiry = validatePublicExpiry(patch.expiry);
      const ttl = PUBLIC_EXPIRY_OPTIONS[expiry];
      next.expiry = expiry;
      next.expiresAt = ttl === null ? null : new Date(this.now() + ttl).toISOString();
      changed = true;
    }
    if (!changed) throw new AppError("NO_CHANGES", "请至少修改目标链接、标题、有效期或启用状态中的一项。", 400);
    if (patch.active !== undefined && Boolean(patch.active) && existing.singleUse && existing.usedAt) {
      throw new AppError("SINGLE_USE_SPENT", "一次性短链已经使用，不能重新启用，请新建一条。", 409);
    }
    next.updatedAt = new Date(this.now()).toISOString();
    await this.store.setJSON(this._linkKey(code), next, { onlyIfNew: false, cacheControl: "no-store" });
    return next;
  }

  async deleteLinkByCode(rawCode) {
    const code = validateCode(rawCode);
    if (!code) throw new AppError("INVALID_CODE", "请提供要删除的短链后缀。", 400);
    const existing = await this._getLink(code);
    if (!existing) throw new AppError("LINK_NOT_FOUND", "这条短链不存在，可能已经被删除。", 404);
    await this.store.delete(this._linkKey(code));
    try { await this.store.delete(`${CLAIM_PREFIX}${code}.json`); } catch {}
    let deletedClicks = 0;
    try {
      const listed = await this.store.list({ prefix: `${CLICK_PREFIX}${code}/`, consistency: "strong" });
      const keys = (listed?.blobs || []).map((blob) => blob.key).filter((key) => key.endsWith(".json"));
      const results = await Promise.allSettled(keys.map((key) => this.store.delete(key)));
      deletedClicks = results.filter((entry) => entry.status === "fulfilled").length;
    } catch {
      // The link itself is already gone; orphaned click objects are ignored by the ledger and can be swept later.
    }
    return { code, deleted: true, deletedClicks };
  }

  async deleteOwnedLink(rawCode, manageToken) {
    const { code } = await this._requireOwnedLink(rawCode, manageToken);
    return this.deleteLinkByCode(code);
  }

  async consumeSingleUseLink(rawCode) {
    const code = validateCode(rawCode);
    if (!code) return { allowed: false, reason: "unavailable" };
    const link = await this._getLink(code);
    const nowMs = this.now();
    if (!link || !link.singleUse || !isLinkActive(link, nowMs)) return { allowed: false, reason: "unavailable" };
    const claimKey = `${CLAIM_PREFIX}${code}.json`;
    const claimedAt = new Date(nowMs).toISOString();
    try {
      await this.store.setJSON(claimKey, { version: 1, code, claimedAt }, { onlyIfNew: true, cacheControl: "no-store" });
    } catch (error) {
      if (error?.code === "PRECONDITION_FAILED") return { allowed: false, reason: "used" };
      throw error;
    }
    try {
      await this.store.setJSON(this._linkKey(code), { ...link, usedAt: claimedAt }, { onlyIfNew: false, cacheControl: "no-store" });
    } catch {
      // The atomic claim already blocks every later visitor; the link snapshot will be refreshed on TTL.
    }
    return { allowed: true, code, claimedAt };
  }

  async recordClick({ code: rawCode, source, country, device }) {
    const code = String(rawCode || "").toLowerCase();
    if (!CODE_RE.test(code)) return null;
    const link = await this._getLink(code);
    const nowMs = this.now();
    // A consumed single-use link is deliberately allowed to write the one click that consumed it.
    const armed = Boolean(link && link.active !== false && (!link.expiresAt || Date.parse(link.expiresAt) > nowMs));
    const allowedClick = link?.singleUse ? (Boolean(link.usedAt) && armed) : isLinkActive(link, nowMs);
    if (!allowedClick) return null;

    const event = {
      version: 1,
      code,
      clickedAt: new Date(nowMs).toISOString(),
      source: normalizeSource(source),
      country: normalizeCountry(country),
      device: normalizeDevice(device)
    };
    const day = cstDateKey(nowMs);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const key = `${CLICK_PREFIX}${code}/${day}/${nowMs}-${this.randomHex(4)}.json`;
      try {
        await this.store.setJSON(key, event, { onlyIfNew: true, cacheControl: "no-store" });
        return event;
      } catch (error) {
        if (error?.code !== "PRECONDITION_FAILED") throw error;
      }
    }
    throw new Error("Unable to allocate a unique click event key.");
  }

  async getSnapshot() {
    const links = await this.listLinks();
    const nowMs = this.now();
    const active = {};
    for (const link of links) {
      if (!isLinkActive(link, nowMs)) continue;
      active[link.code] = {
        u: link.targetUrl,
        t: link.title || "",
        e: link.expiresAt ? Date.parse(link.expiresAt) || 0 : 0,
        s: link.singleUse ? 1 : 0
      };
    }
    return {
      v: 1,
      generatedAt: new Date(nowMs).toISOString(),
      links: active
    };
  }

  async getOverview() {
    const nowMs = this.now();
    const links = await this.listLinks();
    const listedClicks = await this.store.list({ prefix: CLICK_PREFIX, consistency: "strong" });
    const clickKeys = (listedClicks?.blobs || [])
      .map((blob) => blob.key)
      .filter((key) => key.endsWith(".json"));
    const events = (
      await mapLimit(clickKeys, 16, (key) =>
        this.store.get(key, { type: "json", consistency: "strong" }).catch(() => null)
      )
    ).filter((event) => event && typeof event === "object" && typeof event.code === "string");

    const dayList = lastNDays(nowMs, 7);
    const dayIndex = new Map(dayList.map((day, index) => [day, index]));
    const today = cstDateKey(nowMs);
    const series = dayList.map((date) => ({ date, clicks: 0 }));
    const perLink = new Map();
    for (const link of links) {
      perLink.set(link.code, {
        clicks: 0,
        clicksToday: 0,
        last7: new Array(7).fill(0),
        lastClickAt: null,
        sources: {},
        countries: {},
        devices: {}
      });
    }

    const sources = {};
    const countries = {};
    const devices = {};
    const recent = [];
    let totalClicks = 0;
    let todayClicks = 0;
    let sevenDayClicks = 0;
    let lastClickAt = null;

    for (const event of events) {
      const stat = perLink.get(event.code);
      if (!stat) continue;
      const timestamp = Date.parse(event.clickedAt);
      if (!Number.isFinite(timestamp)) continue;
      const key = cstDateKey(timestamp);
      stat.clicks += 1;
      totalClicks += 1;
      if (!stat.lastClickAt || event.clickedAt > stat.lastClickAt) stat.lastClickAt = event.clickedAt;
      if (!lastClickAt || event.clickedAt > lastClickAt) lastClickAt = event.clickedAt;
      if (key === today) {
        stat.clicksToday += 1;
        todayClicks += 1;
      }
      const index = dayIndex.get(key);
      if (index !== undefined) {
        stat.last7[index] += 1;
        series[index].clicks += 1;
        sevenDayClicks += 1;
      }
      const source = normalizeSource(event.source);
      const country = normalizeCountry(event.country);
      const device = normalizeDevice(event.device);
      sources[source] = (sources[source] || 0) + 1;
      countries[country] = (countries[country] || 0) + 1;
      devices[device] = (devices[device] || 0) + 1;
      stat.sources[source] = (stat.sources[source] || 0) + 1;
      stat.countries[country] = (stat.countries[country] || 0) + 1;
      stat.devices[device] = (stat.devices[device] || 0) + 1;
      recent.push({
        code: event.code,
        clickedAt: event.clickedAt,
        source,
        country,
        device
      });
    }

    const linksOut = links
      .map((link) => {
        const stat = perLink.get(link.code);
        let targetHost = "";
        try {
          targetHost = new URL(link.targetUrl).hostname;
        } catch {}
        return {
          code: link.code,
          title: link.title || targetHost || link.code,
          targetHost,
          targetUrl: link.targetUrl,
          createdAt: link.createdAt,
          expiresAt: link.expiresAt || null,
          isDemo: Boolean(link.isDemo),
          singleUse: Boolean(link.singleUse),
          usedAt: link.usedAt || null,
          active: isLinkActive(link, nowMs),
          clicks: stat.clicks,
          clicksToday: stat.clicksToday,
          last7: stat.last7,
          lastClickAt: stat.lastClickAt,
          sourcesTop: sortEntriesDescending(stat.sources).slice(0, 5),
          countriesTop: sortEntriesDescending(stat.countries).slice(0, 5),
          devices: Object.entries(stat.devices).map(([name, count]) => ({ name, count }))
        };
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    const titleByCode = new Map(linksOut.map((link) => [link.code, link.title]));
    const recentClicks = recent
      .sort((a, b) => b.clickedAt.localeCompare(a.clickedAt))
      .slice(0, 16)
      .map((item) => ({ ...item, title: titleByCode.get(item.code) || item.code }));

    return {
      generatedAt: new Date(nowMs).toISOString(),
      timezone: "Asia/Shanghai",
      version: VERSION,
      totals: {
        totalClicks,
        todayClicks,
        sevenDayClicks,
        links: linksOut.length,
        activeLinks: linksOut.filter((link) => link.active).length,
        demoLinks: linksOut.filter((link) => link.isDemo && link.active).length,
        publicLinks: linksOut.filter((link) => link.isDemo && link.active).length,
        lastClickAt
      },
      series,
      links: linksOut,
      sourcesTop: sortEntriesDescending(sources).slice(0, 6),
      countriesTop: sortEntriesDescending(countries).slice(0, 6),
      devices: Object.entries(devices).map(([name, count]) => ({ name, count })),
      recentClicks
    };
  }

  async health() {
    const marker = await this.store.get(HEALTH_KEY, { type: "json", consistency: "strong" });
    return {
      ok: true,
      service: "linktrail",
      storage: "edgeone-blob",
      version: VERSION,
      markerAt: marker?.updatedAt || null,
      checkedAt: new Date(this.now()).toISOString()
    };
  }
}
