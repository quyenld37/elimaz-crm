// @vitest-environment jsdom
// Chi tiết đơn (mockup docs/mockups/m2/don-chi-tiet.html, trạng thái A–F; HV16–HV24). Nút hiện theo editScope và quyền
// trong /api/v1/me; sửa, chuyển trạng thái gửi version; 409 version_conflict giữ phần đang gõ (kế hoạch M2 Task M2-28).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Shipment } from "../../api";
import { onRealtimeChanged } from "../../app/queryClient";
import { shipment } from "../shipping/shippingTestkit";
import { orderSteps } from "./OrderDetail";
import {
  CARE_ONLY,
  I1,
  O1,
  O2,
  R1,
  SOURCES,
  U2,
  grantsOf,
  installFake,
  order,
  orderItem,
  renderAt,
  stubDialog,
  LONG_COMPANY,
  type Fake,
} from "./donTestkit";

let fake: Fake;
beforeEach(() => {
  stubDialog();
  fake = installFake();
  fake.orders.set(O1, order());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ALL = [
  "order.update",
  "order.confirm",
  "order.cancel",
  "order.discount.approve",
  "order.return",
  "order.return.receive",
];
const CONFLICT = { status: 409, body: { error: "version_conflict", request_id: "t" } };
const actions = () => screen.getByRole("group", { name: "Thao tác đơn" });

// Mockup mục 4: "Xác nhận" không dùng được thì không hiện trên thanh; mục khóa kèm lý do nằm trong "Thêm".
function expectConfirmLockedInMore(reason: RegExp) {
  expect(within(actions()).queryByRole("button", { name: "Xác nhận" })).toBeNull();
  fireEvent.click(within(actions()).getByRole("button", { name: "Thêm" }));
  expect(screen.getByRole("menuitem", { name: /Xác nhận/ }).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByText(reason)).toBeTruthy();
}

// HV16: Chờ khách, Hủy đơn nằm trong menu "Thêm"; mở menu rồi chọn mục.
const clickMore = (name: string) => {
  fireEvent.click(within(actions()).getByRole("button", { name: "Thêm" }));
  fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(name) }));
};

async function open(perms: string[] = ALL) {
  fake.grants = grantsOf(...perms);
  const r = renderAt(`/don/${O1}`);
  await screen.findByRole("heading", { name: "DH0001235" });
  // Chờ /me để nút theo quyền đã hiện.
  await waitFor(() => {
    expect(actions().getAttribute("data-ready")).toBe("true");
  });
  return r;
}

describe("Chi tiết đơn — nút theo trạng thái và quyền", () => {
  it("chờ duyệt giảm giá, người xem có quyền duyệt: nút Duyệt; Chờ khách trong Thêm khóa kèm lý do", async () => {
    fake.orders.set(O1, order({ label: "awaiting_discount_approval", pendingReason: "discount_approval" }));
    await open();
    const a = within(actions());
    expect(a.getByRole("button", { name: "Duyệt giảm giá và xác nhận" })).toBeTruthy();
    expect(a.getByRole("button", { name: "Sửa đơn" })).toBeTruthy();
    // Một nút chính theo bước đang tới: đơn chờ duyệt thì chỉ có Duyệt (không có Xác nhận song song).
    expect(a.queryByRole("button", { name: "Xác nhận" })).toBeNull();
    // Việc ít dùng vào "Thêm"; mục khóa nói lý do.
    fireEvent.click(a.getByRole("button", { name: "Thêm" }));
    expect(screen.getByRole("menuitem", { name: /Chờ khách/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(/Đơn đang chờ duyệt giảm giá/)).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Hủy đơn/ })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.click(a.getByRole("button", { name: "Duyệt giảm giá và xác nhận" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ path: `/api/v1/orders/${O1}/approve-discount`, body: { version: 3 } });
    });
    expect(fake.writes.at(-1)?.key).toMatch(/.+/);
  });

  it("chờ duyệt, người xem không có quyền duyệt: không có nút Duyệt, có câu đang chờ", async () => {
    fake.orders.set(O1, order({ label: "awaiting_discount_approval", pendingReason: "discount_approval" }));
    await open(["order.update", "order.confirm", "order.cancel"]);
    expect(screen.queryByRole("button", { name: /Duyệt giảm giá/ })).toBeNull();
    expect(screen.getByText("Đang chờ Chủ hoặc Quản lý duyệt giảm giá")).toBeTruthy();
  });

  it("đơn nháp chờ duyệt: nút chỉ Duyệt giảm giá (không xác nhận); nháp thiếu địa chỉ: Xác nhận mờ kèm lý do", async () => {
    fake.orders.set(
      O1,
      order({ status: "draft", label: "draft", pendingReason: "discount_approval", addressComplete: false }),
    );
    await open();
    const a = within(actions());
    expect(a.getByRole("button", { name: "Duyệt giảm giá" })).toBeTruthy();
    expect(a.queryByRole("button", { name: "Chờ khách" })).toBeNull();
    fake.orders.set(O1, order({ status: "draft", label: "draft", addressComplete: false }));
    cleanup();
    await open();
    // Mockup mục 4: nút không dùng được thì không hiện trên thanh; mục khóa kèm lý do nằm trong "Thêm".
    expectConfirmLockedInMore(/Cần đủ địa chỉ giao \(tỉnh, xã\/phường\) trước/);
  });

  it("chờ duyệt, người xem chỉ có quyền xác nhận: Xác nhận khóa nằm trong Thêm, không trên thanh", async () => {
    fake.orders.set(O1, order({ label: "awaiting_discount_approval", pendingReason: "discount_approval" }));
    await open(["order.update", "order.confirm", "order.cancel"]);
    expectConfirmLockedInMore(/Cần duyệt giảm giá trước/);
  });

  it("đang gửi Xác nhận: nút Thêm khóa (không chọn được Chờ khách, Hủy đơn giữa chừng)", async () => {
    let release: (() => void) | undefined;
    fake.gate = new Promise<void>((r) => {
      release = r;
    });
    await open();
    fireEvent.click(within(actions()).getByRole("button", { name: "Xác nhận" }));
    await waitFor(() => {
      expect(within(actions()).getByRole<HTMLButtonElement>("button", { name: "Thêm" }).disabled).toBe(true);
    });
    fireEvent.click(within(actions()).getByRole("button", { name: "Thêm" }));
    expect(screen.queryByRole("menu")).toBeNull();
    release?.();
    fake.gate = undefined;
    await waitFor(() => {
      expect(within(actions()).getByRole<HTMLButtonElement>("button", { name: "Thêm" }).disabled).toBe(false);
    });
  });

  it("đơn mới: Xác nhận và Chờ khách gửi version; đơn đang chờ khách có nút Bỏ chờ", async () => {
    await open();
    fireEvent.click(within(actions()).getByRole("button", { name: "Xác nhận" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ path: `/api/v1/orders/${O1}/confirm`, body: { version: 3 } });
    });
    clickMore("Chờ khách");
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({
        path: `/api/v1/orders/${O1}/pending`,
        body: { version: 3, reason: "awaiting_customer" },
      });
    });
    cleanup();
    fake.orders.set(O1, order({ label: "awaiting_customer", pendingReason: "awaiting_customer" }));
    await open();
    clickMore("Bỏ chờ");
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ path: `/api/v1/orders/${O1}/pending`, body: { version: 3 } });
    });
    expect(fake.writes.at(-1)?.body.reason).toBeUndefined();
  });

  it("sau thao tác: đọc lại đơn (thân trả về của lệnh ghi không có editScope, khách, phiếu trả)", async () => {
    await open();
    const sparse = { ...order({ status: "confirmed", label: "confirmed", version: 4 }) };
    delete sparse.editScope;
    delete sparse.customer;
    fake.replies.push({ status: 200, body: sparse });
    fake.orders.set(O1, order({ status: "confirmed", label: "confirmed", version: 4 }));
    const before = fake.getCalls.length;
    fireEvent.click(within(actions()).getByRole("button", { name: "Xác nhận" }));
    await waitFor(() => {
      expect(fake.getCalls.length).toBeGreaterThan(before);
    });
    await waitFor(() => {
      expect(within(actions()).getByRole("button", { name: "Sửa đơn" })).toBeTruthy();
    });
    expect(screen.getByText("KH000877")).toBeTruthy();
  });

  it("thành công, chỉ sửa được phụ trách: không có Sửa đơn, Xác nhận, Hủy; có Tạo phiếu trả/đổi", async () => {
    fake.orders.set(O1, order({ status: "delivered", label: "delivered", editScope: CARE_ONLY }));
    await open();
    const a = within(actions());
    expect(a.queryByRole("button", { name: "Sửa đơn" })).toBeNull();
    expect(a.queryByRole("button", { name: "Xác nhận" })).toBeNull();
    expect(a.queryByRole("button", { name: "Hủy đơn" })).toBeNull();
    expect(screen.getByRole("button", { name: "Tạo phiếu trả/đổi" })).toBeTruthy();
    // Phụ trách sửa được, nguồn thì không.
    // D7: hiện chữ + "Đổi"; không sửa được nguồn thì không có nút Đổi nguồn.
    expect(screen.getByRole("button", { name: "Đổi người phụ trách" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Đổi nguồn đơn" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Người phụ trách" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Đổi người phụ trách" }));
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Người phụ trách" }).disabled).toBe(false);
  });

  it("không có quyền sửa, hủy: không hiện nút đó (máy chủ vẫn chặn)", async () => {
    await open(["order.confirm"]);
    expect(within(actions()).queryByRole("button", { name: "Sửa đơn" })).toBeNull();
    expect(within(actions()).queryByRole("button", { name: "Hủy đơn" })).toBeNull();
    expect(within(actions()).getByRole("button", { name: "Xác nhận" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Thêm ghi chú" })).toBeNull();
  });
});

describe("Chi tiết đơn — đổi phiên bản (version_conflict)", () => {
  it("409 khi sửa: câu báo, phần đang gõ còn nguyên; Tải lại đơn mở bản mới", async () => {
    await open();
    fireEvent.click(within(actions()).getByRole("button", { name: "Sửa đơn" }));
    const dlg = await screen.findByRole("dialog", { name: "Sửa đơn DH0001235" });
    const discount = within(dlg).getByRole("textbox", { name: "Giảm giá đơn" });
    fireEvent.change(discount, { target: { value: "100000" } });
    fake.replies.push(CONFLICT);
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu thay đổi" }));
    expect(await within(dlg).findByText("Đơn đã thay đổi, tải lại để xem bản mới.")).toBeTruthy();
    expect(fake.writes.at(-1)).toMatchObject({
      method: "PATCH",
      path: `/api/v1/orders/${O1}`,
      body: { version: 3, orderDiscount: 100000 },
    });
    expect(within(dlg).getByRole<HTMLInputElement>("textbox", { name: "Giảm giá đơn" }).value).toBe("100000");
    // Người khác đã sửa: version 4, giảm cấp đơn 50.000.
    fake.orders.set(O1, order({ version: 4, orderDiscount: 50_000 }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Tải lại đơn" }));
    await waitFor(() => {
      expect(
        within(screen.getByRole("dialog", { name: "Sửa đơn DH0001235" })).getByRole<HTMLInputElement>("textbox", {
          name: "Giảm giá đơn",
        }).value,
      ).toBe("50.000");
    });
  });

  it("báo hiệu cho chính đơn này khi đang sửa: không mất phần đang gõ", async () => {
    const { qc } = await open();
    fireEvent.click(within(actions()).getByRole("button", { name: "Sửa đơn" }));
    const dlg = await screen.findByRole("dialog", { name: "Sửa đơn DH0001235" });
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Giảm giá đơn" }), { target: { value: "7000" } });
    fake.orders.set(O1, order({ version: 4 }));
    const before = fake.getCalls.length;
    act(() => {
      onRealtimeChanged(qc, { topic: "order.changed", entity: { type: "order", id: O1 } });
    });
    await waitFor(() => {
      expect(fake.getCalls.length).toBeGreaterThan(before);
    });
    expect(
      within(screen.getByRole("dialog", { name: "Sửa đơn DH0001235" })).getByRole<HTMLInputElement>("textbox", {
        name: "Giảm giá đơn",
      }).value,
    ).toBe("7000");
  });

  it("sửa chỉ gửi trường đã đổi, cùng version; lưu xong đóng hộp", async () => {
    await open();
    fireEvent.click(within(actions()).getByRole("button", { name: "Sửa đơn" }));
    const dlg = await screen.findByRole("dialog", { name: "Sửa đơn DH0001235" });
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Số lượng DAM0123-BE-M" }), { target: { value: "2" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Sửa đơn DH0001235" })).toBeNull();
    });
    expect(fake.writes.at(-1)?.body).toEqual({
      version: 3,
      lines: [{ itemId: I1, variantId: orderItem().variantId, qty: 2, lineDiscount: 210_000 }],
    });
  });

  it("đơn chưa có nguồn (đơn đổi hàng do máy chủ tạo): mở sửa không tự gán nguồn mặc định; chưa đổi gì thì không lưu", async () => {
    fake.orders.set(O1, order({ trafficSourceId: undefined }));
    await open();
    fireEvent.click(within(actions()).getByRole("button", { name: "Sửa đơn" }));
    const dlg = await screen.findByRole("dialog", { name: "Sửa đơn DH0001235" });
    expect(within(dlg).getByRole<HTMLButtonElement>("button", { name: "Lưu thay đổi" }).disabled).toBe(true);
    expect(within(dlg).getByText("Chưa có thay đổi nào để lưu.")).toBeTruthy();
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Số lượng DAM0123-BE-M" }), { target: { value: "2" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)?.method).toBe("PATCH");
    });
    expect(fake.writes.at(-1)?.body.trafficSourceId).toBeUndefined();
  });

  it("409 khi xác nhận: câu báo đơn đã thay đổi và nút Tải lại đơn", async () => {
    await open();
    fake.replies.push(CONFLICT);
    fireEvent.click(within(actions()).getByRole("button", { name: "Xác nhận" }));
    expect(await screen.findByText("Đơn đã thay đổi, tải lại để xem bản mới.")).toBeTruthy();
    const before = fake.getCalls.length;
    fireEvent.click(screen.getByRole("button", { name: "Tải lại đơn" }));
    await waitFor(() => {
      expect(fake.getCalls.length).toBeGreaterThan(before);
    });
  });

  it("báo hiệu cho đơn khác không tải lại đơn này; cho đơn này thì tải lại đơn và lịch sử", async () => {
    const { qc } = await open();
    const [g0, t0] = [fake.getCalls.length, fake.timelineCalls];
    act(() => {
      onRealtimeChanged(qc, { topic: "order.changed", entity: { type: "order", id: O2 } });
    });
    await new Promise((r) => setTimeout(r, 30));
    expect([fake.getCalls.length, fake.timelineCalls]).toEqual([g0, t0]);
    act(() => {
      onRealtimeChanged(qc, { topic: "order.changed", entity: { type: "order", id: O1 } });
    });
    await waitFor(() => {
      expect(fake.getCalls.length).toBe(g0 + 1);
      expect(fake.timelineCalls).toBe(t0 + 1);
    });
  });
});

// D-02 (Task 437): sửa đơn giữ mã cũ không gọi checkCoupon (lượt của chính đơn); máy chủ giữ số giảm cũ khi tạm tính
// sau giảm (tạm tính − giảm dòng − giảm cấp đơn) không đổi, đổi thì tính lại (mã %, mức tối thiểu) — edit.go applyCoupon.
describe("Chi tiết đơn — sửa đơn giữ mã giảm giá", () => {
  // Tạm tính 2.070.000, giảm dòng 210.000 → sau giảm 1.860.000; mã GIAM10 đang giảm 186.000; tổng 1.674.000.
  const withCoupon = () =>
    order({
      couponCode: "GIAM10",
      couponDiscount: 186_000,
      discountTotal: 396_000,
      grandTotal: 1_674_000,
      codAmount: 1_674_000,
    });
  const RECALC =
    "Tiền hàng hoặc giảm giá đã đổi: mã GIAM10 sẽ được tính lại khi lưu; đơn dưới mức tối thiểu của mã thì không lưu được.";

  async function openEdit() {
    await open();
    fireEvent.click(within(actions()).getByRole("button", { name: "Sửa đơn" }));
    const dlg = await screen.findByRole("dialog", { name: "Sửa đơn DH0001235" });
    return { dlg, sum: within(dlg).getByRole("region", { name: "Tiền" }) };
  }
  const row = (sum: HTMLElement, label: string) => {
    const r = within(sum).getByText(label).closest(".sum-r");
    if (!(r instanceof HTMLElement)) throw new Error(`không có dòng ${label}`);
    return r.textContent;
  };
  const qty = (dlg: HTMLElement, v: string) => {
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Số lượng DAM0123-BE-M" }), { target: { value: v } });
  };

  it("tạm tính sau giảm chưa đổi: hiện số giảm đang lưu, tổng chắc; không kiểm mã", async () => {
    fake.orders.set(O1, withCoupon());
    const { sum } = await openEdit();
    expect(row(sum, "Giảm theo mã")).toBe("Giảm theo mã−186.000 ₫");
    expect(row(sum, "Tổng")).toBe("Tổng1.674.000 ₫");
    expect(row(sum, "Thu hộ (COD)")).toBe("Thu hộ (COD)1.674.000 ₫");
    expect(within(sum).queryByText(RECALC)).toBeNull();
    expect(fake.couponChecks).toBe(0);
  });

  it("đổi số lượng: giảm theo mã 'Tính lại khi lưu', tổng ghi chưa trừ mã; đổi lại như cũ thì số cũ trở lại", async () => {
    fake.orders.set(O1, withCoupon());
    const { dlg, sum } = await openEdit();
    qty(dlg, "4"); // 4 × 690.000 − 210.000 = 2.550.000
    expect(row(sum, "Giảm theo mã")).toBe("Giảm theo mãTính lại khi lưu");
    expect(row(sum, "Tổng (chưa trừ mã)")).toBe("Tổng (chưa trừ mã)2.550.000 ₫");
    expect(row(sum, "Thu hộ (COD, chưa trừ mã)")).toBe("Thu hộ (COD, chưa trừ mã)2.550.000 ₫");
    expect(within(sum).queryByText("−186.000 ₫")).toBeNull();
    expect(within(sum).getByText(RECALC)).toBeTruthy();
    qty(dlg, "3");
    expect(row(sum, "Giảm theo mã")).toBe("Giảm theo mã−186.000 ₫");
    expect(row(sum, "Tổng")).toBe("Tổng1.674.000 ₫");
    expect(within(sum).queryByText(RECALC)).toBeNull();
    expect(fake.couponChecks).toBe(0);
  });

  it("số giảm cũ lớn hơn tiền hàng sau sửa: không báo lỗi giả 'giảm quá tiền hàng', lưu được (máy chủ quyết)", async () => {
    // 1 × 690.000 − giảm dòng 600.000 = 90.000 < 186.000 (số giảm của mã đang lưu).
    fake.orders.set(O1, withCoupon());
    const { dlg, sum } = await openEdit();
    qty(dlg, "1");
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Giảm dòng DAM0123-BE-M (đồng)" }), {
      target: { value: "600.000" },
    });
    expect(row(sum, "Tổng (chưa trừ mã)")).toBe("Tổng (chưa trừ mã)90.000 ₫");
    expect(within(sum).getByText(RECALC)).toBeTruthy();
    expect(within(dlg).queryAllByText("Giảm giá đơn lớn hơn tạm tính")).toHaveLength(0);
    expect(within(dlg).getByRole<HTMLButtonElement>("button", { name: "Lưu thay đổi" }).disabled).toBe(false);
  });

  it("đơn đã xác nhận, địa chỉ cũ thiếu tỉnh/xã: sửa một ô phí ship là Lưu thay đổi sáng (chủ shop 12/12)", async () => {
    fake.orders.set(
      O1,
      order({
        status: "confirmed",
        label: "confirmed",
        shipAddress: { name: "Khách", phone: "+84900000013", line: "12 đường thử nghiệm" },
      }),
    );
    const { dlg } = await openEdit();
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Phí ship khách trả" }), { target: { value: "45.000" } });
    const btn = within(dlg).getByRole<HTMLButtonElement>("button", { name: "Lưu thay đổi" });
    expect([btn.disabled, [...dlg.querySelectorAll(".reason")].map((e) => e.textContent).join("|")]).toEqual([
      false,
      "",
    ]);
  });

  it.each([
    ["Phí ship khách trả", "45.000"],
    ["Người nhận *", "Chị Lan"],
    ["SĐT người nhận *", "0912 000 111"],
    ["Số nhà, đường *", "Số 9 phố Huế"],
  ])("sửa một ô %s là nút Lưu thay đổi sáng", async (name, value) => {
    fake.orders.set(O1, order());
    const { dlg } = await openEdit();
    fireEvent.change(within(dlg).getByRole("textbox", { name }), { target: { value } });
    const btn = within(dlg).getByRole<HTMLButtonElement>("button", { name: "Lưu thay đổi" });
    expect([btn.disabled, within(dlg).queryByText(/./, { selector: ".reason" })?.textContent ?? ""]).toEqual([
      false,
      "",
    ]);
  });

  it("đổi giảm cấp đơn: tính lại khi lưu; chỉ đổi phí ship: giữ số giảm, tổng chắc", async () => {
    fake.orders.set(O1, withCoupon());
    const { dlg, sum } = await openEdit();
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Phí ship khách trả" }), { target: { value: "30.000" } });
    expect(row(sum, "Giảm theo mã")).toBe("Giảm theo mã−186.000 ₫");
    expect(row(sum, "Tổng")).toBe("Tổng1.704.000 ₫");
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Giảm giá đơn" }), { target: { value: "60.000" } });
    expect(row(sum, "Giảm theo mã")).toBe("Giảm theo mãTính lại khi lưu");
    expect(row(sum, "Tổng (chưa trừ mã)")).toBe("Tổng (chưa trừ mã)1.830.000 ₫"); // 1.860.000 − 60.000 + 30.000
    expect(within(sum).getByText(RECALC)).toBeTruthy();
  });

  it("bỏ mã rồi đổi số lượng: giảm theo mã 0, tổng chắc; đơn không có mã: không có câu tính lại", async () => {
    fake.orders.set(O1, withCoupon());
    const { dlg, sum } = await openEdit();
    fireEvent.click(within(dlg).getByRole("button", { name: "Xóa mã giảm giá" }));
    qty(dlg, "4");
    expect(row(sum, "Giảm theo mã")).toBe("Giảm theo mã0 ₫");
    expect(row(sum, "Tổng")).toBe("Tổng2.550.000 ₫");
    expect(within(sum).queryByText(RECALC)).toBeNull();
    cleanup();
    fake.orders.set(O1, order());
    const b = await openEdit();
    qty(b.dlg, "4");
    expect(row(b.sum, "Giảm theo mã")).toBe("Giảm theo mã0 ₫");
    expect(row(b.sum, "Tổng")).toBe("Tổng2.550.000 ₫");
    expect(within(b.sum).queryByText(/sẽ được tính lại khi lưu/)).toBeNull();
  });
});

describe("Chi tiết đơn — hủy", () => {
  it("chưa gửi hãng: 5 lý do, ghi chú; gửi version, lý do, ghi chú", async () => {
    await open();
    clickMore("Hủy đơn");
    const dlg = await screen.findByRole("dialog", { name: "Hủy đơn DH0001235?" });
    expect(within(dlg).getAllByRole("radio")).toHaveLength(5);
    fireEvent.click(within(dlg).getByRole("radio", { name: "Không liên lạc được" }));
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Ghi chú" }), { target: { value: "Gọi 3 lần" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy đơn" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({
        path: `/api/v1/orders/${O1}/cancel`,
        body: { version: 3, reason: "unreachable", note: "Gọi 3 lần" },
      });
    });
  });

  it("đã gửi hãng: hộp Yêu cầu hủy, nút Gửi yêu cầu hủy", async () => {
    fake.orders.set(O1, order({ status: "confirmed", label: "awaiting_pickup", currentShipmentId: R1 }));
    await open();
    clickMore("Hủy đơn");
    const dlg = await screen.findByRole("dialog", { name: "Yêu cầu hủy DH0001235?" });
    expect(within(dlg).getByText(/hàng chưa trả về kho cho tới khi hãng xác nhận hủy/)).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "Gửi yêu cầu hủy" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ body: { version: 3, reason: "customer_changed_mind" } });
    });
  });
});

describe("Chi tiết đơn — yêu cầu hủy khi vận đơn SPX đang đi (Task 632, D22)", () => {
  const SPX_TEXT =
    'Hàng đã đi với SPX, SPX không hủy qua phần mềm. Đơn sẽ thành "Đang yêu cầu hủy" và vận đơn "Chờ hoàn": nhắn nhóm chung với SPX (nội dung tin có sẵn trên thẻ vận đơn) rồi bấm "Đã nhắn SPX". Kho nhận hàng hoàn thì đơn thành "Đã hoàn"; SPX vẫn giao thì đơn "Thành công" và việc vào Cần xem.';
  const openCancel = async (s: Partial<Shipment>) => {
    fake.orders.set(O1, order({ status: "confirmed", label: "shipping", currentShipmentId: R1 }));
    fake.shipment = shipment({ id: R1, status: "shipping", ...s });
    await open();
    clickMore("Hủy đơn");
    return screen.findByRole("dialog", { name: "Yêu cầu hủy DH0001235?" });
  };

  it("SPX đang đi (returnByMessage): đúng câu duyệt, không còn câu chung", async () => {
    const dlg = await openCancel({ carrierKey: "spx", accountName: "SPX", returnByMessage: true });
    await waitFor(() => {
      expect(dlg.textContent).toContain(SPX_TEXT);
    });
    expect(dlg.textContent).not.toContain("hàng chưa trả về kho cho tới khi hãng xác nhận hủy");
  });

  it("hãng khác đang đi, hay SPX chưa lấy hàng: giữ câu cũ", async () => {
    let dlg = await openCancel({ carrierKey: "vtp" });
    expect(within(dlg).getByText(/hàng chưa trả về kho cho tới khi hãng xác nhận hủy/)).toBeTruthy();
    expect(dlg.textContent).not.toContain("SPX không hủy qua phần mềm");
    cleanup();
    dlg = await openCancel({ carrierKey: "spx", returnByMessage: true, status: "awaiting_pickup" });
    expect(within(dlg).getByText(/hàng chưa trả về kho cho tới khi hãng xác nhận hủy/)).toBeTruthy();
  });
});

describe("Chi tiết đơn — phiếu trả", () => {
  const delivered = (kind: "customer_return" | "carrier_return" | "partial_delivery" = "customer_return") => {
    fake.orders.set(
      O1,
      order({
        status: "delivered",
        label: "delivered",
        editScope: CARE_ONLY,
        returns: [{ id: R1, code: "TH0000012", kind, status: "requested" }],
      }),
    );
    fake.returns.set(R1, {
      id: R1,
      code: "TH0000012",
      orderId: O1,
      kind,
      status: "requested",
      refundAmount: 1_240_000,
      items: [{ id: "ri1", orderItemId: I1, qty: 2, refundAmount: 1_240_000 }],
      createdAt: "2026-11-18T00:00:00Z",
      version: 1,
    });
  };

  it('không lộ chữ ghi chú nội bộ của đội làm ("ở M3") ra nhân viên; vẫn giữ câu giải thích tồn', async () => {
    delivered();
    await open(["order.return"]);
    await screen.findByRole("row", { name: /TH0000012/ });
    expect(screen.getByText(/tồn chỉ tăng khi kho bấm nhận/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/ở M\d/);
  });

  it("thiếu order.return.receive: không có nút Nhận hàng trả; có thì có", async () => {
    delivered();
    await open(["order.return"]);
    const row = await screen.findByRole("row", { name: /TH0000012/ });
    expect(within(row).getByText("Chờ nhận hàng")).toBeTruthy();
    expect(within(row).getByText("1.240.000 đ")).toBeTruthy();
    expect(within(row).queryByRole("button", { name: "Nhận hàng trả" })).toBeNull();
    expect(within(row).getByRole("button", { name: "Hủy phiếu" })).toBeTruthy();
    cleanup();
    await open(["order.return", "order.return.receive"]);
    expect(
      within(await screen.findByRole("row", { name: /TH0000012/ })).getByRole("button", { name: "Nhận hàng trả" }),
    ).toBeTruthy();
  });

  it.each(["carrier_return", "partial_delivery"] as const)(
    "phiếu %s chờ nhận: có Nhận hàng trả, không có Hủy phiếu (máy chủ từ chối, Task 442)",
    async (kind) => {
      delivered(kind);
      await open(["order.return", "order.return.receive"]);
      const row = await screen.findByRole("row", { name: /TH0000012/ });
      expect(within(row).getByRole("button", { name: "Nhận hàng trả" })).toBeTruthy();
      expect(within(row).queryByRole("button", { name: "Hủy phiếu" })).toBeNull();
    },
  );

  it("đọc phiếu trả lỗi: câu lỗi riêng, nút tạo phiếu mờ (không treo ở đang tải)", async () => {
    delivered();
    fake.returns.delete(R1);
    await open(["order.return"]);
    expect(await screen.findByText("Không tìm thấy, có thể đã bị xóa")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Tạo phiếu trả/đổi" }).disabled).toBe(true);
  });

  // Task 136 (HV26): hộp một tình trạng cả dòng của M2 thay bằng ba ô Tốt / Hỏng / Thiếu theo món.
  it("nhận hàng trả: ba ô Tốt / Hỏng / Thiếu, khóa tới khi đủ, gửi ba số và version của phiếu", async () => {
    delivered();
    await open(["order.return.receive"]);
    const row = await screen.findByRole("row", { name: /TH0000012/ });
    fireEvent.click(within(row).getByRole("button", { name: "Nhận hàng trả" }));
    const dlg = await screen.findByRole("dialog", { name: "Nhận hàng trả · TH0000012" });
    const send = within(dlg).getByRole<HTMLButtonElement>("button", { name: "Nhận vào kho" });
    expect(send.disabled).toBe(true);
    // Mở ra chưa báo lỗi; chỉ báo sau khi nhân viên chạm vào số.
    expect(within(dlg).queryByText(/Còn thiếu/)).toBeNull();
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Tốt DAM0123-BE-M" }), { target: { value: "1" } });
    expect(within(dlg).getByText("Còn thiếu 1 món chưa phân loại (DAM0123-BE-M).")).toBeTruthy();
    fireEvent.change(within(dlg).getByRole("textbox", { name: "Hỏng DAM0123-BE-M" }), { target: { value: "1" } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({
        path: `/api/v1/returns/${R1}/receive`,
        body: {
          version: 1,
          lines: [{ orderItemId: I1, condition: "sellable", sellable: 1, damaged: 1, missing: 0 }],
        },
      });
    });
  });
});

const NOTE_ENTRY = {
  at: "2026-11-18T06:06:00Z",
  kind: "note",
  refId: "n1",
  actor: { id: U2, name: "Lê Văn Đức" },
  note: "Khách sỉ",
} as const;

describe("Chi tiết đơn — nội dung", () => {
  it("dòng, tổng, khách, giao tới, lịch sử (chỉ tên trường đã đổi), ghi chú; thêm ghi chú", async () => {
    fake.timeline = [
      {
        at: "2026-11-18T06:22:00Z",
        kind: "edit",
        refId: "a1",
        actor: { id: U2, name: "Lê Văn Đức" },
        summary: { action: "order.update", lines: "changed", shipAddress: "changed" },
      },
      NOTE_ENTRY,
      {
        at: "2026-11-18T06:05:00Z",
        kind: "status",
        refId: "h1",
        actor: { id: U2, name: "Lê Văn Đức" },
        summary: { to: "new", toPending: "discount_approval", reason: "manual_discount_over_threshold" },
      },
    ];
    await open();
    expect(screen.getByText("KH000877")).toBeTruthy();
    expect(screen.getByText("23")).toBeTruthy();
    // Thẻ Khách: một hàng ba số nhỏ Đơn · Hoàn · Tỷ lệ hoàn (ux-0312), không còn dòng "n thành công · n hoàn".
    expect(screen.getByText("Tỷ lệ hoàn")).toBeTruthy();
    expect(screen.queryByText("21 thành công · 1 hoàn")).toBeNull();
    expect(screen.getByText("5%")).toBeTruthy();
    expect(screen.getByText("Chị Châu")).toBeTruthy();
    expect(screen.getByText("0903 111 222")).toBeTruthy();
    expect(screen.getByText("Tầng 3, 45 Lê Lợi, Phường Bến Thành, TP. Hồ Chí Minh")).toBeTruthy();
    const tl = await screen.findByRole("list", { name: "Lịch sử thao tác" });
    expect(within(tl).getByText("Sản phẩm: đã đổi · Địa chỉ giao: đã đổi")).toBeTruthy();
    expect(within(tl).getByText("Tạo đơn → Mới · Chờ duyệt giảm giá")).toBeTruthy();
    expect(within(tl).getByText("Giảm tay vượt mức duyệt")).toBeTruthy();
    expect(screen.getAllByText("Khách sỉ").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole("textbox", { name: "Thêm ghi chú" }), { target: { value: "Gọi lại 17h" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm ghi chú" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ path: `/api/v1/orders/${O1}/notes`, body: { body: "Gọi lại 17h" } });
    });
  });

  it("đổi người phụ trách gửi ngay cùng version (người có quyền xem danh sách nhân viên)", async () => {
    await open([...ALL, "identity.users.manage"]);
    fireEvent.click(screen.getByRole("button", { name: "Đổi người phụ trách" }));
    const sel = screen.getByRole("combobox", { name: "Người phụ trách" });
    await waitFor(() => {
      expect(within(sel).getAllByRole("option").length).toBeGreaterThan(1);
    });
    fireEvent.change(sel, { target: { value: "0195f3b2-0000-7000-8000-0000000000e1" } });
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({
        method: "PATCH",
        body: { version: 3, careBy: "0195f3b2-0000-7000-8000-0000000000e1" },
      });
    });
  });
});

describe("Chi tiết đơn — bố cục mới (D6–D9)", () => {
  it("D7: Phụ trách và Nguồn hiện bằng chữ kèm nút Đổi (mở ô chọn), đổi nguồn gửi ngay cùng version", async () => {
    fake.orders.set(O1, order({ trafficSourceId: SOURCES[0]?.id, careBy: { id: U2, name: "Phạm Thu Trang" } }));
    await open();
    const card = screen.getByRole("region", { name: "Phụ trách, nguồn" });
    expect(within(card).getByText("Phạm Thu Trang")).toBeTruthy();
    expect(within(card).queryByRole("combobox")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Đổi nguồn đơn" }));
    const sel = within(card).getByRole("combobox", { name: "Nguồn đơn" });
    const other = SOURCES.find((x) => x.id !== SOURCES[0]?.id);
    fireEvent.change(sel, { target: { value: other?.id } });
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ method: "PATCH", body: { version: 3, trafficSourceId: other?.id } });
    });
  });

  it("D8: nút Sửa ở thẻ Giao tới mở hộp Sửa đơn (cùng hộp với nút Sửa đơn); không quyền sửa thì không có", async () => {
    await open();
    const card = screen.getByRole("region", { name: "Giao tới" });
    fireEvent.click(within(card).getByRole("button", { name: "Sửa" }));
    expect(await screen.findByRole("dialog", { name: "Sửa đơn DH0001235" })).toBeTruthy();
    cleanup();
    await open(["order.confirm"]);
    expect(within(screen.getByRole("region", { name: "Giao tới" })).queryByRole("button", { name: "Sửa" })).toBeNull();
  });

  it("D6: thẻ Hoạt động gộp lịch sử và ghi chú; chọn 'Ghi chú' chỉ còn ghi chú; ô ghi chú một dòng", async () => {
    fake.timeline = [
      NOTE_ENTRY,
      {
        at: "2026-11-18T06:05:00Z",
        kind: "status",
        refId: "h1",
        actor: { id: U2, name: "Lê Văn Đức" },
        summary: { to: "new" },
      },
    ];
    await open();
    const card = screen.getByRole("region", { name: "Hoạt động" });
    expect(screen.queryByRole("region", { name: "Ghi chú nội bộ" })).toBeNull();
    const list = await within(card).findByRole("list", { name: "Lịch sử thao tác" });
    expect(within(list).getByText("Khách sỉ")).toBeTruthy();
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(within(card).getByRole("radio", { name: /Ghi chú/ }));
    expect(within(within(card).getByRole("list", { name: "Lịch sử thao tác" })).getAllByRole("listitem")).toHaveLength(
      1,
    );
    const input = within(card).getByRole<HTMLInputElement>("textbox", { name: "Thêm ghi chú" });
    expect(input.placeholder).toContain("Thêm ghi chú nội bộ");
  });

  it("thẻ Thanh toán riêng (ux-0312) chỉ hiện dòng khác 0 (trừ Phí ship, Tổng, COD); không còn câu giải thích cố định", async () => {
    fake.orders.set(O1, order({ lineDiscountTotal: 0, orderDiscount: 0, prepaidTotal: 0 }));
    await open();
    const sec = screen.getByRole("region", { name: "Thanh toán" });
    expect(within(screen.getByRole("region", { name: "Sản phẩm" })).queryByText("Tạm tính")).toBeNull();
    expect(within(sec).queryByText("Giảm theo món")).toBeNull();
    expect(within(sec).queryByText("Giảm giá đơn")).toBeNull();
    expect(within(sec).queryByText("Mã giảm giá")).toBeNull();
    expect(within(sec).queryByText("Đã trả trước")).toBeNull();
    for (const t of ["Tạm tính", "Phí ship khách trả", "Tổng", "Thu hộ (COD)"]) {
      expect(within(sec).getByText(t)).toBeTruthy();
    }
    expect(sec.textContent).not.toContain("Mỗi dòng giữ giá lúc đặt");
    cleanup();
    fake.orders.set(O1, order({ lineDiscountTotal: 20_000, orderDiscount: 7_000 }));
    await open();
    expect(within(screen.getByRole("region", { name: "Thanh toán" })).getByText("Giảm theo món")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Thanh toán" })).getByText("Giảm giá đơn")).toBeTruthy();
  });
});

describe("Chi tiết đơn — D11 hủy phiếu trả hỏi lại một lần", () => {
  const withReturn = () => {
    fake.orders.set(
      O1,
      order({
        status: "delivered",
        label: "delivered",
        editScope: CARE_ONLY,
        returns: [{ id: R1, code: "TH0000012", kind: "customer_return", status: "requested" }],
      }),
    );
    fake.returns.set(R1, {
      id: R1,
      code: "TH0000012",
      orderId: O1,
      kind: "customer_return",
      status: "requested",
      refundAmount: 1_240_000,
      items: [{ id: "ri1", orderItemId: I1, qty: 2, refundAmount: 1_240_000 }],
      createdAt: "2026-11-18T00:00:00Z",
      version: 1,
    });
  };

  it("bấm Hủy phiếu: hộp hỏi lại; Không hủy thì không gửi gì; Hủy phiếu thì gửi cancel với version của phiếu", async () => {
    withReturn();
    // Hộp hỏi lại: renderAt của donTestkit đã gắn DialogHost (như khung của app thật).
    await open(["order.return"]);
    const row = await screen.findByRole("row", { name: /TH0000012/ });
    fireEvent.click(within(row).getByRole("button", { name: "Hủy phiếu" }));
    const dlg = await screen.findByRole("alertdialog", { name: "Hủy phiếu TH0000012?" });
    expect(dlg.textContent).toContain("tồn và tiền không đổi");
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole("button", { name: "Không hủy" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(within(row).getByRole("button", { name: "Hủy phiếu" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Hủy phiếu" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ path: `/api/v1/returns/${R1}/cancel`, body: { version: 1 } });
    });
  });
});

describe("Chi tiết đơn — chỗ gắn khối Vận chuyển (M3 Task 133)", () => {
  it("đơn Đã xác nhận: có khối Vận chuyển ở cột phải; đơn Mới: không có", async () => {
    fake.orders.set(O1, order({ status: "confirmed", label: "confirmed" }));
    await open();
    expect(screen.getByRole("region", { name: "Vận chuyển" })).toBeTruthy();
    cleanup();
    fake.orders.set(O1, order());
    await open();
    expect(screen.queryByRole("region", { name: "Vận chuyển" })).toBeNull();
  });
});

describe("Chi tiết đơn — thẻ khách có mức nhận/hoàn (M3 Task 134, DH03)", () => {
  it("tên khách 60+ ký tự giữ trong thẻ (cắt hai dòng); có số đơn của khách thì chỉ còn nhãn 'Hay hoàn' (không lặp Nhận · Hoàn)", async () => {
    fake.deliveryStats = { delivered: 3, returned: 2, returnRateBp: 4000, risk: "high" };
    await open();
    const name = screen.getByText(LONG_COMPANY);
    expect(LONG_COMPANY.length).toBeGreaterThanOrEqual(60);
    expect(name.className).toContain("clamp2");
    const chip = await screen.findByText("Hay hoàn");
    expect(name.parentElement?.contains(chip)).toBe(true);
    expect(screen.queryByText("Nhận 3 · Hoàn 2 (40%)")).toBeNull();
  });
});

describe("Chi tiết đơn — ảnh món, HVC hủy (Task 593)", () => {
  it("dòng có thumbnail hiện ảnh món; dòng không có ảnh hiện ô 'chưa có ảnh'", async () => {
    fake.orders.set(
      O1,
      order({
        items: [
          orderItem({
            thumbnail: {
              imageId: "i1",
              status: "ready",
              variants: [{ width: 240, format: "jpeg", url: "https://img.test/a.jpg" }],
            },
          }),
          orderItem({ id: "it2", position: 2, sku: "AO0001-DO-S", name: "Áo sơ mi" }),
        ],
      }),
    );
    await open();
    const lines = screen.getByRole("table", { name: "Dòng sản phẩm" });
    expect(within(lines).getByRole("img", { name: "Ảnh DAM0123-BE-M" })).toBeTruthy();
    expect(within(lines).getByRole("img", { name: "Ảnh AO0001-DO-S (chưa có ảnh)" })).toBeTruthy();
  });

  it("đơn hủy qua hãng hiện chip 'HVC hủy' (giữ lý do nhân viên chọn ở máy chủ)", async () => {
    fake.orders.set(
      O1,
      order({ status: "cancelled", label: "cancelled", cancelReason: "unreachable", cancelledViaCarrier: true }),
    );
    await open();
    expect(screen.getByText("HVC hủy")).toBeTruthy();
    expect(screen.queryByText("Khách hủy")).toBeNull();
  });
});

describe("Chi tiết đơn — các bước và chip (Task 564, HV16)", () => {
  it("đơn chờ duyệt giảm giá: 5 bước, đang ở Duyệt giảm giá; chip Chờ duyệt giảm giá", async () => {
    fake.orders.set(O1, order({ label: "awaiting_discount_approval", pendingReason: "discount_approval" }));
    await open();
    const steps = screen.getByRole("list", { name: "Tiến trình đơn" });
    expect(
      within(steps)
        .getAllByRole("listitem")
        .map((l) => l.textContent.replace(/[\d✓]|\(.*\)/gu, "").trim()),
    ).toEqual(["Tạo đơn", "Duyệt giảm giá", "Xác nhận", "Gửi hãng", "Giao xong"]);
    expect(within(steps).getByText("Duyệt giảm giá").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.getAllByText("Chờ duyệt giảm giá").length).toBeGreaterThan(0);
  });

  it("đơn hủy theo lý do hiện chip Khách hủy và không vẽ các bước", async () => {
    fake.orders.set(O1, order({ status: "cancelled", label: "cancelled", cancelReason: "wrong_info" }));
    await open();
    expect(screen.getByText("Khách hủy")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Tiến trình đơn" })).toBeNull();
  });

  it("orderSteps: đơn mới → Xác nhận; đã giao hãng → Giao xong; thành công → hết bước", () => {
    expect(orderSteps("new", "new", false)).toEqual({
      names: ["Tạo đơn", "Xác nhận", "Gửi hãng", "Giao xong"],
      current: 1,
    });
    expect(orderSteps("confirmed", "shipping", false)?.current).toBe(3);
    expect(orderSteps("confirmed", "confirmed", false)?.current).toBe(2);
    expect(orderSteps("delivered", "delivered", false)?.current).toBe(4);
    expect(orderSteps("returned", "returned", false)).toBeNull();
  });
});
