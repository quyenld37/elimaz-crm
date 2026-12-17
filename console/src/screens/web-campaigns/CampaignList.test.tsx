import { tipOf } from "../../ui/tipTestkit";
// @vitest-environment jsdom
// Màn Chiến dịch giảm giá: danh sách và hộp thoại kích hoạt, tạm dừng, sửa khi đang chạy, xóa (mockup
// docs/mockups/m5/web-campaigns.html trạng thái A, C, D; HV16, HV17). Kế hoạch M5 Task 458 Step 1: bật khi chưa xem
// trước → nút khóa, máy chủ giả 422 hiện đúng câu; tên 120 ký tự; không promotion.manage → không nút ghi; liên kết
// chép đúng dạng.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastHost, clearToasts } from "../../ui";
import { clickRowAction } from "../../ui/rowActionTestkit";
import {
  C1,
  C2,
  LONG_NAME,
  campaign,
  grantsOf,
  installFake,
  paused,
  renderAt,
  stubDialog,
  type Fake,
} from "./campaignTestkit";

let fake: Fake;
beforeEach(() => {
  stubDialog();
  fake = installFake();
  fake.rows = [
    campaign(),
    campaign({
      id: "0195f3b2-0000-7000-8000-00000000e010",
      name: LONG_NAME,
      percent: 30,
      status: "scheduled",
      allowCoupon: true,
      clearance: false,
    }),
    paused(),
    campaign({
      id: "0195f3b2-0000-7000-8000-00000000e011",
      name: "Bộ sưu tập Tết 2027",
      state: "draft",
      status: "draft",
    }),
    campaign({
      id: "0195f3b2-0000-7000-8000-00000000e012",
      name: "Sale 11.11",
      status: "ended",
      scope: "all",
      targetIds: [],
    }),
  ];
});
afterEach(() => {
  cleanup();
  clearToasts();
  vi.unstubAllGlobals();
});

const row = (name: string | RegExp) => screen.findByRole("row", { name });
/** Danh sách mở ở nhãn "Đang áp dụng" (mặc định); test cần mọi trạng thái bấm "Tất cả". */
const openAll = async () => {
  renderAt("/khuyen-mai/chien-dich");
  fireEvent.click(await screen.findByRole("tab", { name: "Tất cả" }));
};
const itemNames = (m: HTMLElement) =>
  within(m)
    .getAllByRole("menuitem")
    .map((b) => b.textContent);
/** Thao tác của dòng: nút icon bấm thẳng (laptop) rồi các mục trong ⋯ (nếu có). */
const actionNames = async (name: string | RegExp) => {
  const r = await row(name);
  const direct = Array.from(r.querySelectorAll(".ui-rowact > button[aria-label]"))
    .map((b) => b.getAttribute("aria-label") ?? "")
    .filter((l) => !l.startsWith("Thao tác"));
  const more = within(r).queryByRole("button", { name: /^Thao tác/ });
  if (more === null) return { direct, menu: [] as (string | null)[] };
  fireEvent.click(more);
  const menu = itemNames(screen.getByRole("menu"));
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return { direct, menu };
};
const type = (el: HTMLElement, v: string) => {
  fireEvent.change(el, { target: { value: v } });
};

function seed22(): void {
  fake.rows = Array.from({ length: 22 }, (_, i) =>
    campaign({
      id: `0195f3b2-0000-7000-8000-0000000f${String(i).padStart(4, "0")}`,
      name: `Đợt ${String(i)} cuối tuần`,
    }),
  );
}

describe("Danh sách", () => {
  it("đủ 5 trạng thái; mỗi dòng phạm vi, giảm, giờ VN; thao tác theo trạng thái (Sửa, Xóa, Chép là nút icon; còn lại trong ⋯)", async () => {
    await openAll();
    const a = await row(/Xả hàng thu đông/);
    expect(within(a).getByText("Đang áp dụng")).toBeTruthy();
    expect(within(a).getByText("−50%")).toBeTruthy();
    expect(within(a).getByText("2 danh mục · Hàng cắt mã")).toBeTruthy();
    expect(within(a).getByText("00:00 15/11 → 23:59 25/11")).toBeTruthy();
    expect(await actionNames(/Xả hàng thu đông/)).toEqual({ direct: ["Sửa", "Chép liên kết"], menu: ["Tạm dừng…"] });
    const p = await row(/Tri ân khách quen/);
    expect(within(p).getByText("Tạm dừng")).toBeTruthy();
    expect(await actionNames(/Tri ân khách quen/)).toEqual({ direct: ["Sửa", "Xóa"], menu: ["Kích hoạt…"] });
    expect(within(await row(/Bộ sưu tập Tết/)).getByText("Bản nháp")).toBeTruthy();
    const e = await row(/Sale 11.11/);
    expect(within(e).getByText("Đã hết hạn")).toBeTruthy();
    expect(within(e).getByText("Toàn bộ sản phẩm · Hàng cắt mã")).toBeTruthy();
    expect(screen.getByText("1–5 / 5 chiến dịch")).toBeTruthy();
  });

  it("mở ra ở nhãn Đang áp dụng (gửi status=active), Tất cả đứng cuối và bỏ status", async () => {
    renderAt("/khuyen-mai/chien-dich");
    await row(/Xả hàng thu đông/);
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Đang áp dụng", "Đã hẹn giờ", "Tạm dừng", "Bản nháp", "Đã hết hạn", "Tất cả"]);
    expect(screen.getByRole("tab", { name: "Đang áp dụng" }).getAttribute("aria-selected")).toBe("true");
    expect(fake.listCalls[0]?.get("status")).toBe("active");
    expect(screen.queryByRole("row", { name: /Tri ân khách quen/ })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Tất cả" }));
    await row(/Tri ân khách quen/);
    expect(fake.listCalls.at(-1)?.has("status")).toBe(false);
  });

  it("nhãn lọc đang áp dụng không có dòng: câu riêng, không nút bỏ lọc (W4 mockup)", async () => {
    fake.rows = [paused()];
    renderAt("/khuyen-mai/chien-dich");
    // Rỗng do thẻ (không có chữ tìm): câu riêng, không nút "Bỏ mọi bộ lọc"; xem thẻ Tất cả.
    expect(await screen.findByText("Không có chiến dịch nào ở nhãn này")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bỏ mọi bộ lọc" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Tất cả" }));
    expect(await row(/Tri ân khách quen/)).toBeTruthy();
  });

  it("cột Còn và thanh tiến độ thời gian theo giờ máy: còn 6 ngày, bắt đầu sau…, đã kết thúc", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
    try {
      await openAll();
      const a = await row(/Xả hàng thu đông/);
      expect(within(a).getByText("còn 6 ngày")).toBeTruthy();
      const bar = within(a).getByRole("progressbar");
      expect(bar.getAttribute("aria-valuemax")).toBe("11");
      expect(bar.getAttribute("aria-valuenow")).toBe("4");
      expect(within(await row(/Sale 11.11/)).getByText("đã kết thúc")).toBeTruthy();
      expect(within(await row(/Tri ân khách quen/)).getByText("—")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("tên 120 ký tự: một dòng cắt … (ellip), tên đủ trong title; không tràn ngang", async () => {
    await openAll();
    const r = await row(/Siêu sale cuối năm/);
    const name = within(r).getByText(LONG_NAME);
    expect(name.className).toContain("ellip");
    expect(tipOf(name)).toBe(LONG_NAME);
    expect(within(r).getByText("2 danh mục · dùng kèm mã giảm giá")).toBeTruthy();
  });

  it("tìm, lọc trạng thái gửi q, status, limit=20; chân bảng có ô Số dòng mỗi trang", async () => {
    renderAt("/khuyen-mai/chien-dich");
    await row(/Xả hàng thu đông/);
    expect(fake.listCalls[0]?.get("limit")).toBe("20");
    expect(screen.getByRole("combobox", { name: "Số dòng mỗi trang" })).toBeTruthy();
    type(screen.getByRole("searchbox", { name: "Tìm chiến dịch" }), "tết");
    fireEvent.click(screen.getByRole("tab", { name: "Bản nháp" }));
    await waitFor(() => {
      const last = fake.listCalls.at(-1);
      expect(last?.get("q")).toBe("tết");
      expect(last?.get("status")).toBe("draft");
      expect(last?.get("limit")).toBe("20");
    });
  });

  it("22 chiến dịch (máy chủ trả 20 một lần): 50 dòng/trang tự lấy nốt, hiện đủ 22", async () => {
    seed22();
    renderAt("/khuyen-mai/chien-dich");
    await row(/^Đợt 0 cuối tuần/);
    expect(await row(/^Đợt 21 cuối tuần/)).toBeTruthy();
    expect(screen.getByText("1–22 / 22 chiến dịch")).toBeTruthy();
  });

  it("W1: bấm chỗ nào trên dòng cũng mở trang sửa; bấm menu ⋯ thì không", async () => {
    renderAt("/khuyen-mai/chien-dich");
    const r = await row(/Xả hàng thu đông/);
    fireEvent.click(within(r).getByRole("button", { name: /^Thao tác/ }));
    expect(screen.queryByRole("heading", { name: "Sửa chiến dịch", level: 1 })).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.click(within(r).getByText("−50%"));
    expect(await screen.findByRole("heading", { name: "Sửa chiến dịch", level: 1 })).toBeTruthy();
  });

  it("chép liên kết: đúng url máy chủ trả (<gốc website>/uu-dai/<tên>-<khóa>), báo đã chép", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<ToastHost />);
    renderAt("/khuyen-mai/chien-dich");
    fireEvent.click(within(await row(/Xả hàng thu đông/)).getByRole("button", { name: "Chép liên kết" }));
    expect(writeText).toHaveBeenCalledWith("https://shop.example.vn/uu-dai/xa-hang-thu-dong-0193a7c2");
    expect(await screen.findByText("Đã chép liên kết: shop.example.vn/uu-dai/xa-hang-thu-dong-0193a7c2")).toBeTruthy();
  });

  it("trang không an toàn (không có navigator.clipboard): báo lỗi kèm liên kết, không ném lỗi", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    render(<ToastHost />);
    renderAt("/khuyen-mai/chien-dich");
    fireEvent.click(within(await row(/Xả hàng thu đông/)).getByRole("button", { name: "Chép liên kết" }));
    expect(
      await screen.findByText("Trình duyệt không cho chép; liên kết: shop.example.vn/uu-dai/xa-hang-thu-dong-0193a7c2"),
    ).toBeTruthy();
  });

  it("lỗi khi lấy trang kế: toast báo lỗi, danh sách đang có giữ nguyên", async () => {
    seed22();
    render(<ToastHost />);
    const real = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input instanceof Request ? input.url : input).includes("cursor=")) {
        return Promise.resolve(Response.json({ error: "internal", request_id: "t" }, { status: 500 }));
      }
      return real === undefined ? Promise.reject(new Error("no fetch")) : real(input, init);
    });
    renderAt("/khuyen-mai/chien-dich");
    await row(/^Đợt 0 cuối tuần/);
    expect(await screen.findByText(/Hệ thống gặp lỗi/)).toBeTruthy();
    expect(screen.getByRole("row", { name: /^Đợt 0 cuối tuần/ })).toBeTruthy();
  });

  it("không có promotion.manage: không nút Tạo, Sửa, Kích hoạt, Tạm dừng, Xóa; vẫn chép liên kết; có câu lý do", async () => {
    fake.grants = grantsOf();
    await openAll();
    expect(await actionNames(/Xả hàng thu đông/)).toEqual({ direct: ["Chép liên kết"], menu: [] });
    expect(within(await row(/Tri ân khách quen/)).queryByRole("button", { name: /^Thao tác/ })).toBeNull();

    expect(screen.queryByRole("link", { name: "+ Tạo chiến dịch" })).toBeNull();
    expect(await screen.findByText(/Bạn chỉ có quyền xem khuyến mãi/)).toBeTruthy();
  });

  it("0 chiến dịch: hộp rỗng có nút tạo; lỗi tải hiện câu", async () => {
    fake.rows = [];
    await openAll();
    expect(await screen.findByRole("heading", { name: "Chưa có chiến dịch" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "+ Tạo chiến dịch" }).length).toBe(2);
    cleanup();
    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(Response.json({ error: "internal", request_id: "t" }, { status: 500 })),
    );
    renderAt("/khuyen-mai/chien-dich");
    expect(await screen.findByText(/Hệ thống gặp lỗi/)).toBeTruthy();
  });
});

/** Chọn mục của menu ⋯ ở dòng name (mở nhãn Tất cả để thấy mọi dòng). */
async function pickItem(name: string | RegExp, item: string) {
  await openAll();
  clickRowAction(await row(name), /^Thao tác/, item);
}

async function openEnable() {
  await pickItem(/Tri ân khách quen/, "Kích hoạt…");
  return screen.getByRole("dialog", { name: "Kích hoạt: Tri ân khách quen tháng 11" });
}

describe("Kích hoạt", () => {
  it("chưa xem trước xong → nút khóa; xem trước xong + lý do → gửi số đã thấy", async () => {
    let release: () => void = vi.fn();
    fake.hold = new Promise((r) => {
      release = r;
    });
    const dlg = await openEnable();
    const go = within(dlg).getByRole("button", { name: "Kích hoạt" });
    type(within(dlg).getByLabelText(/^Lý do/), "Gửi tin tri ân tối nay");
    expect(within(dlg).getByText("Đang xem trước giá…")).toBeTruthy();
    expect(go).toHaveProperty("disabled", true);
    release();
    fake.hold = null;
    expect(await within(dlg).findByText("142 mẫu · 610 biến thể")).toBeTruthy();
    expect(within(dlg).getByText(/Chân váy bút chì/)).toBeTruthy();
    expect(within(dlg).getByText("420.000 ₫")).toBeTruthy();
    expect(within(dlg).getByText("357.000 ₫")).toBeTruthy();
    expect(fake.writes[0]).toMatchObject({ path: `/api/v1/web-campaigns/${C2}/preview`, body: { revision: 5 } });
    expect(go).toHaveProperty("disabled", false);
    fireEvent.click(go);
    await waitFor(() => {
      expect(fake.writes).toHaveLength(2);
    });
    expect(fake.writes[1]).toMatchObject({
      path: `/api/v1/web-campaigns/${C2}/state`,
      body: {
        revision: 5,
        state: "enabled",
        reason: "Gửi tin tri ân tối nay",
        preview: { revision: 5, modelCount: 142, variantCount: 610 },
      },
    });
    expect(fake.writes[1]?.key).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("thiếu lý do → nút khóa", async () => {
    const dlg = await openEnable();
    await within(dlg).findByText("142 mẫu · 610 biến thể");
    expect(within(dlg).getByRole("button", { name: "Kích hoạt" })).toHaveProperty("disabled", true);
    type(within(dlg).getByLabelText(/^Lý do/), "   ");
    expect(within(dlg).getByRole("button", { name: "Kích hoạt" })).toHaveProperty("disabled", true);
  });

  it("422 preview_required → câu phải xem trước lại, nút khóa; Xem trước lại → bật được", async () => {
    const dlg = await openEnable();
    await within(dlg).findByText("142 mẫu · 610 biến thể");
    type(within(dlg).getByLabelText(/^Lý do/), "Mở bán");
    fake.replies.push({ status: 422, body: { error: "preview_required", request_id: "t" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Kích hoạt" }));
    expect(await within(dlg).findByText("Danh sách sản phẩm đã đổi kể từ lúc xem trước.")).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Kích hoạt" })).toHaveProperty("disabled", true);
    fireEvent.click(within(dlg).getByRole("button", { name: "Xem trước lại" }));
    await waitFor(() => {
      expect(within(dlg).getByRole("button", { name: "Kích hoạt" })).toHaveProperty("disabled", false);
    });
    expect(within(dlg).queryByText("Danh sách sản phẩm đã đổi kể từ lúc xem trước.")).toBeNull();
    expect(fake.writes.map((w) => w.path.split("/").at(-1))).toEqual(["preview", "state", "preview"]);
  });

  it.each([
    [12, "Chiến dịch giảm 15%, vượt trần của shop (12%)."],
    [null, "Chiến dịch giảm 15%, vượt trần của shop."],
  ])("422 percent_too_high (trần đọc được: %s) → câu vượt trần, nhờ Chủ nâng trần", async (cap, text) => {
    fake.maxPercent = cap;
    const dlg = await openEnable();
    await within(dlg).findByText("142 mẫu · 610 biến thể");
    type(within(dlg).getByLabelText(/^Lý do/), "Mở bán");
    fake.replies.push({ status: 422, body: { error: "percent_too_high", request_id: "t" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Kích hoạt" }));
    expect(await within(dlg).findByText(text)).toBeTruthy();
    expect(within(dlg).getByText(/nhờ Chủ nâng trần trước; chiến dịch vẫn ở trạng thái cũ/)).toBeTruthy();
  });

  it("xem trước lỗi → hiện câu và nút Xem trước lại, nút Kích hoạt khóa", async () => {
    fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "t" } });
    const dlg = await openEnable();
    expect(await within(dlg).findByText(/Người khác vừa sửa mục này/)).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Xem trước lại" })).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Kích hoạt" })).toHaveProperty("disabled", true);
  });
});

describe("Tạm dừng, sửa khi đang chạy, xóa", () => {
  it("tạm dừng: lý do bắt buộc, gửi state paused", async () => {
    await pickItem(/Xả hàng thu đông/, "Tạm dừng…");
    const dlg = screen.getByRole("dialog", { name: "Tạm dừng: Xả hàng thu đông" });
    expect(within(dlg).getByText(/Giá trên website trở về giá gốc ngay/)).toBeTruthy();
    const go = within(dlg).getByRole("button", { name: "Tạm dừng" });
    expect(go).toHaveProperty("disabled", true);
    type(within(dlg).getByLabelText(/^Lý do/), "Đổi phạm vi");
    fireEvent.click(go);
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]).toMatchObject({
      path: `/api/v1/web-campaigns/${C1}/state`,
      body: { revision: 3, state: "paused", reason: "Đổi phạm vi" },
    });
    expect(fake.writes[0]?.body).not.toHaveProperty("preview");
  });

  it("409 version_conflict trong hộp: hiện câu, tải lại danh sách, bấm lại gửi revision mới (không kẹt ở bản cũ)", async () => {
    await pickItem(/Xả hàng thu đông/, "Tạm dừng…");
    const dlg = screen.getByRole("dialog");
    type(within(dlg).getByLabelText(/^Lý do/), "Đổi phạm vi");
    fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "t" } });
    fake.rows = fake.rows.map((r) => (r.id === C1 ? { ...r, revision: 9 } : r));
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạm dừng" }));
    expect(await within(dlg).findByText(/Người khác vừa sửa mục này/)).toBeTruthy();
    await waitFor(() => {
      expect(fake.listCalls.length).toBeGreaterThan(1);
    });
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạm dừng" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(2);
    });
    expect(fake.writes[1]?.body).toMatchObject({ revision: 9 });
  });

  it("Sửa khi đang chạy: hộp Tạm dừng và sửa → tạm dừng rồi mở form", async () => {
    await pickItem(/Xả hàng thu đông/, "Sửa…");
    const dlg = screen.getByRole("dialog", { name: "Sửa: Xả hàng thu đông" });
    expect(within(dlg).getByText(/Chiến dịch đang chạy/)).toBeTruthy();
    type(within(dlg).getByLabelText(/^Lý do/), "Thêm 4 mẫu áo khoác");
    fireEvent.click(within(dlg).getByRole("button", { name: "Tạm dừng và sửa" }));
    expect(await screen.findByRole("heading", { name: "Sửa chiến dịch", level: 1 })).toBeTruthy();
    expect(fake.writes[0]?.body).toMatchObject({ state: "paused", reason: "Thêm 4 mẫu áo khoác" });
    // Bản trả về của lệnh đổi trạng thái không có tên đích: form đọc lại chiến dịch, không hiện "Mục không còn".
    expect(await screen.findByRole("button", { name: "Bỏ Đầm công sở" })).toBeTruthy();
    expect(screen.queryByText(/Mục không còn/)).toBeNull();
  });

  it("xóa: cảnh báo banner số mấy, lý do bắt buộc, gửi revision và lý do", async () => {
    fake.banners[C2] = [3];
    await pickItem(/Tri ân khách quen/, "Xóa…");
    const dlg = screen.getByRole("dialog", { name: 'Xóa chiến dịch "Tri ân khách quen tháng 11"?' });
    expect(await within(dlg).findByText("Banner trang chủ số 3 đang dùng chiến dịch này")).toBeTruthy();
    expect(within(dlg).getByText(/và sẽ tự ẩn/)).toBeTruthy();
    const go = within(dlg).getByRole("button", { name: "Xóa chiến dịch" });
    expect(go).toHaveProperty("disabled", true);
    type(within(dlg).getByLabelText(/^Lý do/), "Gộp vào Black Friday");
    fireEvent.click(go);
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]).toMatchObject({
      path: `/api/v1/web-campaigns/${C2}/delete`,
      body: { revision: 5, reason: "Gộp vào Black Friday" },
    });
  });

  it("xóa khi không banner nào trỏ chiến dịch: nói rõ, không câu tự ẩn", async () => {
    await pickItem(/Tri ân khách quen/, "Xóa…");
    const dlg = screen.getByRole("dialog");
    expect(await within(dlg).findByText("Không banner trang chủ nào đang dùng chiến dịch này")).toBeTruthy();
    expect(within(dlg).queryByText(/tự ẩn/)).toBeNull();
  });

  it("xóa chiến dịch vừa bị bật ở nơi khác → 409 campaign_running hiện câu, hộp vẫn mở", async () => {
    await pickItem(/Tri ân khách quen/, "Xóa…");
    const dlg = screen.getByRole("dialog");
    type(within(dlg).getByLabelText(/^Lý do/), "Không chạy nữa");
    fake.replies.push({ status: 409, body: { error: "campaign_running", request_id: "t" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Xóa chiến dịch" }));
    expect(await within(dlg).findByText(/Chiến dịch đang bật/)).toBeTruthy();
  });
});

describe("Kết quả trong đợt (Task 701, ca 14–15)", () => {
  const disc = (key: string, orders: number, goods: number) => ({
    kind: "campaign",
    key,
    name: "",
    orders,
    goods,
    discount: 0,
    rateBp: 0,
    avgDiscount: null,
  });

  it("có report.sales.read: một lần đọc báo cáo Chiết khấu 365 ngày; '182 đơn · 41,2tr'; chưa có đơn → —", async () => {
    fake.grants = grantsOf("promotion.manage", "report.sales.read");
    fake.discounts = [disc(C1, 182, 41_200_000), { ...disc("SN01", 3, 900_000), kind: "coupon" }];
    await openAll();
    const r1 = await row(/Xả hàng thu đông/);
    expect(await within(r1).findByText("182 đơn · 41,2tr")).toBeTruthy();
    const draft = await row(/Bộ sưu tập Tết 2027/);
    expect(within(draft).getAllByText("—", { selector: ".muted" }).length).toBeGreaterThan(0);
    expect(within(draft).queryByText(/đơn ·/)).toBeNull();
    expect(fake.reportCalls).toHaveLength(1);
    const q = fake.reportCalls[0];
    expect(q?.get("to")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Kết quả" })).toBeTruthy();
  });

  it("không có report.sales.read: không có cột Kết quả, không gọi báo cáo", async () => {
    await openAll();
    await row(/Bộ sưu tập Tết 2027/);
    expect(screen.queryByRole("columnheader", { name: "Kết quả" })).toBeNull();
    expect(fake.reportCalls).toHaveLength(0);
  });
});
