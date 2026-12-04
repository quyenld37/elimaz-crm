// @vitest-environment jsdom
// Danh sách khách (mockup docs/mockups/m2/khach-danh-sach.html trạng thái A–C; HV26). Kế hoạch M2 Task M2-29, Step 1:
// tìm "5678" hiện cả hai khách có đuôi đó.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  C1,
  C2,
  C3,
  COUNTS,
  LONG_COMPANY,
  T1,
  T2,
  T3,
  grantsOf,
  freshFake,
  cleanupKhach,
  openTool,
  submitAddCustomer,
  nth,
  listItem,
  renderAt,
  type Fake,
} from "./khachTestkit";

let fake: Fake;
beforeEach(() => {
  fake = freshFake();
  fake.list = [
    listItem(),
    listItem({ id: C2, code: "KH000877", fullName: LONG_COMPANY, phones: ["+84903111222"] }),
    listItem({
      id: C3,
      code: "KH004410",
      fullName: "Lê Hà My",
      phones: ["+84355125678"],
      stats: { orderCount: 1, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 },
    }),
    listItem({
      id: "0195f3b2-0000-7000-8000-00000000c004",
      code: "KH004511",
      fullName: "Mai (fb)",
      phones: [],
      stats: { orderCount: 0, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 },
    }),
  ];
});
afterEach(cleanupKhach);

const tool = openTool;
const statusSelect = async () => screen.findByRole("combobox", { name: "Trạng thái" });
/** Chọn "Đã xóa" ở ô lọc Trạng thái (điểm 3: trước là nút "Đã xóa"). */
const openDeletedView = async () => {
  fireEvent.change(await statusSelect(), { target: { value: "deleted" } });
};

const search = () => screen.getByRole("searchbox", { name: "Tìm khách" });
const searchFor = async (q: string) => {
  fireEvent.change(search(), { target: { value: q } });
  await waitFor(() => {
    expect(fake.listCalls.at(-1)?.get("q")).toBe(q);
  });
};

/** Mở tab Đã xóa, bấm Khôi phục dòng "Nguyễn Văn Cũ" và trả dòng đó. */
async function restoreFirstDeleted() {
  renderAt("/khach");
  await openDeletedView();
  const row = await screen.findByRole("row", { name: /Nguyễn Văn Cũ/ });
  fireEvent.click(within(row).getByRole("button", { name: "Khôi phục" }));
  return row;
}

describe("Danh sách khách", () => {
  // Task 675: chữ viết tắt bỏ từ bắt đầu bằng ký hiệu ("(fb)"), trước ra "M(".
  it("ảnh chữ viết tắt: 'Mai (fb)' → M, 'Lê Hà My' → HM", async () => {
    renderAt("/khach");
    const mai = await screen.findByRole("row", { name: /KH004511/ });
    expect(within(mai).getByRole("img", { name: "Mai (fb)" }).textContent).toBe("M");
    const my = screen.getByRole("row", { name: /KH004410/ });
    expect(within(my).getByRole("img", { name: "Lê Hà My" }).textContent).toBe("HM");
  });

  it("khách mới nhất: mã, SĐT đủ, số đơn, đã chi, mua gần nhất; khách chưa có SĐT ghi Chưa có", async () => {
    renderAt("/khach");
    const row = await screen.findByRole("row", { name: /KH000231/ });
    expect(within(row).getByRole("link", { name: "Trần Thị Thu Hà" }).getAttribute("href")).toBe(`/khach/${C1}`);
    expect(within(row).getByText("KH000231")).toBeTruthy();
    expect(within(row).getByText("0912 345 678")).toBeTruthy();
    expect(within(row).getByText("12")).toBeTruthy();
    expect(within(row).getByText("8.450.000 ₫")).toBeTruthy();
    expect(within(row).getByText("18/11")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /KH000877/ })).getByText(LONG_COMPANY)).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /KH004511/ })).getByText("Chưa có")).toBeTruthy();
    expect(fake.listCalls[0]?.get("q")).toBeNull();
  });

  it('tìm "5678" hiện cả hai khách có đuôi đó, đuôi số được đánh dấu, cột Khớp theo', async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    await searchFor("5678");
    const rows = await screen.findAllByRole("row", { name: /Đuôi SĐT/ });
    expect(rows).toHaveLength(2);
    expect(within(nth(rows, 0)).getByText("Trần Thị Thu Hà")).toBeTruthy();
    expect(within(nth(rows, 1)).getByText("Lê Hà My")).toBeTruthy();
    const marks = screen.getAllByText("5 678", { selector: "mark" });
    expect(marks).toHaveLength(2);
    expect(screen.queryByText(LONG_COMPANY)).toBeNull();
  });

  it("gõ 3 số: nhắc gõ ít nhất 4 số cuối, không gọi tìm", async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    const before = fake.listCalls.length;
    fireEvent.change(search(), { target: { value: "567" } });
    expect(await screen.findByText("Gõ ít nhất 4 số cuối")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 400));
    expect(fake.listCalls.length).toBe(before);
  });

  it("tìm không ra: câu báo có chữ đã gõ và gợi ý tìm bằng 4 số cuối", async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    fireEvent.change(search(), { target: { value: "nguyen thao vy" } });
    expect(await screen.findByText(/Không tìm thấy "nguyen thao vy"/)).toBeTruthy();
  });

  it("chưa có khách nào: trang trống có lời nhắc", async () => {
    fake.list = [];
    renderAt("/khach");
    expect(await screen.findByRole("heading", { name: "Chưa có khách nào" })).toBeTruthy();
  });

  it("lọc nhãn gửi tagId", async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    fireEvent.change(await screen.findByRole("combobox", { name: "Nhãn" }), { target: { value: T3 } });
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("tagId")).toBe(T3);
    });
  });

  it("chỉ người có quyền thấy mục Nhãn, Nhập Excel trong Công cụ và nút Thêm khách", async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    expect(screen.queryByRole("button", { name: "Công cụ" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Thêm khách" })).toBeNull();
    cleanup();
    fake.grants = grantsOf("customer.write", "customer.tags.manage", "customer.import", "files.upload");
    renderAt("/khach");
    fireEvent.click(await screen.findByRole("button", { name: "Công cụ" }));
    expect(screen.getByRole("menuitem", { name: "Nhãn khách" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Nhập Excel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Thêm khách" })).toBeTruthy();
  });

  it("thêm khách: gửi tên và SĐT đã làm sạch kèm khóa; SĐT đã thuộc khách khác → liên kết tới khách đó", async () => {
    fake.grants = grantsOf("customer.write");
    fake.replies.push({ status: 409, body: { error: "identity_taken", request_id: "r", ownerId: C2 } });
    renderAt("/khach");
    const dlg = await submitAddCustomer("Ngô Lan", "SĐT", "0903 111 222");
    expect(await within(dlg).findByRole("link", { name: "Mở hồ sơ khách đó" })).toBeTruthy();
    expect(within(dlg).getByRole("link", { name: "Mở hồ sơ khách đó" }).getAttribute("href")).toBe(`/khach/${C2}`);
    const w = fake.writes.at(-1);
    expect(w?.path).toBe("/api/v1/customers");
    expect(w?.key).not.toBeNull();
    expect(w?.body).toEqual({ fullName: "Ngô Lan", phone: "0903111222" });
  });
});

describe("Nhóm khách (Task 573, HV19; mockup man-chinh mục 7)", () => {
  const tabNames = () => screen.getAllByRole("tab").map((x) => x.textContent);

  it("thẻ nhóm theo thứ tự Nhanh, có số đếm; Hay hoàn hiện khi shop có nhãn; số lấy từ countCustomers", async () => {
    renderAt("/khach");
    await screen.findByRole("tab", { name: /Mua nhiều/ });
    await waitFor(() => {
      expect(tabNames()).toEqual([
        "Tất cả 99+",
        "Phổ thông 99+",
        "Mua thường xuyên 99+",
        "Mua nhiều 55",
        "Lâu không mua 99+",
        "Tiềm năng 99+",
        "Hay hoàn 27",
      ]);
    });
    expect(screen.getByRole("tab", { name: /Tất cả/ }).getAttribute("aria-selected")).toBe("true");
    // Số lớn hiện 99+, số thật ở title (huy hiệu Count).
    expect(screen.getByTitle("4511")).toBeTruthy();
    expect(screen.getByTitle("1204")).toBeTruthy();
  });

  it("bấm một nhóm gửi segment; câu giải thích dùng ngưỡng của shop; Tất cả bỏ segment", async () => {
    fake.counts = { ...COUNTS, thresholds: { frequentMinDelivered: 4, bigSpendMin: 8_000_000, lapsedDays: 60 } };
    renderAt("/khach");
    fireEvent.click(await screen.findByRole("tab", { name: /Lâu không mua/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("segment")).toBe("lapsed");
    });
    expect(await screen.findByText("Đã mua, đơn gần nhất cách đây hơn 60 ngày.")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Mua nhiều/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("segment")).toBe("big_spender");
    });
    expect(screen.getByText(/Đã chi từ 8\.000\.000 ₫/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Tất cả/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("segment")).toBeNull();
    });
  });

  it("thẻ Hay hoàn lọc theo nhãn Hay hoàn; shop không có nhãn đó thì không có thẻ", async () => {
    renderAt("/khach");
    fireEvent.click(await screen.findByRole("tab", { name: /Hay hoàn/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("tagId")).toBe(T2);
    });
    expect(fake.listCalls.at(-1)?.get("segment")).toBeNull();
    cleanup();
    fake.tags = fake.tags.filter((x) => x.id !== T2);
    renderAt("/khach");
    await screen.findByRole("tab", { name: /Tiềm năng/ });
    expect(screen.queryByRole("tab", { name: /Hay hoàn/ })).toBeNull();
  });

  it("đang tìm: các nhóm bị khóa và không gửi segment (máy chủ không cho nhóm đi cùng chuỗi tìm)", async () => {
    renderAt("/khach");
    fireEvent.click(await screen.findByRole("tab", { name: /Mua thường xuyên/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("segment")).toBe("frequent");
    });
    await searchFor("5678");
    expect(fake.listCalls.at(-1)?.get("segment")).toBeNull();
    expect(screen.getByRole("tab", { name: /Mua nhiều/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/Đang tìm trong mọi khách/)).toBeTruthy();
  });

  it("nút Ngưỡng nhóm chỉ hiện với order.settings.manage; lưu gửi ba ngưỡng kèm version và khóa", async () => {
    renderAt("/khach");
    await screen.findByRole("tab", { name: /Tất cả/ });
    expect(screen.queryByRole("button", { name: "Công cụ" })).toBeNull();
    cleanup();
    fake.grants = grantsOf("order.settings.manage");
    fake.segmentSettings = { frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90, version: 2 };
    renderAt("/khach");
    await tool("Ngưỡng nhóm");
    const dlg = await screen.findByRole("dialog", { name: "Ngưỡng nhóm khách" });
    const freq = await within(dlg).findByLabelText(/Mua thường xuyên/);
    await waitFor(() => {
      expect((freq as HTMLInputElement).value).toBe("3");
    });
    fireEvent.change(freq, { target: { value: "5" } });
    fireEvent.change(within(dlg).getByLabelText(/Mua nhiều/), { target: { value: "8000000" } });
    fireEvent.change(within(dlg).getByLabelText(/Lâu không mua/), { target: { value: "120" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu ngưỡng" }));
    await waitFor(() => {
      expect(fake.writes.length).toBe(1);
    });
    const w = fake.writes[0];
    expect(w?.method).toBe("PUT");
    expect(w?.path).toBe("/api/v1/customer-segment-settings");
    expect(w?.key).not.toBeNull();
    expect(w?.body).toEqual({ frequentMinDelivered: 5, bigSpendMin: 8_000_000, lapsedDays: 120, version: 2 });
  });

  it("ngưỡng ngoài khoảng khóa nút Lưu và nói vì sao; máy chủ báo version_conflict thì hộp vẫn mở với câu báo", async () => {
    fake.grants = grantsOf("order.settings.manage");
    fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "r" } });
    renderAt("/khach");
    await tool("Ngưỡng nhóm");
    const dlg = await screen.findByRole("dialog", { name: "Ngưỡng nhóm khách" });
    const lapsed = await within(dlg).findByLabelText(/Lâu không mua/);
    await waitFor(() => {
      expect((lapsed as HTMLInputElement).value).toBe("90");
    });
    fireEvent.change(lapsed, { target: { value: "4000" } });
    expect(within(dlg).getByRole("button", { name: "Lưu ngưỡng" }).hasAttribute("disabled")).toBe(true);
    expect(within(dlg).getByText("Nhập ngưỡng trong khoảng cho phép")).toBeTruthy();
    fireEvent.change(lapsed, { target: { value: "100" } });
    // Người khác đã đổi ngưỡng: sau 409 hộp tải bản mới (version 7), giữ số đang gõ.
    fake.segmentSettings = { ...fake.segmentSettings, bigSpendMin: 6_000_000, version: 7 };
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu ngưỡng" }));
    await waitFor(() => {
      expect(fake.writes.length).toBe(1);
    });
    expect(await within(dlg).findByText(/đã đổi|tải lại/i)).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Ngưỡng nhóm khách" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu ngưỡng" }));
    await waitFor(() => {
      expect(fake.writes.length).toBe(2);
    });
    expect(fake.writes[1]?.body).toMatchObject({ lapsedDays: 100, version: 7 });
  });
});

describe("Danh sách khách: bổ sung sau review Task 595", () => {
  it("cột Nhận / hoàn: số giao xong, hoàn và tỷ lệ; khách chưa có đơn xong ghi —", async () => {
    renderAt("/khach");
    const row = await screen.findByRole("row", { name: /KH000231/ });
    expect(within(row).getByText(/^Nhận \d+ · hoàn \d+ \(/)).toBeTruthy();
    expect(within(screen.getByRole("columnheader", { name: "Nhận / hoàn" })).getByText("Nhận / hoàn")).toBeTruthy();
  });

  it("tìm rồi qua thẻ Đã xóa rồi quay lại: chữ tìm bị bỏ cả ở ô lẫn ở danh sách (không lọc ngầm)", async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    await searchFor("5678");
    await openDeletedView();
    await screen.findByText("Chưa có khách nào trong Đã xóa");
    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));
    await screen.findByRole("row", { name: /KH000231/ });
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("q")).toBeNull();
    });
    expect((search() as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("tab", { name: /Mua nhiều/ }).hasAttribute("disabled")).toBe(false);
  });
});

describe("Cột Nhãn và số đếm (Task 600, mockup man-chinh mục 7)", () => {
  it("chip theo nhóm suy từ số liệu; Hay hoàn đỏ; chưa có đơn là Tiềm năng", async () => {
    fake.list = [
      listItem({ stats: { ...listItem().stats, returnRateBp: 2500 } }),
      listItem({
        id: C3,
        code: "KH000999",
        fullName: "Mai (fb)",
        phones: [],
        stats: { orderCount: 0, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 },
      }),
    ];
    renderAt("/khach");
    expect(await screen.findByRole("columnheader", { name: "Nhãn" })).toBeTruthy();
    const hay = await screen.findByRole("row", { name: /KH000231/ });
    await waitFor(() => {
      expect(within(hay).getByText("Hay hoàn")).toBeTruthy();
    });
    const rows = screen.getAllByRole("row");
    expect(
      within(
        nth(
          rows.filter((r) => r.textContent.includes("KH000999")),
          0,
        ),
      ).getByText("Tiềm năng"),
    ).toBeTruthy();
  });

  it("countCustomers lỗi: báo nhẹ, danh sách vẫn dùng được", async () => {
    fake.failReads = [/customers\/counts/];
    renderAt("/khach");
    expect(await screen.findByText(/Chưa tải được số khách theo nhóm/)).toBeTruthy();
    expect(await screen.findByRole("row", { name: /KH000231/ })).toBeTruthy();
  });
});

describe("Đã xóa (Task 573 + 570, HV23)", () => {
  const DELETED = [
    {
      id: C2,
      code: "KH000877",
      name: "Nguyễn Văn Cũ",
      version: 5,
      deletedAt: "2026-11-20T03:00:00Z",
      restoreUntil: "2026-12-20T03:00:00Z",
    },
  ];

  it("thẻ Đã xóa liệt kê khách đã xóa (không gọi danh sách khách), kèm hạn khôi phục; không có quyền ghi thì không có nút", async () => {
    fake.deleted = DELETED;
    renderAt("/khach");
    await statusSelect();
    await screen.findByRole("row", { name: /KH000231/ });
    const before = fake.listCalls.length;
    await openDeletedView();
    const row = await screen.findByRole("row", { name: /Nguyễn Văn Cũ/ });
    expect(within(row).getByText("KH000877")).toBeTruthy();
    expect(within(row).getByRole("link", { name: "Nguyễn Văn Cũ" }).getAttribute("href")).toBe(`/khach/${C2}`);
    expect(within(row).queryByRole("button", { name: "Khôi phục" })).toBeNull();
    expect(screen.queryByRole("searchbox", { name: "Tìm khách" })).toBeNull();
    expect(fake.listCalls.length).toBe(before);
  });

  it("Khôi phục gửi POST restore với version của dòng và khóa chống trùng", async () => {
    fake.grants = grantsOf("customer.write");
    fake.deleted = DELETED;
    await restoreFirstDeleted();
    await waitFor(() => {
      expect(fake.writes.length).toBe(1);
    });
    const w = fake.writes[0];
    expect(w?.path).toBe(`/api/v1/customers/${C2}/restore`);
    expect(w?.key).not.toBeNull();
    expect(w?.body).toEqual({ version: 5 });
  });

  const TWO_DELETED = [
    ...DELETED,
    {
      id: C3,
      code: "KH004410",
      name: "Lê Cũ Hơn",
      version: 2,
      deletedAt: "2026-11-21T03:00:00Z",
      restoreUntil: "2026-12-21T03:00:00Z",
    },
  ];

  it("Khôi phục khóa theo dòng: dòng đang khôi phục xoay, dòng khác khóa tới khi xong", async () => {
    fake.grants = grantsOf("customer.write");
    fake.deleted = TWO_DELETED;
    let release: () => void = vi.fn();
    fake.gate = new Promise<void>((r) => {
      release = r;
    });
    renderAt("/khach");
    await openDeletedView();
    const a = await screen.findByRole("row", { name: /Nguyễn Văn Cũ/ });
    const b = await screen.findByRole("row", { name: /Lê Cũ Hơn/ });
    fireEvent.click(within(a).getByRole("button", { name: /Khôi phục/ }));
    await waitFor(() => {
      expect(fake.writes.length).toBe(1);
    });
    await waitFor(() => {
      expect(within(b).getByRole("button", { name: "Khôi phục" }).hasAttribute("disabled")).toBe(true);
    });
    fireEvent.click(within(b).getByRole("button", { name: "Khôi phục" }));
    expect(fake.writes.length).toBe(1);
    release();
    await waitFor(() => {
      expect(within(b).getByRole("button", { name: "Khôi phục" }).hasAttribute("disabled")).toBe(false);
    });
  });

  it("Khôi phục bị identity_taken: hộp có nút mở hồ sơ khách đang giữ thông tin (K10)", async () => {
    fake.grants = grantsOf("customer.write");
    fake.deleted = DELETED;
    fake.replies.push({ status: 409, body: { error: "identity_taken", request_id: "r", ownerId: C3 } });
    await restoreFirstDeleted();
    const dlg = await screen.findByRole("dialog", { name: /Chưa khôi phục được Nguyễn Văn Cũ/ });
    expect(within(dlg).getByRole("link", { name: "Mở hồ sơ khách đó" }).getAttribute("href")).toBe(`/khach/${C3}`);
  });

  it("Đã xóa trống: nói rõ; lỗi tải có Thử lại", async () => {
    renderAt("/khach");
    await openDeletedView();
    expect(await screen.findByText("Chưa có khách nào trong Đã xóa")).toBeTruthy();
    cleanup();
    fake.failReads = [/deleted-customers/];
    renderAt("/khach");
    await openDeletedView();
    expect(await screen.findByRole("button", { name: /Thử lại/ })).toBeTruthy();
  });
});

describe("Nút Xuất danh sách khách (Task 241, M6-18; hành vi (c); mockup nut-xuat.html trạng thái A–B)", () => {
  const CUSTOMER_RUN = {
    id: "run-1",
    family: "customers",
    report: "customers",
    format: "xlsx",
    status: "queued",
    params: {},
    truncated: false,
    createdAt: "2026-11-27T07:00:00Z",
    expiresAt: "2026-11-28T07:00:00Z",
    requestedByName: "Lan",
  };
  const exportBtn = () => screen.queryByRole("menuitem", { name: "Xuất danh sách khách" });
  const openDialog = async () => {
    renderAt("/khach");
    await tool("Xuất danh sách khách");
    return screen.findByRole("dialog", { hidden: true });
  };

  it("người không có customer.export không thấy mục Xuất; có thì mục nằm sau Nhập Excel trong Công cụ", async () => {
    fake.grants = grantsOf("customer.write", "customer.import", "files.upload");
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    fireEvent.click(await screen.findByRole("button", { name: "Công cụ" }));
    expect(exportBtn()).toBeNull();
    cleanup();
    fake.grants = grantsOf("customer.write", "customer.import", "files.upload", "customer.export");
    renderAt("/khach");
    fireEvent.click(await screen.findByRole("button", { name: "Công cụ" }));
    const names = screen.getAllByRole("menuitem").map((b) => b.textContent);
    expect(names.indexOf("Nhập Excel")).toBeLessThan(names.indexOf("Xuất danh sách khách"));
  });

  it("customer.export chỉ ở phạm vi một Page (không phải all) → không có nút", async () => {
    fake.grants = [
      { permission: "customer.read", scope: { type: "all", id: "" } },
      { permission: "customer.export", scope: { type: "page", id: "p1" } },
    ];
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    expect(screen.queryByRole("button", { name: "Công cụ" })).toBeNull();
  });

  it("ô ngày gõ dở/sai → nút Xuất khóa (không xuất rộng hơn ngày đang hiện); sửa đúng thì mở lại", async () => {
    fake.grants = grantsOf("customer.export");
    const dlg = await openDialog();
    const go = within(dlg).getByRole<HTMLButtonElement>("button", { name: "Xuất" });
    expect(go.disabled).toBe(false);
    fireEvent.change(within(dlg).getByLabelText("Tạo từ ngày"), { target: { value: "31/02/2026" } });
    expect(go.disabled).toBe(true);
    fireEvent.change(within(dlg).getByLabelText("Tạo từ ngày"), { target: { value: "1/3/2026" } });
    expect(within(dlg).getByLabelText<HTMLInputElement>("Tạo từ ngày").value).toBe("01/03/2026");
    expect(go.disabled).toBe(false);
    expect(fake.writes.length).toBe(0);
  });

  it("hộp lọc chỉ có ô chọn, ngày, số (không ô chữ); Xuất gửi đúng params và một POST có khóa", async () => {
    fake.grants = grantsOf("customer.export");
    fake.replies = [{ status: 202, body: CUSTOMER_RUN }];
    const dlg = await openDialog();
    // Ô ngày là ô chữ dd/mm/yyyy; ngoài chúng không có ô chữ tự do nào.
    expect(
      within(dlg)
        .queryAllByRole("textbox")
        .filter((t) => t.getAttribute("placeholder") !== "dd/mm/yyyy").length,
    ).toBe(0);
    expect(within(dlg).getByText(/Tệp có tên và SĐT khách/)).toBeTruthy();
    fireEvent.click(await within(dlg).findByLabelText("Khách quen"));
    fireEvent.change(within(dlg).getByLabelText("Loại khách"), { target: { value: "customer" } });
    fireEvent.change(within(dlg).getByLabelText("Tạo từ ngày"), { target: { value: "01/11/2026" } });
    fireEvent.change(within(dlg).getByLabelText("Tạo đến ngày"), { target: { value: "27/11/2026" } });
    fireEvent.change(within(dlg).getByLabelText("Số đơn tối thiểu"), { target: { value: "2" } });
    const go = within(dlg).getByRole("button", { name: "Xuất" });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(await within(dlg).findByText("Đang tạo tệp, xem ở Tệp xuất")).toBeTruthy();
    expect(fake.writes.length).toBe(1);
    const w = fake.writes[0];
    expect(w?.path).toBe("/api/v1/reports/customers/exports");
    expect(w?.key).not.toBeNull();
    expect(w?.body).toEqual({
      params: { createdFrom: "2026-11-01", createdTo: "2026-11-27", lifecycle: "customer", tagIds: [T1], minOrders: 2 },
    });
  });

  it("không chọn gì → params rỗng; ngày bắt đầu sau ngày kết thúc khóa nút Xuất", async () => {
    fake.grants = grantsOf("customer.export");
    fake.replies = [{ status: 202, body: CUSTOMER_RUN }];
    const dlg = await openDialog();
    fireEvent.change(within(dlg).getByLabelText("Mua lần cuối từ ngày"), { target: { value: "20/11/2026" } });
    fireEvent.change(within(dlg).getByLabelText("Mua lần cuối đến ngày"), { target: { value: "10/11/2026" } });
    expect(within(dlg).getByRole("button", { name: "Xuất" }).hasAttribute("disabled")).toBe(true);
    expect(within(dlg).getByText(/Ngày bắt đầu sau ngày kết thúc/)).toBeTruthy();
    fireEvent.change(within(dlg).getByLabelText("Mua lần cuối từ ngày"), { target: { value: "" } });
    fireEvent.change(within(dlg).getByLabelText("Mua lần cuối đến ngày"), { target: { value: "" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Xuất" }));
    await within(dlg).findByText("Đang tạo tệp, xem ở Tệp xuất");
    expect(fake.writes[0]?.body).toEqual({ params: {} });
  });

  it("403 export_forbidden hiện câu riêng và hộp vẫn mở", async () => {
    fake.grants = grantsOf("customer.export");
    fake.replies = [{ status: 403, body: { error: "export_forbidden", request_id: "t" } }];
    const dlg = await openDialog();
    fireEvent.click(within(dlg).getByRole("button", { name: "Xuất" }));
    expect(await within(dlg).findByText("Bạn chưa được cấp quyền xuất Excel")).toBeTruthy();
  });
});
