// Nền tảng của tài khoản kênh, dùng chung cho Hộp chat và Kênh kết nối.
import type { ChannelAccount } from "../api";

export type Platform = "facebook" | "zalo" | "zalo_personal" | "tiktok" | "instagram" | "shopee" | "other";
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
