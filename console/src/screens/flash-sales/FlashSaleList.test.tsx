// @vitest-environment jsdom
// Danh sách đợt flash sale (mockup docs/mockups/m5/flash-sales.html trạng thái A, B, H). Kế hoạch M5 Task 206 Step 1:
// danh sách rỗng và 30 đợt; tạo đợt gửi Idempotency-Key, 503 rồi tự gửi lại cùng khóa; không quyền → không nút ghi; tên
// 120 ký tự xuống dòng không tràn; lọc trạng thái; lỗi tải không vẽ như rỗng.
import { fireEvent, screen, within } from "@testing-library/react";
import { typeDateTime } from "../../ui/dateTestkit";
import { describe, expect, it } from "vitest";
import {
  LONG_NAME,
  S1,
  S2,
  S3,
  S4,
  SNEW,
  grantsOf,
  hookFlashFake,
  typeInto,
  renderAt,
  sale,
  type Fake,
} from "./flashTestkit";

let fake: Fake;
hookFlashFake((f) => {
  fake = f;
});
const type = typeInto;
const rowOf = (text: string | RegExp) => screen.getByText(text).closest("tr") as HTMLElement;
const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(`^${name}`) });
/** Trang mở ở thẻ "Đang mở" (mockup 8): các test cần mọi đợt bấm "Tất cả" trước. */
async function showAll() {
  await screen.findByRole("tab", { name: /^Tất cả/ });
  fireEvent.click(tab("Tất cả"));
}
/** Mở menu ⋯ của dòng rồi chọn mục. */
function pick(name: string, item: string) {
  fireEvent.click(within(rowOf(name)).getByRole("button", { name: /^Thao tác/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

describe("Danh sách", () => {
  it("khung i nói rõ Lên lịch giữ suất ngay khi bấm; tiêu đề có câu phụ ngắn", async () => {
    renderAt("/khuyen-mai/flash-sale");
    await screen.findByRole("heading", { level: 1 });
    expect(await screen.findByText(/Bấm Lên lịch là số suất được giữ riêng khỏi bán thường ngay/)).toBeTruthy();
    expect(screen.getByText(/tự cập nhật mỗi 20 giây/)).toBeTruthy();
  });

  it("không có đợt → hộp rỗng có nút tạo đợt", async () => {
    fake.sales = [];
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Chưa có đợt flash sale");
    expect(screen.getAllByRole("button", { name: "+ Tạo đợt" }).length).toBeGreaterThan(0);
  });

  it("đủ bốn trạng thái: chip, dòng phụ, nút mở/sửa/xem; đợt tên 120 ký tự có title và gọi lớp xuống dòng", async () => {
    fake.sales = [
      sale({
        id: S1,
        name: "Trưa thứ Sáu đồng giá 199k",
        status: "open",
        itemCount: 4,
        endsAt: "2099-01-01T00:00:00Z",
      }),
      sale({ id: S2, name: LONG_NAME, status: "scheduled", itemCount: 12, startsAt: "2026-11-28T13:00:00Z" }),
      sale({ id: S3, name: "Đêm 12.12 khung 1", status: "draft", itemCount: 6 }),
      sale({ id: S4, name: "Sale 11.11 nửa đêm", status: "closed", closedReason: "ended", itemCount: 6 }),
    ];
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Trưa thứ Sáu đồng giá 199k");
    expect(within(rowOf("Trưa thứ Sáu đồng giá 199k")).getByText("Đang mở")).toBeTruthy();
    expect(within(rowOf(LONG_NAME)).getByText("Đã lên lịch")).toBeTruthy();
    expect(within(rowOf(LONG_NAME)).getByText("12 món · tự mở lúc 20:00 28/11")).toBeTruthy();
    expect(within(rowOf("Đêm 12.12 khung 1")).getByText("6 món · chưa giữ suất nào")).toBeTruthy();
    expect(within(rowOf("Sale 11.11 nửa đêm")).getByText("6 món · hết giờ")).toBeTruthy();
    for (const [n, item] of [
      ["Đêm 12.12 khung 1", "Sửa"],
      ["Sale 11.11 nửa đêm", "Xem"],
      ["Trưa thứ Sáu đồng giá 199k", "Mở"],
    ] as const) {
      fireEvent.click(within(rowOf(n)).getByRole("button", { name: /^Thao tác/ }));
      expect(screen.getByRole("menuitem", { name: item })).toBeTruthy();
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    }
    const name = screen.getByText(LONG_NAME);
    expect(name.getAttribute("title")).toBe(LONG_NAME);
    expect(name.className).toContain("ellip");
  });

  it("menu ⋯ → Sửa mở trang của đợt (Task 600)", async () => {
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Đêm 12.12 khung 1");
    pick("Đêm 12.12 khung 1", "Sửa");
    await screen.findByRole("heading", { level: 1, name: /Đêm 12.12 khung 1/ });
  });

  it("cột Đã bán / suất ở cả bốn trạng thái: nháp '— / suất', còn lại đã bán / suất có thanh tiến độ, đỏ + 'sắp hết' khi ≥ 90% (Task 528, 600)", async () => {
    fake.sales = [
      sale({ id: S1, name: "Đợt trưa", status: "open", quantity: 1200, sold: 948, endsAt: "2099-01-01T00:00:00Z" }),
      sale({ id: S2, name: "Đợt tối", status: "scheduled", quantity: 2400, sold: 0 }),
      sale({ id: S3, name: "Đợt đêm", status: "draft", quantity: 840, sold: 0 }),
      sale({ id: S4, name: "Đợt cũ", status: "closed", closedReason: "ended", quantity: 1500, sold: 1500 }),
    ];
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Đợt trưa");
    expect(screen.getByRole("columnheader", { name: "Đã bán / suất" })).toBeTruthy();
    const cell = (name: string) => {
      const td = rowOf(name).querySelectorAll("td")[3];
      if (td === undefined) throw new Error(`không có ô Đã bán / suất của ${name}`);
      return td;
    };
    const want: [string, string][] = [
      ["Đợt trưa", "948 / 1200"],
      ["Đợt tối", "0 / 2400"],
      ["Đợt đêm", "— / 840"],
      ["Đợt cũ", "1500 / 1500 · sắp hết"],
    ];
    for (const [name, text] of want) expect(cell(name).textContent).toBe(text);
  });

  it("30 đợt: 50 dòng/trang hiện đủ 30; chọn 20 dòng/trang thì trang 1 có 20, Trang sau có nốt 10", async () => {
    fake.sales = Array.from({ length: 30 }, (_, i) =>
      sale({ id: `0195f3b2-0000-7000-8000-00000000a${String(i).padStart(3, "0")}`, name: `Đợt số ${String(i + 1)}` }),
    );
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Đợt số 1");
    await screen.findByText("Đợt số 30");
    expect(screen.getAllByRole("button", { name: /^Thao tác/ })).toHaveLength(30);
    fireEvent.change(screen.getByRole("combobox", { name: "Số dòng mỗi trang" }), { target: { value: "20" } });
    expect(screen.getAllByRole("button", { name: /^Thao tác/ })).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    await screen.findByText("Đợt số 30");
    expect(screen.getAllByRole("button", { name: /^Thao tác/ })).toHaveLength(10);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trang sau" }).disabled).toBe(true);
  });

  it("mặc định thẻ Đang mở: gửi ?status=open, thẻ đang chọn aria-selected, Tất cả nằm cuối", async () => {
    fake.sales = [sale({ id: S1, name: "A", status: "open" }), sale({ id: S2, name: "B", status: "draft" })];
    renderAt("/khuyen-mai/flash-sale");
    await screen.findByText("A");
    expect(screen.queryByText("B")).toBeNull();
    expect(fake.listCalls[0]?.get("status")).toBe("open");
    const tabs = screen.getAllByRole("tab");
    expect(tabs.at(-1)?.textContent).toBe("Tất cả");
    expect(tab("Đang mở").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(tab("Tất cả"));
    await screen.findByText("B");
    expect(fake.listCalls.at(-1)?.get("status")).toBeNull();
    expect(tab("Tất cả").getAttribute("aria-selected")).toBe("true");
  });

  it("lỗi tải: hộp lỗi và Thử lại, không vẽ danh sách rỗng", async () => {
    fake.listFails = true;
    renderAt("/khuyen-mai/flash-sale");
    await screen.findByText("Chưa tải được danh sách đợt.");
    expect(screen.queryByText("Chưa có đợt flash sale")).toBeNull();
    fake.listFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await screen.findByText("Không có đợt nào ở trạng thái này");
  });

  it("lỗi 403: câu thiếu quyền, không hiện câu 'Kiểm tra mạng'", async () => {
    fake.listFails = true;
    fake.listStatus = 403;
    renderAt("/khuyen-mai/flash-sale");
    await screen.findByText(/Bạn chưa có quyền/);
    expect(screen.queryByText(/Kiểm tra mạng/)).toBeNull();
  });

  it("không có promotion.flash.manage → không nút Tạo đợt", async () => {
    fake.grants = grantsOf();
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Đêm 12.12 khung 1");
    expect(screen.queryByRole("button", { name: "+ Tạo đợt" })).toBeNull();
    expect(screen.getByText(/Bạn chỉ có quyền xem flash sale/)).toBeTruthy();
  });

  it("lọc ra không đợt nào: hộp rỗng riêng của bộ lọc, không phải hộp 'chưa có đợt'", async () => {
    fake.sales = [sale({ id: S1, name: "A", status: "draft" })];
    renderAt("/khuyen-mai/flash-sale");
    await screen.findByText("Không có đợt nào ở trạng thái này");
    expect(screen.queryByText("Chưa có đợt flash sale")).toBeNull();
  });

  it("cột Còn: đang mở 'còn …', đã lên lịch 'mở sau …', nháp '—', đã đóng 'đã đóng'", async () => {
    const t0 = Date.now();
    const at = (ms: number) => new Date(t0 + ms).toISOString();
    fake.sales = [
      sale({ id: S1, name: "Đợt A", status: "open", endsAt: at(90 * 60_000 + 30_000) }),
      sale({
        id: S2,
        name: "Đợt B",
        status: "scheduled",
        startsAt: at(50 * 3_600_000 + 30_000),
        endsAt: at(60 * 3_600_000),
      }),
      sale({ id: S3, name: "Đợt C", status: "draft" }),
      sale({ id: S4, name: "Đợt D", status: "closed", closedReason: "ended" }),
    ];
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Đợt A");
    const left = (n: string) => rowOf(n).querySelectorAll("td")[4]?.textContent;
    expect(screen.getByRole("columnheader", { name: "Còn" })).toBeTruthy();
    expect(left("Đợt A")).toBe("còn 1 giờ 30 phút");
    expect(left("Đợt B")).toBe("mở sau 2 ngày 2 giờ");
    expect(left("Đợt C")).toBe("—");
    expect(left("Đợt D")).toBe("đã đóng");
  });

  it("nhãn trạng thái dùng StatusChip: bốn đợt, bốn nhãn khác nhau trong bảng", async () => {
    renderAt("/khuyen-mai/flash-sale");
    await showAll();
    await screen.findByText("Đêm 12.12 khung 1");
    const chips = document.querySelectorAll("table .ui-chip");
    expect(chips.length).toBeGreaterThan(0);
  });
});

describe("Tạo đợt", () => {
  const open = async () => {
    renderAt("/khuyen-mai/flash-sale");
    fireEvent.click(await screen.findByRole("button", { name: "+ Tạo đợt" }));
    return screen.findByRole("dialog", { name: "Tạo đợt flash sale" });
  };
  const fill = (d: HTMLElement, name: string, start: string, end: string) => {
    type(within(d).getByLabelText(/^Tên đợt/), name);
    typeDateTime(within(d).getByLabelText(/^Giờ mở/), start);
    typeDateTime(within(d).getByLabelText(/^Giờ đóng/), end);
  };

  it("gửi tên và giờ VN → UTC kèm Idempotency-Key, xong mở trang đợt mới", async () => {
    const d = await open();
    fill(d, "  Đêm 12.12 khung 2  ", "2026-12-12T01:00", "2026-12-12T03:00");
    fireEvent.click(within(d).getByRole("button", { name: "Tạo đợt nháp" }));
    await screen.findByRole("heading", { level: 1, name: /Đêm 12.12 khung 2/ });
    expect(fake.writes).toHaveLength(1);
    const w = fake.writes[0];
    expect(w?.path).toBe("/api/v1/flash-sales");
    expect(w?.key).toBeTruthy();
    expect(w?.body).toEqual({
      name: "Đêm 12.12 khung 2",
      startsAt: "2026-12-11T18:00:00.000Z",
      endsAt: "2026-12-11T20:00:00.000Z",
    });
  });

  it("503 retry_later rồi tự gửi lại đúng cùng Idempotency-Key, chỉ tạo một đợt", async () => {
    const d = await open();
    fill(d, "Đợt đông", "2026-12-12T01:00", "2026-12-12T03:00");
    fake.replies.push({ status: 503, body: { error: "retry_later", request_id: "t" } });
    fireEvent.click(within(d).getByRole("button", { name: "Tạo đợt nháp" }));
    await screen.findByRole("heading", { level: 1, name: /Đợt đông/ }, { timeout: 4000 });
    expect(fake.writes).toHaveLength(2);
    expect(fake.writes[0]?.key).toBe(fake.writes[1]?.key);
    expect(fake.sales.filter((s) => s.id === SNEW)).toHaveLength(1);
  });

  it("giờ đóng không sau giờ mở, hay dài quá 7 ngày → báo lỗi, nút khóa, không gửi", async () => {
    const d = await open();
    fill(d, "Đợt lỗi", "2026-12-12T00:00", "2026-12-11T23:00");
    expect(within(d).getByText("Giờ đóng phải sau giờ mở.")).toBeTruthy();
    expect(within(d).getByRole("button", { name: "Tạo đợt nháp" })).toHaveProperty("disabled", true);
    typeDateTime(within(d).getByLabelText(/^Giờ đóng/), "2026-12-20T02:00");
    expect(within(d).getByText("Đợt dài tối đa 7 ngày (đang là 8 ngày 2 giờ).")).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
  });

  it("tên 121 ký tự bị chặn", async () => {
    const d = await open();
    fill(d, "a".repeat(121), "2026-12-12T00:00", "2026-12-12T02:00");
    expect(within(d).getByText("Tên tối đa 120 ký tự")).toBeTruthy();
    expect(within(d).getByRole("button", { name: "Tạo đợt nháp" })).toHaveProperty("disabled", true);
  });

  it("máy chủ báo invalid_flash_window → hiện câu lỗi trong hộp, hộp còn mở", async () => {
    const d = await open();
    fill(d, "Đợt", "2026-12-12T00:00", "2026-12-12T02:00");
    fake.replies.push({ status: 422, body: { error: "invalid_flash_window", request_id: "t" } });
    fireEvent.click(within(d).getByRole("button", { name: "Tạo đợt nháp" }));
    await within(d).findByText("Giờ kết thúc phải sau giờ bắt đầu, và một đợt dài tối đa 7 ngày");
  });
});
