// Luật thuần của tab Sự cố giao hàng (docs/plan/hang-mat-hong.md). Thêm một loại việc: khai một dòng ở KINDS; loại chưa
// khai vẫn hiện là "Việc khác", nằm trong nhóm Khác.
import type { ShipmentReviewItem } from "../../api";
import { PERM, type Need } from "../../shared/khung";
import { carrierName } from "../shipping/quoteRules";
import { isClosed } from "../shipping/shipmentRules";

export type IncidentGroup = "mat" | "chua-ro" | "bat-thuong" | "khac";
/** Nút của dòng: ba popup Ghi kết quả (hàng mất/hỏng, chưa rõ đã tạo, chưa rõ đã hủy), Đã xử lý, hay chỉ mở đơn. */
export type IncidentAct = "loss" | "create" | "cancel" | "done" | "open";

interface Kind {
  group: IncidentGroup;
  /** Chuyện gì xảy ra; `c` là tên hãng. */
  title: (c: string, detail: Readonly<Record<string, string>>) => string;
  /** `self`: shop tự giao, không có hãng nào để hỏi. */
  todo: (c: string, self: boolean) => string;
  act: IncidentAct;
}

const KINDS: Readonly<Record<string, Kind>> = {
  lost_or_damaged: {
    group: "mat",
    title: (c, d) => `${c} báo ${d.canonical === "damaged" ? "hỏng" : "mất"} hàng`,
    todo: (c) => `Hỏi ${c} hàng có về không, rồi ghi kết quả`,
    act: "loss",
  },
  missing_items: {
    group: "mat",
    title: () => "Hàng hoàn về thiếu món",
    todo: (c, self) => (self ? "Tìm lại phần thiếu, xong thì đóng việc" : `Báo ${c} phần thiếu, xong thì đóng việc`),
    act: "done",
  },
  in_doubt_create: {
    group: "chua-ro",
    title: (c) => `Chưa rõ ${c} đã nhận đơn`,
    todo: (c) => `Tìm đơn trên trang ${c}, có hay không thì ghi lại`,
    act: "create",
  },
  in_doubt_cancel: {
    group: "chua-ro",
    title: (c) => `Chưa rõ ${c} đã hủy đơn`,
    todo: (c) => `Tìm đơn trên trang ${c}, đã hủy hay chưa thì ghi lại`,
    act: "cancel",
  },
  manual_cancel: {
    group: "chua-ro",
    title: (c) => `${c} chưa hủy được đơn`,
    todo: (c) => `Hủy trên trang ${c}, rồi ghi kết quả`,
    act: "cancel",
  },
  partial_reported: {
    group: "bat-thuong",
    title: (c) => `${c} báo giao một phần`,
    todo: () => "Mở đơn, xem khách nhận những món nào",
    act: "open",
  },
  return_message: {
    group: "bat-thuong",
    title: () => "Khách hủy khi hàng đang đi",
    todo: (c) => `Mở đơn, chép tin nhắn vào nhóm chat với ${c}`,
    act: "open",
  },
  return_request_failed: {
    group: "bat-thuong",
    title: (c) => `${c} không nhận yêu cầu hoàn`,
    todo: (c) => `Gọi ${c} nhờ hoàn hàng, xong thì đóng việc`,
    act: "done",
  },
  delivered_after_return: {
    group: "bat-thuong",
    title: (c) => `${c} vẫn giao dù đã yêu cầu hoàn`,
    todo: (c) => `Hỏi khách và ${c}, đối chiếu tiền thu hộ rồi đóng việc`,
    act: "done",
  },
  cancel_conflict: {
    group: "bat-thuong",
    title: (c) => `Đã yêu cầu hủy nhưng ${c} vẫn giao`,
    todo: (c) => `Gọi ${c} chặn hàng, xong thì đóng việc`,
    act: "done",
  },
  not_current_moved: {
    group: "bat-thuong",
    title: () => "Vận đơn cũ vẫn có hàng đi",
    todo: (c) => `Gọi ${c} chặn hoặc hoàn vận đơn cũ, xong thì đóng việc`,
    act: "done",
  },
  carrier_ticket: {
    group: "bat-thuong",
    title: (c) => `${c} đang giữ hàng`,
    todo: (c) => `Gọi ${c} theo mã vận đơn, hết giữ thì đóng việc`,
    act: "done",
  },
  stock_short: {
    group: "khac",
    title: () => "Kho thiếu tồn khi hàng đã đi",
    todo: () => "Kiểm và sửa số tồn trong kho, xong thì đóng việc",
    act: "done",
  },
  tracking_conflict: {
    group: "khac",
    title: () => "Mã vận đơn trùng hoặc khác mã đã lưu",
    todo: (c) => `Đối chiếu mã trên trang ${c}, xong thì đóng việc`,
    act: "done",
  },
  invalid_edge: {
    group: "khac",
    title: (c) => `${c} báo trạng thái không khớp với đơn`,
    todo: (c) => `Xem lịch trình trên trang ${c}, xong thì đóng việc`,
    act: "done",
  },
  unmapped_status: {
    group: "khac",
    title: (c) => `${c} báo trạng thái lạ`,
    todo: (c) => `Xem trạng thái trên trang ${c}, xong thì đóng việc`,
    act: "done",
  },
};
const OTHER: Kind = {
  group: "khac",
  title: () => "Việc khác",
  todo: (c) => `Mở đơn, đối chiếu với trang ${c} rồi đóng việc`,
  act: "done",
};
const kindOf = (kind: string): Kind => (Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined) ?? OTHER;

export const GROUPS: readonly { key: IncidentGroup; text: string }[] = [
  { key: "mat", text: "Mất, hỏng, thiếu" },
  { key: "chua-ro", text: "Chưa rõ kết quả" },
  { key: "bat-thuong", text: "Giao, hoàn bất thường" },
  { key: "khac", text: "Khác" },
];

type Counts = Readonly<Record<string, number>>;
/** Số việc của một nhóm; không chọn nhóm thì mọi việc. */
export const groupCount = (counts: Counts, group?: IncidentGroup) =>
  Object.entries(counts).reduce((n, [k, v]) => n + (group === undefined || kindOf(k).group === group ? v : 0), 0);

/** Các loại máy chủ cần lọc cho một nhóm: loại đã khai, cộng loại lạ đang có việc (nhóm Khác). */
export const groupKinds = (group: IncidentGroup, counts: Counts): string[] =>
  [...new Set([...Object.keys(KINDS), ...Object.keys(counts)])].filter((k) => kindOf(k).group === group);

const NEED: Readonly<Record<IncidentAct, Need | undefined>> = {
  loss: PERM.shipmentIncident,
  create: PERM.shipmentShip,
  cancel: PERM.shipmentIncident,
  done: PERM.shipmentIncident,
  open: undefined,
};

export function incidentOf(it: Pick<ShipmentReviewItem, "kind" | "detail" | "carrierKey" | "shipmentStatus">) {
  const k = kindOf(it.kind);
  const carrier = carrierName(it.carrierKey ?? "", "hãng");
  // Vận đơn đã khép (hãng tìm thấy hàng và giao xong…) thì không còn kết quả mất, hỏng để ghi, chỉ đóng việc.
  const act = k.act === "loss" && it.shipmentStatus !== undefined && isClosed(it.shipmentStatus) ? "done" : k.act;
  const title = k.title(carrier, it.detail ?? {});
  return {
    carrier,
    title: title.charAt(0).toUpperCase() + title.slice(1),
    todo: k.todo(carrier, it.carrierKey === "self"),
    act,
    need: NEED[act],
  };
}

export const ACT_TEXT: Readonly<Record<IncidentAct, string>> = {
  loss: "Ghi kết quả",
  create: "Ghi kết quả",
  cancel: "Ghi kết quả",
  done: "Đã xử lý",
  open: "Mở đơn",
};

const MINUTE = 60_000;
/** "40 phút", "2 giờ", "3 ngày": việc đã chờ bao lâu. */
export function waitedText(createdAt: string, now: number): string {
  const m = Math.max(Math.floor((now - Date.parse(createdAt)) / MINUTE), 0);
  if (m < 60) return `${String(m)} phút`;
  if (m < 24 * 60) return `${String(Math.floor(m / 60))} giờ`;
  return `${String(Math.floor(m / (24 * 60)))} ngày`;
}
