// Luật thuần của việc tải ảnh lên: loại ảnh nhận, câu theo lý do ảnh bị từ chối, đổi chỗ trong danh sách.
import { ApiError, errorMessage } from "../app/errors";

/** Mục đích tệp của ảnh sản phẩm (platform/files: product_image). */
export const IMAGE_PURPOSE = "product_image";
/** Loại ảnh nhận (khớp mục đích product_image). */
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

const TEXT_PROCESSING_FAILED = "Xử lý ảnh không xong, chọn lại ảnh";
const TEXT_TYPE = "Loại ảnh không nhận, chọn JPEG, PNG hoặc WebP";
const TEXT_TOO_LARGE = "Ảnh quá 20 MB";
/** PUT lên kho không xong (mạng, kho trả lỗi). */
export const TEXT_UPLOAD_INCOMPLETE = "Tải lên chưa trọn, chọn lại ảnh";

const REJECT: Readonly<Record<string, string>> = {
  not_image: "Tệp không phải ảnh",
  type_not_allowed: TEXT_TYPE,
  too_large: TEXT_TOO_LARGE,
  too_many_pixels: "Ảnh quá lớn (trên 40 triệu điểm ảnh)",
  decode_failed: "Ảnh hỏng, không mở được",
  size_mismatch: TEXT_UPLOAD_INCOMPLETE,
  // Chỉ mục đích có rộng tối thiểu gặp lý do này.
  too_small: "Ảnh quá nhỏ: cần rộng ít nhất 600 px. Xuất lại ảnh rồi tải lên",
};

/** Câu hiện trên dòng tải lên khi máy chủ từ chối ảnh (rejectReason); lý do khác hay thiếu → câu xử lý không xong. */
export function rejectText(reason: string | undefined): string {
  return (reason === undefined ? undefined : REJECT[reason]) ?? TEXT_PROCESSING_FAILED;
}

/** Câu khi ảnh xử lý quá thời gian chờ. */
export const TEXT_PROCESSING_TIMEOUT = TEXT_PROCESSING_FAILED;

/** Câu khi createUpload, completeUpload lỗi: loại, cỡ tệp dùng câu của ảnh; lỗi khác câu chung. */
export function uploadErrorText(err: unknown): string {
  if (err instanceof ApiError && err.code === "file_type_not_allowed") return TEXT_TYPE;
  if (err instanceof ApiError && err.code === "file_too_large") return TEXT_TOO_LARGE;
  return errorMessage(err);
}

/** Dời phần tử ở vị trí from sang vị trí to (to quá cuối → cuối). */
export function moveTo<T>(ids: readonly T[], from: number, to: number): T[] {
  const out = [...ids];
  const [x] = out.splice(from, 1);
  if (x === undefined) return [...ids];
  out.splice(Math.min(Math.max(to, 0), out.length), 0, x);
  return out;
}
