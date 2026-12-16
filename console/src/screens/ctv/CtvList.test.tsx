// @vitest-environment jsdom
// Danh sách CTV: 0 dòng, nhiều dòng, thẻ đếm lọc theo trạng thái, tiền âm.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ID2, installFake, listItem, renderAt, type Fake } from "./ctvTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Danh sách CTV", () => {
  it("0 dòng: báo chưa có CTV", async () => {
    renderAt("/ctv");
    expect(await screen.findByText("Chưa có CTV nào")).toBeTruthy();
  });

  it("nhiều dòng: mã, họ tên, tiền có dấu âm; bấm thẻ đếm gửi bộ lọc trạng thái", async () => {
    fake.items = [
      listItem(),
      listItem({ id: ID2, code: "BAO02", fullName: "Trần Văn Bảo", approved: -7200, identityVerified: false }),
    ];
    fake.counts = { pending: 3, active: 2, suspended: 0, closed: 0, rejected: 0 };
    renderAt("/ctv");
    const row = await screen.findByRole("row", { name: /BAO02/ });
    expect(within(row).getByText("−7.200 ₫")).toBeTruthy();
    expect(screen.getByText("690.000 ₫")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Chờ duyệt/ }));
    await waitFor(() => {
      expect(fake.listQueries.some((q) => q.get("status") === "pending")).toBe(true);
    });
  });
});
