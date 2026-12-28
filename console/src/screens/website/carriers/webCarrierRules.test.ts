import { expect, it } from "vitest";
import type { CarrierAccount } from "../../../api";
import {
  blockReason,
  formOf,
  isLastActive,
  moveOrder,
  nextWebSort,
  sameForm,
  shipmentCounts,
  toRequest,
  validateForm,
  webRows,
} from "./webCarrierRules";

const acc = (id: string, more: Partial<CarrierAccount> = {}): CarrierAccount => ({
  id,
  carrierKey: "spx",
  mode: "api",
  environment: "production",
  name: id,
  status: "active",
  warehouseId: "w",
  isDefaultForWarehouse: false,
  showOnWeb: true,
  webSort: 1,
  hasCredentials: true,
  needsRewrap: false,
  version: 1,
  ...more,
});

it("đang hiện theo thứ tự khách thấy, chưa hiện để riêng, bỏ tài khoản đã thu hồi", () => {
  const r = webRows([
    acc("b", { webSort: 2 }),
    acc("c"),
    acc("a"),
    acc("d", { showOnWeb: false }),
    acc("e", { status: "revoked" }),
  ]);
  expect(r.shown.map((a) => a.id)).toEqual(["a", "c", "b"]);
  expect(r.hidden.map((a) => a.id)).toEqual(["d"]);
});

it("hãng đang hoạt động cuối cùng không tắt được; hãng lỗi đứng cạnh không tính", () => {
  const a = acc("a");
  const bad = acc("b", { status: "auth_failed" });
  expect(isLastActive([a, bad], a)).toBe(true);
  expect(isLastActive([a, bad], bad)).toBe(false);
  expect(isLastActive([a, acc("c")], a)).toBe(false);
});

it("chỉ tài khoản đang hoạt động bật được, trạng thái khác nói rõ vì sao", () => {
  expect(blockReason({ status: "active" })).toBeNull();
  for (const status of ["draft", "checking", "auth_failed", "paused", "disabled", "revoked"] as const)
    expect(blockReason({ status })).not.toBeNull();
});

it("đổi thứ tự gửi đủ danh sách; ra ngoài danh sách thì không gửi", () => {
  const xs = [acc("a"), acc("b"), acc("c")];
  expect(moveOrder(xs, 0, 1)).toEqual(["b", "a", "c"]);
  expect(moveOrder(xs, 0, -1)).toEqual([]);
  expect(moveOrder(xs, 2, 1)).toEqual([]);
});

it("hãng vừa bật đứng cuối, không quá trần của máy chủ", () => {
  expect(nextWebSort([])).toBe(1);
  expect(nextWebSort([acc("a", { webSort: 7 })])).toBe(8);
  expect(nextWebSort([acc("a", { webSort: 1000 })])).toBe(1000);
});

it("phí dự phòng: trống là không có, 0 là miễn phí, quá trần thì báo", () => {
  expect(toRequest({ preferred: "", fee: "" }, 3)).toEqual({ version: 3 });
  expect(toRequest({ preferred: "a", fee: "0" }, 3)).toEqual({ version: 3, preferredAccountId: "a", fallbackFee: 0 });
  expect(sameForm({ preferred: "", fee: "" }, { preferred: "", fee: "0" })).toBe(false);
  expect(sameForm({ preferred: "", fee: "30000" }, { preferred: "", fee: "30.000" })).toBe(true);
  expect(validateForm({ preferred: "", fee: "500.000" }, [])).toEqual({});
  expect(validateForm({ preferred: "", fee: "500.001" }, []).fee).toBeDefined();
  expect(formOf({ version: 1, fallbackFee: 0, carriers: [], hiddenCarriers: [] })).toEqual({ preferred: "", fee: "0" });
});

it("ưu tiên hãng không còn hiện thì báo; số vận đơn gồm cả hãng chưa hiện", () => {
  expect(validateForm({ preferred: "x", fee: "" }, ["a"]).preferred).toBeDefined();
  const stat = (accountId: string, shipments30d: number) => ({
    accountId,
    carrierKey: "spx",
    name: accountId,
    status: "active",
    webSort: 1,
    preferred: false,
    shipments30d,
  });
  const m = shipmentCounts({ version: 1, carriers: [stat("a", 12)], hiddenCarriers: [stat("b", 3)] });
  expect([m.get("a"), m.get("b")]).toEqual([12, 3]);
});
