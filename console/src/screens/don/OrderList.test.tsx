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
  onlyWrite,
  listItem,
  order,
  A_SPX,
  WH1,
  renderAt,
  spxQuote,
  spxShipment,
  stubDialog,
  type Fake,
} from "./donTestkit";
import { changeValue, isChecked } from "../../ui/selectTestkit";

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

  it("đổi nhóm khi danh sách mới chưa về: bảng cũ ở lại nhưng mờ, khóa (aria-busy), không nháy sang khung xương; đầu trang giữ dòng mô tả", async () => {
    let open: () => void = () => undefined;
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fake.listGate = new Promise<void>((r) => {
      open = r;
    });
    fireEvent.click(screen.getByRole("tab", { name: /^Hủy/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("label")).toEqual(["cancel_requested", "cancelled"]);
    });
    expect(table().getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("Đang tải đơn")).toBeNull();
    expect(screen.getByText(/· tự làm mới mỗi 20 giây$/)).toBeTruthy();
    fake.listGate = undefined;
    open();
    await waitFor(() => {
      expect(table().getAttribute("aria-busy")).toBeNull();
    });
  });

  it("nhóm cũ không có đơn, đổi nhóm khi danh sách mới chưa về: khung xương, không hiện câu trống của nhóm mới", async () => {
    fake.list = [];
    renderAt("/don");
    expect(await screen.findByText('Không có đơn nhóm "Xác nhận"')).toBeTruthy();
    fake.listGate = new Promise<void>(() => undefined);
    fireEvent.click(screen.getByRole("tab", { name: /^Hủy/ }));
    expect(await screen.findByText("Đang tải đơn")).toBeTruthy();
    expect(screen.queryByText(/Không có đơn nhóm/)).toBeNull();
  });

  it("mở màn lần đầu, danh sách chưa về: đầu trang đã có dòng 'Đang tải · tự làm mới mỗi 20 giây'", async () => {
    fake.listGate = new Promise<void>(() => undefined);
    renderAt("/don");
    expect(await screen.findByText("Đang tải · tự làm mới mỗi 20 giây")).toBeTruthy();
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
    changeValue(screen.getByRole("searchbox", { name: "Tìm đơn" }), "DH0009999");
    expect(await screen.findByText("Không tìm thấy đơn nào")).toBeTruthy();
    expect(screen.getByText('Không có đơn khớp "DH0009999" trong 7 ngày qua.')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tìm trong mọi ngày" }));
    await waitFor(() => {
      const last = fake.listCalls.at(-1);
      expect(last?.get("q")).toBe("DH0009999");
      expect(last?.get("createdFrom")).toBeNull();
    });
  });

  it("còn trang sau mà trang chưa đủ dòng: tự gửi con trỏ của trang trước; hết trang thì Trang sau khóa", async () => {
    fake.listNextCursor = "c2";
    renderAt("/don");
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("cursor")).toBe("c2");
    });
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trang sau" }).disabled).toBe(true);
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
    changeValue(screen.getByRole("combobox", { name: "Nguồn đơn" }), fake.list[0]?.trafficSourceId ?? "");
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
    changeValue(screen.getByRole("combobox", { name: "Kỳ" }), "today");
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

const O4 = "0195f3b2-0000-7000-8000-00000000d004";
const must = <T,>(x: T | null | undefined): T => {
  if (x === null || x === undefined) throw new Error("không thấy phần tử");
  return x;
};
const O5 = "0195f3b2-0000-7000-8000-00000000d005";
const bar = () => screen.getByRole("region", { name: "Thao tác hàng loạt" });
const pickAll = (codes: string[]) => {
  for (const c of codes) fireEvent.click(screen.getByRole("checkbox", { name: `Chọn đơn ${c}` }));
};
const confirmWrites = () => fake.writes.filter((w) => w.path.endsWith("/confirm"));

/** Tab Xác nhận: 2 Mới, 1 chờ duyệt giảm giá (yêu cầu 2026-12-12 ca 1). */
function mixedConfirm() {
  fake.list = [
    listItem({ id: O1, code: "DH0000018" }),
    listItem({ id: O2, code: "DH0000017", label: "awaiting_discount_approval", pendingReason: "discount_approval" }),
    listItem({ id: O4, code: "DH0000016" }),
  ];
  fake.orders.set(O1, order({ id: O1, code: "DH0000018", version: 7 }));
  fake.orders.set(O4, order({ id: O4, code: "DH0000016", version: 2 }));
}

const SHIP_C = "0195f3b2-0000-7000-8000-000000000a03";
const SHIP_D = "0195f3b2-0000-7000-8000-000000000a04";
const SHIP_E = "0195f3b2-0000-7000-8000-000000000a05";
const SHIP_F = "0195f3b2-0000-7000-8000-000000000a06";
const O6 = "0195f3b2-0000-7000-8000-00000000d006";
const waiting = (id: string, p: Partial<NonNullable<ReturnType<typeof listItem>["shipment"]>> = {}) => ({
  id,
  code: `E${id.slice(-3)}`,
  carrierKey: "spx",
  mode: "api" as const,
  trackingCode: `SPXVN${id.slice(-3)}`,
  status: "awaiting_pickup" as const,
  ...p,
});
const PRINTED = "2026-12-12T03:00:00Z";

/**
 * Tab Đóng gói (Task 693): Chưa gửi hãng 2 (DH…11, DH…10 — DH…10 vận đơn cũ đã hủy), Chờ đóng gói 2 (DH…09 chưa in nhãn,
 * DH…08 đã in), Chờ SPX lấy 2 (DH…07, DH…06 đã gói).
 */
function packTab() {
  fake.list = [
    listItem({ id: O1, code: "DH0000011", status: "confirmed", label: "confirmed" }),
    listItem({ id: O2, code: "DH0000010", status: "confirmed", label: "confirmed", resendNeeded: true }),
    listItem({ id: O3, code: "DH0000009", status: "confirmed", label: "awaiting_pickup", shipment: waiting(SHIP_C) }),
    listItem({
      id: O4,
      code: "DH0000008",
      status: "confirmed",
      label: "awaiting_pickup",
      packingStatus: "picking",
      shipment: waiting(SHIP_D, { labelPrintedAt: PRINTED }),
    }),
    ...(
      [
        [O5, "DH0000007", SHIP_E],
        [O6, "DH0000006", SHIP_F],
      ] as const
    ).map(([id, code, sid]) =>
      listItem({
        id,
        code,
        status: "confirmed",
        label: "awaiting_pickup",
        packingStatus: "packed",
        shipment: waiting(sid, { labelPrintedAt: PRINTED }),
      }),
    ),
  ];
  for (const [id, code] of [
    [O1, "DH0000011"],
    [O2, "DH0000010"],
  ] as const) {
    fake.orders.set(id, order({ id, code, status: "confirmed", label: "confirmed", warehouseId: WH1 }));
    fake.quotes.set(id, [spxQuote()]);
  }
}
const SHIPPER = [
  "order.confirm",
  "order.update",
  "fulfillment.quote",
  "fulfillment.ship",
  "fulfillment.print",
  "fulfillment.pack",
  "fulfillment.cancel",
];
const steps = () => screen.getByRole("group", { name: "Bước trong nhóm Đóng gói" });
const barButtons = () =>
  within(bar())
    .getAllByRole("button")
    .map((b) => b.textContent.trim() || "⋯");
const moreItems = (n: number) => {
  fireEvent.click(within(bar()).getByRole("button", { name: `Thao tác khác cho ${String(n)} đơn` }));
  return screen.getAllByRole("menuitem").map((m) => m.textContent.trim());
};

describe("Danh sách đơn: một chỗ bấm (Task 693, ca 7, 8, 9)", () => {
  it("tích 1 đơn → mở khung đơn đó, không có thanh; tích đơn thứ 2 → khung đóng, thanh '2 đơn đã chọn'; bỏ tích còn 1 → mở lại khung", async () => {
    fake.grants = grantsOf("order.confirm");
    mixedConfirm();
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000018/ });
    pickAll(["DH0000018"]);
    expect(await screen.findByRole("complementary", { name: "DH0000018" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
    pickAll(["DH0000016"]);
    await waitFor(() => {
      expect(screen.queryByRole("complementary")).toBeNull();
    });
    expect(within(bar()).getByText("2 đơn đã chọn")).toBeTruthy();
    pickAll(["DH0000018"]);
    expect(await screen.findByRole("complementary", { name: "DH0000016" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
    // Đang chọn nhiều mà bấm mã một đơn: chỉ làm đơn đó.
    pickAll(["DH0000018"]);
    expect(within(bar()).getByText("2 đơn đã chọn")).toBeTruthy();
    fireEvent.click(within(rowOf(/DH0000017/)).getByRole("button", { name: "DH0000017" }));
    expect(await screen.findByRole("complementary", { name: "DH0000017" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
  });

  it("ca 12: tab chỉ để xem (Đang chuyển, Tất cả) không có ô tích; bấm dòng vẫn mở khung xem", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    for (const tab of [/Đang chuyển/, /^Tất cả/]) {
      fireEvent.click(screen.getByRole("tab", { name: tab }));
      await waitFor(() => {
        expect(within(table()).queryAllByRole("checkbox")).toHaveLength(0);
      });
    }
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "DH0001236" }));
    expect(await screen.findByRole("complementary", { name: "DH0001236" })).toBeTruthy();
  });
});

describe("Danh sách đơn: chọn nhiều đơn (ux-1212, Task 693)", () => {
  it("ca 10, 1, 2: tab Xác nhận chọn 3 đơn: 'Xác nhận 2/3', ⋯ chỉ có 'Giao cho…'; bấm là gửi đúng 2 đơn, không hỏi", async () => {
    fake.grants = grantsOf("order.confirm", "order.update", "fulfillment.print", "fulfillment.pack");
    mixedConfirm();
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000018/ });
    pickAll(["DH0000018", "DH0000017", "DH0000016"]);
    expect(within(bar()).getByText("3 đơn đã chọn")).toBeTruthy();
    expect(within(bar()).getByRole("button", { name: "Xác nhận 2/3" }).className).toContain("ui-btn-primary");
    expect(within(bar()).queryByRole("button", { name: /In nhãn|Đã đóng gói|Gửi SPX/ })).toBeNull();
    expect(bar().querySelector(".ui-btn-why")).toBeNull();
    expect(moreItems(3)).toEqual(["Giao cho…"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(within(bar()).getByRole("button", { name: "Xác nhận 2/3" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => {
      expect(confirmWrites()).toHaveLength(2);
    });
    expect(confirmWrites().map((w) => w.path)).toEqual([
      `/api/v1/orders/${O1}/confirm`,
      `/api/v1/orders/${O4}/confirm`,
    ]);
    expect(confirmWrites().map((w) => w.body)).toEqual([{ version: 7 }, { version: 2 }]);
    expect(confirmWrites()[0]?.key).not.toBe(confirmWrites()[1]?.key);
    expect(await screen.findByText(/Đã xác nhận 2 đơn\./)).toBeTruthy();
  });

  /** Chọn DH0000018 (xác nhận được) và DH0000016 (máy chủ trả 409). */
  async function pickOneConflict() {
    fake.grants = grantsOf("order.confirm");
    mixedConfirm();
    fake.replies = [
      { status: 200, body: order({ id: O1, status: "confirmed", label: "confirmed" }) },
      { status: 409, body: { error: "version_conflict", request_id: "r1" } },
    ];
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000018/ });
    pickAll(["DH0000018", "DH0000016"]);
  }

  /** Mở tab Đóng gói (mở sẵn ô đầu còn đơn), chọn ô con `step` rồi chọn các đơn có mã trong `codes`. */
  async function pickInPackTab(codes: string[], step = "Chưa gửi hãng") {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000011/ });
    fireEvent.click(await screen.findByRole("tab", { name: /Đóng gói/ }));
    fireEvent.click(await within(steps()).findByRole("button", { name: new RegExp(`^${step}`) }));
    await screen.findByRole("row", { name: new RegExp(must(codes[0])) });
    pickAll(codes);
  }

  /** Hộp "Gửi SPX 2 đơn?" đã báo đủ phí thì bấm "Gửi 2 đơn". */
  async function sendTwo(dlg: HTMLElement) {
    await within(dlg).findByText("64.000 đ");
    fireEvent.click(within(dlg).getByRole("button", { name: "Gửi 2 đơn" }));
  }

  it("ca 3: 1 đơn bị máy chủ từ chối (409): tóm tắt + mã kèm lý do; không có chữ 'tải lại'; còn đúng đơn lỗi → mở đơn đó ở khung", async () => {
    await pickOneConflict();
    const before = fake.listCalls.length;
    fireEvent.click(within(bar()).getByRole("button", { name: "Xác nhận" }));
    const res = await screen.findByText(/Đã xác nhận 1 đơn\./);
    const box = res.closest<HTMLElement>(".ui-bres");
    expect(box?.textContent).toContain("1 đơn chưa làm được.");
    expect(within(must(box)).getAllByRole("listitem")).toHaveLength(1);
    expect(document.body.textContent.toLowerCase()).not.toContain("tải lại");
    await waitFor(() => {
      expect(fake.listCalls.length).toBeGreaterThan(before);
    });
    // Còn một đơn (đơn lỗi) thì làm tiếp ở khung, không còn thanh chọn nhiều.
    expect(await screen.findByRole("complementary", { name: "DH0000016" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
    fireEvent.click(within(must(box)).getByRole("button", { name: "DH0000016" }));
    expect(await screen.findByRole("complementary", { name: "DH0000016" })).toBeTruthy();
  });

  it("ca 3: mã đơn trong khung kết quả mở được cả khi đơn đã rời danh sách đang xem", async () => {
    await pickOneConflict();
    // Lần tải lại sau khi làm: đơn lỗi không còn trong danh sách (vd. đổi ở chỗ khác, hết thuộc tab).
    fake.list = fake.list.filter((r) => r.code !== "DH0000016");
    fireEvent.click(within(bar()).getByRole("button", { name: "Xác nhận" }));
    const box = (await screen.findByText(/Đã xác nhận 1 đơn\./)).closest<HTMLElement>(".ui-bres");
    await waitFor(() => {
      expect(screen.queryByRole("row", { name: /DH0000016/ })).toBeNull();
    });
    fireEvent.click(within(must(box)).getByRole("button", { name: "DH0000016" }));
    const panel = await screen.findByRole("complementary", { name: "DH0000016" });
    expect(panel.textContent).toContain("Đã rời");
  });

  it("ca 1, 11: tab Đóng gói có 3 ô con có số, mở sẵn ô đầu còn đơn; mỗi ô lọc packStep; chip theo việc của ô", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000011/ });
    fireEvent.click(screen.getByRole("tab", { name: /Đóng gói/ }));
    const g = await screen.findByRole("group", { name: "Bước trong nhóm Đóng gói" });
    expect(
      within(g)
        .getAllByRole("button")
        .map((b) => b.textContent.trim()),
    ).toEqual(["Chưa gửi hãng 2", "Chờ đóng gói 2", "Chờ SPX lấy 2"]);
    expect(
      within(g)
        .getByRole("button", { name: /^Chưa gửi hãng/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("packStep")).toBe("to_send");
    });
    expect(fake.listCalls.at(-1)?.getAll("label")).toEqual([]);
    expect(within(await screen.findByRole("row", { name: /DH0000010/ })).getByText("Cần gửi lại")).toBeTruthy();
    expect(screen.queryByRole("row", { name: /DH0000009/ })).toBeNull();
    fireEvent.click(within(g).getByRole("button", { name: /^Chờ đóng gói/ }));
    expect(within(await screen.findByRole("row", { name: /DH0000009/ })).getByText("Chưa in nhãn")).toBeTruthy();
    expect(within(rowOf(/DH0000008/)).getByText("Đã in nhãn")).toBeTruthy();
    expect(fake.listCalls.at(-1)?.get("packStep")).toBe("to_pack");
    // ca 6: lọc "Chưa in nhãn 1" chỉ còn đơn chưa in.
    fireEvent.click(within(g).getByRole("button", { name: /^Chưa in nhãn/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("labelPrinted")).toBe("false");
    });
    await waitFor(() => {
      expect(screen.queryByRole("row", { name: /DH0000008/ })).toBeNull();
    });
    fireEvent.click(within(g).getByRole("button", { name: /^Chờ SPX lấy/ }));
    expect(within(await screen.findByRole("row", { name: /DH0000007/ })).getByText("Đã đóng gói")).toBeTruthy();
    expect(fake.listCalls.at(-1)?.get("labelPrinted")).toBeNull();
  });

  it("ca 11: Chưa gửi hãng: nút chính 'Gửi SPX', ⋯ Giao cho…; không In nhãn, Đã đóng gói, Hủy vận đơn", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    await pickInPackTab(["DH0000011", "DH0000010"]);
    expect(barButtons()).toEqual(["⋯", "Bỏ chọn", "Gửi SPX"]);
    expect(within(bar()).getByRole("button", { name: "Gửi SPX" }).className).toContain("ui-btn-primary");
    expect(moreItems(2)).toEqual(["Giao cho…"]);
  });

  it("ca 11: Chờ đóng gói: 'In nhãn' và 'Đã đóng gói' (nút chính); ⋯ In phiếu nhặt, Giao cho…, Hủy vận đơn", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    await pickInPackTab(["DH0000009", "DH0000008"], "Chờ đóng gói");
    expect(within(bar()).getByRole("button", { name: "In nhãn" })).toBeTruthy();
    expect(within(bar()).getByRole("button", { name: "Đã đóng gói" }).className).toContain("ui-btn-primary");
    expect(within(bar()).queryByRole("button", { name: /Gửi SPX/ })).toBeNull();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    expect(moreItems(2)).toEqual(["In phiếu nhặt", "Giao cho…", "Hủy vận đơn"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "In phiếu nhặt" }));
    expect(open).toHaveBeenCalledWith(
      `/warehouse/picking-list?shipmentIds=${SHIP_C}&shipmentIds=${SHIP_D}`,
      "_blank",
      "noopener",
    );
    open.mockRestore();
  });

  it("ca 11: Chờ SPX lấy: không nút chính; ⋯ In lại nhãn, Giao cho…, Hủy vận đơn; In lại gửi cả vận đơn đã gói", async () => {
    stubDialog();
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    await pickInPackTab(["DH0000007", "DH0000006"], "Chờ SPX lấy");
    expect(barButtons()).toEqual(["⋯", "Bỏ chọn"]);
    expect(moreItems(2)).toEqual(["In lại nhãn", "Giao cho…", "Hủy vận đơn"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "In lại nhãn" }));
    expect(await onlyWrite(fake, "/api/v1/label-batches")).toEqual({ shipmentIds: [SHIP_E, SHIP_F] });
  });

  /** Ô Chờ đóng gói: chọn DH…09, DH…08, ⋯ Hủy vận đơn; trả hộp "Hủy 2 vận đơn?". */
  async function openCancelTwo() {
    await pickInPackTab(["DH0000009", "DH0000008"], "Chờ đóng gói");
    moreItems(2);
    fireEvent.click(screen.getByRole("menuitem", { name: "Hủy vận đơn" }));
    return screen.findByRole("dialog", { name: "Hủy 2 vận đơn?" });
  }

  it("ca 13: hủy 2 vận đơn: hỏi lại một lần, ghi mã đơn, bắt buộc lý do; mỗi vận đơn một lần gọi; báo về Chưa gửi hãng", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    const dlg = await openCancelTwo();
    expect(dlg.textContent).toContain("DH0000009, DH0000008");
    expect(dlg.textContent).toContain("Chưa gửi hãng");
    const go = within(dlg).getByRole("button", { name: "Hủy 2 vận đơn" });
    fireEvent.click(go);
    expect(fake.writes.filter((w) => w.path.endsWith("/cancel"))).toHaveLength(0);
    changeValue(within(dlg).getByRole("textbox", { name: "Lý do" }), "Gửi nhầm");
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy 2 vận đơn" }));
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path.endsWith("/cancel"))).toHaveLength(2);
    });
    const cancels = fake.writes.filter((w) => w.path.endsWith("/cancel"));
    expect(cancels.map((w) => w.path)).toEqual([
      `/api/v1/shipments/${SHIP_C}/cancel`,
      `/api/v1/shipments/${SHIP_D}/cancel`,
    ]);
    expect(cancels[0]?.body).toEqual({ reason: "Gửi nhầm" });
    expect(cancels[0]?.key).not.toBe(cancels[1]?.key);
    // Máy giả trả "cancel_requested": chỉ là yêu cầu hủy chờ hãng, không báo "Đã hủy".
    expect(
      await screen.findByText(/Đã gửi yêu cầu hủy 2 vận đơn, chờ hãng xác nhận rồi đơn mới về "Chưa gửi hãng"\./),
    ).toBeTruthy();
    expect(screen.queryByText(/Đã hủy 2 vận đơn/)).toBeNull();
  });

  /** Người gửi hàng hủy 2 vận đơn đã chọn với lý do "Gửi nhầm"; `replies` là trả lời của hãng cho từng vận đơn. */
  const cancelTwoWith = async (replies: typeof fake.replies) => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    fake.replies = replies;
    const dlg = await openCancelTwo();
    changeValue(within(dlg).getByRole("textbox", { name: "Lý do" }), "Gửi nhầm");
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy 2 vận đơn" }));
  };

  it("ca 13: hãng xác nhận hủy ngay → 'Đã hủy n vận đơn, đơn về Chưa gửi hãng'", async () => {
    await cancelTwoWith([
      { status: 200, body: spxShipment({ id: SHIP_C, status: "cancelled" }) },
      { status: 200, body: spxShipment({ id: SHIP_D, status: "cancelled" }) },
    ]);
    expect(await screen.findByText(/Đã hủy 2 vận đơn, đơn về "Chưa gửi hãng" để gửi lại\./)).toBeTruthy();
  });

  it("dòng có vận đơn đang chờ hãng hủy hiện chip 'Chờ hãng hủy'", async () => {
    packTab();
    fake.list = fake.list.map((o) =>
      o.id === O1 ? { ...o, shipment: waiting(SHIP_C, { status: "cancel_requested" as const }) } : o,
    );
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0000011/ });
    fireEvent.click(screen.getByRole("tab", { name: /Đóng gói/ }));
    expect(within(await screen.findByRole("row", { name: /DH0000011/ })).getByText("Chờ hãng hủy")).toBeTruthy();
  });

  it("ca 10 (Gửi SPX): hỏi lại từng đơn + phí, tổng phí ước; Thôi không gửi; 'Gửi 2 đơn' gửi lần lượt", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    await pickInPackTab(["DH0000011", "DH0000010"]);
    fireEvent.click(within(bar()).getByRole("button", { name: "Gửi SPX" }));
    let dlg = await screen.findByRole("dialog", { name: "Gửi SPX 2 đơn?" });
    await within(dlg).findByText("64.000 đ");
    expect(within(dlg).getByText("DH0000011")).toBeTruthy();
    expect(within(dlg).getByText("DH0000010")).toBeTruthy();
    expect(within(dlg).getAllByText("32.000 đ")).toHaveLength(2);
    expect(within(dlg).getByText("Tổng phí ước")).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "Thôi" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Gửi SPX 2 đơn?" })).toBeNull();
    });
    expect(fake.writes.filter((w) => w.path.endsWith("/shipments"))).toHaveLength(0);

    fireEvent.click(within(bar()).getByRole("button", { name: "Gửi SPX" }));
    dlg = await screen.findByRole("dialog", { name: "Gửi SPX 2 đơn?" });
    await sendTwo(dlg);
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path.endsWith("/shipments"))).toHaveLength(2);
    });
    const ships = fake.writes.filter((w) => w.path.endsWith("/shipments"));
    expect(ships.map((w) => w.path)).toEqual([`/api/v1/orders/${O1}/shipments`, `/api/v1/orders/${O2}/shipments`]);
    expect(ships[0]?.body).toMatchObject({ carrierAccountId: A_SPX, quoteId: spxQuote().quoteId });
    expect(ships[0]?.key).not.toBe(ships[1]?.key);
    expect(await screen.findByText(/Đã gửi SPX 2 đơn\./)).toBeTruthy();
  });

  it("ca 14 (SPX không trả lời một đơn): khung kết quả ghi 'chưa rõ kết quả, CRM đang tra lại'; không tự gửi lại", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    fake.replies = [
      { status: 202, body: spxShipment({ orderId: O1, status: "creating", createState: "unknown" }) },
      { status: 202, body: spxShipment({ orderId: O2, status: "creating", createState: "pending" }) },
    ];
    await pickInPackTab(["DH0000011", "DH0000010"]);
    fireEvent.click(within(bar()).getByRole("button", { name: "Gửi SPX" }));
    const dlg = await screen.findByRole("dialog", { name: "Gửi SPX 2 đơn?" });
    await sendTwo(dlg);
    const res = (await screen.findByText(/Đã gửi SPX 1 đơn\./)).closest<HTMLElement>(".ui-bres");
    expect(res?.textContent).toContain("1 đơn chưa rõ kết quả.");
    expect(res?.textContent).toContain(
      "SPX chưa trả lời. CRM đang tra lại, không tự gửi lần nữa để tránh trùng vận đơn.",
    );
    expect(within(must(res)).getByRole("button", { name: "DH0000011" })).toBeTruthy();
    expect(fake.writes.filter((w) => w.path.endsWith("/shipments"))).toHaveLength(2);
  });

  it("ca 14 (SPX từ chối một đơn thiếu địa chỉ): khung kết quả ghi lý do, nút mã đơn; đơn ở lại Chưa gửi hãng", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    fake.replies = [
      { status: 201, body: spxShipment({ orderId: O1, status: "awaiting_pickup" }) },
      { status: 422, body: { error: "address_incomplete", request_id: "r1" } },
    ];
    await pickInPackTab(["DH0000011", "DH0000010"]);
    fireEvent.click(within(bar()).getByRole("button", { name: "Gửi SPX" }));
    await sendTwo(await screen.findByRole("dialog", { name: "Gửi SPX 2 đơn?" }));
    const res = (await screen.findByText(/Đã gửi SPX 1 đơn\./)).closest<HTMLElement>(".ui-bres");
    expect(res?.textContent).toContain("1 đơn chưa làm được.");
    expect(res?.textContent).toContain("Địa chỉ giao chưa đủ tỉnh, xã, số nhà");
    expect(within(must(res)).getByRole("button", { name: "DH0000010" })).toBeTruthy();
    expect(fake.listCalls.at(-1)?.get("packStep")).toBe("to_send");
    expect(within(table()).getByRole("row", { name: /DH0000010/ })).toBeTruthy();
  });

  it("ca 15 (hủy vận đơn khi hãng đã lấy hàng): báo lý do, không đếm vào đã hủy hay đã gửi yêu cầu hủy", async () => {
    await cancelTwoWith([
      { status: 200, body: spxShipment({ id: SHIP_C, status: "cancelled" }) },
      { status: 409, body: { error: "shipment_not_cancellable", request_id: "r1" } },
    ]);
    const res = (await screen.findByText(/Đã hủy 1 vận đơn/)).closest<HTMLElement>(".ui-bres");
    expect(res?.textContent).toContain("Hãng đã lấy hàng, không hủy được vận đơn. Chờ hãng chuyển hoàn");
    expect(within(must(res)).getByRole("button", { name: "DH0000008" })).toBeTruthy();
    expect(res?.textContent).not.toContain("Đã gửi yêu cầu hủy");
  });

  it("ca 15 (Đã đóng gói nhiều đơn): hỏi lại 'Đánh dấu 2 đơn đã đóng gói?' rồi gửi một lần; xong thì bỏ chọn", async () => {
    fake.grants = grantsOf(...SHIPPER);
    packTab();
    await pickInPackTab(["DH0000009", "DH0000008"], "Chờ đóng gói");
    fireEvent.click(within(bar()).getByRole("button", { name: "Đã đóng gói" }));
    const ask = await screen.findByRole("alertdialog", { name: "Đánh dấu 2 đơn đã đóng gói?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Đánh dấu 2 đơn" }));
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path === "/api/v1/orders/packing")).toHaveLength(1);
    });
    expect(fake.writes.find((w) => w.path === "/api/v1/orders/packing")?.body).toEqual({
      orderIds: [O3, O4],
      to: "packed",
    });
    expect(await screen.findByText(/Đã đánh dấu 2 đơn đã đóng gói\./)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
  });

  it("ca 18: không có quyền xác nhận, gửi hãng, in, đóng gói, sửa, hủy: thanh chỉ còn số đã chọn và Bỏ chọn", async () => {
    packTab();
    await pickInPackTab(["DH0000009", "DH0000008"], "Chờ đóng gói");
    expect(barButtons()).toEqual(["Bỏ chọn"]);
    fireEvent.click(within(bar()).getByRole("button", { name: "Bỏ chọn" }));
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
  });

  it("Giao cho… (⋯) đổi người phụ trách của các đơn đã chọn bằng version đã đọc", async () => {
    fake.grants = grantsOf("order.confirm", "order.update");
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    pickAll(["DH0001236", "DH0001235"]);
    moreItems(2);
    fireEvent.click(screen.getByRole("menuitem", { name: "Giao cho…" }));
    const dlg = await screen.findByRole("dialog", { name: "Giao cho" });
    changeValue(within(dlg).getByRole("combobox", { name: "Người phụ trách" }), ME);
    fireEvent.click(within(dlg).getByRole("button", { name: "Giao 2 đơn" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(2);
    });
    expect(fake.writes.every((w) => w.method === "PATCH")).toBe(true);
    expect(fake.writes.map((w) => w.body.version)).toEqual([7, 4]);
    expect(fake.writes[0]?.body).toHaveProperty("careBy");
  });
});

describe("Danh sách đơn: khung làm việc bên phải (HV15, ux-1212)", () => {
  it("ca 4: bấm mã đơn mở khung ghim bên phải (không phủ danh sách), dòng đó tô nền; danh sách ẩn cột Món, Phụ trách, Lúc", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(within(table()).getByRole("columnheader", { name: "Món" })).toBeTruthy();
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "DH0001236" }));
    const panel = await screen.findByRole("complementary", { name: "DH0001236" });
    expect(await within(panel).findByText(LONG_COMPANY)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(table()).toBeTruthy();
    expect(rowOf(/DH0001236/).className).toContain("is-open");
    // Chủ shop 12/12: đơn đang mở được tích; chưa chọn tay thì không hiện thanh chọn nhiều.
    expect(isChecked(within(rowOf(/DH0001236/)).getByRole("checkbox"))).toBe(true);
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
    for (const h of ["Món", "Phụ trách", "Lúc"]) {
      expect(within(table()).queryByRole("columnheader", { name: h })).toBeNull();
    }
    expect(within(table()).getByRole("columnheader", { name: "Thu khách" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Danh sách" }));
    await waitFor(() => {
      expect(screen.queryByRole("complementary", { name: "DH0001236" })).toBeNull();
    });
    expect(within(table()).getByRole("columnheader", { name: "Món" })).toBeTruthy();
  });

  it("D3: bấm vào bất kỳ chỗ nào trên dòng (trừ ⋯) mở khung", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(within(rowOf(/DH0001236/)).getByText("0987 654 321"));
    expect(await screen.findByRole("complementary", { name: "DH0001236" })).toBeTruthy();
    cleanup();
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "Thao tác DH0001236" }));
    expect(screen.queryByRole("complementary", { name: "DH0001236" })).toBeNull();
  });

  it("D4: đơn chờ duyệt giảm giá, người có quyền duyệt thấy 'Duyệt giảm giá và xác nhận'; ⋯ của khung có 'Mở trang đầy đủ'", async () => {
    fake.grants = grantsOf("order.confirm", "order.discount.approve");
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001235/ });
    fireEvent.click(within(rowOf(/DH0001235/)).getByRole("button", { name: "DH0001235" }));
    const panel = await screen.findByRole("complementary", { name: "DH0001235" });
    expect(await within(panel).findByRole("button", { name: "Duyệt giảm giá và xác nhận" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Thao tác khác DH0001235" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Mở trang đầy đủ" }));
    expect(await screen.findByRole("heading", { name: /DH0001235/ })).toBeTruthy();
  });

  it("dòng: nút Xem nhanh; ⋯ có Mở trang đầy đủ", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(within(rowOf(/DH0001236/)).getByRole("button", { name: "Xem nhanh" })).toBeTruthy();
    fireEvent.click(within(rowOf(/DH0001236/)).getByRole("button", { name: "Thao tác DH0001236" }));
    expect(screen.getByRole("menuitem", { name: "Mở trang đầy đủ" })).toBeTruthy();
  });
});
