// Bộ dữ liệu khó dùng chung (Task 634, đợt UI ux-2911): API giả của bộ kiểm `check-ui` và test vitest của màn dùng
// chung các hằng ở đây để mọi màn bị thử cùng một kiểu dữ liệu xấu: tên 60/120 ký tự không dấu cách (không ngắt
// dòng được), 0/1/200 dòng, máy chủ lỗi, không có quyền. Dữ liệu bịa hoàn toàn, không có dữ liệu khách thật.

/** Chữ có dấu, không dấu cách: trình duyệt không tự xuống dòng được, lộ chỗ thiếu cắt "…" hay tràn khung. */
const SEED = "Đầmsuôngcôngsởcổvuôngtaylỡphốinútngọctraidángdàiquagốimàubesữa";

/** Chuỗi đúng `n` ký tự (tính theo ký tự, không theo byte), không dấu cách. */
export function longWord(n: number): string {
  const chars = Array.from(SEED);
  let out = "";
  for (let i = 0; i < n; i++) out += chars[i % chars.length] ?? "x";
  return out;
}

export const HARD_NAME_60 = longWord(60);
export const HARD_NAME_120 = longWord(120);

/** Số lớn đủ để lộ cột tiền, cột số quá hẹp (1.234.567.890 đ). */
export const HARD_MONEY = 1_234_567_890;
export const HARD_COUNT = 99_999;

/** Tạo `n` dòng bằng hàm dựng (0, 1, 200 là ba cỡ phải thử). */
export function hardRows<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i));
}

export interface HardProfile {
  /** Mô tả một dòng cho báo cáo. */
  label: string;
  /** Số dòng của mảng ngoài cùng trong mỗi câu trả lời (danh sách). Mảng lồng bên trong lấy tối đa 2. */
  rows: number;
  /** Độ dài chữ tự do (tên, ghi chú…); null là chữ thường. */
  text: number | null;
  /** Mọi yêu cầu (trừ /me, /health) trả mã này thay vì dữ liệu. */
  status?: 403 | 500;
}

export const PROFILES = {
  thuong: { label: "dữ liệu thường, 3 dòng", rows: 3, text: null },
  rong: { label: "0 dòng", rows: 0, text: null },
  mot: { label: "1 dòng", rows: 1, text: null },
  "200": { label: "200 dòng", rows: 200, text: null },
  ten60: { label: "tên 60 ký tự không dấu cách", rows: 3, text: 60 },
  ten120: { label: "tên 120 ký tự không dấu cách", rows: 3, text: 120 },
  kho: { label: "200 dòng, tên 120 ký tự, số lớn", rows: 200, text: 120 },
  loi: { label: "máy chủ lỗi 500", rows: 0, text: null, status: 500 },
  "khong-quyen": { label: "không có quyền (403)", rows: 0, text: null, status: 403 },
} as const satisfies Record<string, HardProfile>;

export type ProfileName = keyof typeof PROFILES;

export function isProfileName(s: string): s is ProfileName {
  return Object.hasOwn(PROFILES, s);
}

export const PROFILE_NAMES: readonly ProfileName[] = Object.keys(PROFILES).filter(isProfileName);

/** Hồ sơ mặc định của `check-ui`: khó nhất, rỗng, lỗi, không quyền. */
export const DEFAULT_PROFILES: readonly ProfileName[] = ["kho", "rong", "loi", "khong-quyen"];
