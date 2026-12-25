// Luật mật khẩu (PQ-7): máy chủ kiểm lại; ở đây chỉ để báo đỏ đúng ô.

export const TEXT_WEAK_PASSWORD = "Mật khẩu quá dễ đoán, chọn mật khẩu khác";

export function validatePassword(password: string, username: string): string | undefined {
  if (password === "") return "Nhập mật khẩu";
  // Đếm theo ký tự, không theo đơn vị UTF-16.
  const length = Array.from(password).length;
  if (length < 12) return "Mật khẩu cần ít nhất 12 ký tự";
  if (length > 128) return "Mật khẩu tối đa 128 ký tự";
  const name = username.trim().toLowerCase();
  if (name !== "" && password.toLowerCase().includes(name)) return "Mật khẩu không được chứa tên đăng nhập";
  return undefined;
}
