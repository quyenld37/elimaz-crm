// @vitest-environment jsdom
// Tab Quy tắc hoa hồng: chưa đọc được chế độ chương trình thì không vẽ nút Ngừng ở quy tắc mặc định.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ctvGia } from "../../../qa/fakeCtv";
import { ME } from "../../../qa/fakeKyChi";
import { emptyWrites } from "../../app/screenTestkit";
import { openCtv } from "./ctvTestkit";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("cài đặt chưa đọc được: quy tắc mặc định không có nút Ngừng, quy tắc khác vẫn có", async () => {
  openCtv(
    "/ctv/cai-dat?tab=quy-tac",
    emptyWrites(),
    ["affiliate.read", "affiliate.settings.manage", "affiliate.rules.manage", "affiliate.rules.approve"],
    { userId: ME, isOwner: true },
    (method, url, body, key) =>
      url.pathname === "/api/v1/affiliate-settings" ? undefined : ctvGia(method, url, body, key, "http://gia/ctv"),
  );
  const target = (await screen.findAllByText("Mọi CTV, mọi sản phẩm")).map((x) => x.closest("tr, li"));
  expect(target.length).toBeGreaterThan(0);
  for (const row of target) expect(row?.textContent).not.toContain("Ngừng");
  expect(screen.getAllByRole("button", { name: "Ngừng" }).length).toBeGreaterThan(0);
});
