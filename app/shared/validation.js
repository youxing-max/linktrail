import { CODE_RE, DEFAULT_PUBLIC_EXPIRY, PUBLIC_EXPIRY_OPTIONS } from "./constants.js";

export class AppError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export function normalizeHost(host) {
  return String(host || "").trim().toLowerCase().replace(/:\d+$/, "");
}

export function isPrivateHost(rawHost) {
  const host = String(rawHost || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return true;
  if (host.includes(":")) {
    if (host === "::1" || host === "::" || host.startsWith("::ffff:")) return true;
    const first = Number.parseInt(host.split(":")[0], 16);
    if (Number.isFinite(first)) {
      if ((first & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
      if ((first & 0xffc0) === 0xfe80) return true; // link local fe80::/10
      if ((first & 0xff00) === 0xff00) return true; // multicast
    }
    return false;
  }
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const [a, b, c, d] = match.slice(1).map(Number);
  if ([a, b, c, d].some((part) => part < 0 || part > 255)) return true;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

export function validateTargetUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new AppError("INVALID_URL", "请填写目标链接，例如 https://example.com/。", 400);
  }
  const value = raw.trim();
  if (value.length > 1000) {
    throw new AppError("INVALID_URL", "目标链接过长（最多 1000 个字符）。", 400);
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new AppError("INVALID_URL", "目标链接包含无效字符，请重新粘贴。", 400);
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new AppError("INVALID_URL", "这不像一个完整链接，请包含 https:// 后重试。", 400);
  }
  if (url.protocol !== "https:") {
    throw new AppError("INVALID_URL", "出于安全考虑，只接受 https:// 开头的链接。", 400);
  }
  if (url.username || url.password) {
    throw new AppError("INVALID_URL", "目标链接不能包含用户名或密码。", 400);
  }
  if (url.port) {
    throw new AppError("INVALID_URL", "目标链接不能指定非标准端口。", 400);
  }
  const host = url.hostname.toLowerCase();
  if (!host) {
    throw new AppError("INVALID_URL", "目标链接缺少有效域名。", 400);
  }
  if (isPrivateHost(host)) {
    throw new AppError("URL_NOT_ALLOWED", "目标链接不能指向本机、内网或保留地址，请填写公开的 https 网站。", 422);
  }
  return url.href;
}

export function validatePublicExpiry(raw) {
  const value = raw === undefined || raw === null || String(raw).trim() === ""
    ? DEFAULT_PUBLIC_EXPIRY
    : String(raw).trim().toLowerCase();
  if (!(value in PUBLIC_EXPIRY_OPTIONS)) {
    throw new AppError("INVALID_EXPIRY", "有效期请选择 1 天、7 天、30 天、90 天或永久。", 400);
  }
  return value;
}

export function validateCode(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const code = String(raw).trim().toLowerCase();
  if (!CODE_RE.test(code)) {
    throw new AppError(
      "INVALID_CODE",
      "自定义后缀需为 3–24 位小写字母、数字、短横线或下划线，且以字母或数字开头。",
      400
    );
  }
  return code;
}

export function normalizeTitle(raw, fallback = "未命名短链") {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  const source = cleaned || fallback;
  return Array.from(source).slice(0, 48).join("");
}

export function normalizeSource(raw) {
  if (!raw) return "direct";
  let value = String(raw).trim();
  if (!value) return "direct";
  // Events are stored as bare host names; accept them idempotently.
  if (/^[a-z0-9.-]+\.[a-z0-9-]+(?::\d+)?$/i.test(value)) {
    return value.replace(/:\d+$/, "").toLowerCase().replace(/^www\./, "").slice(0, 80) || "direct";
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "direct";
    value = url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "direct";
  }
  return value.slice(0, 80) || "direct";
}

export function normalizeCountry(raw) {
  const value = String(raw || "").trim().toUpperCase();
  return /^[A-Z0-9 -]{1,24}$/.test(value) ? value : "未知";
}

export const DEVICE_TYPES = new Set(["mobile", "desktop", "tablet", "bot", "unknown"]);
export function normalizeDevice(raw) {
  const value = String(raw || "").trim().toLowerCase();
  return DEVICE_TYPES.has(value) ? value : "unknown";
}
