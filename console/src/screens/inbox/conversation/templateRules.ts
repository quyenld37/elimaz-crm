// Luật thuần của mẫu trả lời trong ô soạn (plan docs/plan/hop-chat.md, việc 6): khi nào "/" mở danh sách, lọc mẫu, Enter
// làm gì, chèn chữ đã điền vào đâu, báo thiếu gì. Không gọi API, không đụng DOM.
import type { ReplyTemplate, ReplyTemplateImage } from "../../../api";
import { keyAction, type EnterKey } from "./composerRules";

/** Đoạn "/…" đang gõ: từ dấu / tới con trỏ. */
export interface Slash {
  start: number;
  end: number;
  query: string;
}

/** "/" chỉ mở danh sách khi đứng đầu ô hay sau dấu cách, để "24/12" hay đường link không mở. */
export function slashQuery(text: string, caret: number): Slash | null {
  const m = /(?:^|\s)\/([^\s/]*)$/u.exec(text.slice(0, caret));
  if (m === null) return null;
  const query = m[1] ?? "";
  return { start: caret - query.length - 1, end: caret, query };
}

/** Không dấu, chữ thường: "bao gia" khớp "Báo giá". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();

/** Mẫu dùng được ở trang này và khớp chữ đang gõ; tên gọi tắt khớp từ đầu đứng trước. */
export function matchTemplates(items: readonly ReplyTemplate[], query: string, pageId: string): ReplyTemplate[] {
  const q = fold(query.trim());
  const rank = (t: ReplyTemplate) => (fold(t.shortcut).startsWith(q) ? 0 : 1);
  return items
    .filter((t) => (t.pageId === undefined || t.pageId === pageId) && fold(`${t.shortcut} ${t.title}`).includes(q))
    .sort((a, b) => rank(a) - rank(b));
}

/** pick: chọn mẫu đang trỏ; block: nuốt phím, không gửi; pass: để ô soạn xử lý như không có danh sách. */
export function pickerEnter(
  e: EnterKey,
  list: { loading: boolean; matches: number; query: string },
): "pick" | "block" | "pass" {
  // Không phải Enter trơn (Shift, bộ gõ đang chốt chữ) thì không phải việc của danh sách.
  if (keyAction(e, false) !== "send") return "pass";
  if (list.loading) return "block";
  if (list.matches > 0) return "pick";
  return list.query === "" ? "pass" : "block";
}

/** Chỗ chèn chốt lúc bấm chọn. `token` là đoạn "/…" sẽ bị thay; rỗng thì chèn thêm tại con trỏ (nút Mẫu). */
export interface Spot {
  start: number;
  end: number;
  token: string;
}

/**
 * Chèn `piece` vào chữ hiện tại của ô. null: đoạn "/…" lúc bấm không còn ở đó (đã xóa, đã gửi), bỏ chứ không đoán chỗ.
 */
export function fillAt(current: string, spot: Spot, piece: string): { text: string; caret: number } | null {
  if (spot.token !== "") {
    if (current.slice(spot.start, spot.end) !== spot.token) return null;
    return { text: current.slice(0, spot.start) + piece + current.slice(spot.end), caret: spot.start + piece.length };
  }
  const at = spot.start > current.length ? current.length : spot.start;
  const before = current.slice(0, at);
  const after = current.slice(at);
  const head = before === "" || /\s$/u.test(before) ? before : `${before} `;
  const tail = after === "" || /^\s/u.test(after) ? after : ` ${after}`;
  return { text: head + piece + tail, caret: head.length + piece.length };
}

const PLACEHOLDER: Readonly<Record<string, string>> = {
  ten_khach: "tên khách",
  ten_page: "tên trang",
  ma_don: "mã đơn",
  nhan_vien: "tên nhân viên",
  ma_van_don: "mã vận đơn",
};

/** Nội dung mẫu cho danh sách chọn: {ma_don} thành [mã đơn]. */
export const readableBody = (body: string): string =>
  body.replace(/\{([a-z_]+)\}/g, (whole, name: string) => {
    const text = PLACEHOLDER[name];
    return text === undefined ? whole : `[${text}]`;
  });

/** Ảnh của mẫu còn gửi được; ảnh đã mất (không có đường dẫn) thì đếm riêng để báo. */
export function usableImages(images: readonly ReplyTemplateImage[] | undefined) {
  const list = (images ?? []).flatMap(({ fileId, url }) => (url === undefined ? [] : [{ fileId, url }]));
  return { list, lost: (images?.length ?? 0) - list.length };
}

/** Mẫu điền dữ liệu riêng của một khách: đăng công khai thì người khác đọc được. */
export const exposesPrivate = (body: string): boolean => /\{ma_(don|van_don)\}/.test(body);

const MISSING: Readonly<Record<string, string>> = {
  ma_don: "Khách chưa có đơn nên chưa điền được mã đơn.",
  ma_van_don: "Đơn của khách chưa có mã vận đơn.",
  ten_khach: "Chưa có tên khách để điền.",
  ten_page: "Chưa đọc được tên trang để điền.",
  nhan_vien: "Chưa có tên nhân viên để điền.",
};

/** Câu báo khi máy chủ trả template_variable_missing kèm tên biến. */
export const missingText = (name: unknown): string =>
  `${(typeof name === "string" ? MISSING[name] : undefined) ?? "Mẫu thiếu thông tin để điền."} Chưa chèn gì.`;
