// Mở form Thêm đơn cho một khách từ màn khác (màn Khách hàng) rồi quay lại đúng chỗ đó.

/** Props cho Link. Đường chỉ mang mã khách, không SĐT; `state` báo form đóng thì lùi về (còn sau khi tải lại trang). */
export const newOrderLink = (customerId: string) => ({ to: `/don?moi=${customerId}`, state: { veLai: true } });

/** Form Thêm đơn đang mở có phải đi từ newOrderLink không. */
export const fromNewOrderLink = (state: unknown): boolean =>
  typeof state === "object" && state !== null && "veLai" in state;
