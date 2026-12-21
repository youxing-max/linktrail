import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { LinkTrailService, isLinkActive, lastNDays, cstDateKey } from "../shared/service.js";
import { validateTargetUrl, validatePublicExpiry, validateCode, normalizeSource, normalizeTitle } from "../shared/validation.js";
import { PUBLIC_LINK_LIMIT, HEALTH_KEY } from "../shared/constants.js";

class MemoryStore {
  constructor() {
    this.map = new Map();
  }
  async setJSON(key, value, options = {}) {
    if (options.onlyIfNew && this.map.has(key)) {
      const error = new Error("precondition failed");
      error.code = "PRECONDITION_FAILED";
      throw error;
    }
    this.map.set(key, JSON.stringify(value));
  }
  async get(key, options = {}) {
    if (!this.map.has(key)) return null;
    const value = this.map.get(key);
    return options.type === "json" ? JSON.parse(value) : value;
  }
  async delete(key) {
    this.map.delete(key);
  }
  async list({ prefix = "" } = {}) {
    const keys = [...this.map.keys()].filter((key) => key.startsWith(prefix)).sort();
    return { blobs: keys.map((key) => ({ key, etag: "mock" })) };
  }
}

function sequenceRandomHex() {
  let counter = 0;
  return () => (++counter).toString(16).padStart(8, "0");
}

test("URL validation allows arbitrary public https and blocks unsafe or private targets", () => {
  assert.equal(validateTargetUrl("https://cloud.tencent.com/developer/article/2815244"), "https://cloud.tencent.com/developer/article/2815244");
  assert.equal(validateTargetUrl("https://news.ycombinator.com/"), "https://news.ycombinator.com/");
  assert.equal(validateTargetUrl("https://github.com/youxing-max/linktrail?tab=readme#top"), "https://github.com/youxing-max/linktrail?tab=readme#top");
  assert.equal(validateTargetUrl("https://example.org/2026/portfolio"), "https://example.org/2026/portfolio");
  assert.throws(() => validateTargetUrl("http://example.org/"), /https/);
  assert.throws(() => validateTargetUrl("javascript:alert(1)"), /https/);
  assert.throws(() => validateTargetUrl("https://user:pass@example.org/"), /用户名或密码/);
  assert.throws(() => validateTargetUrl("https://example.org:8443/"), /非标准端口/);
  for (const target of [
    "https://localhost/",
    "https://app.localhost/",
    "https://printer.local/",
    "https://status.internal/",
    "https://127.0.0.1/admin",
    "https://10.0.0.8/",
    "https://172.16.0.1/",
    "https://192.168.1.10/",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/",
    "https://[::1]/",
    "https://[fd00::1]/",
    "https://[::ffff:127.0.0.1]/"
  ]) {
    assert.throws(() => validateTargetUrl(target), /不能指向本机、内网或保留地址/, target);
  }
});

test("code, title, source and public expiry validation", () => {
  assert.equal(validateCode(" Promo-2026 "), "promo-2026");
  assert.equal(validateCode(""), null);
  assert.throws(() => validateCode("ab"), /3–24/);
  assert.throws(() => validateCode("has space"), /3–24/);
  assert.throws(() => validateCode("-leading"), /3–24/);
  assert.equal(validatePublicExpiry(undefined), "30d");
  assert.equal(validatePublicExpiry(""), "30d");
  assert.equal(validatePublicExpiry("1d"), "1d");
  assert.equal(validatePublicExpiry("7D"), "7d");
  assert.equal(validatePublicExpiry("30d"), "30d");
  assert.equal(validatePublicExpiry("90d"), "90d");
  assert.equal(validatePublicExpiry("never"), "never");
  assert.throws(() => validatePublicExpiry("2d"), /有效期/);
  assert.equal(normalizeTitle("  链迹\n  记账   ", "fallback"), "链迹 记账");
  assert.equal([...normalizeTitle("长".repeat(100))].length, 48);
  assert.equal(normalizeSource("https://www.example.com/a?b=1"), "example.com");
  assert.equal(normalizeSource("not a url"), "direct");
});

test("public link creation accepts arbitrary https websites and custom slug", async () => {
  const store = new MemoryStore();
  const now = Date.parse("2026-12-21T00:50:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex(), randomCode: () => "abc234" });
  const link = await service.createLink({
    targetUrl: "https://github.com/youxing-max?tab=repositories",
    title: "我的 GitHub",
    code: "GitHub",
    isDemo: true
  });
  assert.equal(link.code, "github");
  assert.equal(link.targetUrl, "https://github.com/youxing-max?tab=repositories");
  assert.equal(link.title, "我的 GitHub");
  assert.equal(link.isDemo, true);
  assert.equal(link.expiry, "30d");
  assert.equal(link.expiresAt, new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString());
  assert.equal((await service.resolve("GITHUB")).title, "我的 GitHub");
  assert.equal(await service.resolve("missing"), null);
  const site = await service.createLink({ targetUrl: "https://example.com/portfolio", isDemo: true });
  assert.equal(site.code, "abc234");
  assert.equal(site.title, "example.com");
});

test("public links support selected TTLs including permanent links", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-21T00:50:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex(), randomCode: () => "unused" });
  const week = await service.createLink({ targetUrl: "https://example.org/week", code: "week", expiry: "7d", isDemo: true });
  const quarter = await service.createLink({ targetUrl: "https://example.org/quarter", code: "quarter", expiry: "90d", isDemo: true });
  const forever = await service.createLink({ targetUrl: "https://example.org/keep", code: "keep", expiry: "never", isDemo: true });
  assert.equal(week.expiresAt, new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString());
  assert.equal(quarter.expiresAt, new Date(now + 90 * 24 * 60 * 60 * 1000).toISOString());
  assert.equal(forever.expiresAt, null);
  assert.equal(forever.isDemo, true);
  now += 8 * 24 * 60 * 60 * 1000;
  assert.equal(await service.resolve("week"), null);
  assert.equal((await service.resolve("quarter")).title, "example.org");
  assert.equal((await service.resolve("keep")).targetUrl, "https://example.org/keep");
  await assert.rejects(() => service.createLink({ targetUrl: "https://example.org/x", expiry: "2d", isDemo: true }), /有效期/);
});

test("duplicate codes and generated collisions are handled", async () => {
  const store = new MemoryStore();
  const now = Date.parse("2026-12-21T00:50:00+08:00");
  const candidates = ["first1", "first1", "second"];
  let index = 0;
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex(), randomCode: () => candidates[index++] || "third1" });
  const first = await service.createLink({ targetUrl: "https://example.com/1", isDemo: true });
  assert.equal(first.code, "first1");
  const second = await service.createLink({ targetUrl: "https://example.com/2", isDemo: true });
  assert.equal(second.code, "second");
  await assert.rejects(() => service.createLink({ targetUrl: "https://example.com/3", code: "first1", isDemo: true }), /已经被使用/);
});

test("public limit applies, expired public entries are cleaned up, owner links remain unlimited", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-21T00:50:00+08:00");
  let counter = 0;
  const service = new LinkTrailService(store, {
    now: () => now,
    randomHex: sequenceRandomHex(),
    randomCode: () => "p" + String(++counter).padStart(3, "0")
  });
  for (let i = 0; i < PUBLIC_LINK_LIMIT; i += 1) {
    await service.createLink({ targetUrl: "https://example.com/" + i, expiry: "1d", isDemo: true });
  }
  await assert.rejects(() => service.createLink({ targetUrl: "https://example.org/overflow", isDemo: true }), /名额已满/);
  const owner = await service.createLink({ targetUrl: "https://example.org/any-path", title: "长期链接", code: "ownerhome", isDemo: false });
  assert.equal(owner.expiresAt, null);
  assert.equal(owner.isDemo, false);
  assert.equal((await service.getSnapshot()).links.ownerhome.u, "https://example.org/any-path");

  // One day later the expired public links are removed before counting the new quota.
  now += 24 * 60 * 60 * 1000 + 1000;
  const fresh = await service.createLink({ targetUrl: "https://example.org/after", expiry: "never", isDemo: true });
  assert.equal(fresh.code, "p" + String(PUBLIC_LINK_LIMIT + 1).padStart(3, "0"));
  const { blobs } = await store.list({ prefix: "links/" });
  assert.equal(blobs.length, 2); // persistent owner link + new permanent public link
  assert.equal(await service.resolve("p001"), null);
  assert.equal((await service.resolve(owner.code)).targetUrl, "https://example.org/any-path");
  assert.equal((await service.resolve(fresh.code)).expiresAt, null);
});

test("click events stay privacy-safe and aggregate into ledger totals", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-18T09:00:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex(), randomCode: () => "chart1" });
  await service.createLink({ targetUrl: "https://cloud.tencent.com/developer/article/2815244", title: "规则", code: "rules", isDemo: false });
  await service.createLink({ targetUrl: "https://edgeone.cloud.tencent.com/makers/promotion", title: "拼团", code: "promo", isDemo: false });

  assert.equal(await service.recordClick({ code: "missing", source: "x", country: "CN", device: "desktop" }), null);
  now = Date.parse("2026-12-18T10:00:00+08:00");
  const event = await service.recordClick({ code: "rules", source: "https://www.cloud.tencent.com/a", country: "cn", device: "mobile" });
  assert.deepEqual(Object.keys(event).sort(), ["clickedAt", "code", "country", "device", "source", "version"].sort());
  assert.equal(event.source, "cloud.tencent.com");
  assert.equal(event.device, "mobile");
  assert.ok(!JSON.stringify(event).includes("10.0.0.1"));
  now = Date.parse("2026-12-19T11:00:00+08:00");
  await service.recordClick({ code: "promo", source: "", country: "", device: "desktop" });
  await service.recordClick({ code: "promo", source: "https://github.com/foo/bar", country: "US", device: "bot" });
  now = Date.parse("2026-12-20T11:00:00+08:00");
  await service.recordClick({ code: "rules", source: "https://github.com/foo/bar", country: "CN", device: "desktop" });

  let overview = await service.getOverview();
  assert.equal(overview.totals.totalClicks, 4);
  assert.equal(overview.totals.todayClicks, 1);
  assert.equal(overview.totals.sevenDayClicks, 4);
  assert.equal(overview.totals.links, 2);
  assert.equal(overview.totals.activeLinks, 2);
  assert.equal(overview.totals.demoLinks, 0);
  assert.equal(overview.totals.publicLinks, 0);
  assert.deepEqual(overview.series.map((d) => d.clicks), [0, 0, 0, 0, 1, 2, 1]);
  const rules = overview.links.find((l) => l.code === "rules");
  assert.equal(rules.clicks, 2);
  assert.equal(rules.clicksToday, 1);
  assert.deepEqual(rules.last7, [0, 0, 0, 0, 1, 0, 1]);
  assert.deepEqual(rules.sourcesTop, [{ name: "cloud.tencent.com", count: 1 }, { name: "github.com", count: 1 }]);
  assert.deepEqual(rules.countriesTop, [{ name: "CN", count: 2 }]);
  assert.deepEqual(rules.devices.sort((a, b) => a.name.localeCompare(b.name)), [{ name: "desktop", count: 1 }, { name: "mobile", count: 1 }]);
  assert.equal(overview.sourcesTop.find((x) => x.name === "github.com").count, 2);
  assert.equal(overview.recentClicks[0].code, "rules");
  assert.equal(overview.recentClicks.length, 4);

  // Move beyond seven days: totals remain, rolling window resets.
  now = Date.parse("2026-12-31T11:00:00+08:00");
  overview = await service.getOverview();
  assert.equal(overview.totals.totalClicks, 4);
  assert.equal(overview.totals.sevenDayClicks, 0);
  assert.equal(overview.totals.todayClicks, 0);

  const snapshot = await service.getSnapshot();
  assert.equal(Object.keys(snapshot.links).length, 2);
  assert.equal(snapshot.links.rules.u, "https://cloud.tencent.com/developer/article/2815244");
});

test("CST day bucketing and health", async () => {
  const store = new MemoryStore();
  const now = Date.parse("2026-12-20T00:30:00+08:00"); // previous UTC day, already Dec 20 in CST
  assert.equal(cstDateKey(now), "2026-12-20");
  assert.deepEqual(lastNDays(now, 3), ["2026-12-18", "2026-12-19", "2026-12-20"]);
  const service = new LinkTrailService(store, { now: () => now });
  await store.setJSON(HEALTH_KEY, { updatedAt: "2026-12-20T00:00:00+08:00" });
  const health = await service.health();
  assert.equal(health.ok, true);
  assert.equal(health.version, "1.4.0");
  assert.equal(health.markerAt, "2026-12-20T00:00:00+08:00");
  assert.equal(health.storage, "edgeone-blob");
});

test("owner can update a persistent link and deactivate it", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-20T11:00:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex() });
  await service.createLink({ targetUrl: "https://example.com/old", title: "旧标题", code: "home", isDemo: false });
  now += 60000;
  const updated = await service.updateLink("home", { targetUrl: "https://example.org/new", title: "新标题" });
  assert.equal(updated.targetUrl, "https://example.org/new");
  assert.equal(updated.title, "新标题");
  assert.equal((await service.resolve("home")).targetUrl, "https://example.org/new");
  await service.updateLink("home", { active: false });
  assert.equal(await service.resolve("home"), null);
  await assert.rejects(() => service.updateLink("missing", { title: "x" }), /不存在/);
  await assert.rejects(() => service.updateLink("home", { targetUrl: "http://example.org" }), /https/);
  await assert.rejects(() => service.updateLink("home", { targetUrl: "https://127.0.0.1/private" }), /不能指向本机、内网或保留地址/);
  await service.updateLink("home", { active: true });
  assert.equal((await service.resolve("home")).title, "新标题");
});


test("creation returns a one-time management token and only stores its hash", async () => {
  const store = new MemoryStore();
  const now = Date.parse("2026-12-21T01:20:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex() });
  const created = await service.createLink({ targetUrl: "https://example.org/mine", code: "mine", isDemo: true });
  assert.match(created.manageToken, /^[0-9a-f]{36}$/);
  const raw = store.map.get("links/mine.json");
  assert.ok(!raw.includes(created.manageToken));
  const saved = JSON.parse(raw);
  assert.match(saved.manageTokenHash, /^[0-9a-f]{64}$/);
  const overview = await service.getOverview();
  assert.ok(!JSON.stringify(overview).includes(created.manageToken));
  assert.ok(!JSON.stringify(overview).includes("manageTokenHash"));
  const snapshot = await service.getSnapshot();
  assert.ok(!JSON.stringify(snapshot).includes(created.manageToken));
});

test("owner can update, pause, extend and delete a link with its management token", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-21T01:20:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex() });
  const created = await service.createLink({ targetUrl: "https://example.org/start", title: "旧标题", code: "mine", expiry: "1d", isDemo: true });
  const token = created.manageToken;
  assert.equal((await service.updateOwnedLink("mine", token, { title: "新标题", targetUrl: "https://example.org/new", expiry: "never", active: false })).title, "新标题");
  let snapshot = await service.getSnapshot();
  assert.equal(snapshot.links.mine, undefined);
  await assert.rejects(() => service.updateOwnedLink("mine", "wrong-token", { title: "x" }), /管理凭据无效/);
  await assert.rejects(() => service.updateOwnedLink("mine", "", { title: "x" }), /管理凭据无效/);
  await assert.rejects(() => service.updateOwnedLink("mine", token, {}), /至少修改/);
  const enabled = await service.updateOwnedLink("mine", token, { active: true });
  assert.equal(enabled.active, true);
  assert.equal(enabled.expiresAt, null);
  assert.equal(enabled.targetUrl, "https://example.org/new");
  snapshot = await service.getSnapshot();
  assert.equal(snapshot.links.mine.u, "https://example.org/new");
  now += 66000;
  await service.recordClick({ code: "mine", source: "direct", country: "CN", device: "desktop" });
  await service.recordClick({ code: "mine", source: "https://github.com/a/b", country: "US", device: "mobile" });
  const deleted = await service.deleteOwnedLink("mine", token);
  assert.equal(deleted.code, "mine");
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.deletedClicks, 2);
  assert.equal(await service.resolve("mine"), null);
  assert.equal(await store.get("links/mine.json"), null);
  assert.equal((await store.list({ prefix: "clicks/mine/", consistency: "strong" })).blobs.length, 0);
  await assert.rejects(() => service.deleteOwnedLink("mine", token), /不存在/);
  await assert.rejects(() => service.deleteLinkByCode("ab"), /3–24|后缀/);
});

test("legacy links can still be removed by the administrator", async () => {
  const store = new MemoryStore();
  const now = Date.parse("2026-12-21T01:20:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex() });
  const created = await service.createLink({ targetUrl: "https://example.org/legacy", code: "legacy", isDemo: false });
  assert.equal(created.isDemo, false);
  assert.equal(created.expiresAt, null);
  await service.recordClick({ code: "legacy", source: "direct", country: "CN", device: "desktop" });
  const result = await service.deleteLinkByCode("legacy");
  assert.equal(result.deleted, true);
  assert.equal(result.deletedClicks, 1);
  assert.equal(await service.resolve("legacy"), null);
});

test("single-use links are consumed atomically exactly once and retain only the consuming click", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-21T11:30:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex() });
  const created = await service.createLink({ targetUrl: "https://example.org/secret-handoff", title: "临时资料", code: "burn", expiry: "1d", singleUse: true, isDemo: true });
  assert.equal(created.singleUse, true);
  assert.equal(created.usedAt, null);
  assert.equal((await service.getSnapshot()).links.burn.s, 1);
  // A collect call for an unconsumed one-time link cannot manufacture clicks.
  assert.equal(await service.recordClick({ code: "burn", source: "direct", country: "CN", device: "desktop" }), null);
  const attempts = await Promise.all([service.consumeSingleUseLink("burn"), service.consumeSingleUseLink("burn")]);
  assert.equal(attempts.filter((result) => result.allowed).length, 1);
  assert.equal(attempts.filter((result) => !result.allowed).length, 1);
  const claim = await store.get("claims/burn.json", { type: "json" });
  assert.equal(claim.code, "burn");
  assert.equal(typeof claim.claimedAt, "string");
  assert.equal(await service.resolve("burn"), null);
  let overview = await service.getOverview();
  let link = overview.links.find((item) => item.code === "burn");
  assert.equal(link.singleUse, true);
  assert.equal(link.usedAt, claim.claimedAt);
  assert.equal(link.active, false);
  assert.equal(overview.totals.activeLinks, 0);
  assert.equal(overview.totals.publicLinks, 0);
  // The winning edge request is still allowed to append its click event once.
  const event = await service.recordClick({ code: "burn", source: "https://github.com/a/b", country: "CN", device: "desktop" });
  assert.ok(event);
  now += 1000;
  overview = await service.getOverview();
  link = overview.links.find((item) => item.code === "burn");
  assert.equal(link.clicks, 1);
  assert.equal(overview.totals.totalClicks, 1);
  assert.equal((await service.consumeSingleUseLink("burn")).allowed, false);
  assert.equal((await service.consumeSingleUseLink("missing")).allowed, false);
  await assert.rejects(() => service.updateOwnedLink("burn", created.manageToken, { active: true }), /已经使用/);
  const deleted = await service.deleteOwnedLink("burn", created.manageToken);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.deletedClicks, 1);
  assert.equal(await store.get("claims/burn.json"), null);
});

test("ordinary links ignore single-use consumption and admin can inspect a one-time link", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-21T11:30:00+08:00");
  const service = new LinkTrailService(store, { now: () => now, randomHex: sequenceRandomHex() });
  await service.createLink({ targetUrl: "https://example.org/normal", code: "regular", expiry: "30d", isDemo: true });
  const result = await service.consumeSingleUseLink("regular");
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "unavailable");
  assert.equal((await service.resolve("regular")).targetUrl, "https://example.org/normal");
  assert.equal((await service.getSnapshot()).links.regular.s, 0);
  const adminOneTime = await service.createLink({ targetUrl: "https://example.org/admin-secret", code: "vipburn", singleUse: true, isDemo: false });
  assert.equal(adminOneTime.expiresAt, null);
  assert.equal(adminOneTime.singleUse, true);
  assert.equal((await service.getSnapshot()).links.vipburn.s, 1);
  const overview = await service.getOverview();
  assert.equal(overview.links.find((item) => item.code === "vipburn").singleUse, true);
});
