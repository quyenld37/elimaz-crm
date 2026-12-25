// Nền tảng của tài khoản kênh: mọi kênh về chung Hộp chat, ô chọn nền tảng ở
// đầu danh sách lọc theo nền tảng; mở Hộp chat là về nền tảng mặc định (Facebook lúc đầu, đổi được).
import type { ChannelAccount } from "../../api";
import type { Platform } from "./pendingApi";

export type { Platform };
export type PlatformChoice = Platform | "all";

export const PLATFORM_LABEL: Readonly<Record<PlatformChoice, string>> = {
  all: "Tất cả nền tảng",
  facebook: "Facebook",
  tiktok: "TikTok",
  zalo: "Zalo OA",
  zalo_personal: "Zalo cá nhân",
  instagram: "Instagram",
  shopee: "Shopee",
  other: "Khác",
};

const ORDER: readonly Platform[] = ["facebook", "tiktok", "zalo", "zalo_personal", "instagram", "shopee", "other"];

/** Khóa localStorage: nền tảng mở sẵn khi vào Hộp chat trên máy này. */
export const DEFAULT_PLATFORM_KEY = "crm.inbox.platform";
export const FIRST_DEFAULT: PlatformChoice = "facebook";

/**
 * Nền tảng gốc của tài khoản. Kênh pancake: đọc từ tiền tố mã page như máy chủ (pancake.Platform): số thuần = Facebook,
 * "tt_", "ttm_", "tts_" = TikTok, "zl_" =
 * Zalo OA, "pzl_" = Zalo cá nhân (tài liệu Pancake, đọc 25/12/2026); "igo_", "spo_" là đoán theo cách Pancake đặt.
 */
export function platformOf(a: Pick<ChannelAccount, "channel" | "externalId">): Platform {
  if (a.channel === "facebook") return "facebook";
  if (a.channel === "zalo") return "zalo";
  if (a.channel !== "pancake") return "other";
  const id = a.externalId;
  if (/^\d+$/.test(id)) return "facebook";
  if (/^tt[ms]?_/.test(id)) return "tiktok";
  if (id.startsWith("zl_")) return "zalo";
  if (id.startsWith("pzl_")) return "zalo_personal";
  if (id.startsWith("igo_") || id.startsWith("ig_")) return "instagram";
  if (id.startsWith("spo_")) return "shopee";
  return "other";
}

/** Nền tảng có ít nhất một tài khoản, theo thứ tự cố định. */
export function platformsOf(accounts: readonly Pick<ChannelAccount, "channel" | "externalId">[]): Platform[] {
  const have = new Set(accounts.map(platformOf));
  return ORDER.filter((p) => have.has(p));
}

/** Mã tài khoản thuộc nền tảng p ("all" → mọi tài khoản). */
export function pagesOf(accounts: readonly ChannelAccount[], p: PlatformChoice): string[] {
  return accounts.filter((a) => p === "all" || platformOf(a) === p).map((a) => a.id);
}

const CHOICES: readonly PlatformChoice[] = ["all", ...ORDER];

/** Lựa chọn nền tảng đọc từ URL hay máy; chữ lạ → undefined. */
export function platformChoice(v: string | null): PlatformChoice | undefined {
  return CHOICES.find((c) => c === v);
}

export function readDefaultPlatform(): PlatformChoice {
  try {
    return platformChoice(localStorage.getItem(DEFAULT_PLATFORM_KEY)) ?? FIRST_DEFAULT;
  } catch {
    return FIRST_DEFAULT;
  }
}

export function writeDefaultPlatform(p: PlatformChoice): void {
  try {
    localStorage.setItem(DEFAULT_PLATFORM_KEY, p);
  } catch {
    // Máy chặn lưu: chỉ nhớ trong lần mở này.
  }
}
