// Sự cố giao hàng giả cho hồ sơ "thuong" của dev:gia: đủ nhóm việc, một loại lạ, khách tên dài. Ghi mất/hỏng, đã xử lý
// thì việc rời danh sách. POST /gia/su-co {"loi": true}: lần ghi kế tiếp trả 409 invalid_transition.
import type { Order, Shipment, ShipmentReviewItem } from "../src/api/index.ts";
import { donGia } from "./fakeDon.ts";
import { ago, errOf, ok, uuid, type Reply } from "./reply.ts";

type Obj = Record<string, unknown>;
const err = errOf("sc");
const get = (path: string) => donGia("GET", new URL(`http://gia/api/v1${path}`), {})?.body;
const orders = (label: string) => (get(`/orders?limit=100&label=${label}`) as { items: Order[] }).items;

/** Loại việc, nhãn đơn để gắn, giờ đã chờ, chi tiết. */
const PLAN: readonly [string, string, number, Record<string, string>?][] = [
  ["unmapped_status", "shipping", 130],
  ["loai_moi", "shipping", 121],
  ["carrier_ticket", "shipping", 74],
  ["missing_items", "returned", 26, { missingQty: "1" }],
  ["manual_cancel", "cancel_requested", 9],
  ["lost_or_damaged", "delivery_failed", 5, { canonical: "damaged" }],
  ["lost_or_damaged", "shipping", 2, { canonical: "lost" }],
  ["partial_reported", "delivered", 1.5],
  ["in_doubt_create", "sending", 0.7],
];
let items: ShipmentReviewItem[] | undefined;
let fail = false;

function all(): ShipmentReviewItem[] {
  items ??= PLAN.flatMap(([kind, label, hours, detail], i) => {
    const o = orders(label)[i % 3];
    if (o === undefined) return [];
    const full = get(`/orders/${o.id}`) as Order;
    const s = get(`/shipments/${full.currentShipmentId ?? ""}`) as Shipment | undefined;
    if (s?.id === undefined) return [];
    // Đối tượng sống của fakeDon: chi tiết đơn thấy cùng sự cố.
    s.needsReview = true;
    if (kind === "lost_or_damaged")
      s.lossReport = { kind: detail?.canonical === "damaged" ? "damaged" : "lost", reportedAt: ago(hours) };
    return [
      {
        anomalyId: uuid(0x99, i),
        shipmentId: s.id,
        orderId: o.id,
        orderCode: o.code,
        kind,
        label: kind,
        customerName:
          kind === "lost_or_damaged"
            ? "Nguyễn Thị Hoàng Anh Thư Phương Thảo Vy (khách quen ở Đà Nẵng)"
            : (full.customer?.fullName ?? "Khách"),
        carrierKey: "spx",
        ...(s.trackingCode === undefined ? {} : { trackingCode: s.trackingCode }),
        shipmentStatus: s.status,
        ...(detail === undefined ? {} : { detail }),
        createdAt: ago(hours),
      },
    ];
  });
  return items;
}

function close(match: (it: ShipmentReviewItem) => boolean): Reply | undefined {
  if (fail) {
    fail = false;
    return err(409, "invalid_transition");
  }
  items = all().filter((it) => !match(it));
  return undefined;
}

export function suCoGia(method: string, url: URL, body: Obj): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  if (method === "POST" && path === "/gia/su-co") {
    fail = body.loi === true;
    return ok({});
  }
  // Gắn sự cố vào vận đơn trước khi ai đọc đơn.
  if (path.startsWith("/orders") || path.startsWith("/shipments")) all();
  if (method === "GET" && path === "/shipments/review") {
    const kinds = url.searchParams.getAll("kinds");
    const rows = all().filter((it) => kinds.length === 0 || kinds.includes(it.kind));
    const kindCounts: Record<string, number> = {};
    for (const it of all()) kindCounts[it.kind] = (kindCounts[it.kind] ?? 0) + 1;
    return ok({
      items: rows.slice(0, Number(url.searchParams.get("limit") ?? "50")),
      counts: { carrierCancelled: 0, review: all().length, stuck: 0, inDoubt: 1 },
      kindCounts,
    });
  }
  const anomaly = /^\/shipment-anomalies\/([^/]+)\/resolve$/u.exec(path)?.[1];
  if (anomaly !== undefined) {
    const it = all().find((x) => x.anomalyId === anomaly);
    if (it === undefined) return err(404, "not_found");
    return (
      close((x) => x === it) ??
      ok({ ...it, id: it.anomalyId, status: "resolved", resolution: body.resolution, resolvedAt: ago(0) })
    );
  }
  const m = /^\/shipments\/([^/]+)\/(loss|resolve-create|manual-status|resend)$/u.exec(path);
  if (m === null || method !== "POST") return undefined;
  const s = get(`/shipments/${m[1] ?? ""}`) as Shipment | undefined;
  if (s === undefined) return err(404, "not_found");
  const no = close((x) => x.shipmentId === s.id);
  if (no !== undefined) return no;
  s.needsReview = false;
  if (m[2] === "loss") {
    delete s.lossReport;
    s.status = body.outcome === "lost" ? "returned" : "returning";
  } else if (m[2] === "resolve-create") {
    if (body.result === "created")
      Object.assign(s, { createState: "created", status: "awaiting_pickup", trackingCode: body.trackingCode });
    else s.createState = "not_sent";
  } else if (m[2] === "resend") s.createState = "pending";
  else s.status = body.to === "cancelled" ? "cancelled" : "shipping";
  return ok(s);
}
