// @vitest-environment jsdom
// Danh sách bảng kê COD (mockup docs/mockups/m3/doi-soat-cod.html trạng thái A; HV30). Kế hoạch M3 Task 137, Step 1:
// bảng kê đang phân tích hiện tiến độ; lỗi missing_column hiện tên cột bằng tiếng Việt.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRealtimeChanged } from "../../app/queryClient";
import { S_FAILED, S_MATCHED, grantsOf, installFake, renderAt, statement, stubDialog, type Fake } from "./codTestkit";

let fake: Fake;
beforeEach(() => {
  stubDialog();
  fake = installFake();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rows = async () => {
  const t = await screen.findByRole("table");
  await within(t).findByText("SPX — Kho chính");
  return within(t).getAllByRole("row").slice(1);
};

describe("Danh sách bảng kê", () => {
  it("bốn trạng thái: đang phân tích (nhãn, Xem khóa), lỗi tệp (tên cột tiếng Việt, Nhập lại), chờ chốt, đã chốt", async () => {
    renderAt("/cod/statements");
    const [parsing, failed, matched, confirmed] = await rows();
    if (parsing === undefined || failed === undefined || matched === undefined || confirmed === undefined) {
      throw new Error("thiếu dòng");
    }
    expect(within(parsing).getByText("Viettel Post — Kho chính")).toBeTruthy();
    expect(within(parsing).getByText("Nhập 09:40 · 22/11 · Mai Thị Kế")).toBeTruthy();
    expect(within(parsing).getByText("Đang phân tích")).toBeTruthy();
    expect(within(parsing).getByRole("button", { name: "Xem" }).hasAttribute("disabled")).toBe(true);
    expect(within(parsing).getAllByText("—").length).toBeGreaterThanOrEqual(3);

    expect(within(failed).getByText("Lỗi tệp")).toBeTruthy();
    expect(within(failed).getByText('Thiếu cột "Tiền thu hộ"')).toBeTruthy();
    expect(within(failed).getByRole("button", { name: "Nhập lại" })).toBeTruthy();

    expect(within(matched).getByText("08/11–14/11")).toBeTruthy();
    expect(within(matched).getByText("206")).toBeTruthy();
    expect(within(matched).getByText("127.896.789 ₫").className).toContain("money");
    expect(within(matched).getByText("Đã khớp · chờ chốt").className).toContain("ui-chip");
    expect(within(matched).getByText("Đã khớp · chờ chốt")).toBeTruthy();
    expect(within(matched).getByRole("link", { name: "Xem và chốt" }).getAttribute("href")).toBe(
      `/cod/statements/${S_MATCHED}`,
    );
    expect(within(confirmed).getByText("Đã chốt 18/11")).toBeTruthy();
    expect(within(confirmed).getByRole("link", { name: "Xem" })).toBeTruthy();
  });

  it("Nhập lại mở hộp nhập có sẵn lỗi cũ; nút Nhập bảng kê mở hộp trống", async () => {
    renderAt("/cod/statements");
    const failed = (await rows())[1];
    if (failed === undefined) throw new Error("thiếu dòng");
    fireEvent.click(within(failed).getByRole("button", { name: "Nhập lại" }));
    const dlg = await screen.findByRole("dialog", { name: "Nhập bảng kê COD" });
    expect(
      within(dlg).getByText('Tệp lỗi: thiếu cột "Tiền thu hộ". Kiểm lại định dạng đã chọn hoặc dùng mẫu chung ELIMAZ.'),
    ).toBeTruthy();
  });

  it("báo hiệu cod_statement.changed: đọc lại danh sách (đang phân tích → chờ chốt)", async () => {
    const { qc } = renderAt("/cod/statements");
    await rows();
    fake.statements = fake.statements.map((s) => (s.status === "parsing" ? statement({ id: s.id }) : s));
    onRealtimeChanged(qc, { topic: "cod_statement.changed", entity: { type: "cod_statement", id: "x" } });
    await waitFor(() => {
      expect(screen.getAllByRole("link", { name: "Xem và chốt" })).toHaveLength(2);
    });
    expect(screen.queryByText("Đang phân tích")).toBeNull();
  });

  it("không có quyền nhập (cash.statements.import hay files.upload): không có nút Nhập, Nhập lại", async () => {
    fake.grants = grantsOf("cash.statements.import");
    renderAt("/cod/statements");
    await rows();
    expect(screen.queryByRole("button", { name: "Nhập bảng kê" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Nhập lại" })).toBeNull();
  });

  it("0 bảng kê: trạng thái rỗng; API lỗi: hộp lỗi, không vẽ như rỗng", async () => {
    fake.statements = [];
    renderAt("/cod/statements");
    expect(await screen.findByText("Chưa có bảng kê nào")).toBeTruthy();
    cleanup();
    fake.failReads = [/cod-statements$/];
    renderAt("/cod/statements");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Chưa có bảng kê nào")).toBeNull();
  });

  it("tên tài khoản 60 ký tự không dấu cách vẫn nằm trong ô (ngắt chữ)", async () => {
    const long = "A".repeat(60);
    fake.statements = [statement({ id: S_FAILED, carrierAccountName: long })];
    renderAt("/cod/statements");
    const name = await screen.findByText(long);
    expect(name.closest(".cod-who")).not.toBeNull();
  });

  it("còn nextCursor: có Tải thêm và gọi đúng con trỏ; trang sau lỗi thì giữ bảng, báo lỗi và Thử lại tải được", async () => {
    fake.more = { page2: [statement({ id: S_FAILED, carrierAccountName: "Hãng trang hai" })], fail: true };
    renderAt("/cod/statements");
    await rows();
    fireEvent.click(await screen.findByRole("button", { name: /Tải thêm/ }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Không tải thêm được.")).toBeTruthy();
    // Bảng đã có vẫn còn.
    expect(within(screen.getByRole("table")).getByText("SPX — Kho chính")).toBeTruthy();
    fake.more.fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Hãng trang hai")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText("Không tải thêm được.")).toBeNull();
    });
  });

  it("B7: thẻ lọc trạng thái gửi status lên máy chủ; Đang xử lý lọc ở màn; Xem tất cả bỏ lọc", async () => {
    renderAt("/cod/statements");
    await rows();
    fireEvent.click(screen.getByRole("radio", { name: "Chờ chốt" }));
    await waitFor(() => {
      expect(fake.listCalls.some((q) => q.get("status") === "matched")).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByText("Đang phân tích")).toBeNull();
    });
    fireEvent.click(screen.getByRole("radio", { name: "Đang xử lý" }));
    expect(await screen.findByText("Đang phân tích")).toBeTruthy();
    const table = () => within(screen.getByRole("table"));
    expect(table().queryByText("Lỗi tệp")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Tất cả" }));
    expect(await table().findByText("Lỗi tệp")).toBeTruthy();
  });

  it("B7: lọc không ra thì nói đang lọc gì kèm nút Xem tất cả", async () => {
    fake.statements = fake.statements.filter((s) => s.status !== "parse_failed");
    renderAt("/cod/statements");
    await rows();
    fireEvent.click(screen.getByRole("radio", { name: "Lỗi tệp" }));
    expect(await screen.findByText(/Không có bảng kê "Lỗi tệp"/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ mọi bộ lọc" }));
    expect(await screen.findByText("Đã chốt 18/11")).toBeTruthy();
  });

  it("B7: Đang xử lý mà trang đầu chưa có dòng nào còn trang sau thì tự tải tiếp, không báo rỗng", async () => {
    fake.statements = fake.statements.filter((s) => s.status === "parse_failed");
    fake.more = {
      page2: [statement({ id: S_FAILED, carrierAccountName: "Hãng trang hai", status: "parsing" })],
      fail: false,
    };
    renderAt("/cod/statements");
    await screen.findByRole("radio", { name: "Đang xử lý" });
    fireEvent.click(screen.getByRole("radio", { name: "Đang xử lý" }));
    expect(await screen.findByText("Hãng trang hai")).toBeTruthy();
    expect(screen.queryByText(/Không có bảng kê/)).toBeNull();
  });
});
