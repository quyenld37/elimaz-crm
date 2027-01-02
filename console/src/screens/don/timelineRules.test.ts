import { expect, it } from "vitest";
import type { ShipmentEvent, TimelineItem } from "../../api";
import { historyRows, journeySteps } from "./timelineRules";

const at = "2026-12-22T01:00:00Z";
const e = (
  kind: string,
  summary?: Record<string, string>,
  note?: string,
  actorType: TimelineItem["actorType"] = "staff",
): TimelineItem => ({
  at,
  kind,
  refId: "1",
  actorType,
  ...(summary === undefined ? {} : { summary }),
  ...(note === undefined ? {} : { note }),
});
const one = (...a: Parameters<typeof e>) => historyRows([e(...a)])[0];

it("lịch trình đơn: tạo, đổi trạng thái, chờ, sửa, ghi chú; loại lạ bỏ qua", () => {
  expect(one("status", { to: "new" })).toMatchObject({ action: "Tạo đơn hàng", change: "Mới" });
  expect(one("status", { from: "new", to: "confirmed" })).toMatchObject({
    action: "Đổi trạng thái",
    change: "Mới → Đã xác nhận",
  });
  expect(one("status", { from: "new", to: "new", toPending: "out_of_stock" })?.change).toBe("Mới → Hết hàng");
  expect(one("status", { from: "new", to: "new", fromPending: "awaiting_payment" })?.change).toBe(
    "Chờ chuyển khoản → Mới",
  );
  expect(one("status", { from: "new", to: "cancelled", reason: "duplicate" })?.detail).toBe("Đơn trùng");
  expect(one("edit", { shipAddress: "x", couponCode: "y" })?.change).toBe("Mã giảm giá, Địa chỉ giao");
  expect(one("note", undefined, "Gọi lại chiều")).toMatchObject({ action: "Ghi chú", change: "Gọi lại chiều" });
  expect(one("return", { code: "TH1", kind: "customer_return", status: "restocked", step: "received" })).toMatchObject({
    action: "Nhận hàng phiếu TH1",
    change: "Đã nhập kho",
    detail: "Khách trả",
  });
  // Máy chủ gửi trạng thái hiện tại của phiếu ở cả hai mục: mục tạo không được ghi "Đã nhập kho".
  expect(one("return", { code: "TH1", kind: "customer_return", status: "restocked", step: "created" })).toMatchObject({
    action: "Tạo phiếu TH1",
    change: "Khách trả",
    detail: null,
  });
  expect(one("payment", { method: "cash", amount: "50000" })?.change).toBe("50.000đ");
  expect(one("payment", { method: "refund", amount: "-50000" })).toMatchObject({
    action: "Hoàn tiền khách",
    change: "50.000đ",
  });
  expect(one("payment", { method: "bank_transfer", amount: "200000", from: "0", to: "200000" })).toMatchObject({
    action: "Tiền chuyển khoản",
    change: "200.000đ",
  });
  expect(one("payment", { method: "bank_transfer", amount: "-50000", from: "200000", to: "150000" })?.change).toBe(
    "200.000đ → 150.000đ",
  );
  expect(one("payment", { method: "deposit", amount: "-50000", from: "50000", to: "0" })).toMatchObject({
    action: "Tiền đặt cọc",
    change: "50.000đ → 0đ",
  });
  expect(one("payment", { method: "bank_transfer", amount: "-50000" })).toMatchObject({
    action: "Tiền chuyển khoản",
    change: "Giảm 50.000đ",
  });
  expect(one("claim")).toMatchObject({ action: "Nhận đơn", change: null });
  expect(one("print")).toMatchObject({ action: "In đơn hàng", change: null });
  expect(one("la-hoac")).toBeUndefined();
});

it("vận đơn: đủ các lần hãng báo, trạng thái trước lấy từ cùng vận đơn, tin đến muộn không tính là trạng thái trước", () => {
  const ship = (status: string, more: Record<string, string> = {}, by: TimelineItem["actorType"] = "carrier") =>
    e("shipment", { shipmentCode: "E1", status, ...more }, undefined, by);
  // Máy chủ trả mới nhất trước.
  const rows = historyRows([
    ship("delivered"),
    ship("awaiting_pickup", { ignoredReason: "older" }),
    ship("shipping"),
    ship("cancelled", { shipmentCode: "E0" }),
    ship("awaiting_pickup", { step: "created", carrierKey: "spx" }, "staff"),
  ]);
  expect(rows.map((r) => [r.action, r.change])).toEqual([
    ["HVC cập nhật trạng thái", "Đang chuyển → Thành công"],
    ["HVC cập nhật trạng thái", "Đang chuyển → Chờ thu gom"],
    ["HVC cập nhật trạng thái", "Chờ thu gom → Đang chuyển"],
    ["HVC cập nhật trạng thái", "Đã hủy"],
    ["Gửi đơn sang HVC", "Chờ thu gom"],
  ]);
  expect(rows[1]?.detail).toBe("Bỏ qua: cũ hơn trạng thái hiện tại");
  expect(rows[0]?.who).toBe("HVC");
  expect(rows[0]?.detail).toBe("Vận đơn E1");
});

it("đổi nhân viên bán hàng là sửa đơn, không có trạng thái Đang xác nhận", () => {
  const care = e("edit", { careBy: "x" });
  // Mới nhất trước.
  expect(historyRows([care, care, e("status", { to: "new" })]).map((r) => [r.action, r.change])).toEqual([
    ["Sửa đơn hàng", "Nhân viên bán hàng"],
    ["Sửa đơn hàng", "Nhân viên bán hàng"],
    ["Tạo đơn hàng", "Mới"],
  ]);
});

it("đơn web chuyển khoản, giao xong: có mục gửi hãng, tên người làm, không lặp mục Thành công", () => {
  const web = { actor: { id: "s", name: "" } };
  // Mới nhất trước.
  const rows = historyRows([
    e("status", { from: "confirmed", to: "delivered" }, undefined, "carrier"),
    e("shipment", { shipmentCode: "E1", status: "delivered" }, undefined, "carrier"),
    e("shipment", { shipmentCode: "E1", status: "shipping" }, undefined, "carrier"),
    e("shipment", { shipmentCode: "E1", status: "awaiting_pickup", step: "created", carrierKey: "spx" }),
    e("status", { from: "new", to: "new", fromPending: "awaiting_payment" }, undefined, "system"),
    { ...e("status", { from: "new", to: "new", toPending: "awaiting_payment" }, undefined, "service"), ...web },
    { ...e("status", { to: "new" }, undefined, "service"), ...web },
  ]);
  expect(rows.map((r) => [r.who, r.action, r.change, r.detail])).toEqual([
    ["HVC", "HVC cập nhật trạng thái", "Đang chuyển → Thành công", null],
    ["HVC", "HVC cập nhật trạng thái", "Chờ thu gom → Đang chuyển", null],
    ["Hệ thống", "Gửi đơn sang HVC", "Chờ thu gom", "SPX"],
    ["Hệ thống", "Đổi trạng thái", "Chờ chuyển khoản → Mới", null],
    ["Website", "Đổi trạng thái", "Mới → Chờ chuyển khoản", null],
    ["Website", "Tạo đơn hàng", "Mới", null],
  ]);
});

it("gửi hãng: hãng chưa nhận thì nói rõ; shop tự giao không ghi là gửi hãng", () => {
  expect(one("shipment", { shipmentCode: "E1", step: "created", carrierKey: "spx" })).toMatchObject({
    action: "Gửi đơn sang HVC",
    change: "Hãng chưa nhận",
  });
  expect(
    one("shipment", { shipmentCode: "E1", step: "created", carrierKey: "self", status: "awaiting_pickup" }),
  ).toMatchObject({ action: "Shop tự giao", change: "Chờ thu gom", detail: null });
});

it("hành trình viết như Nhanh: tạo đơn, chuẩn bị hàng, lấy hàng, giao hỏng rồi giao lại, giao xong", () => {
  const order = { id: "o1", createdAt: "2026-12-21T01:00:00Z" };
  const ship = { id: "s1", createdAt: at, createState: "created" as const, carrierKey: "spx" };
  const text = (...a: Parameters<typeof journeySteps>) => journeySteps(...a).map((s) => s.text);
  const ev = (day: string, status: ShipmentEvent["status"]) =>
    ({ occurredAt: `2026-12-${day}T01:00:00Z`, status }) as ShipmentEvent;
  const sent = ["Người bán đang chuẩn bị hàng", "Tạo đơn hàng"];
  expect(text(order, [], ship)).toEqual(sent);
  expect(text(order, [], { ...ship, createState: "manual" })).toEqual(sent);
  expect(text(order, [], { ...ship, createState: "pending" })).toEqual(["Tạo đơn hàng"]);
  // Máy chủ trả mới nhất trước hay cũ nhất trước đều ra cùng thứ tự.
  const events = [
    ev("28", "delivered"),
    ev("27", "shipping"),
    ev("26", "delivery_failed"),
    ev("25", "shipping"),
    ev("24", "shipping"),
  ];
  const all = [
    "Giao hàng thành công",
    "Đang giao hàng",
    "Giao hàng không thành công",
    "Đơn hàng đang được trung chuyển",
    "Đơn vị vận chuyển lấy hàng thành công",
    ...sent,
  ];
  expect(text(order, events, ship)).toEqual(all);
  expect(text(order, [...events].reverse(), ship)).toEqual(all);
  // Shop tự giao: không có hãng nào tới lấy hàng.
  expect(text(order, [ev("24", "shipping")], { ...ship, createState: "manual", carrierKey: "self" })).toEqual([
    "Đang giao hàng",
    "Tạo đơn hàng",
  ]);
});

it("hành trình ghi tên kho từng chặng, kể cả chặng trùng trạng thái; tin bị bỏ qua khác thì không hiện", () => {
  const order = { id: "o1", createdAt: "2026-12-21T01:00:00Z" };
  const ev = (day: string, more: Partial<ShipmentEvent>) =>
    ({ occurredAt: `2026-12-${day}T01:00:00Z`, status: "shipping", ...more }) as ShipmentEvent;
  const dup = { ignoredReason: "duplicate_state" };
  const steps = journeySteps(order, [
    ev("22", {}),
    ev("23", { ...dup, station: "HN2 SOC", heading: false }),
    ev("24", { ...dup, station: "DN Mega SOC", heading: true }),
    ev("25", dup),
    ev("26", { ignoredReason: "not_current", station: "HN2 SOC" }),
    ev("27", { status: "delivered" }),
  ]);
  expect(steps.map((s) => s.text)).toEqual([
    "Giao hàng thành công",
    "Đơn hàng đang được trung chuyển tới DN Mega SOC",
    "Đơn hàng đã đến kho HN2 SOC",
    "Đơn vị vận chuyển lấy hàng thành công",
    "Tạo đơn hàng",
  ]);
});

it("đơn tạo ra đã xác nhận thì mục đầu nói rõ; tạo ở Mới rồi xác nhận sau thì hai mục", () => {
  expect(one("status", { to: "confirmed" })).toMatchObject({ action: "Tạo và xác nhận đơn", change: "Đã xác nhận" });
  const rows = historyRows([e("status", { from: "new", to: "confirmed" }), e("status", { to: "new" })]);
  expect(rows.map((r) => [r.action, r.change])).toEqual([
    ["Đổi trạng thái", "Mới → Đã xác nhận"],
    ["Tạo đơn hàng", "Mới"],
  ]);
});

it("đóng gói: ghi Đang đóng gói, Đã đóng gói chứ không lặp Đã xác nhận", () => {
  const pack = (reason: string) => one("status", { from: "confirmed", to: "confirmed", reason });
  expect(pack("packing_picking")).toMatchObject({
    action: "Đổi trạng thái",
    change: "Đã xác nhận → Đang đóng gói",
    detail: null,
  });
  expect(pack("packing_packed")).toMatchObject({ change: "Đã đóng gói", detail: null });
});
