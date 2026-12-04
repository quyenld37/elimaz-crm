// @vitest-environment jsdom
// Danh sách đơn sau khi chuyển sang src/ui (Task 564; mockup docs/mockups/ux-2911/man-chinh.html mục 3; HV5 sáu nhóm của
// Nhanh, HV14 chọn nhiều đơn, HV15 khung chi tiết bên phải, N1 nhãn theo Nhanh). Báo hiệu order.changed cho đơn X chỉ tải
// lại đúng đơn X (kế hoạch M2 Task M2-28, Step 1).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRealtimeChanged } from "../../app/queryClient";
import {
  LONG_COMPANY,
  ME,
  grantsOf,
  O1,
  O2,
  O3,
  installFake,
  listItem,
  order,
  renderAt,
  stubDialog,
  type Fake,
} from "./donTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.list = [
    listItem({ duplicateSuspect: true }),
    listItem({
      id: O2,
      code: "DH0001235",
      customerName: LONG_COMPANY,
      label: "awaiting_discount_approval",
      pendingReason: "discount_approval",
      itemCount: 64,
      lineCount: 5,
      careBy: undefined,
      grandTotal: 11_060_000,
      codAmount: 11_060_000,
    }),
  ];
  fake.orders.set(O1, order({ id: O1, code: "DH0001236", version: 7 }));
  fake.orders.set(
    O2,
    order({
      id: O2,
      code: "DH0001235",
      version: 4,
      label: "awaiting_discount_approval",
      pendingReason: "discount_approval",
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const changed = (id: string) => ({ topic: "order.changed", entity: { type: "order", id } });
const table = () => screen.getByRole("table", { name: "Danh sách đơn" });
const rowOf = (code: RegExp) => screen.getByRole("row", { name: code });
const CONFIRM_LABELS = ["draft", "new", "awaiting_discount_approval", "awaiting_customer", "out_of_stock"];

describe("Danh sách đơn", () => {
  it('không lộ chữ ghi chú nội bộ của đội làm ("ở M3") ra nhân viên', async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(document.body.textContent).not.toMatch(/ở M\d/);
    expect(document.body.textContent).not.toMatch(/Nhãn của vận chuyển/);
  });

  it("không còn dòng 'Tự cập nhật khi có đơn đổi'; giờ cập nhật là chữ nhỏ 'Cập nhật hh:mm' cuối hàng nhóm", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(document.body.textContent).not.toContain("Tự cập nhật khi có đơn đổi");
    expect(screen.getByText(/^Cập nhật \d{2}:\d{2}/)).toBeTruthy();
  });

  it("mặc định nhóm Xác nhận, 7 ngày qua; dòng có mã, khách, SĐT, chip, Thu khách (COD), phụ trách, dấu Nghi trùng", async () => {
    renderAt("/don");
    const row = await screen.findByRole("row", { name: /DH0001236/ });
    const first = fake.listCalls[0];
    expect(first?.getAll("label")).toEqual(CONFIRM_LABELS);
    expect(first?.get("createdFrom")).not.toBeNull();
    expect(first?.get("limit")).toBe("50");
    expect(within(row).getByText("Nghi trùng")).toBeTruthy();
    expect(within(row).getByText("0987 654 321")).toBeTruthy();
    // Gộp Tổng và COD thành một cột "Thu khách": số tiền và dòng nhỏ "COD" (đơn không cọc).
    expect(within(row).getByText("1.800.000 đ")).toBeTruthy();
    expect(within(row).getByText("COD")).toBeTruthy();
    expect(within(row).getByText("Phạm Thu Trang")).toBeTruthy();
    // Đơn Mới đã có người nhận hiện "Đang xác nhận" (suy ra từ người phụ trách).
    expect(within(row).getByText("Đang xác nhận")).toBeTruthy();
    const row2 = rowOf(/DH0001235/);
    expect(within(row2).getByText(LONG_COMPANY)).toBeTruthy();
    expect(within(row2).getByText("Chờ duyệt giảm giá")).toBeTruthy();
    expect(within(row2).getByText("Chưa giao ai")).toBeTruthy();
    expect(within(table()).getByRole("columnheader", { name: "Thu khách" })).toBeTruthy();
    expect(within(table()).queryByRole("columnheader", { name: "COD" })).toBeNull();
  });

  it("đơn đã cọc ghi 'Đã cọc …' dưới số Thu khách; món có ảnh nhỏ, phần dư ghi '+n'", async () => {
    fake.list = [
      listItem({
        grandTotal: 1_330_000,
        codAmount: 1_130_000,
        lineCount: 3,
        thumbnails: [
          { imageId: "i1", status: "ready", variants: [{ width: 240, format: "jpeg", url: "https://img.test/a.jpg" }] },
          { imageId: "i2", status: "lost" },
        ],
      }),
    ];
    renderAt("/don");
    const row = await screen.findByRole("row", { name: /DH0001236/ });
    expect(within(row).getByText("1.130.000 đ")).toBeTruthy();
    expect(within(row).getByText("Đã cọc 200.000 đ")).toBeTruthy();
    expect(within(row).getByText("+1")).toBeTruthy();
    expect(within(row).getAllByRole("img").length).toBe(2);
  });

  it("6 nhóm của Nhanh có số đếm từ API đếm đơn; nhãn cần xử lý tô đỏ trong nhóm của nó", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    const tabs = screen.getByRole("tablist", { name: "Nhóm đơn" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((t) => t.textContent.replace(/\d+/gu, "").trim()),
    ).toEqual(["Xác nhận", "Đóng gói", "Đang chuyển", "Thành công", "Chuyển hoàn", "Hủy", "Tất cả"]);
    // 1 đơn Mới + 1 đơn chờ duyệt giảm giá = 2 ở nhóm Xác nhận; "Tất cả" = tổng.
    expect(within(tabs).getByRole("tab", { name: /Xác nhận/ }).textContent).toContain("2");
    expect(within(tabs).getByRole("tab", { name: /Tất cả/ }).textContent).toContain("2");
    // Bộ lọc đang chọn được gửi cho API đếm (đếm bằng cùng bộ lọc trừ nhãn).
    expect(fake.countCalls[0]?.get("createdFrom")).not.toBeNull();
    expect(fake.countCalls[0]?.getAll("label")).toEqual([]);
    // Nhãn con của nhóm đang chọn: mỗi nhãn một nút có số; nhãn cần xử lý có chữ ẩn cho trình đọc màn hình.
    const sub = screen.getByRole("group", { name: "Nhãn trong nhóm Xác nhận" });
    expect(within(sub).getByRole("button", { name: /Chờ duyệt giảm giá/ }).textContent).toMatch(/cần xử lý/);
    expect(within(sub).getByRole("button", { name: /^Mới/ }).textContent).not.toMatch(/cần xử lý/);
  });

  // Nhãn lặp trong dữ liệu (Task 655) chỉ hiện một nút và chỉ gửi một nhãn lên API.
  it.each([
    ["màn không tự gộp (Task 635)", ["draft", "new"]],
    ["nhãn lặp chỉ hiện và gửi một lần (Task 655)", ["draft", "draft", "new"]],
  ] as const)("nhãn con của nhóm và nhãn gửi lên API lấy từ nhóm máy chủ trả: %s", async (_name, confirm) => {
    fake.counts = {
      total: 1,
      labels: [],
      cancelKinds: [],
      groups: [
        { group: "confirm", count: 1, attention: 0, labels: [...confirm] },
        { group: "pack", count: 0, attention: 0, labels: ["packing"] },
        { group: "ship", count: 0, attention: 0, labels: [] },
        { group: "done", count: 0, attention: 0, labels: ["delivered"] },
        { group: "returns", count: 0, attention: 0, labels: [] },
        { group: "cancel", count: 0, attention: 0, labels: ["cancelled"] },
      ],
    };
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(fake.listCalls.at(-1)?.getAll("label")).toEqual(["draft", "new"]);
    const sub = screen.getByRole("group", { name: "Nhãn trong nhóm Xác nhận" });
    expect(
      within(sub)
        .getAllByRole("button")
        .map((b) => b.textContent.trim()),
    ).toEqual(["Tất cả 1", "Nháp", "Mới"]);
    // Chưa có số đếm thì chưa gọi danh sách của nhóm (không gửi danh sách trống = mọi đơn).
    expect(fake.listCalls.every((c) => c.getAll("label").length > 0)).toBe(true);
  });

  it("bấm nhóm Hủy lọc theo 2 nhãn của nhóm, bấm nhãn con lọc đúng một nhãn, Tất cả bỏ lọc nhãn", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(screen.getByRole("tab", { name: /^Hủy/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("label")).toEqual(["cancel_requested", "cancelled"]);
    });
    const sub = await screen.findByRole("group", { name: "Nhãn trong nhóm Hủy" });
    fireEvent.click(within(sub).getByRole("button", { name: /Đang yêu cầu hủy/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("label")).toEqual(["cancel_requested"]);
    });
    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("label")).toEqual([]);
    });
    expect(screen.queryByRole("group", { name: /Nhãn trong nhóm/ })).toBeNull();
  });

  it("H1: hàng lọc nhanh có 'Tất cả' đầu hàng; một chạm lọc nhãn, 'Tất cả' bỏ nhãn con; không còn dòng giải thích số đỏ", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(document.body.textContent).not.toContain("Nhãn có số đỏ là việc cần xử lý.");
    const quick = screen.getByRole("group", { name: "Nhãn trong nhóm Xác nhận" });
    const all = within(quick).getByRole("button", { name: /^Tất cả/ });
    expect(all.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(quick).getByRole("button", { name: /Chờ duyệt giảm giá/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("label")).toEqual(["awaiting_discount_approval"]);
    });
    expect(all.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(all);
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("label")).toEqual(CONFIRM_LABELS);
    });
  });

  it("đơn hủy hiện theo lý do (Khách hủy, Hết hàng, Hệ thống hủy); chờ hàng hiện 'Chờ hàng', không phải 'Hết hàng'", async () => {
    fake.list = [
      listItem({
        id: O1,
        code: "DH0000001",
        label: "cancelled",
        status: "cancelled",
        cancelReason: "unreachable",
        cancelKind: "customer",
      }),
      listItem({
        id: O2,
        code: "DH0000002",
        label: "cancelled",
        status: "cancelled",
        cancelReason: "out_of_stock",
        cancelKind: "out_of_stock",
      }),
      listItem({
        id: O3,
        code: "DH0000003",
        label: "cancelled",
        status: "cancelled",
        cancelReason: "draft_expired",
        cancelKind: "system",
      }),
      listItem({ id: "x4", code: "DH0000004", label: "out_of_stock", pendingReason: "out_of_stock" }),
    ];
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000001/ });
    expect(within(rowOf(/DH0000001/)).getByText("Khách hủy")).toBeTruthy();
    expect(within(rowOf(/DH0000002/)).getByText("Hết hàng")).toBeTruthy();
    expect(within(rowOf(/DH0000003/)).getByText("Hệ thống hủy")).toBeTruthy();
    expect(within(rowOf(/DH0000004/)).getByText("Chờ hàng")).toBeTruthy();
  });

  it("đơn hủy qua hãng hiện 'HVC hủy'; dưới tên khách: SĐT · Nhận d/n (d giao xong, n giao xong + hoàn), chưa có đơn kết thúc thì chỉ SĐT", async () => {
    const noPhone = listItem({ id: O3, code: "DH0000003", customerDeliveredCount: 1, customerReturnedCount: 0 });
    delete noPhone.shipPhone;
    fake.list = [
      listItem({
        id: O1,
        code: "DH0000001",
        label: "cancelled",
        status: "cancelled",
        cancelReason: "unreachable",
        cancelledViaCarrier: true,
        cancelKind: "carrier",
        customerDeliveredCount: 4,
        customerReturnedCount: 1,
      }),
      listItem({ id: O2, code: "DH0000002", customerDeliveredCount: 0, customerReturnedCount: 0 }),
      noPhone,
    ];
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000001/ });
    const r1 = within(rowOf(/DH0000001/));
    expect(r1.getByText("HVC hủy")).toBeTruthy();
    expect(r1.queryByText("Khách hủy")).toBeNull();
    expect(r1.getByText("0987 654 321 · Nhận 4/5")).toBeTruthy();
    expect(within(rowOf(/DH0000002/)).getByText("0987 654 321")).toBeTruthy();
    expect(within(rowOf(/DH0000002/)).queryByText(/Nhận/)).toBeNull();
    expect(within(rowOf(/DH0000003/)).getByText("Nhận 1/1")).toBeTruthy();
  });

  it("khách máy chủ báo customerOftenReturns (ngưỡng ở Cài đặt vận chuyển) có nhãn 'Hay hoàn' cạnh Nhận d/n; không báo thì không", async () => {
    fake.list = [
      listItem({
        id: O1,
        code: "DH0000001",
        customerDeliveredCount: 3,
        customerReturnedCount: 2,
        customerOftenReturns: true,
      }),
      listItem({
        id: O2,
        code: "DH0000002",
        customerDeliveredCount: 9,
        customerReturnedCount: 2,
        customerOftenReturns: false,
      }),
      listItem({ id: O3, code: "DH0000003", customerDeliveredCount: 0, customerReturnedCount: 1 }),
    ];
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000001/ });
    const r1 = within(rowOf(/DH0000001/));
    expect(r1.getByText("Hay hoàn")).toBeTruthy();
    expect(r1.getByText(/Nhận 3\/5/)).toBeTruthy();
    expect(within(rowOf(/DH0000002/)).queryByText("Hay hoàn")).toBeNull();
    expect(within(rowOf(/DH0000003/)).queryByText("Hay hoàn")).toBeNull();
  });

  it("báo hiệu cho đơn X đang có trong danh sách: chỉ tải lại đơn X (tìm theo mã), không tải lại cả trang", async () => {
    const { qc } = renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    const before = fake.listCalls.length;
    fake.list = [listItem({ label: "confirmed", status: "confirmed", grandTotal: 2_000_000 }), ...fake.list.slice(1)];
    act(() => {
      onRealtimeChanged(qc, changed(O1));
    });
    await waitFor(() => {
      expect(within(rowOf(/DH0001236/)).getByText("Đã xác nhận")).toBeTruthy();
    });
    const calls = fake.listCalls.slice(before);
    expect(calls.map((c) => c.get("q"))).toEqual(["DH0001236"]);
    expect(fake.getCalls).toEqual([]);
    // Dòng vừa đổi tô nền (HV15 cũ); đơn kia giữ nguyên.
    expect(rowOf(/DH0001236/).className).toContain("ui-dt-flash");
    expect(rowOf(/DH0001235/).className).not.toContain("ui-dt-flash");
  });

  it("báo hiệu cho đơn không có trong danh sách: đọc đơn đó; nhãn khớp bộ lọc → tải lại danh sách, không khớp → thôi", async () => {
    const { qc } = renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fake.orders.set(O3, order({ id: O3, code: "DH0001300", label: "confirmed", status: "confirmed" }));
    let before = fake.listCalls.length;
    act(() => {
      onRealtimeChanged(qc, changed(O3));
    });
    await waitFor(() => {
      expect(fake.getCalls).toEqual([O3]);
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(fake.listCalls.length).toBe(before);

    fake.orders.set(O3, order({ id: O3, code: "DH0001300", label: "new", status: "new" }));
    before = fake.listCalls.length;
    act(() => {
      onRealtimeChanged(qc, changed(O3));
    });
    await waitFor(() => {
      expect(fake.listCalls.length).toBeGreaterThan(before);
    });
    expect(fake.listCalls.at(-1)?.get("q")).toBeNull();
  });

  it("nhóm không có đơn: câu riêng theo nhóm; tìm không ra: nút Tìm trong mọi ngày bỏ lọc ngày", async () => {
    fake.list = [];
    renderAt("/don");
    expect(await screen.findByText('Không có đơn nhóm "Xác nhận"')).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm đơn" }), { target: { value: "DH0009999" } });
    expect(await screen.findByText("Không tìm thấy đơn nào")).toBeTruthy();
    expect(screen.getByText('Không có đơn khớp "DH0009999" trong 7 ngày qua.')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tìm trong mọi ngày" }));
    await waitFor(() => {
      const last = fake.listCalls.at(-1);
      expect(last?.get("q")).toBe("DH0009999");
      expect(last?.get("createdFrom")).toBeNull();
    });
  });

  it("Tải thêm 50 gửi con trỏ của trang trước; hết trang thì không còn nút", async () => {
    fake.listNextCursor = "c2";
    renderAt("/don");
    fireEvent.click(await screen.findByRole("button", { name: "Tải thêm 50" }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("cursor")).toBe("c2");
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Tải thêm 50" })).toBeNull();
    });
  });

  it("nút Lọc mở khung nguồn, phụ trách, ngày, nghi trùng; bộ lọc đang bật thành thẻ có × bỏ riêng; D1 bỏ nút Đơn trùng, D2 kỳ ngày ngoài khung Lọc", async () => {
    fake.duplicates = [
      { order: listItem(), otherOrder: listItem({ id: O2 }), matchedBy: "phone", createdAt: "2026-11-18T07:31:00Z" },
    ];
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    // D1: không còn nút "Đơn trùng" ở đầu trang (số đơn trùng nằm ở menu trái); D2: kỳ ngày ở ngoài khung Lọc.
    expect(screen.queryByRole("link", { name: /Đơn trùng/ })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Kỳ" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    expect(screen.queryByRole("combobox", { name: "Ngày tạo" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Nghi trùng" }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("duplicateSuspect")).toBe("true");
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Nguồn đơn" }), {
      target: { value: fake.list[0]?.trafficSourceId },
    });
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("trafficSourceId")).toEqual([fake.list[0]?.trafficSourceId]);
    });
    expect(screen.getByRole("button", { name: "Bộ lọc · 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc Nguồn: Zalo" }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("trafficSourceId")).toEqual([]);
    });
    expect(fake.listCalls.at(-1)?.get("duplicateSuspect")).toBe("true");
  });

  // Review độc lập M2, D-03: màn mở qua nửa đêm (giờ Việt Nam) thì "Hôm nay" chuyển sang ngày mới ở lần tải lại kế tiếp.
  it("lọc Hôm nay theo ngày hiện tại khi màn mở qua nửa đêm", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-11-19T16:59:50Z")); // 23:59:50 ngày 19/11 giờ Việt Nam
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.change(screen.getByRole("combobox", { name: "Kỳ" }), { target: { value: "today" } });
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("createdFrom")).toBe("2026-11-18T17:00:00.000Z");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_500);
    });
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("createdFrom")).toBe("2026-11-19T17:00:00.000Z");
    });
  });

  it("tự tải lại cả trang và số đếm mỗi 20 giây (khi không có báo hiệu)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    const before = fake.listCalls.length;
    const countsBefore = fake.countCalls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_500);
    });
    expect(fake.listCalls.length).toBeGreaterThan(before);
    expect(fake.countCalls.length).toBeGreaterThan(countsBefore);
    expect(fake.listCalls.at(-1)?.get("q")).toBeNull();
  });
});

describe("Danh sách đơn: chọn nhiều đơn (HV14)", () => {
  it("chọn 2 đơn → thanh '2 đơn đã chọn' có Xác nhận 2 đơn; máy chủ kiểm từng đơn, đơn không làm được báo lại mã và lý do", async () => {
    fake.grants = grantsOf("order.confirm", "order.update");
    fake.replies = [
      { status: 200, body: order({ id: O1, status: "confirmed", label: "confirmed" }) },
      { status: 422, body: { error: "needs_approval", request_id: "r1" } },
    ];
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn đơn DH0001236" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn đơn DH0001235" }));
    const bar = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    expect(within(bar).getByText("2 đơn đã chọn")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Xác nhận 2 đơn" }));
    // Mỗi đơn đọc version rồi xác nhận với version đó; khóa chống trùng khác nhau cho từng đơn.
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path.endsWith("/confirm"))).toHaveLength(2);
    });
    const [w1, w2] = fake.writes;
    expect(w1?.path).toBe(`/api/v1/orders/${O1}/confirm`);
    expect(w1?.body).toEqual({ version: 7 });
    expect(w2?.path).toBe(`/api/v1/orders/${O2}/confirm`);
    expect(w2?.body).toEqual({ version: 4 });
    expect(w1?.key).not.toBeNull();
    expect(w1?.key).not.toBe(w2?.key);
    expect(await screen.findByText(/Đã xác nhận 1 đơn/)).toBeTruthy();
    expect(screen.getByText(/DH0001235: /)).toBeTruthy();
    // Đơn lỗi vẫn được chọn để làm lại; đơn xong thì bỏ chọn.
    expect(within(screen.getByRole("region", { name: "Thao tác hàng loạt" })).getByText("1 đơn đã chọn")).toBeTruthy();
  });

  it("In phiếu (Task 594): In nhãn gửi mã vận đơn của các đơn đã chọn (đơn chưa có vận đơn bị bỏ qua); không quyền in thì nút khóa có lý do; In phiếu nhặt mở trang in ở tab mới", async () => {
    stubDialog();
    const SH1 = "0195f3b2-0000-7000-8000-000000000a01";
    fake.list = [
      listItem({
        id: O1,
        code: "DH0000001",
        shipment: { id: SH1, code: "VD1", carrierKey: "best", status: "awaiting_pickup" },
      }),
      listItem({ id: O2, code: "DH0000002" }),
    ];
    fake.grants = grantsOf("order.confirm");
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000001/ });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn đơn DH0000001" }));
    const bar = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    const noPerm = within(bar).getByRole("button", { name: "In nhãn" });
    expect(noPerm.hasAttribute("disabled") || noPerm.getAttribute("aria-disabled") === "true").toBe(true);
    cleanup();

    fake.grants = grantsOf("order.confirm", "fulfillment.print");
    fake.replies = [{ status: 202, body: { batches: [], skipped: [] } }];
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000001/ });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn đơn DH0000001" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn đơn DH0000002" }));
    const bar2 = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    fireEvent.click(within(bar2).getByRole("button", { name: "In phiếu nhặt" }));
    expect(open).toHaveBeenCalledWith(`/warehouse/picking-list?shipmentIds=${SH1}`, "_blank", "noopener");
    fireEvent.click(within(bar2).getByRole("button", { name: "In nhãn" }));
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path === "/api/v1/label-batches")).toHaveLength(1);
    });
    const w = fake.writes.find((x) => x.path === "/api/v1/label-batches");
    expect(w?.body).toEqual({ shipmentIds: [SH1] });
    expect(w?.key).not.toBeNull();
    open.mockRestore();
  });

  it("Giao cho… đổi người phụ trách của các đơn đã chọn bằng version đã đọc", async () => {
    fake.grants = grantsOf("order.confirm", "order.update");
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn đơn DH0001235" }));
    const bar = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    fireEvent.click(within(bar).getByRole("button", { name: "Giao cho…" }));
    const dlg = await screen.findByRole("dialog", { name: "Giao cho" });
    fireEvent.change(within(dlg).getByRole("combobox", { name: "Người phụ trách" }), { target: { value: ME } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Giao 1 đơn" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]?.method).toBe("PATCH");
    expect(fake.writes[0]?.body).toMatchObject({ version: 4 });
    expect(fake.writes[0]?.body).toHaveProperty("careBy");
  });

  it("không có quyền order.confirm: nút Xác nhận khóa kèm lý do; Bỏ chọn xóa lựa chọn", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn đơn DH0001236" }));
    const bar = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    const confirm = within(bar).getByRole("button", { name: "Xác nhận 1 đơn" });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    expect(within(bar).getByText(/Cần quyền xác nhận đơn/)).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Bỏ chọn" }));
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
  });
});

describe("Danh sách đơn: khung chi tiết bên phải (HV15)", () => {
  it("bấm mã đơn mở khung bên phải, danh sách vẫn giữ nguyên chỗ; có nút Mở trang đầy đủ", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "DH0001236" }));
    const drawer = await screen.findByRole("dialog", { name: "DH0001236" });
    expect(await within(drawer).findByText(LONG_COMPANY)).toBeTruthy();
    const full = within(drawer).getByRole("link", { name: "Mở trang đầy đủ" });
    expect(full.getAttribute("href")).toBe(`/don/${O1}`);
    // Danh sách vẫn còn sau lưng khung, không mất bộ lọc.
    expect(table()).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: /Đóng/ }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "DH0001236" })).toBeNull();
    });
  });

  it("D3: bấm vào bất kỳ chỗ nào trên dòng (trừ ô tích và ⋯) mở khung xem nhanh", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(within(rowOf(/DH0001236/)).getByText("0987 654 321"));
    expect(await screen.findByRole("dialog", { name: "DH0001236" })).toBeTruthy();
    cleanup();
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("checkbox"));
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "Thao tác DH0001236" }));
    expect(screen.queryByRole("dialog", { name: "DH0001236" })).toBeNull();
  });

  it("D4: khung xem nhanh có nút chính theo bước của đơn (Xác nhận) dùng đúng lệnh xác nhận đang có", async () => {
    fake.grants = grantsOf("order.confirm");
    fake.orders.set(O1, order({ id: O1, code: "DH0001236", version: 7, status: "new", label: "new" }));
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "DH0001236" }));
    const drawer = await screen.findByRole("dialog", { name: "DH0001236" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Xác nhận" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ path: `/api/v1/orders/${O1}/confirm`, body: { version: 7 } });
    });
  });

  it("D4: đơn chờ duyệt giảm giá, người có quyền duyệt thấy 'Duyệt giảm giá và xác nhận'; luôn còn 'Mở trang đầy đủ'", async () => {
    fake.grants = grantsOf("order.confirm", "order.discount.approve");
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001235/ });
    fireEvent.click(within(rowOf(/DH0001235/)).getByRole("button", { name: "DH0001235" }));
    const drawer = await screen.findByRole("dialog", { name: "DH0001235" });
    expect(await within(drawer).findByRole("button", { name: "Duyệt giảm giá và xác nhận" })).toBeTruthy();
    expect(within(drawer).getByRole("link", { name: "Mở trang đầy đủ" })).toBeTruthy();
  });

  it("menu ⋯ của dòng: Xem nhanh và Mở trang đầy đủ", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "Thao tác DH0001236" }));
    expect(screen.getByRole("menuitem", { name: "Xem nhanh" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Mở trang đầy đủ" })).toBeTruthy();
  });
});
