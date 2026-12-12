// @vitest-environment jsdom
// Khung làm việc của danh sách đơn (Task 684; mockup docs/mockups/ux-1212 a-xac-nhan, b-gui-hang, c-dong-goi,
// e-gui-lai; yêu cầu 2026-12-12 ca 5–8, 12–14, 17, 18): làm trọn một đơn ở khung bên phải.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRealtimeChanged } from "../../app/queryClient";
import {
  A_SPX,
  O1,
  O2,
  SH1,
  WH1,
  grantsOf,
  installFake,
  onlyWrite,
  listItem,
  order,
  orderItem,
  renderAt,
  spxQuote,
  spxShipment,
  stubDialog,
  type Fake,
} from "./donTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  stubDialog();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const changed = (id: string) => ({ topic: "order.changed", entity: { type: "order", id } });
const rowOf = (code: RegExp) => screen.getByRole("row", { name: code });
const panelOf = (code: string) => screen.findByRole("complementary", { name: code });
const SIX = [
  "Đầm suông cổ vuông",
  "Chân váy xếp ly",
  "Áo sơ mi lụa",
  "Quần ống rộng",
  "Áo len cổ lọ",
  "Khăn lụa vuông",
].map((name, i) =>
  orderItem({ id: `0195f3b2-0000-7000-8000-00000000e10${String(i)}`, name, qty: 1, sku: `SKU${String(i)}` }),
);

async function openRow(code: string) {
  await screen.findByRole("row", { name: new RegExp(code) });
  fireEvent.click(within(rowOf(new RegExp(code))).getByRole("button", { name: code }));
  return panelOf(code);
}

describe("Khung làm việc: đơn Mới (ca 5)", () => {
  beforeEach(() => {
    fake.list = [listItem({ id: O1, code: "DH0000018" })];
    fake.orders.set(
      O1,
      order({
        id: O1,
        code: "DH0000018",
        version: 7,
        items: SIX,
        shippingFee: 30_000,
        grandTotal: 1_250_000,
        codAmount: 1_250_000,
      }),
    );
  });

  it("thấy Giao tới (Sửa), Sản phẩm (Sửa, 6 món hiện 3 + 'Xem thêm 3 món'), Thanh toán; nút chính 'Xác nhận đơn', nút 'Hủy đơn'", async () => {
    fake.grants = grantsOf("order.confirm", "order.update", "order.cancel");
    renderAt("/don");
    const panel = await openRow("DH0000018");
    const ship = await within(panel).findByRole("region", { name: "Giao tới" });
    expect(ship.textContent).toContain("Tầng 3, 45 Lê Lợi");
    expect(within(ship).getByRole("button", { name: "Sửa" })).toBeTruthy();
    const items = within(panel).getByRole("region", { name: "Sản phẩm · 6 món" });
    expect(within(items).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(within(items).getByRole("button", { name: "Xem thêm 3 món" }));
    expect(within(items).getAllByRole("listitem")).toHaveLength(6);
    const pay = within(panel).getByRole("region", { name: "Thanh toán" });
    expect(pay.textContent).toContain("Phí giao khách trả");
    expect(pay.textContent).toContain("30.000 đ");
    expect(pay.textContent).toContain("Thu khách (COD)");
    expect(pay.textContent).toContain("1.250.000 đ");
    expect(within(panel).getByRole("button", { name: "Xác nhận đơn" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Hủy đơn" }));
    expect(await screen.findByRole("dialog", { name: "Hủy đơn DH0000018?" })).toBeTruthy();
  });

  it("Sửa ở Giao tới mở hộp sửa đơn có sẵn", async () => {
    fake.grants = grantsOf("order.confirm", "order.update");
    renderAt("/don");
    const panel = await openRow("DH0000018");
    const ship = await within(panel).findByRole("region", { name: "Giao tới" });
    fireEvent.click(within(ship).getByRole("button", { name: "Sửa" }));
    expect(await screen.findByRole("dialog", { name: "Sửa đơn DH0000018" })).toBeTruthy();
  });

  it("ca 18: không quyền xác nhận: không có nút 'Xác nhận đơn', lý do một dòng", async () => {
    renderAt("/don");
    const panel = await openRow("DH0000018");
    expect(await within(panel).findByText("Cần quyền xác nhận đơn")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Xác nhận đơn" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Sửa" })).toBeNull();
  });

  it("ca 17: tên khách 60+ ký tự nằm ở dòng phụ ngắt dòng được; nút chính ở hàng dính đáy", async () => {
    const LONG = "Nguyễn Hoàng Bảo Ngọc Trâm Anh Phương Linh (shop sỉ Hà Đông, chi nhánh Hà Nội 2)";
    const c = order().customer;
    if (c === undefined) throw new Error("đơn mẫu thiếu khách");
    fake.orders.set(O1, order({ id: O1, code: "DH0000018", customer: { ...c, fullName: LONG } }));
    fake.grants = grantsOf("order.confirm");
    renderAt("/don");
    const panel = await openRow("DH0000018");
    const name = await within(panel).findByText(LONG);
    expect(name.closest(".ui-work-sub")).not.toBeNull();
    expect(within(panel).getByRole("button", { name: "Xác nhận đơn" }).closest(".ui-work-acts")).not.toBeNull();
  });
});

describe("Khung làm việc: đi lần lượt (ca 7, 8)", () => {
  beforeEach(() => {
    fake.grants = grantsOf("order.confirm");
    fake.list = [listItem({ id: O1, code: "DH0000018" }), listItem({ id: O2, code: "DH0000017" })];
    fake.orders.set(O1, order({ id: O1, code: "DH0000018", version: 7 }));
    fake.orders.set(O2, order({ id: O2, code: "DH0000017", version: 4 }));
  });

  it("ca 7: ô tích, xác nhận xong → khung sang đơn kế trong cùng tab, '2/2 trong Xác nhận'; bỏ tích thì ở lại", async () => {
    renderAt("/don");
    let panel = await openRow("DH0000018");
    expect(panel.textContent).toContain("1/2 trong Xác nhận");
    fireEvent.click(await within(panel).findByRole("button", { name: "Xác nhận đơn" }));
    panel = await panelOf("DH0000017");
    expect(panel.textContent).toContain("2/2 trong Xác nhận");
    expect(fake.writes.map((w) => w.path)).toEqual([`/api/v1/orders/${O1}/confirm`]);
    fireEvent.click(within(panel).getByRole("button", { name: "Đơn trước" }));
    panel = await panelOf("DH0000018");
    fireEvent.click(within(panel).getByRole("checkbox", { name: "Xong thì mở đơn kế tiếp" }));
    const btn = await within(panel).findByRole("button", { name: "Xác nhận đơn" });
    await waitFor(() => {
      expect(btn.matches(":disabled")).toBe(false);
    });
    fireEvent.click(btn);
    await waitFor(() => {
      expect(fake.writes).toHaveLength(2);
    });
    expect(screen.getByRole("complementary", { name: "DH0000018" })).toBeTruthy();
  });

  it("ca 8: vừa chuyển sang đơn kế, bấm đúp không gửi luôn đơn kế (nút chính khóa tới khi đơn mới tải xong)", async () => {
    renderAt("/don");
    // Mở đơn kế một lần để nó có sẵn trong bộ nhớ (trường hợp dễ bấm nhầm nhất), rồi quay lại đơn đầu.
    let panel = await openRow("DH0000017");
    await within(panel).findByRole("button", { name: "Xác nhận đơn" });
    fireEvent.click(within(panel).getByRole("button", { name: "Đơn trước" }));
    panel = await panelOf("DH0000018");
    const first = await within(panel).findByRole("button", { name: "Xác nhận đơn" });
    await waitFor(() => {
      expect(first.matches(":disabled")).toBe(false);
    });
    let open!: () => void;
    fake.readGate = new Promise((r) => {
      open = r;
    });
    fireEvent.click(first);
    panel = await panelOf("DH0000017");
    const next = within(panel).getByRole("button", { name: "Xác nhận đơn" });
    expect(next.matches(":disabled")).toBe(true);
    fireEvent.click(next);
    fireEvent.click(next);
    expect(fake.writes.filter((w) => w.path === `/api/v1/orders/${O2}/confirm`)).toHaveLength(0);
    await act(async () => {
      open();
      fake.readGate = undefined;
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(within(panel).getByRole("button", { name: "Xác nhận đơn" }).matches(":disabled")).toBe(false);
    });
  });
});

describe("Khung làm việc: gửi SPX, in nhãn, đóng gói, hủy vận đơn (ca 6, 12–14, 18)", () => {
  const SENDER = ["fulfillment.read", "fulfillment.quote", "fulfillment.ship", "order.update"];
  const confirmed = (p = {}) =>
    order({ id: O1, code: "DH0000010", status: "confirmed", label: "confirmed", warehouseId: WH1, ...p });

  /** Đơn đã xác nhận chưa có vận đơn, mở khung tới bước "Kiểm trước khi gửi SPX". */
  async function openSendStep() {
    fake.grants = grantsOf(...SENDER);
    fake.list = [listItem({ id: O1, code: "DH0000010", status: "confirmed", label: "confirmed" })];
    fake.orders.set(O1, confirmed());
    fake.quotes.set(O1, [spxQuote()]);
    renderAt("/don");
    const panel = await openRow("DH0000010");
    const step = await within(panel).findByRole("region", { name: "Kiểm trước khi gửi SPX" });
    return { panel, step };
  }

  it("ca 6: đơn đã xác nhận chưa có vận đơn: bước 'Kiểm trước khi gửi SPX', thu hộ '= tổng đơn', phí SPX; 'Gửi SPX · 32.000 đ' gửi luôn không hỏi", async () => {
    const { panel, step } = await openSendStep();
    expect(step.textContent).toContain("Chị Châu");
    expect(step.textContent).toContain("Tầng 3, 45 Lê Lợi");
    expect(step.textContent).toContain("1.860.000 đ");
    expect(step.textContent).toContain("= tổng đơn");
    expect(step.textContent).toContain("Cân nặng");
    expect(within(step).getAllByRole("button", { name: /^Sửa/ }).length).toBeGreaterThanOrEqual(4);
    const send = await within(panel).findByRole("button", { name: "Gửi SPX · 32.000 đ" });
    fireEvent.click(send);
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path === `/api/v1/orders/${O1}/shipments`)).toHaveLength(1);
    });
    expect(fake.writes.find((w) => w.path.endsWith("/shipments"))?.body).toMatchObject({
      carrierAccountId: A_SPX,
      quoteId: spxQuote().quoteId,
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("ca 6: Sửa cân nặng mở ô cân nặng ngay trong bước", async () => {
    const { step } = await openSendStep();
    expect(within(step).queryByRole("textbox", { name: "Cân nặng" })).toBeNull();
    fireEvent.click(within(step).getByRole("button", { name: "Sửa cân nặng" }));
    expect(within(step).getByRole("textbox", { name: "Cân nặng" })).toBeTruthy();
  });

  const shipped = (grants: string[]) => {
    fake.grants = grantsOf(...grants);
    fake.list = [
      listItem({
        id: O1,
        code: "DH0000009",
        status: "confirmed",
        label: "packing",
        shipment: { id: SH1, code: "E1", carrierKey: "spx", status: "awaiting_pickup", mode: "api" },
      }),
    ];
    fake.orders.set(O1, confirmed({ code: "DH0000009", currentShipmentId: SH1, items: SIX }));
    fake.shipment = spxShipment();
  };

  /** Bấm "Hủy vận đơn" ở bước rồi đồng ý ở hộp hỏi lại. */
  async function cancelShipmentFrom(step: HTMLElement) {
    fireEvent.click(within(step).getByRole("button", { name: "Hủy vận đơn" }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: "Hủy vận đơn SPXVN0418492203?" })).getByRole("button", {
        name: "Hủy vận đơn",
      }),
    );
  }

  it("ca 12: đơn đã gửi SPX chưa lấy hàng: mã vận đơn, phí, nhãn 'Chưa in'; nút chính 'In nhãn', nút 'Đã đóng gói' (1 đơn chạy luôn); dòng 'Gửi nhầm? Hủy vận đơn'", async () => {
    shipped(["fulfillment.print", "fulfillment.pack", "fulfillment.cancel"]);
    renderAt("/don");
    const panel = await openRow("DH0000009");
    const step = await within(panel).findByRole("region", { name: "In nhãn và đóng gói" });
    expect(step.textContent).toContain("SPXVN0418492203");
    expect(step.textContent).toContain("32.000 đ");
    expect(step.textContent).toContain("Chưa in");
    expect(step.textContent).toContain("Gửi nhầm?");
    expect(within(step).getByRole("button", { name: "Hủy vận đơn" })).toBeTruthy();
    expect(within(panel).getByRole("region", { name: "Sản phẩm cần nhặt · 6 món" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Đã đóng gói" }));
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path === "/api/v1/orders/packing")).toHaveLength(1);
    });
    expect(fake.writes[0]?.body).toEqual({ orderIds: [O1], to: "packed" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "In nhãn" }));
    expect(await onlyWrite(fake, "/api/v1/label-batches")).toEqual({ shipmentIds: [SH1] });
  });

  it("nhãn đã in: 'Đã đóng gói' là nút chính, 'In lại nhãn' là nút phụ (chủ shop 12/12)", async () => {
    shipped(["fulfillment.print", "fulfillment.pack"]);
    fake.list = fake.list.map((r) =>
      r.shipment === undefined ? r : { ...r, shipment: { ...r.shipment, labelPrintedAt: "2026-12-12T03:05:00Z" } },
    );
    renderAt("/don");
    const panel = await openRow("DH0000009");
    const step = await within(panel).findByRole("region", { name: "In nhãn và đóng gói" });
    expect(step.textContent).toContain("Đã in");
    const pack = within(panel).getByRole("button", { name: "Đã đóng gói" });
    expect(pack.className).toContain("ui-btn-primary");
    const again = within(panel).getByRole("button", { name: "In lại nhãn" });
    expect(again.className).not.toContain("ui-btn-primary");
    expect(within(panel).queryByRole("button", { name: "In nhãn" })).toBeNull();
  });

  it("đơn đã hủy: không hiện thanh bốn bước", async () => {
    fake.grants = grantsOf("order.read");
    fake.list = [listItem({ id: O1, code: "DH0000008", status: "cancelled", label: "cancelled" })];
    fake.orders.set(O1, order({ id: O1, code: "DH0000008", status: "cancelled", label: "cancelled" }));
    renderAt("/don");
    const panel = await openRow("DH0000008");
    await within(panel).findByRole("region", { name: "Giao tới" });
    expect(within(panel).queryByRole("list", { name: "Các bước của đơn" })).toBeNull();
  });

  it("ca 18: không quyền in, đóng gói: không có nút, lý do một dòng", async () => {
    shipped([]);
    renderAt("/don");
    const panel = await openRow("DH0000009");
    await within(panel).findByRole("region", { name: "In nhãn và đóng gói" });
    expect(within(panel).getByText("Cần quyền in phiếu")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "In nhãn" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Đã đóng gói" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Hủy vận đơn" })).toBeNull();
  });

  it("ca 13: Hủy vận đơn hỏi lại; đồng ý → gửi lệnh hủy, chờ SPX; SPX xác nhận → khung về bước gửi, báo 'Đã hủy vận đơn …', nút 'Gửi lại SPX · 32.000 đ'", async () => {
    shipped(["fulfillment.print", "fulfillment.pack", "fulfillment.cancel", ...SENDER]);
    const { qc } = renderAt("/don");
    const panel = await openRow("DH0000009");
    const step = await within(panel).findByRole("region", { name: "In nhãn và đóng gói" });
    fireEvent.click(within(step).getByRole("button", { name: "Hủy vận đơn" }));
    const ask = await screen.findByRole("alertdialog", { name: "Hủy vận đơn SPXVN0418492203?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Thôi" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(fake.writes).toHaveLength(0);
    // Máy chủ: sau lệnh hủy, vận đơn "Đang yêu cầu hủy" tới khi SPX xác nhận.
    fake.shipment = spxShipment({ status: "cancel_requested" });
    await cancelShipmentFrom(step);
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path === `/api/v1/shipments/${SH1}/cancel`)).toHaveLength(1);
    });
    expect(fake.writes[0]?.key).not.toBeNull();
    expect(typeof fake.writes[0]?.body.reason).toBe("string");
    expect(await within(panel).findByText(/Đang chờ SPX xác nhận hủy vận đơn SPXVN0418492203/)).toBeTruthy();
    // SPX xác nhận hủy: vận đơn gỡ khỏi đơn (order.changed), thông tin đơn giữ nguyên.
    fake.orders.set(O1, confirmed({ code: "DH0000009", items: SIX }));
    fake.orderShipments.set(O1, [spxShipment({ status: "cancelled" })]);
    fake.quotes.set(O1, [spxQuote()]);
    act(() => {
      onRealtimeChanged(qc, changed(O1));
    });
    expect(await within(panel).findByRole("region", { name: "Kiểm trước khi gửi SPX" })).toBeTruthy();
    expect(await within(panel).findByText(/Đã hủy vận đơn SPXVN0418492203\./)).toBeTruthy();
    expect(await within(panel).findByRole("button", { name: "Gửi lại SPX · 32.000 đ" })).toBeTruthy();
  });

  it("ca 14: SPX đã lấy hàng: máy chủ trả shipment_not_cancellable → báo bằng lời dễ hiểu, vận đơn giữ nguyên", async () => {
    shipped(["fulfillment.cancel"]);
    fake.replies = [{ status: 409, body: { error: "shipment_not_cancellable", request_id: "t" } }];
    renderAt("/don");
    const panel = await openRow("DH0000009");
    const step = await within(panel).findByRole("region", { name: "In nhãn và đóng gói" });
    await cancelShipmentFrom(step);
    expect(await within(panel).findByText(/Hãng đã lấy hàng, không hủy được vận đơn/)).toBeTruthy();
    expect(within(panel).getByRole("region", { name: "In nhãn và đóng gói" }).textContent).toContain("SPXVN0418492203");
  });
});
