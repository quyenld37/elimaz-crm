// Yêu cầu về đơn hàng giả cho hồ sơ "thuong" của dev:gia: đủ 4 loại, mọi trạng thái máy chủ cho phép (Đã xác nhận đổi,
// Đã nhận hàng gửi về chỉ có ở Đổi hàng), 0 và 5 ảnh, lời khách 1.000 chữ, món muốn đổi đã hết hàng. Gắn vào đơn giả
// thật để nút mở đơn chạy được. POST /gia/yeu-cau {"nguoikhac": true}: lệnh đổi trạng thái kế tiếp trả version_conflict;
// {"moi": true}: thêm một yêu cầu mới (số trên menu tăng ở lần đọc sau). Luật chặn theo máy chủ thật.
import type {
  OrderRequest,
  OrderRequestKind,
  OrderRequestStatus,
  OrderRequestSummary,
  SetOrderRequestStatusRequest,
} from "../src/api/index.ts";
import { donGia } from "./fakeDon.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const err = (status: number, error: string): Reply => ({ status, body: { error, request_id: "gia-yc" } });
const uuid = (kind: number, n: number) =>
  `0195f3b2-${kind.toString(16).padStart(4, "0")}-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

interface Order {
  id: string;
  code: string;
  label: string;
  customerName: string;
}

const OPEN: readonly OrderRequestStatus[] = ["received", "in_review", "needs_info", "confirmed", "items_received"];
const CLOSED: readonly OrderRequestStatus[] = ["resolved", "rejected", "cancelled"];
const NEXT: Partial<Record<OrderRequestStatus, readonly OrderRequestStatus[]>> = {
  received: ["in_review", "needs_info", "confirmed", "resolved", "rejected"],
  in_review: ["needs_info", "confirmed", "resolved", "rejected"],
  needs_info: ["in_review", "rejected"],
  confirmed: ["items_received", "rejected"],
  items_received: ["resolved", "rejected"],
};
const REASONS: Record<OrderRequestKind, string> = {
  cancel: "CHANGED_MIND",
  exchange: "SIZE",
  return: "QUALITY",
  question: "OTHER",
};
const LONG_NOTE =
  "Shop ơi mình nhận hàng rồi nhưng áo mặc bị chật phần vai và ngực, mình muốn đổi sang size lớn hơn giúp mình nhé. "
    .repeat(10)
    .slice(0, 1000);
const PHOTO = "https://pos.nvncdn.com/01693a-220244/ps/EA27-044-SM-DAI-TAY-LINEN-NU-XANH-S.jpg";

function orders(): Order[] {
  const r = donGia("GET", new URL("http://gia/api/v1/orders?limit=100"), {});
  return (r?.body as { items: Order[] }).items;
}

function make(n: number, kind: OrderRequestKind, status: OrderRequestStatus, list: readonly Order[]) {
  const want = kind === "cancel" ? ["new", "confirmed", "shipping"] : ["delivered"];
  const fit = list.filter((o) => want.includes(o.label));
  const o = fit[n % fit.length] ?? list[0];
  if (o === undefined) throw new Error("không có đơn giả");
  const createdAt = ago(n * 5 + 1);
  const goods = kind === "exchange" || kind === "return";
  // Yêu cầu đầu: 5 ảnh (có ảnh đang xử lý, ảnh mất, ảnh hỏng link) và lời khách 1.000 chữ.
  const photos = n % 4 === 1 ? 5 : n % 4 === 2 ? 2 : 0;
  const d: OrderRequest = {
    id: uuid(0x91, n),
    ref: `YC${String(148 + n).padStart(7, "0")}`,
    orderId: o.id,
    orderCode: o.code,
    kind,
    status,
    reasonCode: REASONS[kind],
    customerNote: n % 4 === 1 ? LONG_NOTE : "Shop xem giúp mình với ạ",
    conditionConfirmed: goods,
    lines: goods
      ? [
          {
            variantId: uuid(0x22, n),
            qty: 1,
            reason: "TOO_SMALL",
            sku: "EA27.044-XANH-M",
            name: "Sơ mi dài tay linen nữ cổ đức phối nút ngọc trai dáng suông công sở - Xanh - M",
            ...(kind === "exchange"
              ? {
                  wantVariantId: uuid(0x23, n),
                  want: {
                    sku: "EA27.044-XANH-L",
                    productName: "Sơ mi dài tay linen nữ cổ đức phối nút ngọc trai dáng suông công sở",
                    color: "Xanh",
                    size: "L",
                    available: n % 3 === 0 ? 7 : 0,
                    warehouseName: "ELIMAZ",
                  },
                }
              : {}),
          },
        ]
      : [],
    messages:
      status === "received"
        ? []
        : [
            {
              id: uuid(0x92, n * 10),
              authorType: "staff",
              authorName: "Trần Thị Thử Kho",
              body: "Shop đã nhận yêu cầu, chị đợi shop kiểm tra nhé ạ.",
              visibleToCustomer: true,
              createdAt: ago(n * 5),
            },
            {
              id: uuid(0x92, n * 10 + 1),
              authorType: "staff",
              authorName: "Quyên",
              body: "Khách quen, ưu tiên xử lý trong ngày.",
              visibleToCustomer: false,
              createdAt: ago(n * 5),
            },
          ],
    files: Array.from({ length: photos }, (_, i) => {
      const fileId = uuid(0x93, n * 10 + i);
      if (i === 2) return { fileId, status: "processing" };
      if (i === 3) return { fileId, status: "missing" };
      return { fileId, status: "ready", url: i === 4 ? `${PHOTO}.hong` : PHOTO };
    }),
    history:
      status === "received"
        ? []
        : [{ fromStatus: "received", toStatus: status, actorType: "staff", actorName: "Quyên", at: ago(n * 5) }],
    ...(status === "confirmed" || status === "items_received"
      ? {
          shipBack: {
            address: "25 Nguyễn Huệ, Phường Sài Gòn, TP Hồ Chí Minh",
            packageCode: "YC148",
            deadline: ago(-72),
          },
        }
      : {}),
    ...(status === "rejected" ? { outcome: { reason: "Sản phẩm đã qua sử dụng, đã giặt." } } : {}),
    createdAt,
    updatedAt: createdAt,
    version: 1,
  };
  return { d, customerName: o.customerName };
}

let rows: ReturnType<typeof make>[] | undefined;
let conflict = false;

function all() {
  if (rows === undefined) {
    const list = orders();
    let n = 0;
    rows = [];
    for (const status of [...OPEN, ...CLOSED]) {
      for (const kind of ["exchange", "return", "cancel", "question"] as const) {
        if ((status === "confirmed" || status === "items_received") && kind !== "exchange") continue;
        rows.push(make(++n, kind, status, list));
      }
    }
  }
  return rows;
}

const summary = ({ d, customerName }: ReturnType<typeof make>): OrderRequestSummary => ({
  id: d.id,
  ref: d.ref,
  orderId: d.orderId,
  orderCode: d.orderCode,
  kind: d.kind,
  status: d.status,
  reasonCode: d.reasonCode,
  customerName,
  photoCount: d.files.length,
  ...(d.shipBack === undefined ? {} : { shipBackDeadline: d.shipBack.deadline }),
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
  version: d.version,
});

export function yeuCauGia(method: string, url: URL, body: Obj): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  if (method === "POST" && path === "/gia/yeu-cau") {
    if (body.nguoikhac === true) conflict = true;
    if (body.moi === true) all().unshift(make(all().length + 1, "return", "received", orders()));
    return ok({});
  }
  if (!path.startsWith("/order-requests")) return undefined;
  if (method === "GET" && path === "/order-requests/counts") {
    const statuses = [...OPEN, ...CLOSED].map((status) => ({
      status,
      count: all().filter((r) => r.d.status === status).length,
    }));
    const open = all().filter((r) => OPEN.includes(r.d.status)).length;
    return ok({ statuses, open, total: all().length });
  }
  if (method === "GET" && path === "/order-requests") {
    const q = url.searchParams;
    const want = [...q.getAll("statuses"), ...q.getAll("status")];
    const text = (q.get("q") ?? "").toLowerCase();
    if (/^\d{1,3}$/u.test(text)) return err(422, "query_too_short");
    const hits = all().filter(
      (r) =>
        (want.length === 0 || want.includes(r.d.status)) &&
        (q.get("kind") === null || q.get("kind") === r.d.kind) &&
        `${r.d.ref} ${r.d.orderCode} ${r.customerName}`.toLowerCase().includes(text),
    );
    const at = Number(q.get("cursor") ?? "0");
    const end = at + Number(q.get("limit") ?? "50");
    return ok({ items: hits.slice(at, end).map(summary), ...(end < hits.length ? { nextCursor: String(end) } : {}) });
  }
  const [, , rid, act] = path.split("/");
  const row = all().find((r) => r.d.id === rid);
  if (row === undefined) return err(404, "not_found");
  const d = row.d;
  if (method === "GET") return ok(d);
  if (act === "messages") {
    const visible = body.visibleToCustomer === true;
    if (visible && CLOSED.includes(d.status)) return err(422, "invalid_transition");
    const m = {
      id: uuid(0x94, d.messages.length),
      authorType: "staff" as const,
      authorName: "Quyên",
      body: String(body.body),
      visibleToCustomer: visible,
      createdAt: ago(0),
    };
    d.messages.push(m);
    return ok(m, 201);
  }
  const b = body as SetOrderRequestStatusRequest;
  if (conflict) {
    conflict = false;
    d.version++;
    return err(409, "version_conflict");
  }
  if (b.version !== d.version) return err(409, "version_conflict");
  if (!(NEXT[d.status] ?? []).includes(b.status) || (b.status === "confirmed" && d.kind !== "exchange")) {
    return err(422, "invalid_transition");
  }
  d.history?.push({ fromStatus: d.status, toStatus: b.status, actorType: "staff", actorName: "Quyên", at: ago(0) });
  d.status = b.status;
  d.version++;
  if (b.message !== undefined) {
    d.messages.push({
      id: uuid(0x94, d.messages.length),
      authorType: "staff",
      authorName: "Quyên",
      body: b.message,
      visibleToCustomer: true,
      createdAt: ago(0),
    });
  }
  if (b.shipBack !== undefined) d.shipBack = { ...b.shipBack, deadline: `${b.shipBack.deadline}T16:59:59Z` };
  if (b.outcome !== undefined) d.outcome = b.outcome;
  return ok(d);
}
