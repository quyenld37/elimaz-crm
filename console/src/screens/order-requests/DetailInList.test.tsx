// @vitest-environment jsdom
// Task 714 (chủ shop chốt 17/12): chi tiết yêu cầu mở trong hộp ngay trên danh sách (?yc=<id>); ✕, Quay lại về đúng
// danh sách; vào thẳng địa chỉ mở lại đúng hộp; link cũ /don/yeu-cau/:id vẫn là trang riêng.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backCloses, expectOnList, closeDetail, openedDetail } from "../../ui/detailDialogTestkit";
import { RQ1, installFake, renderAt, request, summary, type Fake } from "./requestTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.rows = [summary()];
  fake.details.set(RQ1, request());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Yêu cầu về đơn mở trên danh sách (Task 714)", () => {
  it("bấm mã yêu cầu mở hộp ?yc=<id>; ✕ đóng, về danh sách", async () => {
    const { router } = renderAt("/don/yeu-cau");
    fireEvent.click(await screen.findByRole("link", { name: "YC0000148" }));
    const dlg = await openedDetail("Yêu cầu về đơn", /YC0000148/);
    expectOnList(router, dlg, "/don/yeu-cau", `?yc=${RQ1}`);
    await closeDetail(dlg);
    expect(router.state.location.search).toBe("");
  });

  it("Quay lại của trình duyệt khi hộp mở: đóng hộp, vẫn ở danh sách", async () => {
    const { router } = renderAt("/don/yeu-cau");
    fireEvent.click(await screen.findByRole("link", { name: "YC0000148" }));
    await screen.findByRole("dialog", { name: "Yêu cầu về đơn" });
    await backCloses(router);
    expect(router.state.location.pathname).toBe("/don/yeu-cau");
  });

  it("vào thẳng ?yc=<id> mở đúng hộp; link cũ /don/yeu-cau/:id là trang riêng", async () => {
    renderAt(`/don/yeu-cau?yc=${RQ1}`);
    await openedDetail("Yêu cầu về đơn", /YC0000148/);
    cleanup();
    renderAt(`/don/yeu-cau/${RQ1}`);
    expect(await screen.findByRole("heading", { name: /YC0000148/, level: 1 })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
