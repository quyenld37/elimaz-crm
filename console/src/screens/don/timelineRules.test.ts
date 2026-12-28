import { expect, it } from "vitest";
import type { TimelineItem } from "../../api";
import { historyRows } from "./timelineRules";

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
  expect(one("status", { from: "new", to: "new", toPending: "out_of_stock" })?.change).toBe("Chờ: Hết hàng");
  expect(one("status", { from: "new", to: "new" })?.change).toBe("Hết chờ");
  expect(one("status", { from: "new", to: "cancelled", reason: "duplicate" })?.detail).toBe("Đơn trùng");
  expect(one("edit", { shipAddress: "x", couponCode: "y" })?.change).toBe("Mã giảm giá, Địa chỉ giao");
  expect(one("note", undefined, "Gọi lại chiều")).toMatchObject({ action: "Ghi chú", change: "Gọi lại chiều" });
  expect(one("return", { code: "TH1", kind: "customer_return", status: "restocked", step: "received" })).toMatchObject({
    action: "Nhận hàng phiếu TH1",
    change: "Đã nhập kho",
    detail: "Khách trả",
  });
  expect(one("payment", { method: "cash", amount: "50000" })?.change).toBe("50.000đ");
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
    ship("awaiting_pickup", {}, "staff"),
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
