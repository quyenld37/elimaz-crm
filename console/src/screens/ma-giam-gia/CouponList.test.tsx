import { clickRowAction } from "../../ui/rowActionTestkit";
// @vitest-environment jsdom
// Màn Mã giảm giá: danh sách, tạo mã, tạo đợt (mockup docs/mockups/m2/ma-giam-gia.html trạng thái A–C). Kế hoạch M2
// Task M2-30 Step 1: nhập 10% → gửi value 1000; tạo đợt 500 mã → hiện tiến độ và tải được danh sách mã.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogHost, ToastHost, clearToasts } from "../../ui";
import { typeDateTime } from "../../ui/dateTestkit";
import { BATCH, batch, coupon, grantsOf, installFake, renderAt, stubDialog, type Fake } from "./couponTestkit";
import { changeValue, findOption } from "../../ui/selectTestkit";

let fake: Fake;
beforeEach(() => {
  stubDialog();
  fake = installFake();
  fake.coupons = [
    coupon(),
    coupon({
      id: "c2",
      code: "FLASH50",
      name: "Live tối 15/11",
      discountKind: "fixed",
      value: 50_000,
      maxDiscount: undefined,
      minSubtotal: 0,
      perCustomerLimit: 1,
      maxUses: 100,
      usedCount: 100,
      remainingUses: 0,
    }),
    coupon({
      id: "c3",
      code: "SN-7KQ2M9XA",
      name: "Sinh nhật tháng 12",
      batchId: BATCH,
      bound: true,
      usedCount: 0,
      minSubtotal: 0,
    }),
    coupon({ id: "c4", code: "HE2026", name: "Xả hè", validTo: "2026-08-31T16:59:00Z", maxUses: undefined }),
    coupon({ id: "c5", code: "NHAPNHAM", name: "Tạo nhầm", status: "disabled", usedCount: 0 }),
  ];
  fake.batches.set(BATCH, batch());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = (dlg: HTMLElement, name: string) => within(dlg).getByLabelText(name);

/** Tìm chữ không có kết quả rồi bấm "Bỏ mọi bộ lọc". */
async function searchNothingThenClear() {
  renderAt("/ma-giam-gia");
  await screen.findByRole("row", { name: /THU10/ });
  type(screen.getByRole("searchbox", { name: "Tìm mã" }), "khongco");
  fake.coupons = [];
  fireEvent.click(await screen.findByRole("button", { name: /Bỏ mọi bộ lọc/ }));
}

/** Mở menu ⋯ của một dòng rồi chọn một mục. */
function pickRowAction(row: HTMLElement, item: string) {
  clickRowAction(row, /Thao tác/, item);
}

/** Mở trang "Tạo đợt mã" (W2: trang riêng, không còn hộp thoại). */
async function openBatchDialog() {
  renderAt("/ma-giam-gia/tao-dot");
  await screen.findByRole("heading", { name: "Tạo mã riêng hàng loạt" });
  return document.body;
}
const type = (el: HTMLElement, v: string) => {
  changeValue(el, v);
};

describe("Danh sách mã", () => {
  it("mỗi trạng thái một chip; mã thuộc đợt ghi tên đợt; mã dẫn tới chi tiết", async () => {
    renderAt("/ma-giam-gia");
    const row = (code: string) => screen.findByRole("row", { name: new RegExp(code), hidden: true });
    const thu = await row("THU10");
    expect(within(thu).getByText("Đang chạy")).toBeTruthy();
    expect(within(thu).getByText("10%, tối đa 150.000 ₫")).toBeTruthy();
    expect(within(thu).getByText("87 / 200")).toBeTruthy();
    expect(within(thu).getByRole("link", { name: "THU10" }).getAttribute("href")).toBe(
      "/ma-giam-gia?ma=" + coupon().id,
    );
    // Chủ shop 12/12: bấm mã mở chi tiết ngay trên danh sách (khung bên phải), không rời màn.
    fireEvent.click(within(thu).getByRole("link", { name: "THU10" }));
    expect(await screen.findByRole("dialog", { name: "Mã giảm giá" })).toBeTruthy();
    expect(within(await row("FLASH50")).getByText("Hết lượt")).toBeTruthy();
    expect(within(await row("FLASH50")).getByText("Mọi đơn · 1 lượt mỗi khách")).toBeTruthy();
    expect(within(await row("HE2026")).getByText("Hết hạn")).toBeTruthy();
    expect(within(await row("NHAPNHAM")).getByText("Đã tắt")).toBeTruthy();
    const sn = await row("SN-7KQ2M9XA");
    expect(await within(sn).findByText("Đợt: Sinh nhật tháng 12 (500 mã)")).toBeTruthy();
    expect(within(sn).getByText("Dành riêng một khách")).toBeTruthy();
  });

  it("tìm và lọc gửi q, state (nhãn tình trạng), batchId lên API", async () => {
    renderAt("/ma-giam-gia");
    await screen.findByRole("row", { name: /THU10/ });
    type(screen.getByRole("searchbox", { name: "Tìm mã" }), "thu");
    fireEvent.click(await screen.findByRole("tab", { name: /^Đã tắt/ }));
    await waitFor(() => {
      const last = fake.listCalls.at(-1);
      expect(last?.get("q")).toBe("thu");
      expect(last?.get("state")).toBe("disabled");
    });
    await findOption(document.body, "Sinh nhật tháng 12");
    changeValue(screen.getByRole("combobox", { name: "Đợt mã" }), BATCH);
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("batchId")).toBe(BATCH);
    });
  });

  it("Bỏ mọi bộ lọc xóa luôn chữ trong ô tìm", async () => {
    await searchNothingThenClear();
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Tìm mã" }).value).toBe("");
    });
  });

  it("nhãn tình trạng có số đếm từ countCoupons; bấm nhãn gửi state; chọn lại Tất cả bỏ state", async () => {
    renderAt("/ma-giam-gia");
    await screen.findByRole("row", { name: /THU10/ });
    const tab = await screen.findByRole("tab", { name: /^Đã kết thúc/ });
    expect(tab.textContent).toContain("2");
    expect(screen.getByRole("tab", { name: /^Sắp bắt đầu/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Sắp hết lượt/ })).toBeTruthy();
    fireEvent.click(tab);
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("state")).toBe("ended");
    });
    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("state")).toBeNull();
    });
  });

  it("cột Đã dùng: thanh tiến độ, đỏ khi còn dưới 10% lượt; Doanh số mang về có số hay —", async () => {
    fake.coupons = [
      coupon({ revenue: 12_500_000 }),
      coupon({ id: "c9", code: "SAPHET", usedCount: 195, maxUses: 200, remainingUses: 5 }),
    ];
    renderAt("/ma-giam-gia");
    const thu = await screen.findByRole("row", { name: /THU10/ });
    expect(within(thu).getByRole("progressbar").className).not.toContain("red");
    expect(within(thu).getByText("12.500.000 ₫")).toBeTruthy();
    const gan = screen.getByRole("row", { name: /SAPHET/ });
    expect(within(gan).getByRole("progressbar").className).toContain("red");
    expect(within(gan).getByText("—")).toBeTruthy();
  });

  it('mở màn: nhãn "Đang chạy" được chọn sẵn và gửi state=running; Tất cả đứng cuối', async () => {
    renderAt("/ma-giam-gia");
    await screen.findByRole("row", { name: /THU10/ });
    expect(fake.listCalls[0]?.get("state")).toBe("running");
    expect(screen.getByRole("tab", { name: /^Đang chạy/ }).getAttribute("aria-selected")).toBe("true");
    const names = screen.getAllByRole("tab").map((t) => t.textContent.replace(/\d+$/, "").trim());
    expect(names).toEqual(["Đang chạy", "Sắp bắt đầu", "Sắp hết lượt", "Đã kết thúc", "Đã tắt", "Tất cả"]);
  });

  it("chưa có mã nào (đếm 0): hiện Chưa có mã giảm giá nào kèm nút Tạo mã, không phải Bỏ mọi bộ lọc", async () => {
    fake.coupons = [];
    fake.counts = { total: 0, running: 0, upcoming: 0, nearlyUsedUp: 0, ended: 0, disabled: 0 };
    renderAt("/ma-giam-gia");
    expect(await screen.findByText("Chưa có mã giảm giá nào")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bỏ mọi bộ lọc/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Tạo mã chung" }).length).toBeGreaterThan(1);
  });

  it("Bỏ mọi bộ lọc đưa nhãn về Tất cả (không gửi state)", async () => {
    await searchNothingThenClear();
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("state")).toBeNull();
    });
    expect(screen.getByRole("tab", { name: /^Tất cả/ }).getAttribute("aria-selected")).toBe("true");
  });

  it('cột Còn thay cột Hạn: mã còn hạn ghi "tới dd/mm", mã hết hạn để trống (chip Trạng thái đã nói)', async () => {
    renderAt("/ma-giam-gia");
    const thu = await screen.findByRole("row", { name: /THU10/ });
    expect(within(thu).getByText("tới 30/11")).toBeTruthy();
    expect(within(await screen.findByRole("row", { name: /HE2026/ })).queryByText("đã hết hạn")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Hạn" })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Còn" })).toBeTruthy();
  });

  it("menu ⋯ mỗi dòng: Xem chi tiết mở mã; Sao chép mã chép vào clipboard", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderAt("/ma-giam-gia");
    const thu = await screen.findByRole("row", { name: /THU10/ });
    pickRowAction(thu, "Sao chép mã");
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("THU10");
    });
    pickRowAction(thu, "Xem chi tiết");
    expect(await screen.findByRole("heading", { name: "THU10" })).toBeTruthy();
  });

  it("trình duyệt không có clipboard: Sao chép mã báo lỗi bằng toast, không ném", async () => {
    vi.stubGlobal("navigator", { clipboard: undefined });
    clearToasts();
    render(<ToastHost />);
    renderAt("/ma-giam-gia");
    const thu = await screen.findByRole("row", { name: /THU10/ });
    pickRowAction(thu, "Sao chép mã");
    expect(await screen.findByText(/Trình duyệt không cho chép/)).toBeTruthy();
  });

  it("không có promotion.manage: không có nút tạo", async () => {
    fake.grants = grantsOf();
    renderAt("/ma-giam-gia");
    await screen.findByRole("row", { name: /THU10/ });
    expect(screen.queryByRole("button", { name: "Tạo mã chung" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tạo mã riêng hàng loạt" })).toBeNull();
  });

  it("lỗi API của danh sách hiện câu riêng", async () => {
    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(Response.json({ error: "internal", request_id: "t" }, { status: 500 })),
    );
    renderAt("/ma-giam-gia");
    expect(await screen.findByText(/Hệ thống gặp lỗi/)).toBeTruthy();
  });
});

async function openCreate() {
  renderAt("/ma-giam-gia/tao");
  await screen.findByRole("heading", { name: "Tạo mã chung" });
  return document.body;
}

function fillTerms(dlg: HTMLElement) {
  type(field(dlg, "Giảm (%)"), "10");
  type(field(dlg, "Giảm tối đa (đồng)"), "200.000");
  type(field(dlg, "Đơn tối thiểu (đồng)"), "300.000");
  typeDateTime(field(dlg, "Từ"), "2027-01-20T00:00");
  typeDateTime(field(dlg, "Đến"), "2027-02-10T23:59");
}

describe("Tạo mã", () => {
  it("mọi ô số có chữ gợi ý ví dụ thật (check-ui 03/12)", async () => {
    const dlg = await openCreate();
    for (const [label, ph] of [
      ["Giảm (%)", "Ví dụ: 10"],
      ["Giảm tối đa (đồng)", "Ví dụ: 100.000"],
      ["Đơn tối thiểu (đồng)", "Ví dụ: 300.000"],
      ["Tổng lượt", "Ví dụ: 100"],
      ["Lượt mỗi khách", "Ví dụ: 1"],
    ] as const) {
      expect(field(dlg, label).getAttribute("placeholder")).toBe(ph);
    }
  });

  it("nhập 10% → gửi value 1000 (phần vạn); tiền theo đồng; kênh đã chọn; xong mở chi tiết", async () => {
    const dlg = await openCreate();
    type(field(dlg, "Mã"), "TET2027");
    type(field(dlg, "Tên (cho nhân viên)"), "Tết 2027 khách cũ");
    fillTerms(dlg);
    type(field(dlg, "Tổng lượt"), "300");
    type(field(dlg, "Lượt mỗi khách"), "1");
    fireEvent.click(within(dlg).getByRole("checkbox", { name: "Nhập tay" }));
    fireEvent.click(within(dlg).getByRole("checkbox", { name: "Facebook" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo mã chung" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    const w = fake.writes[0];
    expect(w?.path).toBe("/api/v1/coupons");
    expect(w?.key).toBeTruthy();
    expect(w?.body).toEqual({
      code: "TET2027",
      name: "Tết 2027 khách cũ",
      discountKind: "percent",
      value: 1000,
      maxDiscount: 200_000,
      minSubtotal: 300_000,
      validFrom: "2027-01-19T17:00:00.000Z",
      validTo: "2027-02-10T16:59:00.000Z",
      maxUses: 300,
      perCustomerLimit: 1,
      channels: ["manual", "facebook"],
      releaseOnCancel: true,
    });
    expect(await screen.findByRole("heading", { name: "TET2027" })).toBeTruthy();
  });

  it("số tiền: value theo đồng; mã trống thì không gửi code (máy chủ tự sinh)", async () => {
    const dlg = await openCreate();
    type(field(dlg, "Tên (cho nhân viên)"), "Giảm thẳng");
    fireEvent.click(within(dlg).getByRole("radio", { name: "Số tiền" }));
    type(field(dlg, "Giảm (đồng)"), "50.000");
    typeDateTime(field(dlg, "Từ"), "2027-01-20T00:00");
    typeDateTime(field(dlg, "Đến"), "2027-02-10T23:59");
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo mã chung" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]?.body).toMatchObject({ discountKind: "fixed", value: 50_000, minSubtotal: 0 });
    expect(fake.writes[0]?.body).not.toHaveProperty("code");
    expect(fake.writes[0]?.body).not.toHaveProperty("maxDiscount");
  });

  it("ô sai báo ngay dưới ô, không gửi", async () => {
    const dlg = await openCreate();
    type(field(dlg, "Mã"), "a b");
    type(field(dlg, "Giảm (%)"), "150");
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo mã chung" }));
    expect(within(dlg).getByText("Điền tên mã cho nhân viên")).toBeTruthy();
    expect(within(dlg).getByText("Chữ, số, dấu -; 3–32 ký tự")).toBeTruthy();
    expect(within(dlg).getByText("Từ 0,01 đến 100%")).toBeTruthy();
    expect(within(dlg).getByText("Chọn ngày giờ bắt đầu")).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
  });

  it("mã trùng → 409 code_taken: báo theo mã đã nhập", async () => {
    fake.replies.push({ status: 409, body: { error: "code_taken", request_id: "t" } });
    const dlg = await openCreate();
    type(field(dlg, "Mã"), "TET2027");
    type(field(dlg, "Tên (cho nhân viên)"), "Tết");
    fillTerms(dlg);
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo mã chung" }));
    expect(await within(dlg).findByText("Mã TET2027 đã có.")).toBeTruthy();
    expect(within(dlg).getByText(/Chọn mã khác hoặc để trống để tự sinh/)).toBeTruthy();
  });
});

describe("W1, W2: bấm dòng, trang tạo", () => {
  it("W1: bấm chỗ nào trên dòng cũng mở chi tiết mã", async () => {
    renderAt("/ma-giam-gia");
    const thu = await screen.findByRole("row", { name: /THU10/ });
    fireEvent.click(within(thu).getByText("87 / 200"));
    expect(await screen.findByRole("heading", { name: "THU10" })).toBeTruthy();
  });

  it("W2: nút Tạo mã và Tạo đợt mã ở đầu danh sách mở trang riêng", async () => {
    renderAt("/ma-giam-gia");
    fireEvent.click(await screen.findByRole("button", { name: "Tạo mã riêng hàng loạt" }));
    expect(await screen.findByRole("heading", { name: "Tạo mã riêng hàng loạt" })).toBeTruthy();
    cleanup();
    renderAt("/ma-giam-gia");
    fireEvent.click(await screen.findByRole("button", { name: "Tạo mã chung" }));
    expect(await screen.findByRole("heading", { name: "Tạo mã chung" })).toBeTruthy();
  });

  it("W2: khung Khách sẽ thấy đọc lại điều kiện từ ô đã nhập, không gọi máy chủ", async () => {
    const dlg = await openCreate();
    type(field(dlg, "Mã"), "THU10");
    type(field(dlg, "Giảm (%)"), "10");
    type(field(dlg, "Đơn tối thiểu (đồng)"), "500.000");
    fireEvent.click(within(dlg).getByRole("checkbox", { name: "Facebook" }));
    const box = screen.getByRole("region", { name: "Khách sẽ thấy" });
    expect(within(box).getByText("THU10")).toBeTruthy();
    expect(within(box).getByText(/Chỉ Facebook/)).toBeTruthy();
    expect(within(box).getByText(/Đơn từ 500\.000/)).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
  });

  it("W2: nhập dở rồi rời trang thì hỏi Bỏ thay đổi chưa lưu", async () => {
    render(<DialogHost />);
    const dlg = await openCreate();
    type(field(dlg, "Mã"), "THU10");
    fireEvent.click(screen.getByRole("link", { name: "Mã giảm giá" }));
    expect(await screen.findByText("Bỏ thay đổi chưa lưu?")).toBeTruthy();
  });
});

describe("Tạo đợt mã", () => {
  it("500 mã: đang sinh hiện tiến độ; xong tải được tệp đủ 500 mã", async () => {
    let release: () => void = vi.fn();
    fake.hold = new Promise((r) => {
      release = r;
    });
    fake.batchCodes = Array.from({ length: 500 }, (_, i) => `SN-${String(i).padStart(8, "0")}`);
    const blobs: Blob[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), "blob:x"), revokeObjectURL: vi.fn() }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(vi.fn());

    const dlg = await openBatchDialog();
    type(field(dlg, "Tên đợt"), "Sinh nhật tháng 12");
    type(field(dlg, "Tiền tố"), "sn-");
    type(field(dlg, "Số mã"), "500");
    fillTerms(dlg);
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo 500 mã" }));
    await screen.findByRole("heading", { name: "Mã giảm giá" });

    expect(await screen.findByText(/^Đang sinh 500 mã…/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tải danh sách mã (.csv)" }).hasAttribute("disabled")).toBe(true);
    expect(fake.writes[0]?.body).toMatchObject({
      name: "Sinh nhật tháng 12",
      prefix: "SN",
      quantity: 500,
      template: { name: "Sinh nhật tháng 12", discountKind: "percent", value: 1000, maxDiscount: 200_000 },
    });
    expect(fake.writes[0]?.body.template).not.toHaveProperty("maxUses");

    release();
    expect(await screen.findByText("500 / 500")).toBeTruthy();
    const dl = screen.getByRole("button", { name: "Tải danh sách mã (.csv)" });
    await waitFor(() => {
      expect(dl.hasAttribute("disabled")).toBe(false);
    });
    fireEvent.click(dl);
    await waitFor(() => {
      expect(click).toHaveBeenCalled();
    });
    const text = await blobs[0]?.text();
    const lines = (text ?? "").trim().split("\r\n");
    expect(lines).toHaveLength(501);
    expect(lines[1]).toBe("SN-00000000");
    expect(lines[500]).toBe("SN-00000499");
    const pages = fake.listCalls.filter((q) => q.get("batchId") === BATCH);
    expect(pages.map((q) => q.get("limit"))).toEqual(["100", "100", "100", "100", "100"]);
    click.mockRestore();
  });

  it("đang sinh đợt thì nút Tạo đợt mã bị khóa (không mở đợt thứ hai)", async () => {
    fake.hold = new Promise(() => undefined);
    const dlg = await openBatchDialog();
    type(field(dlg, "Tên đợt"), "Đợt A");
    type(field(dlg, "Số mã"), "5");
    fillTerms(dlg);
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạo 5 mã" }));
    await screen.findByRole("heading", { name: "Mã giảm giá" });
    await screen.findByText(/^Đang sinh 5 mã…/);
    expect(screen.getByRole("button", { name: "Tạo mã riêng hàng loạt" }).hasAttribute("disabled")).toBe(true);
  });

  it("số mã ngoài 1–100.000 hay tiền tố sai: báo dưới ô, không gửi", async () => {
    const dlg = await openBatchDialog();
    type(field(dlg, "Tên đợt"), "X");
    type(field(dlg, "Tiền tố"), "SINHNHAT12");
    type(field(dlg, "Số mã"), "100001");
    fillTerms(dlg);
    fireEvent.click(within(dlg).getByRole("button", { name: /^Tạo .* mã$/ }));
    expect(within(dlg).getByText("Từ 1 đến 100.000 mã")).toBeTruthy();
    expect(within(dlg).getByText("Chữ in hoa và số, tối đa 8 ký tự")).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
  });
});
