// Luật của mục Cài đặt website, đúng như máy chủ kiểm (PR WS-4): link https, link Bộ Công Thương thuộc online.gov.vn, email
// đúng dạng, mỗi ô tối đa 300 ký tự. Để trống ô nào thì website ẩn ô đó.
import type { WebsiteSettings } from "../pendingApi";

export type TextKey = Exclude<keyof WebsiteSettings, "household" | "version">;
export type Patch = Partial<Omit<WebsiteSettings, "version">>;
export const TEXT_MAX = 300;

export const EMPTY: Omit<WebsiteSettings, "version"> = {
  hotline: "",
  email: "",
  supportHours: "",
  zaloUrl: "",
  facebookUrl: "",
  instagramUrl: "",
  tiktokUrl: "",
  household: false,
  businessName: "",
  taxCode: "",
  registeredOn: "",
  registeredAt: "",
  address: "",
  representative: "",
  moitUrl: "",
};

export interface TextField {
  key: TextKey;
  label: string;
  placeholder: string;
  kind?: "link" | "email" | "date";
}
export const GROUPS: readonly { title: string; fields: readonly TextField[] }[] = [
  {
    title: "Liên hệ",
    fields: [
      { key: "hotline", label: "Hotline", placeholder: "1900 1234" },
      { key: "email", label: "Email", placeholder: "cskh@tenmien.vn", kind: "email" },
      { key: "supportHours", label: "Giờ hỗ trợ", placeholder: "8:00 đến 21:00 hằng ngày" },
      { key: "zaloUrl", label: "Link Zalo OA", placeholder: "https://zalo.me/…", kind: "link" },
    ],
  },
  {
    title: "Mạng xã hội",
    fields: [
      { key: "facebookUrl", label: "Facebook", placeholder: "https://facebook.com/…", kind: "link" },
      { key: "instagramUrl", label: "Instagram", placeholder: "https://instagram.com/…", kind: "link" },
      { key: "tiktokUrl", label: "TikTok", placeholder: "https://tiktok.com/@…", kind: "link" },
    ],
  },
  {
    title: "Thông tin kinh doanh",
    fields: [
      { key: "businessName", label: "Tên", placeholder: "Tên trên giấy đăng ký" },
      { key: "taxCode", label: "Mã số thuế", placeholder: "0123456789" },
      { key: "registeredOn", label: "Ngày cấp", placeholder: "Chọn ngày", kind: "date" },
      { key: "registeredAt", label: "Nơi cấp", placeholder: "Cơ quan cấp giấy đăng ký" },
      { key: "address", label: "Địa chỉ", placeholder: "Số nhà, đường, phường, tỉnh thành" },
      { key: "representative", label: "Người đại diện", placeholder: "Họ và tên" },
      { key: "moitUrl", label: "Link Bộ Công Thương", placeholder: "https://online.gov.vn/…", kind: "link" },
    ],
  },
];
const FIELDS = GROUPS.flatMap((g) => g.fields);

function hostOf(link: string): string | undefined {
  if (!link.startsWith("https://") || /\s/u.test(link)) return undefined;
  return URL.canParse(link) ? new URL(link).hostname : undefined;
}

function errorOf(f: TextField, raw: string): string | undefined {
  const v = raw.trim();
  if (v === "") return undefined;
  if (v.length > TEXT_MAX) return `Tối đa ${String(TEXT_MAX)} ký tự`;
  if (f.kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@.]+$/u.test(v)) return "Email chưa đúng, ví dụ cskh@tenmien.vn";
  if (f.kind !== "link") return undefined;
  const host = hostOf(v);
  if (host === undefined) return "Link phải bắt đầu bằng https://";
  if (f.key === "moitUrl" && host !== "online.gov.vn" && !host.endsWith(".online.gov.vn"))
    return "Link phải thuộc online.gov.vn";
  return undefined;
}

export function settingsErrors(s: Omit<WebsiteSettings, "version">): Partial<Record<TextKey, string>> {
  return Object.fromEntries(
    FIELDS.flatMap((f) => {
      const e = errorOf(f, s[f.key]);
      return e === undefined ? [] : [[f.key, e]];
    }),
  );
}

export function toRequest(s: Omit<WebsiteSettings, "version">, version: number): WebsiteSettings {
  const r: WebsiteSettings = { ...s, version };
  for (const f of FIELDS) r[f.key] = r[f.key].trim();
  return r;
}

const KEYS: readonly (keyof Patch)[] = [...FIELDS.map((f) => f.key), "household"];
/** Ô đang khác bản của máy chủ. */
export const changed = (patch: Patch, now: WebsiteSettings) =>
  KEYS.filter((k) => patch[k] !== undefined && patch[k] !== now[k]);
/** Ô mình đang sửa mà người khác cũng vừa đổi, thành giá trị khác. */
export const clashes = (base: WebsiteSettings, patch: Patch, now: WebsiteSettings) =>
  changed(patch, now).filter((k) => now[k] !== base[k]);
