// @vitest-environment jsdom
// Màn Bán lẻ gửi gì lên máy chủ khi bấm Lưu, và các ca không được lưu (docs/plan/kenh-ban.md, việc A2).
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { emptyWrites, meReply, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import { BILLS_STORAGE_KEY, newBill } from "./bills";
import { cleanScreenAfterEach, grant } from "./quayTestkit";
import { screens } from "./route";

cleanScreenAfterEach();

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
  perms: string[];
  campaign?: { id: string; name: string; percent: number; unitDiscount: number };
  customers: object[];
}
// Ca mở hôm nay: ca mở từ hôm trước thì màn chặn bán (việc A6).
const SHIFT = { id: "s1", openedAt: new Date().toISOString(), openingCash: 2_000_000, openedByName: "Chủ shop" };

function api(over: Partial<Fake> = {}): Fake {
  return stubApi<Fake>(
    {
      ...emptyWrites(),
      shiftOpen: true,
      available: 3,
      perms: ["pos.sell", "pos.shift", "inventory.read"],
      customers: [],
      ...over,
    },
    (fake, path) => {
      if (path === "/api/v1/me") return meReply(fake.perms.map(grant), { displayName: "Thu ngân" });
      if (path === "/api/v1/inventory/warehouses") return reply([{ id: "w1", name: "Kho", status: "active" }]);
      if (path === "/api/v1/catalog/variants/search") return reply([hit(fake.available)]);
      if (path === "/api/v1/pos/shifts/current") return reply({ shift: fake.shiftOpen ? SHIFT : null });
      if (path === "/api/v1/coupon-check") return reply({ ok: true, discount: 50_000 });
      if (path === "/api/v1/customers") return reply({ items: fake.customers });
      return reply({ items: [] });
    },
    (fake, path, body) => {
      if (path === "/api/v1/orders/campaign-prices")
        return reply({
          items: [
            {
              variantId: "v1",
              listPrice: 409_000,
              ...(fake.campaign === undefined ? {} : { campaign: fake.campaign }),
            },
          ],
        });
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

const LINE = {
  variantId: "v1",
  sku: SKU,
  barcode: "8930000000017",
  name: "Sơ mi dài tay linen nữ",
  color: "Xanh",
  size: "S",
  listPrice: 409_000,
  price: "",
  qty: "1",
  discount: "",
  discountKind: "money",
};
/** Đặt sẵn một hóa đơn đang mở trên máy, như sau khi tải lại trang. */
function stored(over: object, owner = "me") {
  const bill = { ...newBill(1, "b1"), lines: [LINE], ...over };
  localStorage.setItem(BILLS_STORAGE_KEY, JSON.stringify({ bills: [bill], activeId: "b1", owner }));
}

it("đã gửi mà chưa rõ kết quả, tải lại trang: hóa đơn khóa sửa, Thử lại gửi đúng khóa và nội dung cũ", async () => {
  const fake = api();
  const body = {
    lines: [{ variantId: "v1", qty: 1, unitPrice: 409_000, lineDiscount: 0 }],
    orderDiscount: 0,
    couponDiscount: 0,
    grandTotal: 409_000,
    payment: { cash: 409_000, bankTransfer: 0, tendered: 500_000 },
  };
  stored({ cash: "500.000", sending: { key: "khoa-cu", body } });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  expect(await screen.findByText(/đã gửi nhưng chưa rõ đã lưu chưa/u)).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>("Tiền mặt khách đưa").disabled).toBe(true);
  expect(screen.getByLabelText<HTMLButtonElement>("Đóng Hóa đơn 1").disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  await screen.findByText("Chưa có món nào");
  expect(sales(fake)).toHaveLength(1);
  expect(sales(fake)[0]?.key).toBe("khoa-cu");
  expect(sales(fake)[0]?.body).toEqual(body);
});

it("không có quyền giảm giá: chiết khấu còn trong hóa đơn trên máy không được tính, không gửi lên", async () => {
  const fake = api();
  stored({ discount: "100.000", cash: "500.000", lines: [{ ...LINE, discount: "50.000" }] });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await waitFor(() => {
    expect(total()).toContain("409.000");
  });
  expect(screen.getByLabelText<HTMLInputElement>("Chiết khấu hóa đơn").disabled).toBe(true);
  // Ca và giá còn đang tải thì Lưu bị chặn: bấm tới khi lệnh bán đi.
  await waitFor(() => {
    fireEvent.keyDown(window, { key: "F9" });
    expect(sales(fake)).toHaveLength(1);
  });
  expect(sales(fake)[0]?.body).toMatchObject({
    lines: [{ variantId: "v1", lineDiscount: 0 }],
    orderDiscount: 0,
    grandTotal: 409_000,
  });
});

it("hóa đơn người khác để lại trên máy: không hiện, không gửi lại, bị xóa khỏi máy", async () => {
  const fake = api();
  stored({ sending: { key: "khoa-cu", body: { grandTotal: 409_000 } } }, "nguoi-khac");
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await screen.findByText("Chưa có món nào");
  expect(screen.queryByText(/đã gửi nhưng chưa rõ/u)).toBeNull();
  expect(localStorage.getItem(BILLS_STORAGE_KEY) ?? "").not.toContain("khoa-cu");
  expect(sales(fake)).toHaveLength(0);
});

const pressSaveUntilSent = (fake: Fake, times = 1) =>
  waitFor(() => {
    // Kiểm trước khi bấm: bấm thêm lúc câu lỗi vừa hiện là một lần gửi lại thật.
    if (sales(fake).length < times) fireEvent.keyDown(window, { key: "F9" });
    expect(sales(fake)).toHaveLength(times);
  });

it("mạng rớt lúc lưu, tải lại trang rồi Thử lại: vẫn đúng khóa và nội dung của lần đầu", async () => {
  const fake = api({});
  stored({ cash: "409.000" });
  const first = renderScreens(screens, "/kenh-ban/ban-le/moi");
  await waitFor(() => {
    expect(total()).toContain("409.000");
  });
  // Xếp câu lỗi sau khi giá đã tải: hỏi giá chiến dịch cũng là POST, sẽ lấy mất câu này.
  fake.replies.push({ status: 500, body: { error: "internal", request_id: "t" } });
  await pressSaveUntilSent(fake);
  await screen.findByRole("button", { name: "Thử lại" });
  first.unmount();
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
  await screen.findByText("Chưa có món nào");
  expect(sales(fake)).toHaveLength(2);
  expect(sales(fake)[1]?.key).toBe(sales(fake)[0]?.key);
  expect(sales(fake)[1]?.body).toEqual(sales(fake)[0]?.body);
});

const CAMPAIGN = { id: "c1", name: "Xả hè", percent: 10, unitDiscount: 40_900 };

it("dòng ăn giá chiến dịch: khóa chiết khấu dòng, số giảm cũ không gửi; chiết khấu cả hóa đơn vẫn dùng được", async () => {
  const fake = api({ campaign: CAMPAIGN, perms: ["pos.sell", "order.discount"] });
  stored({ discount: "10.000", cash: "500.000", lines: [{ ...LINE, discount: "50.000" }] });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await waitFor(() => {
    expect(total()).toContain("358.100");
  });
  const line = screen.getByLabelText<HTMLInputElement>("Chiết khấu của Sơ mi dài tay linen nữ Xanh S");
  expect([line.disabled, line.value]).toEqual([true, ""]);
  expect(screen.getByLabelText<HTMLInputElement>("Chiết khấu hóa đơn").disabled).toBe(false);
  await pressSaveUntilSent(fake);
  expect(sales(fake)[0]?.body).toMatchObject({
    lines: [{ unitPrice: 368_100, lineDiscount: 0 }],
    orderDiscount: 10_000,
    grandTotal: 358_100,
  });
});

it("thu ngân gõ giá khác: dòng gửi kèm priceTyped và giảm tay lại được", async () => {
  const fake = api({ campaign: CAMPAIGN, perms: ["pos.sell", "order.discount", "order.price"] });
  stored({ cash: "500.000", lines: [{ ...LINE, price: "400.000", discount: "50.000" }] });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await waitFor(() => {
    expect(total()).toContain("350.000");
  });
  await pressSaveUntilSent(fake);
  expect(sales(fake)[0]?.body.lines).toEqual([
    { variantId: "v1", qty: 1, unitPrice: 400_000, priceTyped: true, lineDiscount: 50_000 },
  ]);
});

it("quote_changed: tải lại giá, hiện tổng mới và không tự lưu; bấm Lưu lại thì dùng khóa mới", async () => {
  const fake = api({});
  stored({ cash: "500.000" });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await waitFor(() => {
    expect(total()).toContain("409.000");
  });
  fake.replies.push({ status: 409, body: { error: "quote_changed", request_id: "t" } });
  fake.campaign = CAMPAIGN;
  await pressSaveUntilSent(fake);
  await screen.findByText("Giá hoặc mã giảm giá vừa đổi. Xem lại Tổng thanh toán mới rồi bấm Lưu.");
  await waitFor(() => {
    expect(total()).toContain("368.100");
  });
  expect(sales(fake)).toHaveLength(1);
  expect(sales(fake)[0]?.body.grandTotal).toBe(409_000);
  await pressSaveUntilSent(fake, 2);
  expect(sales(fake)[1]?.key).not.toBe(sales(fake)[0]?.key);
  expect(sales(fake)[1]?.body.grandTotal).toBe(368_100);
});

it("kho vừa hết (out_of_stock): dòng báo đỏ theo số máy chủ trả, hóa đơn còn nguyên", async () => {
  const fake = api({
    perms: ["pos.sell"],
  });
  stored({ cash: "409.000" });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await waitFor(() => {
    expect(total()).toContain("409.000");
  });
  fake.replies.push({ status: 409, body: { error: "out_of_stock", request_id: "t", variantId: "v1", available: 0 } });
  await pressSaveUntilSent(fake);
  expect(await screen.findByText("Hết hàng. Bán tại quầy không bán khi kho báo hết.")).toBeTruthy();
});

it("Khách lẻ dùng mã giới hạn lượt mỗi khách: nhắc trước, máy chủ từ chối thì bảo nhập SĐT", async () => {
  const fake = api({});
  stored({ cash: "409.000", coupon: "THU10", couponText: "THU10" });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await screen.findByText("Mã giới hạn lượt mỗi khách thì cần SĐT khách mới lưu được.");
  await waitFor(() => {
    expect(total()).toContain("359.000");
  });
  fake.replies.push({ status: 422, body: { error: "coupon_rejected", request_id: "t", reason: "customer_limit" } });
  await pressSaveUntilSent(fake);
  await screen.findByText("Mã giới hạn lượt mỗi khách: nhập SĐT khách để dùng.");
});

it("SĐT chưa có hồ sơ mà chưa gõ tên: không gửi lệnh bán", async () => {
  const fake = api({ perms: ["pos.sell", "customer.read"] });
  stored({ cash: "409.000", customer: { ...newBill(1).customer, phone: "0900000199" } });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await waitFor(() => {
    fireEvent.keyDown(window, { key: "F9" });
    expect(screen.queryByText("Khách mới chưa có tên. Gõ tên, hoặc xóa SĐT để ghi Khách lẻ.")).toBeTruthy();
  });
  expect(sales(fake)).toHaveLength(0);
});

it("Khách lẻ có gõ địa chỉ: nhắc các ô đó không được lưu; gõ tên thì hết nhắc", async () => {
  api();
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  fireEvent.change(await screen.findByLabelText("Địa chỉ"), { target: { value: "Số 1 đường Thử" } });
  const warn = /Khách lẻ: giới tính, ngày sinh, địa chỉ, ghi chú khách không được lưu/u;
  expect(screen.getByText(warn)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Tên"), { target: { value: "Khách Thử" } });
  expect(screen.queryByText(warn)).toBeNull();
});

it("khách cũ: giới tính, ngày sinh khóa, không gửi lên", async () => {
  const old = { id: "c1", code: "KH0001", fullName: "Trần Thị Mẫu", phones: ["0900000102"], matchedBy: "phone" };
  const fake = api({ perms: ["pos.sell", "customer.read"], customers: [{ ...old, birthday: "1995-05-01" }] });
  stored({ cash: "409.000", customer: { ...newBill(1).customer, gender: "male" } });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  const phone = await screen.findByLabelText<HTMLInputElement>("Số điện thoại (F4)");
  fireEvent.change(phone, { target: { value: "0900000102" } });
  fireEvent.blur(phone);
  await screen.findByText("Khách cũ KH0001");
  expect(screen.getByLabelText<HTMLButtonElement>("Giới tính").disabled).toBe(true);
  await pressSaveUntilSent(fake);
  expect(sales(fake)[0]?.body.customer).toEqual({ customerId: "c1", phone: "0900000102", name: "Trần Thị Mẫu" });
});

it("đổi SĐT của khách cũ: bỏ hồ sơ và tên cũ, không lưu nhầm tên cho số mới", async () => {
  api({ perms: ["pos.sell"] });
  const customer = { ...newBill(1).customer, id: "c1", code: "KH0001", phone: "0900000102", name: "Trần Thị Mẫu" };
  stored({ customer });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  fireEvent.change(await screen.findByLabelText("Số điện thoại (F4)"), { target: { value: "0900000103" } });
  expect(screen.getByLabelText<HTMLInputElement>("Tên").value).toBe("");
});

it("thiếu quyền Kết ca: chưa mở ca thì chỉ báo nhờ người khác, không có nút của ca", async () => {
  api({ perms: ["pos.sell"], shiftOpen: false });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await screen.findByText(/Chưa mở ca nên chưa lưu được hóa đơn\. Nhờ người có quyền Kết ca/u);
  fireEvent.click(screen.getByRole("tab", { name: "Ca làm việc" }));
  for (const name of ["Tiền vào ca", "Kết ca", "Lịch sử kết ca", "Thêm chi phí khác"]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
});
