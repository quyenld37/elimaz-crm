// @vitest-environment jsdom
// Màn Bán lẻ gửi gì lên máy chủ khi bấm Lưu, và các ca không được lưu (docs/plan/kenh-ban.md, việc A2).
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { emptyWrites, meReply, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import { screens } from "./route";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const grant = (permission: string) => ({ permission, scope: { type: "all" as const, id: "" } });
const SKU = "EA27.044-XANH-S";
const hit = (available: number) => ({
  variantId: "v1",
  productId: "p1",
  sku: SKU,
  barcode: "8930000000017",
  productCode: "EA27.044",
  productName: "Sơ mi dài tay linen nữ",
  color: "Xanh",
  size: "S",
  price: 409_000,
  sellable: true,
  saleStatus: "active",
  available,
});

interface Fake extends WriteQueue {
  shiftOpen: boolean;
  available: number;
}
const SHIFT = { id: "s1", openedAt: "2026-12-30T01:00:00Z", openingCash: 2_000_000, openedByName: "Chủ shop" };

function api(over: Partial<Fake> = {}): Fake {
  return stubApi<Fake>(
    { ...emptyWrites(), shiftOpen: true, available: 3, ...over },
    (fake, path) => {
      if (path === "/api/v1/me")
        return meReply([grant("order.create"), grant("inventory.read")], { displayName: "Thu ngân" });
      if (path === "/api/v1/inventory/warehouses") return reply([{ id: "w1", name: "Kho", status: "active" }]);
      if (path === "/api/v1/catalog/variants/search") return reply([hit(fake.available)]);
      if (path === "/api/v1/pos/shifts/current") return reply({ shift: fake.shiftOpen ? SHIFT : null });
      return reply({ items: [] });
    },
    (fake, path, body) => {
      if (path === "/api/v1/orders/campaign-prices") return reply({ items: [{ variantId: "v1", listPrice: 409_000 }] });
      if (path === "/api/v1/pos/shifts") {
        fake.shiftOpen = true;
        return reply(SHIFT, 201);
      }
      if (path === "/api/v1/pos/sales")
        return reply({ orderId: "o1", code: "DH260001", grandTotal: body.grandTotal }, 201);
      return reply({ error: "not_found", request_id: "t" }, 404);
    },
  );
}

const sales = (fake: Fake) => fake.writes.filter((w) => w.path === "/api/v1/pos/sales");

/** Quét mã (gõ SKU rồi Enter) và chờ dòng món có giá. */
async function scan() {
  const box = await screen.findByLabelText("Tìm sản phẩm (F3)");
  fireEvent.change(box, { target: { value: SKU } });
  fireEvent.keyDown(box, { key: "Enter" });
  await screen.findByLabelText("Số lượng Sơ mi dài tay linen nữ Xanh S");
}
const total = () => screen.getByText("Tổng thanh toán").parentElement?.textContent;

it("quét mã, khách đưa tiền mặt, F9 hai lần: một lệnh bán có khóa chống trùng, tiền ghi thu bằng tổng; xong thì màn trống", async () => {
  const fake = api();
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await scan();
  await scan();
  expect(screen.getByLabelText<HTMLInputElement>("Số lượng Sơ mi dài tay linen nữ Xanh S").value).toBe("2");
  await waitFor(() => {
    expect(total()).toContain("818.000");
  });
  fireEvent.change(screen.getByLabelText("Tiền mặt khách đưa"), { target: { value: "1.000.000" } });
  expect(screen.getByText("Tiền thừa").parentElement?.textContent).toContain("182.000");
  fireEvent.keyDown(window, { key: "F9" });
  fireEvent.keyDown(window, { key: "F9" });
  await screen.findByText("Chưa có món nào");
  expect(sales(fake)).toHaveLength(1);
  expect(sales(fake)[0]?.key).toMatch(/^[0-9a-f-]{36}$/u);
  expect(sales(fake)[0]?.body).toEqual({
    lines: [{ variantId: "v1", qty: 2, unitPrice: 409_000, lineDiscount: 0 }],
    orderDiscount: 0,
    couponDiscount: 0,
    grandTotal: 818_000,
    payment: { cash: 818_000, bankTransfer: 0, tendered: 1_000_000 },
    sellerId: "me",
  });
});

it("hóa đơn đang mở còn nguyên sau khi tải lại trang", async () => {
  api();
  const first = renderScreens(screens, "/kenh-ban/ban-le/moi");
  await scan();
  first.unmount();
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  expect(await screen.findByLabelText<HTMLInputElement>("Số lượng Sơ mi dài tay linen nữ Xanh S")).toHaveProperty(
    "value",
    "1",
  );
});

it("khách đưa thiếu: không gửi lệnh bán, báo số còn thiếu", async () => {
  const fake = api();
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await scan();
  await waitFor(() => {
    expect(total()).toContain("409.000");
  });
  fireEvent.change(screen.getByLabelText("Tiền mặt khách đưa"), { target: { value: "400.000" } });
  fireEvent.keyDown(window, { key: "F9" });
  expect(await screen.findByText("Khách đưa thiếu 9.000đ. Bán tại quầy không ghi nợ.")).toBeTruthy();
  expect(sales(fake)).toHaveLength(0);
});

it("hết hàng: dòng báo đỏ, không gửi lệnh bán dù tiền đủ", async () => {
  const fake = api({ available: 0 });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await scan();
  expect(await screen.findByText("Hết hàng. Bán tại quầy không bán khi kho báo hết.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Tiền mặt khách đưa"), { target: { value: "500.000" } });
  fireEvent.keyDown(window, { key: "F9" });
  expect(await screen.findByText("Có dòng chưa đúng: xem chữ đỏ trong bảng món.")).toBeTruthy();
  expect(sales(fake)).toHaveLength(0);
});

it("chưa mở ca: không gửi lệnh bán, có nút Tiền vào ca; mở ca xong thì lưu được", async () => {
  const fake = api({ shiftOpen: false });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await scan();
  await screen.findByText("Chưa mở ca nên chưa lưu được hóa đơn.");
  fireEvent.change(screen.getByLabelText("Tiền mặt khách đưa"), { target: { value: "409.000" } });
  fireEvent.keyDown(window, { key: "F9" });
  expect(await screen.findByText("Chưa mở ca. Bấm Tiền vào ca rồi lưu lại.")).toBeTruthy();
  expect(sales(fake)).toHaveLength(0);
  fireEvent.click(screen.getAllByRole("button", { name: "Tiền vào ca" })[0] ?? document.body);
  fireEvent.change(await screen.findByLabelText("Tiền đầu ca"), { target: { value: "2.000.000" } });
  fireEvent.click(screen.getByRole("button", { name: "Mở ca" }));
  await waitFor(() => {
    expect(screen.queryByText("Chưa mở ca nên chưa lưu được hóa đơn.")).toBeNull();
  });
  expect(fake.writes.find((w) => w.path === "/api/v1/pos/shifts")?.body).toEqual({ openingCash: 2_000_000 });
  fireEvent.keyDown(window, { key: "F9" });
  await screen.findByText("Chưa có món nào");
  expect(sales(fake)).toHaveLength(1);
});
