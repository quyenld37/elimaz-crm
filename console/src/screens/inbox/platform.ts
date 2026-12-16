// Nền tảng của tài khoản kênh (mockup ux-1612, chủ shop chốt 16/12/2026): mọi kênh về chung Hộp chat, ô chọn nền tảng ở
// đầu danh sách lọc theo nền tảng; mở Hộp chat là về nền tảng mặc định (Facebook lúc đầu, đổi được).
import type { ChannelAccount } from "../../api";

export type Platform = "facebook" | "tiktok" | "zalo" | "instagram" | "shopee" | "other";
export type PlatformChoice = Platform | "all";

export const PLATFORM_LABEL: Readonly<Record<PlatformChoice, string>> = {
  all: "Tất cả nền tảng",
  facebook: "Facebook",
  tiktok: "TikTok",
  zalo: "Zalo OA",
  instagram: "Instagram",
  shopee: "Shopee",
  other: "Khác",
};

const ORDER: readonly Platform[] = ["facebook", "tiktok", "zalo", "instagram", "shopee", "other"];

/** Khóa localStorage: nền tảng mở sẵn khi vào Hộp chat trên máy này. */
export const DEFAULT_PLATFORM_KEY = "crm.inbox.platform";
export const FIRST_DEFAULT: PlatformChoice = "facebook";

/**
 * Nền tảng gốc của tài khoản. Kênh pancake: đọc từ tiền tố mã page như máy chủ (pancake.Platform): số thuần = Facebook,
 * "tt_" = TikTok (đã thấy thật 15/12/2026); "pzl_", "igo_", "spo_" là đoán theo cách Pancake đặt.
 */
export function platformOf(a: Pick<ChannelAccount, "channel" | "externalId">): Platform {
  if (a.channel === "facebook") return "facebook";
  if (a.channel === "zalo") return "zalo";
  if (a.channel !== "pancake") return "other";
  const id = a.externalId;
  if (/^\d+$/.test(id)) return "facebook";
  if (id.startsWith("tt_")) return "tiktok";
  if (id.startsWith("pzl_") || id.startsWith("zl_")) return "zalo";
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

function parse(v: string | null): PlatformChoice {
  return CHOICES.find((c) => c === v) ?? FIRST_DEFAULT;
}

export function readDefaultPlatform(): PlatformChoice {
  try {
    return parse(localStorage.getItem(DEFAULT_PLATFORM_KEY));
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
