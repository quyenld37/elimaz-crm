// @vitest-environment jsdom
// Form Lên đơn ở khung phải của màn Đơn (Task 722; chuyển từ bộ test của OrderForm cũ, kế hoạch M2 Task M2-27).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { NewOrderPane, NewOrderRedirect } from "./NewOrder";
import { SEARCH_DELAY_MS } from "./SearchPick";
import { C1, C3, C4, O_OLD, S_MANUAL, V1, V2, installFake, order, renderForm, type Fake } from "./orderTestkit";

let fake: Fake;

beforeEach(() => {
  fake = installFake();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const customerBox = () => screen.getByRole("combobox", { name: "Tìm khách theo đuôi SĐT, tên hoặc mã KH" });
const productBox = () => screen.getByRole("combobox", { name: "Thêm sản phẩm theo mã, tên hoặc barcode" });
/** Phần tử thứ i; không có thì test đỏ ngay (thay cho dấu !). */
function nth<T>(xs: readonly T[], i = 0): T {
  const x = xs[i];
  if (x === undefined) throw new Error(`không có phần tử ${String(i)}`);
  return x;
}
// Máy tính và điện thoại đều có nút lưu, ô số (bảng và thẻ): lấy cái đầu.
const btn = (name: string) => nth(screen.getAllByRole<HTMLButtonElement>("button", { name }));
const confirmBtn = () => btn("Lưu và xác nhận");
const type = (el: HTMLElement, v: string) => {
  fireEvent.change(el, { target: { value: v } });
};

/** Chọn mục `name` của ô chọn shadcn (Radix Select). */
async function pickSelect(trigger: HTMLElement, name: string | RegExp) {
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" });
  // Select đóng xong mới trả focus về nút của nó; gõ ô kế trước lúc đó thì danh sách ô kế bị đóng theo.
  await waitFor(() => {
    expect(screen.queryByRole("listbox")).toBeNull();
  });
  await new Promise((r) => setTimeout(r, 50));
}

/** Gõ vào ô tìm-chọn (Combobox của Base UI): jsdom chỉ mở danh sách khi ô có focus và có phím ↓. */
const typeIn = (box: HTMLElement, text: string) => {
  box.focus();
  type(box, text);
  fireEvent.keyDown(box, { key: "ArrowDown" });
};

/** Gõ vào ô tìm-chọn, chờ hết thời gian chờ gõ, bấm gợi ý đầu tiên có chữ `wait`. */
async function search(box: HTMLElement, text: string, wait: string) {
  typeIn(box, text);
  await within(await screen.findByRole("listbox")).findAllByText(wait, { exact: false });
  await new Promise((r) => setTimeout(r, SEARCH_DELAY_MS + 50)); // danh sách của chữ cuối, không phải bản cũ
  const options = within(screen.getByRole("listbox")).getAllByRole("option");
  fireEvent.click(nth(options.filter((o) => o.textContent.includes(wait))));
}

async function pickCustomer() {
  await search(customerBox(), "5678", "Trần Thị Thu Hà");
}

async function addProduct(sku: string) {
  await search(productBox(), sku, sku);
  await screen.findAllByRole("textbox", { name: `Số lượng ${sku}` });
}

async function fillAddress(phone = "0987 654 321") {
  // D14: khách có địa chỉ đã lưu thì Giao tới là ô chọn; gõ tay thì chọn "Nhập địa chỉ khác".
  const saved = screen.queryByRole("combobox", { name: "Giao tới" });
  if (saved !== null) await pickSelect(saved, "Nhập địa chỉ khác");
  type(await screen.findByRole("textbox", { name: "Người nhận *" }), "Nguyễn Văn Tùng");
  type(screen.getByRole("textbox", { name: "SĐT người nhận *" }), phone);
  await pickSelect(screen.getByRole("combobox", { name: "Tỉnh/thành *" }), "Hà Nội");
  await search(screen.getByRole("combobox", { name: "Xã/phường" }), "cầu", "Cầu Giấy");
  type(screen.getByRole("textbox", { name: "Số nhà, đường *" }), "Số 12 ngõ 68 Trần Thái Tông");
}

async function saveAndWait() {
  await waitFor(() => {
    expect(confirmBtn().disabled).toBe(false);
  });
  fireEvent.click(confirmBtn());
  await screen.findByText("Đã tạo đơn DH0001236.");
}

async function readyOrder() {
  const view = renderForm();
  await pickCustomer();
  await screen.findByText("KH000231");
  await addProduct("DAM0123-BE-M");
  await fillAddress();
  await waitFor(() => {
    expect(confirmBtn().disabled).toBe(false);
  });
  return view;
}

describe("bàn phím (HV03)", () => {
  it('gõ "5678" ở ô khách: gợi ý che giữa SĐT, ↓ Enter chọn khách thứ hai', async () => {
    renderForm();
    const box = customerBox();
    typeIn(box, "5678");
    const list = await screen.findByRole("listbox");
    await within(list).findByText("Trần Thị Thu Hà");
    expect(list.textContent).not.toContain("0912");
    const second = nth(within(list).getAllByRole("option"), 1);
    for (let i = 0; i < 5 && second.getAttribute("data-highlighted") === null; i++)
      fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("KH004410")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Tìm khách theo đuôi SĐT, tên hoặc mã KH" })).toBeNull();
  });

  it("dưới 4 số: nhắc gõ ít nhất 4 số cuối, không gọi API", async () => {
    renderForm();
    typeIn(customerBox(), "567");
    expect(await screen.findByText("Gõ ít nhất 4 số cuối")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 400)); // quá thời gian chờ gõ
    expect(fake.customerCalls).toEqual([]);
  });

  it("F2 đưa tiêu điểm vào ô khách; F3 vào ô tìm sản phẩm", () => {
    renderForm();
    fireEvent.keyDown(document.body, { key: "F3" });
    expect(document.activeElement).toBe(productBox());
    fireEvent.keyDown(document.body, { key: "F2" });
    expect(document.activeElement).toBe(customerBox());
  });

  it("Enter trong ô số lượng chỉ sang ô kế (giảm dòng), không gửi đơn", async () => {
    await readyOrder();
    const qty = nth(screen.getAllByRole("textbox", { name: "Số lượng DAM0123-BE-M" }));
    qty.focus();
    fireEvent.keyDown(qty, { key: "Enter" });
    expect(document.activeElement).toBe(screen.getAllByRole("textbox", { name: "Giảm dòng DAM0123-BE-M (đồng)" })[0]);
    await new Promise((r) => setTimeout(r, 20));
    expect(fake.writes).toHaveLength(0);
  });

  it("Ctrl+S lưu, xác nhận sau (intent new); Ctrl+Enter lưu và xác nhận", async () => {
    await readyOrder();
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true });
    await screen.findByText("Đã tạo đơn DH0001236.");
    expect(fake.writes[0]?.body.intent).toBe("new");
    await pickCustomer();
    await addProduct("TUI0090-NAU");
    await fillAddress();
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
    await waitFor(() => {
      expect(fake.writes).toHaveLength(2);
    });
    expect(fake.writes[1]?.body.intent).toBe("confirmed");
  });
});

describe("chọn khách, sản phẩm, tiền", () => {
  it("0 dòng, chưa khách: ba nút mờ kèm lý do; chưa gõ gì thì form không báo có thay đổi", () => {
    const { onDirty } = renderForm();
    expect(confirmBtn().disabled).toBe(true);
    expect(btn("Lưu, xác nhận sau").disabled).toBe(true);
    expect(btn("Lưu nháp").disabled).toBe(true);
    expect(screen.getAllByText("Chưa lưu được: chọn khách và thêm ít nhất một sản phẩm.").length).toBeGreaterThan(0);
    expect(screen.getByText("Chưa có sản phẩm")).toBeTruthy();
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });

  it("chọn khách là có thay đổi (ListDetail hỏi trước khi bỏ)", async () => {
    const { onDirty } = renderForm();
    await pickCustomer();
    await waitFor(() => {
      expect(onDirty).toHaveBeenLastCalledWith(true);
    });
  });

  it("gợi ý sản phẩm hiện giá và số có thể bán của kho mặc định; còn 1–2 thì chữ đỏ", async () => {
    renderForm();
    typeIn(productBox(), "AO");
    const list = await screen.findByRole("listbox");
    expect(await within(list).findByText("350.000 ₫ · có thể bán 1")).toBeTruthy();
    fireEvent.click(nth(within(list).getAllByRole("option")));
    const avail = (await screen.findAllByText("Có thể bán: 1"))[0];
    expect(avail?.classList.contains("text-destructive")).toBe(true);
  });

  it("biến thể không có dòng số dư: trang cuối → hết hàng; còn trang sau → chưa biết, không báo hết", async () => {
    renderForm();
    typeIn(productBox(), "TUI");
    let list = await screen.findByRole("listbox");
    expect(await within(list).findByText("hết hàng")).toBeTruthy();
    cleanup();
    fake.balanceNextCursor = "c2";
    renderForm();
    typeIn(productBox(), "TUI");
    list = await screen.findByRole("listbox");
    expect(await within(list).findByText("290.000 ₫")).toBeTruthy();
    expect(within(list).queryByText("hết hàng")).toBeNull();
  });

  it("tổng tính trước: 2 × 690.000 giảm dòng 100.000, ship 30.000, mã giảm 150.000 → 1.160.000", async () => {
    fake.coupon = { ok: true, discount: 150000, remainingUses: 12 };
    await readyOrder();
    fireEvent.click(nth(screen.getAllByRole("button", { name: "Thêm 1 DAM0123-BE-M" })));
    type(nth(screen.getAllByRole("textbox", { name: "Giảm dòng DAM0123-BE-M (đồng)" })), "100.000");
    type(screen.getByRole("textbox", { name: "Phí ship khách trả" }), "30.000");
    const code = screen.getByRole("textbox", { name: "Mã giảm giá" });
    type(code, "thu10");
    fireEvent.blur(code);
    expect(await screen.findByText("Áp được: giảm 150.000 ₫ · còn 12 lượt")).toBeTruthy();
    const sum = nth([screen.getByText("Tổng").closest<HTMLElement>("[data-slot=card]")].filter((x) => x !== null));
    expect(within(sum).getByText("1.380.000 ₫")).toBeTruthy();
    expect(within(sum).getByText("1.160.000 ₫")).toBeTruthy();
    expect(fake.couponCalls.at(-1)?.get("base")).toBe("1280000");
    expect(fake.couponCalls.at(-1)?.get("code")).toBe("THU10");
  });

  it("checkCoupon từ chối: câu theo lý do ngay dưới ô mã", async () => {
    fake.coupon = { ok: false, discount: 0, reason: "exhausted" };
    await readyOrder();
    const code = screen.getByRole("textbox", { name: "Mã giảm giá" });
    type(code, "FLASH50");
    fireEvent.keyDown(code, { key: "Enter" });
    expect(await screen.findByText("Mã đã hết lượt dùng")).toBeTruthy();
    expect(code.getAttribute("aria-invalid")).toBe("true");
  });

  it("SĐT người nhận thuộc hồ sơ khác: cảnh báo có thể là cùng một khách, không tự gộp", async () => {
    await readyOrder();
    const title = await screen.findByText("Có thể là cùng một khách.");
    expect(title.parentElement?.textContent).toContain("KH001877");
    expect(screen.getByRole("link", { name: "Xem hai hồ sơ" }).getAttribute("href")).toBe(`/khach/${C1}/gop?voi=${C3}`);
    // C1 đã có SĐT: không có ô gắn số vào hồ sơ (A-05).
    expect(screen.queryByRole("switch", { name: "Số này là của khách (gắn vào hồ sơ)" })).toBeNull();
  });

  it("A-01: khách mới mà SĐT đã thuộc hồ sơ khác: Dùng hồ sơ đó chọn hồ sơ có sẵn", async () => {
    renderForm();
    await search(customerBox(), "Lan Anh", "Khách mới");
    type(screen.getByRole("textbox", { name: "SĐT người nhận *" }), "0987 654 321");
    const title = await screen.findByText("Số này đang là của khách Nguyễn Văn Tùng (KH001877).");
    expect(title.parentElement?.textContent).toContain("Khách mới sẽ không giữ số này");
    expect(screen.queryByRole("switch", { name: "Số này là của khách (gắn vào hồ sơ)" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dùng hồ sơ Nguyễn Văn Tùng" }));
    expect(await screen.findByText("KH001877")).toBeTruthy();
  });

  it("A-01: Vẫn tạo khách mới: khách vẫn là khách mới, gửi phoneIsCustomers", async () => {
    renderForm();
    await search(customerBox(), "Lan Anh", "Khách mới");
    await addProduct("DAM0123-BE-M");
    await fillAddress();
    fireEvent.click(await screen.findByRole("button", { name: "Vẫn tạo khách mới" }));
    expect(await screen.findByText(/Đã chọn: vẫn tạo khách mới/)).toBeTruthy();
    await saveAndWait();
    expect(fake.writes[0]?.body.customerId).toBeUndefined();
    expect(fake.writes[0]?.body.customer).toEqual({
      fullName: "Nguyễn Văn Tùng",
      phone: "0987654321",
      phoneIsCustomers: true,
    });
  });

  it("A-05: khách có sẵn chưa có SĐT: ô Số này là của khách bật sẵn, gửi phoneIsCustomers; tắt thì không gửi", async () => {
    const pickLead = async () => {
      renderForm();
      await search(customerBox(), "Lead Chưa Số", "Lead Chưa Số");
      await screen.findByText("KH000999");
      await addProduct("DAM0123-BE-M");
      await fillAddress("0901 000 111"); // số chưa thuộc hồ sơ nào: số đã có chủ thì không có ô này
    };
    await pickLead();
    const sw = await screen.findByRole("switch", { name: "Số này là của khách (gắn vào hồ sơ)" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await saveAndWait();
    expect(fake.writes[0]?.body.customerId).toBe(C4);
    expect(fake.writes[0]?.body.phoneIsCustomers).toBe(true);
    cleanup();
    await pickLead();
    fireEvent.click(await screen.findByRole("switch", { name: "Số này là của khách (gắn vào hồ sơ)" }));
    await saveAndWait();
    expect(fake.writes[1]?.body.phoneIsCustomers).toBeUndefined();
  });

  it("giảm tay vượt ngưỡng với người không có quyền duyệt: cảnh báo trước khi lưu; có quyền thì không", async () => {
    await readyOrder();
    type(screen.getByRole("textbox", { name: "Giảm giá đơn" }), "103.500");
    expect(await screen.findByText("Giảm tay 15% tạm tính, vượt mức 10%.")).toBeTruthy();
    cleanup();
    fake.grants = [...fake.grants, { permission: "order.discount.approve", scope: { type: "all", id: "" } }];
    await readyOrder();
    type(screen.getByRole("textbox", { name: "Giảm giá đơn" }), "103.500");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/vượt mức/)).toBeNull();
  });

  it("kiểm trùng khi đã có khách và dòng: liên kết mở đơn cũ ở tab mới (form ở lại)", async () => {
    fake.duplicates = [
      {
        id: O_OLD,
        code: "DH0001198",
        label: "new",
        status: "new",
        customerId: C1,
        customerName: "Trần Thị Thu Hà",
        grandTotal: 1330000,
        codAmount: 1330000,
        itemCount: 2,
        createdAt: "2026-11-19T02:12:00Z",
        duplicateSuspect: false,
      },
    ];
    await readyOrder();
    expect(await screen.findByText("Có thể trùng đơn.")).toBeTruthy();
    const link = screen.getByRole("link", { name: "DH0001198" });
    expect(link.getAttribute("href")).toBe(`/don?mo=${O_OLD}&nhom=all`);
    expect(link.getAttribute("target")).toBe("_blank");
    const call = fake.duplicateCalls.at(-1);
    expect(call?.get("customerId")).toBe(C1);
    expect(call?.getAll("variantIds")).toEqual([V1]);
  });
});

describe("gửi đơn (useWriteAction)", () => {
  it("503 hai lần rồi 201: ba yêu cầu cùng Idempotency-Key, một đơn; form trống, đơn sau dùng khóa mới", async () => {
    fake.replies = [
      { status: 503, body: { error: "retry_later", request_id: "r1" } },
      { status: 503, body: { error: "retry_later", request_id: "r2" } },
      { status: 201, body: order() },
    ];
    await readyOrder();
    fireEvent.click(confirmBtn());
    expect(await screen.findByText("Đã tạo đơn DH0001236.")).toBeTruthy();
    expect(fake.writes).toHaveLength(3);
    const key = fake.writes[0]?.key;
    expect(key).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(fake.writes.map((w) => w.key)).toEqual([key, key, key]);
    expect(fake.writes[0]?.body).toEqual({
      customerId: C1,
      intent: "confirmed",
      items: [{ variantId: V1, qty: 1 }],
      shipAddress: {
        name: "Nguyễn Văn Tùng",
        phone: "0987654321",
        line: "Số 12 ngõ 68 Trần Thái Tông",
        provinceCode: "01",
        wardCode: "00004",
      },
      shippingFee: 0,
      trafficSourceId: S_MANUAL,
      channel: "manual",
    });
    expect(screen.getByText("Chưa có sản phẩm")).toBeTruthy();
    await pickCustomer();
    await addProduct("AO0456-TRANG-S");
    await fillAddress();
    fireEvent.click(confirmBtn());
    await waitFor(() => {
      expect(fake.writes).toHaveLength(4);
    });
    expect(fake.writes[3]?.key).not.toBe(key);
  });

  it("hết lượt gửi lại (503 bốn lần): báo bận, nút Gửi lại gửi đúng đơn cũ cùng khóa", async () => {
    fake.replies = Array.from({ length: 4 }, () => ({ status: 503, body: { error: "retry_later", request_id: "r" } }));
    await readyOrder();
    fireEvent.click(confirmBtn());
    expect(await screen.findByText("Hệ thống đang bận, thử lại sau ít giây.")).toBeTruthy();
    expect(fake.writes).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Gửi lại" }));
    expect(await screen.findByText("Đã tạo đơn DH0001236.")).toBeTruthy();
    expect(new Set(fake.writes.map((w) => w.key)).size).toBe(1);
  });

  it("409 out_of_stock: dòng của variantId được tô, câu 'Không đủ hàng: còn 0', đơn chưa tạo", async () => {
    await readyOrder();
    await addProduct("AO0456-TRANG-S");
    fake.replies = [{ status: 409, body: { error: "out_of_stock", request_id: "r", variantId: V2, available: 0 } }];
    fireEvent.click(confirmBtn());
    expect((await screen.findAllByText("Không đủ hàng: còn 0")).length).toBeGreaterThan(0);
    expect(screen.getByText("Chưa lưu đơn: không đủ hàng.")).toBeTruthy();
    const row = screen.getAllByRole("textbox", { name: "Số lượng AO0456-TRANG-S" })[0]?.closest("tr");
    expect(row?.className).toContain("bg-destructive/5");
    const other = screen.getAllByRole("textbox", { name: "Số lượng DAM0123-BE-M" })[0]?.closest("tr");
    expect(other?.className).not.toContain("bg-destructive/5");
    expect(screen.queryByText(/Đã tạo đơn/)).toBeNull();
  });

  it("403 forbidden (kho giữ hàng ngoài phạm vi, Task 411): câu riêng, không nút Gửi lại", async () => {
    await readyOrder();
    fake.replies = [{ status: 403, body: { error: "forbidden", request_id: "r" } }];
    fireEvent.click(confirmBtn());
    expect(await screen.findByText("Chưa lưu đơn: bạn chưa được giao kho giữ hàng của đơn.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gửi lại" })).toBeNull();
    expect(fake.writes).toHaveLength(1);
  });

  it("422 coupon_rejected expired: 'Mã đã hết hạn' dưới ô mã", async () => {
    fake.coupon = { ok: true, discount: 50000 };
    await readyOrder();
    const code = screen.getByRole("textbox", { name: "Mã giảm giá" });
    type(code, "THU10");
    fireEvent.blur(code);
    await screen.findByText(/Áp được/);
    fake.replies = [{ status: 422, body: { error: "coupon_rejected", request_id: "r", reason: "expired" } }];
    fireEvent.click(confirmBtn());
    expect(await screen.findByText("Mã đã hết hạn")).toBeTruthy();
    expect(fake.writes[0]?.body.couponCode).toBe("THU10");
  });

  it("Ctrl+Enter ngay trong ô mã (chưa rời ô): gửi đúng mã đang gõ, một lần", async () => {
    await readyOrder();
    const code = screen.getByRole("textbox", { name: "Mã giảm giá" });
    type(code, "sale5");
    fireEvent.keyDown(code, { key: "Enter", ctrlKey: true });
    expect(await screen.findByText("Đã tạo đơn DH0001236.")).toBeTruthy();
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0]?.body.couponCode).toBe("SALE5");
  });

  it("đơn chờ duyệt giảm giá: câu riêng; Mở đơn mở đơn vừa tạo ở khung phải", async () => {
    fake.replies = [
      { status: 201, body: order({ code: "DH0001237", status: "new", pendingReason: "discount_approval" }) },
    ];
    const { onOpenOrder } = await readyOrder();
    fireEvent.click(confirmBtn());
    expect(await screen.findByText("Đã tạo đơn DH0001237.")).toBeTruthy();
    expect(screen.getByText("Đơn đang chờ duyệt giảm giá.", { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mở đơn" }));
    expect(onOpenOrder).toHaveBeenCalledWith(order().id);
  });

  it("cảnh báo sau khi tạo (SĐT hồ sơ khác, nghi trùng); Lưu nháp gửi intent draft", async () => {
    fake.replies = [
      {
        status: 201,
        body: order({
          warnings: [
            { code: "phone_belongs_to_other_customer", refId: C3 },
            { code: "possible_duplicate", refId: O_OLD },
          ],
        }),
      },
    ];
    await readyOrder();
    fireEvent.click(btn("Lưu nháp"));
    const ok = await screen.findByRole("status");
    expect(ok.textContent).toContain("SĐT người nhận thuộc hồ sơ khách khác");
    expect(ok.textContent).toContain("Có thể trùng với đơn khác");
    expect(within(ok).getByRole("link", { name: "Xem đơn trùng" }).getAttribute("href")).toBe("/don/trung");
    expect(fake.writes[0]?.body.intent).toBe("draft");
  });

  it("khách truyền sẵn (initialCustomer): không phải tìm, chưa gõ gì thì không báo thay đổi", async () => {
    const { onDirty } = renderForm({ initialCustomer: { id: C1, code: "KH000231", fullName: "Trần Thị Thu Hà" } });
    expect(await screen.findByText("KH000231")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bỏ chọn khách" })).toBeTruthy();
    // Chờ form tự điền địa chỉ đã lưu: tự điền không phải người dùng gõ (reviewer 722).
    const saved = await screen.findByRole("combobox", { name: "Giao tới" });
    await waitFor(() => {
      expect(saved.textContent).toContain("Trần Thị Thu Hà");
    });
    expect(onDirty).toHaveBeenLastCalledWith(false);
    await pickSelect(saved, "Nhập địa chỉ khác");
    type(await screen.findByRole("textbox", { name: "Người nhận *" }), "Lan");
    await waitFor(() => {
      expect(onDirty).toHaveBeenLastCalledWith(true);
    });
  });
});

describe("Giao tới (D14)", () => {
  it("khách có địa chỉ đã lưu: ô chọn tự điền địa chỉ mặc định, các ô nhập ẩn; Nhập địa chỉ khác mở ô trống", async () => {
    renderForm({ initialCustomer: { id: C1, code: "KH000231", fullName: "Trần Thị Thu Hà" } });
    const saved = await screen.findByRole("combobox", { name: "Giao tới" });
    await waitFor(() => {
      expect(saved.textContent).toContain("Trần Thị Thu Hà");
    });
    expect(screen.queryByRole("textbox", { name: "Người nhận *" })).toBeNull();
    await pickSelect(saved, "Nhập địa chỉ khác");
    const name = await screen.findByRole<HTMLInputElement>("textbox", { name: "Người nhận *" });
    expect(name.value).toBe("");
  });

  it("khách chưa có SĐT, chọn địa chỉ đã lưu: ô Số này là của khách vẫn hiện (cờ gắn số không bật ngầm)", async () => {
    renderForm();
    await search(customerBox(), "Lead Chưa Số", "Lead Chưa Số");
    const saved = await screen.findByRole("combobox", { name: "Giao tới" });
    await waitFor(() => {
      expect(saved.textContent).toContain("Lead Chưa Số");
    });
    expect(screen.queryByRole("textbox", { name: "Người nhận *" })).toBeNull();
    expect(await screen.findByRole("switch", { name: "Số này là của khách (gắn vào hồ sơ)" })).toBeTruthy();
  });

  it("khách mới: các ô nhập mở sẵn, không có ô chọn Giao tới", async () => {
    renderForm();
    await search(customerBox(), "Lan Anh", "Khách mới");
    expect(screen.getByRole("textbox", { name: "Người nhận *" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Giao tới" })).toBeNull();
  });
});

describe("mở form ở khung phải (?mo=moi)", () => {
  function Where() {
    const l = useLocation();
    return <output aria-label="Đường">{l.pathname + l.search}</output>;
  }
  const at = (url: string) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/don/moi" element={<NewOrderRedirect />} />
            <Route
              path="/don"
              element={
                <>
                  <Where />
                  <NewOrderPane onDirty={vi.fn()} onOpenOrder={vi.fn()} />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it("/don/moi?khach=KH000231 (nút ở hồ sơ khách) chuyển sang /don?mo=moi, chọn sẵn khách theo mã", async () => {
    at("/don/moi?khach=KH000231");
    expect(screen.getByRole("status", { name: "Đường" }).textContent).toBe("/don?mo=moi&khach=KH000231");
    expect(await screen.findByText("KH000231")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bỏ chọn khách" })).toBeTruthy();
  });

  it("?khach= mã không có: báo không tìm thấy, form vẫn mở để chọn khách", async () => {
    at("/don?mo=moi&khach=KH999999");
    expect(await screen.findByText('Không tìm thấy khách "KH999999". Chọn khách ở ô Khách.')).toBeTruthy();
    expect(customerBox()).toBeTruthy();
  });
});
