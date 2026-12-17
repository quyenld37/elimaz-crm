// @vitest-environment jsdom
// Task 714 (chủ shop chốt 17/12): hồ sơ CTV mở trong hộp ngay trên danh sách (?ctv=<id>); đóng, Quay lại về đúng
// danh sách; vào thẳng địa chỉ mở lại đúng hộp; link cũ /ctv/:id vẫn là trang; thêm CTV xong mở hồ sơ trong hộp.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backCloses, expectOnList, closeDetail, openedDetail } from "../../ui/detailDialogTestkit";
import { ID1, RUN1, grantsOf, installFake, listItem, renderAt, run, type Fake } from "./ctvTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.items = [listItem()];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Nút chỉ bấm được khi đã đọc xong quyền (affiliate.*): chờ hết aria-disabled rồi bấm. */
async function clickWhenAllowed(name: string) {
  const btn = screen.getByRole("button", { name });
  await waitFor(() => {
    expect(btn.getAttribute("aria-disabled")).not.toBe("true");
  });
  fireEvent.click(btn);
}

describe("Hồ sơ CTV mở trên danh sách (Task 714)", () => {
  it("bấm dòng mở hộp ?ctv=<id>; ✕ đóng, về danh sách", async () => {
    const { router } = renderAt("/ctv");
    fireEvent.click(await screen.findByText("Nguyễn Thị Lan"));
    const dlg = await openedDetail("Hồ sơ CTV", "LAN01");
    expectOnList(router, dlg, "/ctv", `?ctv=${ID1}`);
    await closeDetail(dlg);
    expect(router.state.location.search).toBe("");
  });

  it("Quay lại của trình duyệt khi hộp mở: đóng hộp, vẫn ở danh sách", async () => {
    const { router } = renderAt("/ctv");
    fireEvent.click(await screen.findByText("Nguyễn Thị Lan"));
    await screen.findByRole("dialog", { name: "Hồ sơ CTV" });
    await backCloses(router);
    expect(router.state.location.pathname).toBe("/ctv");
  });

  it("vào thẳng /ctv?ctv=<id> mở đúng hộp; link cũ /ctv/:id là trang riêng", async () => {
    renderAt(`/ctv?ctv=${ID1}`);
    await openedDetail("Hồ sơ CTV", "LAN01");
    cleanup();
    renderAt(`/ctv/${ID1}`);
    expect(await screen.findByRole("heading", { name: "LAN01", level: 1 })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("thêm CTV xong: hồ sơ CTV vừa thêm mở trong hộp trên danh sách", async () => {
    const { router } = renderAt("/ctv");
    await screen.findByText("Nguyễn Thị Lan");
    await clickWhenAllowed("Thêm CTV");
    const form = await screen.findByRole("dialog", { name: "Thêm CTV" });
    fireEvent.change(within(form).getByLabelText(/Họ tên/), { target: { value: "Nguyễn Thị Lan" } });
    fireEvent.change(within(form).getByLabelText(/Số điện thoại/), { target: { value: "0912345678" } });
    fireEvent.click(within(form).getByRole("button", { name: "Thêm CTV" }));
    await openedDetail("Hồ sơ CTV", "LAN01");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Thêm CTV" })).toBeNull();
    });
    expect(router.state.location.pathname).toBe("/ctv");
    expect(router.state.location.search).toBe(`?ctv=${ID1}`);
  });
});

describe("Kỳ chi mở trên danh sách kỳ (Task 714)", () => {
  beforeEach(() => {
    fake.grants = grantsOf("affiliate.manage", "affiliate.payout.prepare");
    fake.runs = [run()];
  });

  it("bấm dòng mở hộp ?ky=<id>; Quay lại đóng hộp, vẫn ở danh sách kỳ", async () => {
    const { router } = renderAt("/ctv/ky-chi");
    fireEvent.click(await screen.findByText("2026-11"));
    await openedDetail("Kỳ chi", "Kỳ chi 2026-11");
    expect(router.state.location.pathname).toBe("/ctv/ky-chi");
    expect(router.state.location.search).toBe(`?ky=${RUN1}`);
    await backCloses(router);
    expect(router.state.location.pathname).toBe("/ctv/ky-chi");
  });

  it("vào thẳng ?ky=<id> mở đúng hộp; ✕ đóng; link cũ /ctv/ky-chi/:id là trang", async () => {
    const { router } = renderAt(`/ctv/ky-chi?ky=${RUN1}`);
    const dlg = await openedDetail("Kỳ chi", "Kỳ chi 2026-11");
    await closeDetail(dlg);
    expect(router.state.location.search).toBe("");
    cleanup();
    renderAt(`/ctv/ky-chi/${RUN1}`);
    expect(await screen.findByRole("heading", { name: "Kỳ chi 2026-11", level: 1 })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lập kỳ xong: kỳ vừa lập mở trong hộp trên danh sách kỳ", async () => {
    const { router } = renderAt("/ctv/ky-chi");
    await screen.findByText("2026-11");
    await clickWhenAllowed("Lập kỳ");
    const form = await screen.findByRole("dialog", { name: "Lập kỳ chi" });
    fake.replies.push({ status: 201, body: { run: run(), payouts: [] } });
    fireEvent.click(within(form).getByRole("button", { name: "Lập kỳ" }));
    await openedDetail("Kỳ chi", "Kỳ chi 2026-11");
    expect(router.state.location.search).toBe(`?ky=${RUN1}`);
  });
});
