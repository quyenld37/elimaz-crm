// Câu báo khi khổ giấy không in đủ món của đơn. Phần đo nằm ở shared/in/printFit.ts.
import { ORDER_KINDS, type PrintKey } from "../../shared/in/printTemplates";
import type { Fits } from "../../shared/in/printFit";

/** Nhiều đơn hơn số này thì chỉ nêu SHORT mã đầu. */
const FULL = 5;
const SHORT = 3;

const either = (xs: readonly string[]) =>
  xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} hoặc ${xs.at(-1) ?? ""}`;

/** Khổ in trọn mọi đơn trên một tờ. Có A4, A5 thì chỉ nêu hai khổ đó: K80 cần máy in khác. */
function better(fits: Fits): string {
  const ok = (key: PrintKey) => fits[key]?.every((f) => f === "vua") === true;
  const sheets = [ok("a4") ? "A4" : "", ok("a5") ? "A5" : ""].filter((x) => x !== "");
  if (sheets.length > 0) return ` Nên in ${either(sheets)}.`;
  return ok("k80") ? " Nên in khổ 80mm." : "";
}

export interface PrintedOrder {
  code: string;
  items: readonly unknown[];
}

/** null: khổ này in đủ, hoặc không đo được. */
export function cutText(orders: readonly PrintedOrder[], key: PrintKey, fits: Fits): string | null {
  const cut = orders.filter((_, i) => fits[key]?.[i] === "cat");
  const [one] = cut;
  if (one === undefined) return null;
  if (orders.length === 1) {
    return `Đơn ${one.code} có ${String(one.items.length)} món, khổ này không in đủ.${better(fits)}`;
  }
  const codes = cut.slice(0, cut.length > FULL ? SHORT : FULL).map((o) => o.code);
  const rest = cut.length - codes.length;
  const list = codes.join(", ") + (rest > 0 ? ` và ${String(rest)} đơn nữa` : "");
  return `${String(cut.length)} đơn không in đủ món ở khổ này: ${list}.${better(fits)}`;
}

/** Chỗ bấm khổ nào in luôn khổ đó: nêu tên mọi khổ in thiếu. */
export function cutKindsText(order: PrintedOrder, fits: Fits): string | null {
  const names = ORDER_KINDS.filter((k) => fits[k.key]?.[0] === "cat").map((k) => `"${k.text}"`);
  if (names.length === 0) return null;
  return `Đơn ${order.code} có ${String(order.items.length)} món, kiểu ${names.join(", ")} không in đủ.${better(fits)}`;
}
