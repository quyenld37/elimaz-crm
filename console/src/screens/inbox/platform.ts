// Nền tảng của tài khoản kênh: mọi kênh về chung Hộp chat, ô chọn nền tảng ở
// đầu danh sách lọc theo nền tảng; mở Hộp chat là về nền tảng mặc định (Facebook lúc đầu, đổi được).
import type { ChannelAccount } from "../../api";
import { PLATFORM_LABEL, platformOf, type Platform, type PlatformChoice } from "../../shared/platform.ts";

export { PLATFORM_LABEL, platformOf, type Platform, type PlatformChoice };

const ORDER: readonly Platform[] = ["facebook", "tiktok", "zalo", "zalo_personal", "instagram", "shopee", "other"];

/** Khóa localStorage: nền tảng mở sẵn khi vào Hộp chat trên máy này. */
export const DEFAULT_PLATFORM_KEY = "crm.inbox.platform";
export const FIRST_DEFAULT: PlatformChoice = "facebook";

/** Nền tảng có ít nhất một tài khoản, theo thứ tự cố định. */
export function platformsOf(accounts: readonly Pick<ChannelAccount, "channel" | "externalId">[]): Platform[] {
  const have = new Set(accounts.map(platformOf));
  return ORDER.filter((p) => have.has(p));
}

/** Mã tài khoản thuộc nền tảng p ("all" → mọi tài khoản). */
export function pagesOf(accounts: readonly ChannelAccount[], p: PlatformChoice): string[] {
  return accounts.filter((a) => p === "all" || platformOf(a) === p).map((a) => a.id);
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();

/** Trang xếp theo nền tảng; có chữ tìm thì chỉ giữ trang có tên, hay tên nền tảng, chứa chữ đó (không cần dấu). */
export function pageGroups(accounts: readonly ChannelAccount[], text = "") {
  const q = fold(text.trim());
  return platformsOf(accounts)
    .map((platform) => ({
      platform,
      pages: accounts.filter(
        (a) => platformOf(a) === platform && (fold(a.name).includes(q) || fold(PLATFORM_LABEL[platform]).includes(q)),
      ),
    }))
    .filter((g) => g.pages.length > 0);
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
