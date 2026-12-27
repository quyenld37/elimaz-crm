// SĐT bị che: người thiếu quyền xem SĐT nhận "******1234" từ máy chủ. Số có dấu * không bao giờ được gửi ngược lên.

export const isMasked = (phone: string): boolean => phone.includes("*");

/**
 * Phần `phone` của thân sửa: chưa gõ lại (còn dấu *, hay để trống ô đang che) thì không có khóa phone, máy chủ giữ số
 * cũ.
 */
export function phonePatch(old: string, typed: string): { phone?: string } {
  if (isMasked(typed) || (typed === "" && isMasked(old))) return {};
  return { phone: typed };
}
