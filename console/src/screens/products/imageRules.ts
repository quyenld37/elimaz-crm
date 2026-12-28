// Luật thuần của khối Ảnh trên màn Sửa mẫu (kế hoạch M1 Task 325, trạng
// thái E): thứ tự gửi reorderProductImages, lựa chọn màu của ảnh.

/** Thứ tự sau khi gắn ảnh thay ảnh mất: ảnh mới đứng đúng chỗ ảnh mất, ảnh mất ngay sau (rồi bị xóa). */
export function replaceOrder(ids: readonly string[], lostId: string, newId: string): string[] {
  return ids.flatMap((x) => (x === newId ? [] : x === lostId ? [newId, lostId] : [x]));
}

export interface ColorChoice {
  value: string;
  label: string;
}

/**
 * Lựa chọn của ô "Màu của ảnh": màu đang ghi trên ảnh nếu không còn biến thể nào mang màu đó (đổi tên màu biến thể
 * không kéo theo ảnh), các màu của biến thể (không trùng), rồi "Chưa gắn" (ảnh chung, value rỗng).
 */
export function colorChoices(current: string | undefined, colors: readonly string[]): ColorChoice[] {
  const uniq = [...new Set(colors)];
  const out: ColorChoice[] = [];
  if (current !== undefined && current !== "" && !uniq.includes(current))
    out.push({ value: current, label: `${current} (không còn biến thể)` });
  for (const c of uniq) out.push({ value: c, label: c });
  out.push({ value: "", label: "Chưa gắn" });
  return out;
}
