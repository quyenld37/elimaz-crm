// @vitest-environment jsdom
// Nhận hàng hoàn (kế hoạch M3 Task 136, ca TD02, TD04; mockup docs/mockups/m3/kho.html trạng thái D; HV26): danh sách
// phiếu hoàn chờ nhận (carrier_return, partial_delivery); nhập 1 / 0 / 0 khi gửi 2 → nút khóa, "Còn thiếu 1 món chưa
// phân loại"; đủ → gửi ba số mỗi dòng và version; nhận xong hiện ba số máy chủ trả.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order, Return } from "../../api";
import { order, orderItem } from "../don/donTestkit";
import { grantsOf, installFake, renderAt, type Fake } from "./warehouseTestkit";

const RA = "0195f3b2-0000-7000-8000-00000000a131";
const RB = "0195f3b2-0000-7000-8000-00000000a130";
const OA = "0195f3b2-0000-7000-8000-00000000d088";
const OB = "0195f3b2-0000-7000-8000-00000000d150";
const SA = "0195f3b2-0000-7000-8000-000000005088";
const IA = "0195f3b2-0000-7000-8000-00000000e101";
const IB = "0195f3b2-0000-7000-8000-00000000e102";

const retA: Return = {
  id: RA,
  code: "TH0000031",
  orderId: OA,
  shipmentId: SA,
  trackingCode: "BE0098811111VN",
  kind: "carrier_return",
  status: "requested",
  refundAmount: 0,
  items: [
    { id: "ri1", orderItemId: IA, qty: 2, refundAmount: 0 },
    { id: "ri2", orderItemId: IB, qty: 1, refundAmount: 0 },
  ],
  createdAt: "2026-11-20T00:00:00Z",
  version: 4,
};
const retB: Return = {
  id: RB,
  code: "TH0000030",
  orderId: OB,
  kind: "partial_delivery",
  status: "requested",
  refundAmount: 0,
  items: [{ id: "ri3", orderItemId: IA, qty: 1, refundAmount: 0 }],
  createdAt: "2026-11-20T00:00:00Z",
  version: 1,
};
const orderA: Order = order({
  id: OA,
  code: "DH0001088",
  items: [
    orderItem({ id: IA, sku: "DAM0123-BE-M", name: "Đầm maxi lụa Hàn cao cấp cổ yếm phối ren hoa", qty: 2 }),
    orderItem({ id: IB, sku: "TUI0090-NAU", name: "Túi da mini", qty: 1 }),
  ],
});

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf("order.return.receive", "fulfillment.read");
  fake.returns.set(RA, retA);
  fake.returns.set(RB, retB);
  fake.orders.set(OA, orderA);
  fake.orders.set(OB, order({ id: OB, code: "DH0001150" }));
  fake.shipments.set(SA, {
    id: SA,
    orderId: OA,
    code: "E261120AAAA",
    carrierKey: "best",
    carrierAccountId: "0195f3b2-0000-7000-8000-0000000000c2",
    trackingCode: "BE0098811111VN",
    status: "returned",
    codAmount: 0,
    createdAt: "",
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card = () => screen.findByRole("region", { name: "Nhận hàng hoàn · TH0000031" });
const box = (c: HTMLElement, name: string) => within(c).getByRole("textbox", { name });

describe("Nhận hàng hoàn — danh sách", () => {
  it("phiếu hoàn chờ nhận của hãng và giao một phần; câu tồn chỉ đổi khi nhận (TD02)", async () => {
    renderAt("/warehouse/returns/receive");
    const list = await screen.findByRole("region", { name: "Phiếu hoàn chờ nhận" });
    expect(await within(list).findByRole("link", { name: "DH0001088 · Best Express" })).toBeTruthy();
    expect(within(list).getByText("2 dòng · 3 món · hãng báo đã hoàn về")).toBeTruthy();
    expect(within(list).getByText("Giao một phần · 1 món về kho")).toBeTruthy();
    expect(within(list).getByText("2 phiếu")).toBeTruthy();
    expect(screen.getByText(/Hãng báo "đã hoàn về shop" chưa làm đổi tồn\./)).toBeTruthy();
    expect(screen.getByText("Chọn một phiếu ở danh sách để đếm hàng và nhận vào kho.")).toBeTruthy();
  });

  it("0 phiếu: câu rỗng", async () => {
    fake.returns.clear();
    renderAt("/warehouse/returns/receive");
    expect(await screen.findByText("Không có phiếu hoàn nào chờ nhận.")).toBeTruthy();
  });
});

describe("Nhận hàng hoàn — theo món (TD04)", () => {
  it("G10: 'Tất cả tốt' điền Tốt = số gửi đi, Hỏng và Thiếu = 0; nút − / + đổi một đơn vị và vẫn sửa tay được", async () => {
    renderAt(`/warehouse/returns/receive/${RA}`);
    const c = await card();
    fireEvent.click(within(c).getByRole("button", { name: "Tất cả tốt" }));
    expect(box(c, "Tốt DAM0123-BE-M")).toHaveProperty("value", "2");
    expect(box(c, "Tốt TUI0090-NAU")).toHaveProperty("value", "1");
    expect(box(c, "Hỏng DAM0123-BE-M")).toHaveProperty("value", "0");
    expect(within(c).getByRole<HTMLButtonElement>("button", { name: "Nhận vào kho" }).disabled).toBe(false);
    // Chuyển một món từ Tốt sang Hỏng bằng − / +: tổng giữ nguyên.
    fireEvent.click(within(c).getByRole("button", { name: "Giảm Tốt DAM0123-BE-M" }));
    expect(within(c).getByRole<HTMLButtonElement>("button", { name: "Nhận vào kho" }).disabled).toBe(true);
    fireEvent.click(within(c).getByRole("button", { name: "Tăng Hỏng DAM0123-BE-M" }));
    expect(box(c, "Hỏng DAM0123-BE-M")).toHaveProperty("value", "1");
    expect(within(c).getByRole<HTMLButtonElement>("button", { name: "Nhận vào kho" }).disabled).toBe(false);
    // − không xuống dưới 0.
    fireEvent.click(within(c).getByRole("button", { name: "Giảm Thiếu DAM0123-BE-M" }));
    expect(box(c, "Thiếu DAM0123-BE-M")).toHaveProperty("value", "0");
    fireEvent.change(box(c, "Tốt TUI0090-NAU"), { target: { value: "0" } });
    expect(within(c).getByRole<HTMLButtonElement>("button", { name: "Nhận vào kho" }).disabled).toBe(true);
  });

  it("gửi 2, nhập 1 / 0 / 0 → nút khóa, 'Còn thiếu 1 món chưa phân loại'", async () => {
    renderAt(`/warehouse/returns/receive/${RA}`);
    const c = await card();
    expect(within(c).getByText("DH0001088 · Best Express BE0098811111VN · 3 món")).toBeTruthy();
    expect(within(c).getByText("Gửi đi 2")).toBeTruthy();
    fireEvent.change(box(c, "Tốt DAM0123-BE-M"), { target: { value: "1" } });
    fireEvent.change(box(c, "Tốt TUI0090-NAU"), { target: { value: "1" } });
    expect(within(c).getByText("Còn thiếu 1 món chưa phân loại (DAM0123-BE-M).")).toBeTruthy();
    expect(within(c).getByRole<HTMLButtonElement>("button", { name: "Nhận vào kho" }).disabled).toBe(true);
  });

  it("tổng vượt hoặc ô không phải số → nút khóa, câu nói rõ", async () => {
    renderAt(`/warehouse/returns/receive/${RA}`);
    const c = await card();
    fireEvent.change(box(c, "Tốt DAM0123-BE-M"), { target: { value: "3" } });
    fireEvent.change(box(c, "Tốt TUI0090-NAU"), { target: { value: "1" } });
    expect(within(c).getByText("Tổng vượt số trên phiếu (DAM0123-BE-M thừa 1).")).toBeTruthy();
    fireEvent.change(box(c, "Tốt DAM0123-BE-M"), { target: { value: "-1" } });
    expect(within(c).getByText("Chỉ nhập số nguyên không âm (DAM0123-BE-M).")).toBeTruthy();
    expect(within(c).getByRole<HTMLButtonElement>("button", { name: "Nhận vào kho" }).disabled).toBe(true);
  });

  it("1 tốt 1 hỏng / 1 thiếu → kể việc sẽ xảy ra, gửi ba số mỗi dòng và version; xong hiện ba số đã nhận", async () => {
    renderAt(`/warehouse/returns/receive/${RA}`);
    const c = await card();
    fireEvent.change(box(c, "Tốt DAM0123-BE-M"), { target: { value: "1" } });
    fireEvent.change(box(c, "Hỏng DAM0123-BE-M"), { target: { value: "1" } });
    fireEvent.change(box(c, "Thiếu TUI0090-NAU"), { target: { value: "1" } });
    const fx = within(c).getByRole("list", { name: "Nhận xong" });
    expect(within(fx).getByText('1 món tốt về "có thể bán"')).toBeTruthy();
    expect(within(fx).getByText('1 món hỏng vào "lỗi"')).toBeTruthy();
    expect(within(fx).getByText('1 món thiếu ghi thất lạc (trừ tồn) và vào "Cần xem" để khiếu nại hãng')).toBeTruthy();
    const received: Return = {
      ...retA,
      status: "restocked",
      receivedAt: "2026-11-21T09:00:00Z",
      version: 5,
      items: [
        { id: "ri1", orderItemId: IA, qty: 2, refundAmount: 0, sellable: 1, damaged: 1, missing: 0 },
        {
          id: "ri2",
          orderItemId: IB,
          qty: 1,
          refundAmount: 0,
          condition: "missing",
          sellable: 0,
          damaged: 0,
          missing: 1,
        },
      ],
    };
    fake.replies.push({ status: 200, body: received });
    fireEvent.click(within(c).getByRole("button", { name: "Nhận vào kho" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]).toMatchObject({
      method: "POST",
      path: `/api/v1/returns/${RA}/receive`,
      body: {
        version: 4,
        lines: [
          { orderItemId: IA, condition: "sellable", sellable: 1, damaged: 1, missing: 0 },
          { orderItemId: IB, condition: "missing", sellable: 0, damaged: 0, missing: 1 },
        ],
      },
    });
    expect(fake.writes[0]?.key).toMatch(/.+/);
    const done = await screen.findByRole("region", { name: "Đã nhận · TH0000031" });
    expect(within(done).getByText("Tốt 1 · Hỏng 1 · Thiếu 0")).toBeTruthy();
    expect(within(done).getByText("Tốt 0 · Hỏng 0 · Thiếu 1")).toBeTruthy();
  });

  it("người khác vừa nhận (409 version_conflict): hiện câu lỗi, không coi là đã nhận", async () => {
    renderAt(`/warehouse/returns/receive/${RA}`);
    const c = await card();
    fireEvent.change(box(c, "Tốt DAM0123-BE-M"), { target: { value: "2" } });
    fireEvent.change(box(c, "Tốt TUI0090-NAU"), { target: { value: "1" } });
    fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "t" } });
    fireEvent.click(within(c).getByRole("button", { name: "Nhận vào kho" }));
    await waitFor(() => {
      expect(within(c).getByRole("alert")).toBeTruthy();
    });
    expect(screen.queryByRole("region", { name: "Đã nhận · TH0000031" })).toBeNull();
  });

  it("phiếu không còn chờ nhận và chưa nhận (đã hủy): câu riêng, không có ô nhập", async () => {
    fake.returns.set(RA, { ...retA, status: "cancelled" });
    renderAt(`/warehouse/returns/receive/${RA}`);
    expect(await screen.findByText("Phiếu TH0000031 không còn chờ nhận.")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /^Tốt / })).toBeNull();
  });
});

describe("Nhận hàng hoàn — quét / gõ mã vận đơn (G11)", () => {
  const input = () => screen.findByRole("textbox", { name: "Mã vận đơn" });

  it("gõ mã (thường, có khoảng trắng) → hỏi máy chủ theo mã và nhảy thẳng tới phiếu", async () => {
    renderAt("/warehouse/returns/receive");
    fireEvent.change(await input(), { target: { value: " be0098811111vn " } });
    fireEvent.click(screen.getByRole("button", { name: "Mở phiếu" }));
    expect(await screen.findByRole("region", { name: "Nhận hàng hoàn · TH0000031" })).toBeTruthy();
    expect(
      fake.returnQueries.some((q) => q.includes("trackingCode=be0098811111vn") && q.includes("status=requested")),
    ).toBe(true);
  });

  it("phiếu khách trả cùng vận đơn không bị mở nhầm như hàng hoàn của hãng", async () => {
    fake.returns.set("0195f3b2-0000-7000-8000-00000000a199", {
      ...retA,
      id: "0195f3b2-0000-7000-8000-00000000a199",
      code: "TH0000099",
      kind: "customer_return",
    });
    renderAt("/warehouse/returns/receive");
    fireEvent.change(await input(), { target: { value: "BE0098811111VN" } });
    fireEvent.click(screen.getByRole("button", { name: "Mở phiếu" }));
    expect(await screen.findByRole("region", { name: "Nhận hàng hoàn · TH0000031" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Phiếu khớp mã vận đơn" })).toBeNull();
  });

  it("mã không có phiếu chờ nhận → báo 'Không có phiếu chờ nhận cho mã …', ở lại trang", async () => {
    renderAt("/warehouse/returns/receive");
    fireEvent.change(await input(), { target: { value: "KHONGCO1" } });
    fireEvent.click(screen.getByRole("button", { name: "Mở phiếu" }));
    expect(await screen.findByText("Không có phiếu chờ nhận cho mã KHONGCO1")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Nhận hàng hoàn · TH0000031" })).toBeNull();
  });

  it("ô trống thì nút khóa; trình duyệt không có BarcodeDetector thì không có nút Quét mã", async () => {
    renderAt("/warehouse/returns/receive");
    await input();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Mở phiếu" }).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Quét mã" })).toBeNull();
  });

  it("có BarcodeDetector và camera: bấm Quét mã mở camera; đọc được mã thì mở phiếu", async () => {
    const stop = vi.fn();
    vi.stubGlobal(
      "BarcodeDetector",
      class {
        detect() {
          return Promise.resolve([{ rawValue: "BE0098811111VN" }]);
        }
      },
    );
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop }] }) },
    });
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    renderAt("/warehouse/returns/receive");
    fireEvent.click(await screen.findByRole("button", { name: "Quét mã" }));
    expect(await screen.findByRole("region", { name: "Nhận hàng hoàn · TH0000031" })).toBeTruthy();
    await waitFor(() => {
      expect(stop).toHaveBeenCalled();
    });
  });
});
