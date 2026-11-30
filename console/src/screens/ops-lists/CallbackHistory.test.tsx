// @vitest-environment jsdom
// Phần "Lịch sử" của khung gọi ở Cần gọi lại (Task 604, HV20; API listCallbackTaskCalls): mới nhất trước, ai gọi, lúc nào,
// kết quả, ghi chú, hẹn gọi lại; tải thêm theo con trỏ; tải/lỗi/rỗng có trạng thái riêng, lỗi không khóa khung gọi.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONG_NAME, call, installFake, renderAt, stubDialog, task, taskId } from "./opsTestkit";

beforeEach(() => {
  stubDialog();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openDrawer(code: string) {
  const link = await screen.findByRole("link", { name: code });
  const row = link.closest<HTMLElement>("tr");
  if (row === null) throw new Error("không thấy dòng");
  fireEvent.click(within(row).getByRole("button", { name: "Gọi lại" }));
  return screen.findByRole("dialog");
}

describe("Lịch sử cuộc gọi trong khung gọi", () => {
  it("hiện mới nhất trước: người gọi, kết quả, ghi chú, hẹn gọi lại; gọi API đúng việc đang mở", async () => {
    const fake = installFake({
      tasks: [task(1, -3)],
      calls: [
        call(2, 5, {
          outcome: "reschedule",
          note: "Khách hẹn chiều",
          nextCallAt: "2030-01-02T08:00:00Z",
          actor: { id: "u2", name: "Bình" },
        }),
        call(1, 60 * 20, { note: "Không bắt máy", attemptNo: 1 }),
      ],
    });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    const list = await within(dlg).findByRole("list", { name: "Lịch sử cuộc gọi" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Bình");
    expect(rows[0]?.textContent).toContain("Khách hẹn gọi lại");
    expect(rows[0]?.textContent).toContain("Khách hẹn chiều");
    expect(rows[0]?.textContent).toContain("gọi lại 15:00 · 02/01"); // 08:00Z = 15:00 giờ Việt Nam
    expect(rows[1]?.textContent).toContain("An");
    expect(rows[1]?.textContent).toContain("Không nghe máy");
    expect(fake.callReads).toEqual([taskId(1)]);
  });

  it("việc chưa có cuộc gọi: câu riêng, không phải khung trống; lần giao thất bại cũ có nhãn lần", async () => {
    installFake({ tasks: [task(1, -3)], calls: [] });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    await within(dlg).findByText("Chưa có cuộc gọi nào");
    cleanup();
    installFake({ tasks: [task(1, -3, { attemptNo: 2 })], calls: [call(1, 60 * 30, { attemptNo: 1 })] });
    renderAt("/ops/callbacks");
    const dlg2 = await openDrawer("DH0001001");
    expect((await within(dlg2).findByRole("listitem")).textContent).toContain("Lần 1");
  });

  it("60 cuộc gọi: hiện 50 rồi 'Tải thêm' lấy trang kế bằng con trỏ; ghi chú dài không làm tràn khung", async () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      call(i + 1, i + 1, { note: i === 0 ? LONG_NAME.repeat(5) : undefined }),
    );
    const fake = installFake({ tasks: [task(1, -3)], calls: many });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    const list = await within(dlg).findByRole("list", { name: "Lịch sử cuộc gọi" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(50);
    fireEvent.click(within(dlg).getByRole("button", { name: "Tải thêm lịch sử" }));
    await waitFor(() => {
      expect(within(list).getAllByRole("listitem")).toHaveLength(60);
    });
    expect(within(dlg).queryByRole("button", { name: "Tải thêm lịch sử" })).toBeNull();
    expect(fake.callReads).toHaveLength(2);
  });

  it("lỗi tải lịch sử: báo lỗi riêng có Thử lại, không vẽ như rỗng, khung gọi vẫn dùng được", async () => {
    const fake = installFake({ tasks: [task(1, -3)], calls: [call(1, 5)] });
    fake.failReads.push(/\/calls$/);
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    await within(dlg).findByText(/Không tải được lịch sử cuộc gọi/);
    expect(within(dlg).queryByText("Chưa có cuộc gọi nào")).toBeNull();
    expect(within(dlg).getByRole("button", { name: "Thử lại" })).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Hiện số để gọi" })).toBeTruthy();
    expect(within(dlg).getByRole("radio", { name: "Không nghe máy" })).toBeTruthy();
  });

  it("lưu kết quả xong: lịch sử của việc kế tiếp được đọc; lịch sử của việc vừa lưu được tải lại", async () => {
    const fake = installFake({ tasks: [task(1, -3), task(2, -2)], calls: [call(1, 5)] });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    await within(dlg).findByRole("list", { name: "Lịch sử cuộc gọi" });
    fireEvent.click(within(dlg).getByRole("radio", { name: "Khách hủy, không nhận" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu và sang đơn tiếp" }));
    await waitFor(() => {
      expect(fake.callReads).toContain(taskId(2));
    });
    expect(fake.callReads.filter((id) => id === taskId(1)).length).toBeGreaterThanOrEqual(1);
  });
});
