// @vitest-environment jsdom
// Task 714 (chủ shop chốt 17/12, mockup docs/mockups/ux-1712-chi-tiet): hồ sơ khách mở trong hộp ngay trên danh sách,
// ?khach=<id>. Đóng (✕, Esc, Quay lại) về đúng danh sách; F5 mở lại đúng hộp; link cũ /khach/:id vẫn là trang riêng.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backCloses, expectOnList, closeDetail, noDialog, openedDetail } from "../../ui/detailDialogTestkit";
import { DialogHost } from "../../ui/dialogHost";
import { ToastHost } from "../../ui/toast";
import {
  C1,
  C2,
  cleanupKhach,
  customer,
  freshFake,
  grantsOf,
  listItem,
  renderAt,
  submitAddCustomer,
  type Fake,
} from "./khachTestkit";

let fake: Fake;
beforeEach(() => {
  fake = freshFake();
  fake.list = [listItem(), listItem({ id: C2, code: "KH000877", fullName: "Lê Hà My" })];
  fake.customers.set(C1, customer());
  fake.customers.set(C2, customer({ id: C2, rootId: C2, code: "KH000877", fullName: "Lê Hà My" }));
});
afterEach(cleanupKhach);

const profileHeading = (name: string) => screen.findByRole("heading", { name, level: 1 });

describe("Hồ sơ khách mở trên danh sách (Task 714)", () => {
  it("tên khách là link ?khach=<id>; bấm mở hộp hồ sơ, danh sách vẫn ở dưới", async () => {
    const { router } = renderAt("/khach");
    const link = await screen.findByRole("link", { name: "Trần Thị Thu Hà" });
    expect(link.getAttribute("href")).toBe(`/khach?khach=${C1}`);
    fireEvent.click(link);
    const dlg = await openedDetail("Hồ sơ khách", "Trần Thị Thu Hà");
    expectOnList(router, dlg, "/khach", `?khach=${C1}`);
    // Hộp modal ẩn phần dưới khỏi trình đọc màn hình; danh sách vẫn còn trong trang.
    expect(screen.getByRole("row", { name: /KH000877/, hidden: true })).toBeTruthy();
  });

  it("✕ đóng hộp, bỏ ?khach; thẻ nhóm đang chọn giữ nguyên", async () => {
    const { router } = renderAt("/khach");
    fireEvent.click(await screen.findByRole("tab", { name: /Mua nhiều/ }));
    fireEvent.click(await screen.findByRole("link", { name: "Trần Thị Thu Hà" }));
    const dlg = await openedDetail("Hồ sơ khách", "Trần Thị Thu Hà");
    await closeDetail(dlg);
    expect(router.state.location.search).toBe("");
    expect(screen.getByRole("tab", { name: /Mua nhiều/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("đóng bằng ✕ rồi bấm Quay lại một lần: rời danh sách, không có bước danh sách lặp", async () => {
    const { router } = renderAt("/don/1");
    await screen.findByText("Trang đơn");
    await act(() => router.navigate("/khach"));
    fireEvent.click(await screen.findByRole("link", { name: "Trần Thị Thu Hà" }));
    const dlg = await openedDetail("Hồ sơ khách", "Trần Thị Thu Hà");
    await closeDetail(dlg);
    expect(router.state.location.pathname).toBe("/khach");
    expect(router.state.location.search).toBe("");
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/don/1");
  });

  it("mở hộp: focus vào chính hộp, không vào nút thao tác đầu tiên (Enter lỡ tay không đổi bản ghi)", async () => {
    renderAt("/khach");
    // Mở lần hai: hồ sơ đã có trong bộ nhớ đệm nên các nút có ngay lúc hộp mở.
    fireEvent.click(await screen.findByRole("link", { name: "Trần Thị Thu Hà" }));
    const first = await openedDetail("Hồ sơ khách", "Trần Thị Thu Hà");
    await closeDetail(first);
    fireEvent.click(screen.getByRole("link", { name: "Trần Thị Thu Hà" }));
    const dlg = await screen.findByRole("dialog", { name: "Hồ sơ khách" });
    within(dlg).getByRole("heading", { name: "Trần Thị Thu Hà", level: 1 });
    expect(document.activeElement).toBe(dlg);
  });

  it("Esc đóng hộp", async () => {
    renderAt("/khach");
    fireEvent.click(await screen.findByRole("link", { name: "Trần Thị Thu Hà" }));
    const dlg = await openedDetail("Hồ sơ khách", "Trần Thị Thu Hà");
    fireEvent.keyDown(dlg, { key: "Escape" });
    await noDialog();
  });

  it("Quay lại của trình duyệt khi hộp mở: đóng hộp, vẫn ở danh sách", async () => {
    const { router } = renderAt("/khach");
    fireEvent.click(await screen.findByRole("link", { name: "Trần Thị Thu Hà" }));
    await screen.findByRole("dialog", { name: "Hồ sơ khách" });
    await backCloses(router);
    expect(router.state.location.pathname).toBe("/khach");
    expect(screen.getByRole("row", { name: /KH000877/ })).toBeTruthy();
  });

  it("vào thẳng /khach?khach=<id> (F5, link chép): mở đúng hộp của khách đó", async () => {
    renderAt(`/khach?khach=${C2}`);
    await openedDetail("Hồ sơ khách", "Lê Hà My");
  });

  it("link cũ /khach/:id vẫn là trang hồ sơ riêng, không có hộp", async () => {
    renderAt(`/khach/${C1}`);
    await profileHeading("Trần Thị Thu Hà");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("thêm khách xong: hộp Thêm đóng, hồ sơ khách mới mở trong hộp trên danh sách", async () => {
    fake.grants = grantsOf("customer.write");
    fake.replies.push({ status: 201, body: customer({ id: C2, rootId: C2, code: "KH000877", fullName: "Lê Hà My" }) });
    const { router } = renderAt("/khach");
    await submitAddCustomer("Lê Hà My", "SĐT", "0903 111 222");
    await openedDetail("Hồ sơ khách", "Lê Hà My");
    expect(screen.queryByRole("dialog", { name: "Thêm khách" })).toBeNull();
    expect(router.state.location.pathname).toBe("/khach");
    expect(router.state.location.search).toBe(`?khach=${C2}`);
  });

  it("xóa khách trong hộp: hộp đóng, vẫn ở danh sách", async () => {
    fake.grants = grantsOf("customer.write");
    render(
      <>
        <DialogHost />
        <ToastHost />
      </>,
    );
    const { router } = renderAt(`/khach?khach=${C1}`);
    const dlg = await openedDetail("Hồ sơ khách", "Trần Thị Thu Hà");
    fireEvent.click(within(dlg).getByRole("button", { name: "Thêm thao tác" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Xóa khách…" }));
    const ask = await screen.findByRole("alertdialog");
    fake.replies.push({ status: 200, body: { id: C1, version: 5, deletedAt: "2026-11-29T01:00:00Z" } });
    fireEvent.click(within(ask).getByRole("button", { name: "Xóa khách" }));
    expect(await screen.findByText("Đã chuyển vào Đã xóa")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Hồ sơ khách" })).toBeNull();
    });
    expect(router.state.location.pathname).toBe("/khach");
    expect(router.state.location.search).toBe("");
  });
});
