// @vitest-environment jsdom
// Task 640 (UI-KH, mockup ux-2911 nhom-khach.html K1–K14): cách dùng mới của danh sách, hồ sơ, hộp Nhãn, hộp Thêm khách.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DialogHost, ToastHost } from "../../ui";
import {
  C1,
  C2,
  T2,
  cleanupKhach,
  customer,
  freshFake,
  grantsOf,
  listItem,
  openTool,
  renderAt,
  submitAddCustomer,
  type Fake,
} from "./khachTestkit";

let fake: Fake;
beforeEach(() => {
  fake = freshFake();
  fake.list = [listItem(), listItem({ id: C2, code: "KH000877", fullName: "Lê Mai Anh", phones: [] })];
  fake.customers.set(C1, customer());
});
afterEach(cleanupKhach);

const hosts = () => {
  render(
    <>
      <DialogHost />
      <ToastHost />
    </>,
  );
};

describe("Danh sách khách: cách dùng mới (K1–K3)", () => {
  it("K1: Nhãn, Ngưỡng nhóm, Nhập Excel, Xuất nằm trong menu Công cụ; Thêm khách là nút phụ, Lên đơn là nút chính", async () => {
    fake.grants = grantsOf("customer.write", "customer.tags.manage", "order.settings.manage", "order.create");
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    expect(screen.queryByRole("button", { name: "Nhãn" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ngưỡng nhóm" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Công cụ" }));
    const names = screen.getAllByRole("menuitem").map((x) => x.textContent);
    expect(names).toEqual(["Nhãn khách", "Ngưỡng nhóm"]);
    expect(screen.getByRole("button", { name: "Thêm khách" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lên đơn" }).getAttribute("href")).toBe("/don/moi");
  });

  it("Điện thoại (<760px): Lên đơn không còn là nút ở đầu trang, nằm trong menu ⋯", async () => {
    fake.grants = grantsOf("customer.write", "order.create");
    const real = Object.getOwnPropertyDescriptor(window, "matchMedia");
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (q: string) => ({
        matches: q.includes("max-width: 759px"),
        media: q,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    try {
      renderAt("/khach");
      await screen.findByRole("row", { name: /KH000231/ });
      expect(screen.queryByRole("link", { name: "Lên đơn" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Công cụ" }));
      expect(screen.getAllByRole("menuitem").map((x) => x.textContent)).toEqual(["Lên đơn", "Thêm khách"]);
    } finally {
      if (real === undefined) Reflect.deleteProperty(window, "matchMedia");
      else Object.defineProperty(window, "matchMedia", real);
    }
  });

  it("K1: mục trong menu mở đúng hộp thoại", async () => {
    fake.grants = grantsOf("customer.tags.manage");
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    await openTool("Nhãn khách");
    expect(await screen.findByRole("dialog", { name: "Nhãn khách" })).toBeTruthy();
  });

  it("K1: không có quyền nào của menu thì không có nút Công cụ", async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    expect(screen.queryByRole("button", { name: "Công cụ" })).toBeNull();
  });

  it("K2: Đã xóa là một lựa chọn của ô lọc Trạng thái (không phải thẻ nhóm); chọn thì mở danh sách đã xóa, chọn Đang dùng thì quay về", async () => {
    fake.deleted = [
      {
        id: C2,
        code: "KH000877",
        name: "Vũ Cũ",
        version: 1,
        deletedAt: "2026-11-28T00:00:00Z",
        restoreUntil: "2026-12-28T00:00:00Z",
      },
    ];
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    expect(screen.queryByRole("tab", { name: /Đã xóa/ })).toBeNull();
    const status = await screen.findByRole("combobox", { name: "Trạng thái" });
    expect(within(status).getByRole("option", { name: "Đã xóa · 1" })).toBeTruthy();
    fireEvent.change(status, { target: { value: "deleted" } });
    expect(await screen.findByRole("row", { name: /Vũ Cũ/ })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Trạng thái" }), { target: { value: "active" } });
    expect(await screen.findByRole("row", { name: /KH000231/ })).toBeTruthy();
  });

  it("K3: dòng khách có liên kết phủ cả dòng; ảnh chữ cái, mã và SĐT dưới tên; cuối bảng ghi n trên tổng", async () => {
    renderAt("/khach");
    const row = await screen.findByRole("row", { name: /KH000231/ });
    expect(row.className).toContain("k-row");
    expect(within(row).getByRole("img", { name: "Trần Thị Thu Hà" }).textContent).toBe("TH");
    expect(within(row).getByText("KH000231")).toBeTruthy();
    expect(within(row).getByText("0912 345 678")).toBeTruthy();
    expect(await screen.findByText(/2 trên 4\.?511 khách/, undefined, { timeout: 8000 })).toBeTruthy();
  });

  it("thanh nhận/hoàn: từ 20% thì đỏ và có chip Hay hoàn", async () => {
    fake.list = [
      listItem({
        stats: { orderCount: 10, deliveredCount: 6, returnedCount: 4, totalSpent: 1, returnRateBp: 4000 },
      }),
    ];
    renderAt("/khach");
    const row = await screen.findByRole("row", { name: /KH000231/ });
    expect(within(row).getByText("Hay hoàn")).toBeTruthy();
    expect(row.querySelector(".k-bar-hi")).not.toBeNull();
  });

  it("đếm nhóm lỗi: báo có nút Thử lại", async () => {
    fake.failReads = [/customers\/counts/];
    renderAt("/khach");
    await screen.findByText(/Chưa tải được số khách theo nhóm/, undefined, { timeout: 8000 });
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeTruthy();
  });
});

describe("Thêm khách có ngày sinh (K8)", () => {
  it("gửi birthday khi có chọn ngày", async () => {
    fake.grants = grantsOf("customer.write");
    renderAt("/khach");
    await submitAddCustomer("Ngô Lan", "Ngày sinh", "12/08/1990");
    await waitFor(() => {
      expect(fake.writes.at(-1)?.body).toEqual({ fullName: "Ngô Lan", birthday: "1990-08-12" });
    });
  });
});

describe("Hồ sơ khách: cách dùng mới (K4–K9)", () => {
  it("K4: Gộp và Xóa nằm trong ⋯; Sửa và Lên đơn cho khách này ở ngoài; K6 Lên đơn chọn sẵn khách", async () => {
    fake.grants = grantsOf("customer.write", "customer.merge", "order.create");
    renderAt(`/khach/${C1}`);
    await screen.findByRole("heading", { name: "Trần Thị Thu Hà", level: 1 });
    expect(screen.queryByRole("link", { name: "Gộp với khách khác" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Xóa khách" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sửa" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lên đơn cho khách này" }).getAttribute("href")).toBe(
      `/don/moi?khach=${C1}`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Thêm thao tác" }));
    expect(screen.getAllByRole("menuitem").map((x) => x.textContent)).toEqual(["Gộp với khách khác", "Xóa khách…"]);
  });

  it("K5: ô thêm ghi chú nằm trong thẻ Dòng thời gian, trên các mục", async () => {
    fake.grants = grantsOf("customer.write");
    renderAt(`/khach/${C1}`);
    const note = await screen.findByRole("textbox", { name: "Ghi chú" });
    const card = note.closest(".card");
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByRole("heading", { name: "Dòng thời gian" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Thêm ghi chú" })).toBeNull();
  });

  it("K7: gỡ SĐT có toast Hoàn tác; bấm Hoàn tác thêm lại đúng số", async () => {
    fake.grants = grantsOf("customer.write");
    hosts();
    renderAt(`/khach/${C1}`);
    fireEvent.click(await screen.findByRole("button", { name: /^Gỡ 0912 345 678$/ }));
    await waitFor(() => {
      expect(fake.writes.at(-1)?.method).toBe("DELETE");
    });
    fireEvent.click(await screen.findByRole("button", { name: "Hoàn tác" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({
        method: "POST",
        path: `/api/v1/customers/${C1}/identities`,
        body: { kind: "phone", value: "+84912345678" },
      });
    });
  });

  it("K9: xóa khách hỏi một lần, không bắt gõ mã", async () => {
    fake.grants = grantsOf("customer.write");
    hosts();
    renderAt(`/khach/${C1}`);
    await screen.findByRole("heading", { name: "Trần Thị Thu Hà", level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Thêm thao tác" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Xóa khách…" }));
    const dlg = await screen.findByRole("alertdialog");
    expect(within(dlg).queryByRole("textbox")).toBeNull();
    expect(within(dlg).getByRole("button", { name: "Xóa khách" }).hasAttribute("disabled")).toBe(false);
  });

  it("K14: có bốn thẻ Hoạt động, Liên hệ, Nhãn, Góp ý cho điện thoại", async () => {
    fake.grants = grantsOf("customer.feedback.read");
    renderAt(`/khach/${C1}`);
    await screen.findByRole("heading", { name: "Trần Thị Thu Hà", level: 1 });
    const tabs = within(screen.getByRole("tablist", { name: "Phần hồ sơ" })).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Hoạt động", "Liên hệ", "Nhãn", "Góp ý"]);
  });
});

describe("Nhãn khách đổi màn trong hộp (K11)", () => {
  it("Đổi tên mở form thay danh sách, có ‹ Nhãn để quay lại; danh sách ghi số khách", async () => {
    fake.grants = grantsOf("customer.tags.manage");
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    await openTool("Nhãn khách");
    const dlg = await screen.findByRole("dialog", { name: "Nhãn khách" });
    expect(await within(dlg).findByText(/27 khách/)).toBeTruthy();
    const [renameBtn] = within(dlg).getAllByRole("button", { name: "Đổi tên" });
    if (!renameBtn) throw new Error("thiếu nút Đổi tên");
    fireEvent.click(renameBtn);
    const sub = await screen.findByRole("dialog", { name: /Đổi tên, màu/ });
    expect(within(sub).queryByText("+ Tạo nhãn")).toBeNull();
    fireEvent.click(within(sub).getByRole("button", { name: "‹ Nhãn" }));
    expect(await screen.findByRole("dialog", { name: "Nhãn khách" })).toBeTruthy();
    expect(T2).toBeTruthy();
  });
});
