// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { renderScreens } from "../../app/screenTestkit";
import { P1, P2, SALE, account, conv, inboxFake, stubInbox, type InboxFake } from "./inboxTestkit";
import { DEFAULT_PLATFORM_KEY, platformOf, platformsOf } from "./platform";
import { screens } from "./route";

// Mockup ux-1612 (chủ shop chốt 16/12/2026): mọi kênh về chung Hộp chat; ô chọn nền tảng đầu danh sách, mặc định
// Facebook, đổi mặc định được trên máy.
const lastList = (f: InboxFake) => f.listCalls.at(-1) ?? new URLSearchParams();
const pancakeFB = account(P1, "Nàng Công Sở", { channel: "pancake", externalId: "1487628587763358" });
const pancakeTT = account(P2, "Mèo", { channel: "pancake", externalId: "tt_6711731671916708866" });

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("nền tảng của tài khoản: Facebook nối thẳng, Zalo, page Pancake theo tiền tố mã page", () => {
  expect(platformOf(account(P1, "a"))).toBe("facebook");
  expect(platformOf(account(P1, "a", { channel: "zalo", externalId: "266922216953909495" }))).toBe("zalo");
  expect(platformOf(pancakeFB)).toBe("facebook");
  expect(platformOf(pancakeTT)).toBe("tiktok");
  expect(platformOf(account(P1, "a", { channel: "pancake", externalId: "lạ_1" }))).toBe("other");
  expect(platformsOf([pancakeTT, pancakeFB, pancakeFB])).toEqual(["facebook", "tiktok"]);
});

/** Mở /inbox, chờ ô nền tảng có đủ lựa chọn (danh sách kênh đã tải) rồi trả ô chọn. */
async function openInbox() {
  renderScreens(screens, "/inbox");
  const sel = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Nền tảng" });
  await screen.findByRole("option", { name: /TikTok/ });
  return sel;
}

function fake() {
  return stubInbox(
    inboxFake({
      accounts: [pancakeFB, pancakeTT],
      grants: SALE,
      rows: [
        conv(1, { customer: { id: "c1", name: "Khách Facebook Một" }, pageId: P1 }),
        conv(2, { customer: { id: "c2", name: "Khách TikTok Hai" }, pageId: P2 }),
      ],
      counts: {
        byPage: [
          { pageId: P1, unread: 4, open: 5 },
          { pageId: P2, unread: 128, open: 130 },
        ],
        mine: 0,
        unassigned: 0,
      },
    }),
  );
}

it("mở Hộp chat lần đầu: nền tảng Facebook (mặc định), lọc theo Page Facebook ở máy chủ; số chưa đọc từng nền tảng", async () => {
  const f = fake();
  const sel = await openInbox();
  await waitFor(() => {
    expect(lastList(f).get("pageId")).toBe(P1);
  });
  const labels = Array.from(sel.options).map((o) => o.textContent);
  expect(labels).toEqual([
    "Tất cả nền tảng · 99+ chưa đọc",
    "Facebook · 4 chưa đọc · mặc định",
    "TikTok · 99+ chưa đọc",
  ]);
  expect(sel.value).toBe("facebook");
  expect(screen.queryByRole("button", { name: "Đặt làm mặc định" })).toBeNull();
});

it("đổi sang Tất cả: bỏ lọc Page; Đặt làm mặc định lưu trên máy, lần mở sau về nền tảng đó", async () => {
  const f = fake();
  fireEvent.change(await openInbox(), { target: { value: "all" } });
  await waitFor(() => {
    expect(lastList(f).get("pageId")).toBeNull();
  });
  expect(await screen.findByText("Khách TikTok Hai")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Đặt làm mặc định" }));
  expect(localStorage.getItem(DEFAULT_PLATFORM_KEY)).toBe("all");
  expect(screen.queryByRole("button", { name: "Đặt làm mặc định" })).toBeNull();
  cleanup();
  const g = fake();
  renderScreens(screens, "/inbox");
  expect(await screen.findByRole<HTMLSelectElement>("combobox", { name: "Nền tảng" })).toHaveProperty("value", "all");
  await waitFor(() => {
    expect(g.listCalls.length).toBeGreaterThan(0);
  });
  expect(lastList(g).get("pageId")).toBeNull();
});

it("chọn TikTok: lọc theo Page TikTok", async () => {
  const f = fake();
  fireEvent.change(await openInbox(), { target: { value: "tiktok" } });
  await waitFor(() => {
    expect(lastList(f).get("pageId")).toBe(P2);
  });
});

it("nền tảng có hai Page: lọc trong trang đã tải, ẩn hội thoại của Page nền tảng khác, giữ hội thoại của tài khoản lạ", async () => {
  const fb2 = account("0195f3b2-0000-7000-8000-00000000a003", "Page Hai", { channel: "pancake", externalId: "222" });
  const f = stubInbox(
    inboxFake({
      accounts: [pancakeFB, fb2, pancakeTT],
      grants: SALE,
      rows: [
        conv(1, { customer: { id: "c1", name: "Khách Page Một" }, pageId: P1 }),
        conv(2, { customer: { id: "c2", name: "Khách TikTok" }, pageId: P2 }),
        conv(3, { customer: { id: "c3", name: "Khách Page Hai" }, pageId: fb2.id }),
        conv(4, { customer: { id: "c4", name: "Khách tài khoản lạ" }, pageId: "0195f3b2-0000-7000-8000-00000000a0ff" }),
      ],
    }),
  );
  renderScreens(screens, "/inbox");
  expect(await screen.findByText("Khách Page Hai")).toBeTruthy();
  expect(screen.getByText("Khách Page Một")).toBeTruthy();
  expect(screen.getByText("Khách tài khoản lạ")).toBeTruthy();
  expect(screen.queryByText("Khách TikTok")).toBeNull();
  expect(lastList(f).get("pageId")).toBeNull();
});
