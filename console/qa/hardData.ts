// Bộ dữ liệu khó dùng chung (Task 634, đợt UI ux-2911; Task 721): API giả của máy dò vỡ, công cụ chụp ảnh và test
// vitest của màn dùng chung các hằng ở đây để mọi màn bị thử cùng một kiểu dữ liệu xấu: tên 60/120 ký tự không dấu cách (không ngắt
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

/** Tên 120 ký tự có dấu và dấu cách (xuống dòng được: lộ chỗ thiếu giới hạn 2 dòng). */
export const HARD_TEXT_120 = Array.from(
  "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối màu be sữa, vải lụa mềm mát, size S M L XL XXL thêm",
)
  .slice(0, 120)
  .join("");

/**
 * Chữ khó của hồ sơ "tron" (Task 721, bộ dữ liệu khó bắt buộc của tệp yêu cầu 18/12): mỗi dòng của danh sách lấy một
 * chữ theo thứ tự: tên dài có dấu cách, chuỗi không dấu cách, có emoji, địa chỉ ba dòng, ghi chú nhiều đoạn.
 */
export const HARD_TEXTS: readonly string[] = [
  HARD_TEXT_120,
  HARD_NAME_60,
  "Váy hoa nhí 🌸 tay bồng 💐 hàng mới về ✨",
  "Số 12 ngõ 45 ngách 6\nPhường Trung Hòa, Quận Cầu Giấy\nHà Nội",
  "Khách hẹn giao sau 18h.\n\nĐổi size M sang L nếu còn hàng; gọi trước khi giao, không để ở bảo vệ.",
];

/** Số lớn đủ để lộ cột tiền, cột số quá hẹp (1.234.567.890 đ). */
export const HARD_MONEY = 1_234_567_890;
export const HARD_COUNT = 99_999;
/** Tiền của hồ sơ "tron" theo dòng: 0 đ, âm (hoàn), số lớn. */
export const HARD_MONEYS: readonly number[] = [0, -1_250_000, HARD_MONEY];
/** Số lượng của hồ sơ "tron" theo dòng. */
export const HARD_COUNTS: readonly number[] = [0, HARD_COUNT, 12];

/** Tạo `n` dòng bằng hàm dựng (0, 1, 200 là ba cỡ phải thử). */
export function hardRows<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i));
}

export interface HardProfile {
  /** Mô tả một dòng cho báo cáo. */
  label: string;
  /** Số dòng của mảng ngoài cùng trong mỗi câu trả lời (danh sách). Mảng lồng bên trong lấy tối đa 2. */
  rows: number;
  /** Độ dài chữ tự do (tên, ghi chú…); null là chữ thường; "tron" là mỗi dòng một chữ của HARD_TEXTS. */
  text: number | null | "tron";
  /** Mọi yêu cầu (trừ /me, /health) trả mã này thay vì dữ liệu. */
  status?: 403 | 500;
  /** Mọi yêu cầu (trừ /me, /health) không được trả lời: màn đứng ở trạng thái đang tải. */
  hang?: true;
}

export const PROFILES = {
  thuong: { label: "dữ liệu thường, 3 dòng", rows: 3, text: null },
  rong: { label: "0 dòng", rows: 0, text: null },
  mot: { label: "1 dòng", rows: 1, text: null },
  "200": { label: "200 dòng", rows: 200, text: null },
  ten60: { label: "tên 60 ký tự không dấu cách", rows: 3, text: 60 },
  ten120: { label: "tên 120 ký tự không dấu cách", rows: 3, text: 120 },
  kho: { label: "200 dòng, tên 120 ký tự, số lớn", rows: 200, text: 120 },
  tron: {
    label: "mỗi dòng một kiểu khó: chữ dài, emoji, nhiều dòng, tiền 0/âm/lớn, còn trang sau",
    rows: 10,
    text: "tron",
  },
  tai: { label: "đang tải (máy chủ không trả lời)", rows: 0, text: null, hang: true },
  loi: { label: "máy chủ lỗi 500", rows: 0, text: null, status: 500 },
  "khong-quyen": { label: "không có quyền (403)", rows: 0, text: null, status: 403 },
} as const satisfies Record<string, HardProfile>;

export type ProfileName = keyof typeof PROFILES;

export function isProfileName(s: string): s is ProfileName {
  return Object.hasOwn(PROFILES, s);
}

export const PROFILE_NAMES: readonly ProfileName[] = Object.keys(PROFILES).filter(isProfileName);
