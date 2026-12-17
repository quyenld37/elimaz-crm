// @vitest-environment jsdom
// Quay về từ Facebook (kế hoạch M4 Task 178 Step 1; mockup ket-noi-page.html trạng thái B; HV35).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderScreens } from "../../app/screenTestkit";
import { newFake, stubDialog, stubKenh, type KenhFake } from "./kenhTestkit";
import type { FacebookPageOption } from "../../api";
import { SLOW_MS, TEXT_NO_CODE } from "./FacebookCallback";
import { screens } from "./route";
import { isChecked } from "../../ui/selectTestkit";

const CALLBACK = "/settings/channels/facebook/callback";
const SESSION = "0195f3b2-0000-7000-8000-0000000a0099";
let fake: KenhFake;
let searchAtExchange: string | null;
/** Có thì lời gọi đổi mã chờ lời hứa này rồi mới đi (xem hộp chọn Page lúc đang chờ Facebook). */
let exchangeGate: Promise<void> | null;

beforeEach(() => {
  stubDialog();
  fake = stubKenh(newFake());
  searchAtExchange = null;
  exchangeGate = null;
  const inner = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      if (new URL(req.url).pathname === "/api/v1/channels/facebook/oauth/exchange") {
        searchAtExchange = window.location.search;
        if (exchangeGate !== null) await exchangeGate;
      }
      return inner(req);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const PAGES = {
  sessionId: SESSION,
  pages: [
    { pageId: "256660660862565", name: "ELIMAZ", canMessage: true, canModerate: true, connectedElsewhere: false },
    {
      pageId: "100000000000003",
      name: "ELIMAZ Outlet",
      canMessage: true,
      canModerate: false,
      connectedElsewhere: false,
    },
    {
      pageId: "100000000000004",
      name: "Shop Thử Nghiệm",
      canMessage: true,
      canModerate: true,
      connectedElsewhere: false,
    },
  ],
};

/** Hộp chọn Page đã có danh sách (hộp mở ngay khi quay về, lúc đầu còn khung xương). */
async function picker() {
  await screen.findByRole("dialog", { name: "Chọn Page để kết nối" });
  await waitFor(() => {
    expect(screen.queryByText("Đang lấy danh sách Page từ Facebook…")).toBeNull();
  });
  return screen.getByRole("dialog", { name: "Chọn Page để kết nối" });
}

function open(search: string) {
  window.history.pushState(null, "", `${CALLBACK}${search}`);
  return renderScreens(screens, `${CALLBACK}${search}`, [{ path: "/settings/channels", element: <p>Trang kênh</p> }]);
}

it("?code=abc&state=xyz → exchangeFacebookOAuth({code, state}); trước lời gọi đó location.search đã rỗng", async () => {
  fake.replies.push({ status: 200, body: PAGES });
  open("?code=abc&state=xyz");
  await screen.findByRole("dialog", { name: "Chọn Page để kết nối" });
  const ex = fake.writes.filter((w) => w.path === "/api/v1/channels/facebook/oauth/exchange");
  expect(ex).toHaveLength(1);
  expect(ex[0]?.body).toEqual({ code: "abc", state: "xyz" });
  expect(ex[0]?.key).not.toBeNull();
  expect(searchAtExchange).toBe("");
  expect(window.location.search).toBe("");
  expect(window.location.pathname).toBe(CALLBACK);
});

const radio = (dlg: HTMLElement, name: RegExp) => within(dlg).getByRole("radio", { name });

it("hộp chọn Page: thẻ có tên, loại Page, ID; Page thiếu quyền xếp dưới kèm lý do và cách sửa; chọn → connect kèm sessionId; xong về Kênh kết nối kèm state", async () => {
  fake.replies.push({ status: 200, body: PAGES });
  const { router } = open("?code=abc&state=xyz");
  const dlg = await picker();
  expect(within(dlg).getByText(/Facebook cho CRM thấy 3 Page/)).toBeTruthy();
  const outlet = radio(dlg, /ELIMAZ Outlet.*Thiếu quyền kiểm duyệt comment/);
  expect(outlet).toHaveProperty("disabled", true);
  expect(within(dlg).getByText(/Nhờ quản trị Page cấp quyền này cho bạn rồi kết nối lại/)).toBeTruthy();
  const order = within(dlg)
    .getAllByRole("radio")
    .map((r) => r.closest("label")?.textContent ?? "");
  expect(order[2]).toContain("ELIMAZ Outlet");
  expect(within(dlg).getByText(/Page mới vào ở chế độ chỉ xem/)).toBeTruthy();
  expect(within(dlg).queryByText(/hết hạn sau 30 phút/)).toBeNull();
  // Hai Page dùng được: chưa chọn sẵn, nút Kết nối khóa.
  expect(within(dlg).getByRole("button", { name: "Kết nối" })).toHaveProperty("disabled", true);
  fireEvent.click(radio(dlg, /Shop Thử Nghiệm/));
  fireEvent.click(within(dlg).getByRole("button", { name: "Kết nối Shop Thử Nghiệm" }));
  await waitFor(() => {
    expect(router.state.location.pathname).toBe("/settings/channels");
  });
  const c = fake.writes.find((w) => w.path === "/api/v1/channels/facebook/pages");
  expect(c?.body).toEqual({ pageId: "100000000000004", sessionId: SESSION });
  // Kênh kết nối đọc `state.connected` rồi xóa ngay (ChannelsPage); bằng chứng state tới nơi là băng "Đã nối …".
  expect(await screen.findByText(/^Đã nối .* · đang chỉ xem$/u)).toBeTruthy();
});

it("chỉ có một Page dùng được → chọn sẵn", async () => {
  fake.replies.push({
    status: 200,
    body: { sessionId: SESSION, pages: (PAGES.pages as FacebookPageOption[]).slice(0, 2) },
  });
  open("?code=abc&state=xyz");
  const dlg = await picker();
  expect(isChecked(radio(dlg, /^ELIMAZ$/))).toBe(true);
  expect(within(dlg).getByRole("button", { name: "Kết nối ELIMAZ" })).toHaveProperty("disabled", false);
});

it("Page đã nối ở CRM khác báo ngay trong danh sách và không chọn được", async () => {
  fake.replies.push({
    status: 200,
    body: {
      sessionId: SESSION,
      pages: [
        { pageId: "9", name: "Shop Thử", canMessage: true, canModerate: true, connectedElsewhere: true },
        { pageId: "1", name: "Nàng Công Sở", canMessage: true, canModerate: true, connectedElsewhere: false },
      ],
    },
  });
  open("?code=abc&state=xyz");
  const dlg = await picker();
  expect(within(dlg).getByText("Đang nối với một CRM khác.")).toBeTruthy();
  expect(radio(dlg, /Shop Thử/)).toHaveProperty("disabled", true);
});

it("thẻ Page: ảnh đại diện và loại Page (chuỗi nguyên của Meta); ảnh lỗi lùi về chữ viết tắt", async () => {
  fake.replies.push({
    status: 200,
    body: {
      sessionId: SESSION,
      pages: [
        {
          pageId: "256660660862565",
          name: "ELIMAZ Outlet",
          canMessage: true,
          canModerate: true,
          connectedElsewhere: false,
          pictureUrl: "https://scontent.example/o.jpg",
          category: "Clothing (Brand)",
        },
      ],
    },
  });
  open("?code=abc&state=xyz");
  const dlg = await picker();
  expect(within(dlg).getByText(/Clothing \(Brand\) · ID 256660660862565/)).toBeTruthy();
  const img = within(dlg).getByRole("img", { name: "ELIMAZ Outlet" });
  expect(img.getAttribute("src")).toBe("https://scontent.example/o.jpg");
  fireEvent.error(img);
  expect(within(dlg).getByRole("img", { name: "ELIMAZ Outlet" }).textContent).toBe("EO");
});

it("từ 6 Page có ô tìm lọc theo tên (bỏ dấu); ít hơn thì không có", async () => {
  const many = Array.from({ length: 6 }, (_, i) => ({
    pageId: String(i + 1),
    name: i === 3 ? "Nàng Công Sở" : `Page ${String(i + 1)}`,
    canMessage: true,
    canModerate: true,
    connectedElsewhere: false,
  }));
  fake.replies.push({ status: 200, body: { sessionId: SESSION, pages: many } });
  open("?code=abc&state=xyz");
  const dlg = await picker();
  fireEvent.change(within(dlg).getByRole("searchbox", { name: "Tìm Page" }), { target: { value: "nang cong" } });
  await waitFor(() => {
    expect(within(dlg).getAllByRole("radio")).toHaveLength(1);
  });
  expect(radio(dlg, /Nàng Công Sở/)).toBeTruthy();
});

it("0 Page: nói tài khoản không quản trị Page nào, nút đăng nhập tài khoản khác bắt đầu lại, không có nút Kết nối", async () => {
  fake.replies.push(
    { status: 200, body: { sessionId: SESSION, pages: [] } },
    { status: 200, body: { authorizeUrl: "https://www.facebook.com/dialog/oauth?x=9" } },
  );
  open("?code=abc&state=xyz");
  const dlg = await picker();
  expect(within(dlg).getByText("Tài khoản này không quản trị Page nào.")).toBeTruthy();
  expect(within(dlg).queryByRole("button", { name: /^Kết nối/ })).toBeNull();
  fireEvent.click(within(dlg).getByRole("button", { name: "Đăng nhập tài khoản Facebook khác" }));
  await waitFor(() => {
    expect(fake.writes.some((w) => w.path === "/api/v1/channels/facebook/oauth/start")).toBe(true);
  });
});

it("HV2: hộp chọn Page mở ngay khi quay về, có khung xương và chữ đang lấy; quá 15 giây báo Facebook chậm kèm Thử lại", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let release: () => void = () => undefined;
    exchangeGate = new Promise((r) => {
      release = r;
    });
    fake.replies.push({ status: 200, body: PAGES });
    open("?code=abc&state=xyz");
    const dlg = await screen.findByRole("dialog", { name: "Chọn Page để kết nối" });
    expect(within(dlg).getByText("Đang lấy danh sách Page từ Facebook…")).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Kết nối" })).toHaveProperty("disabled", true);
    expect(within(dlg).queryByText(/Facebook đang chậm/)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_MS + 100);
    });
    expect(within(dlg).getByText("Facebook đang chậm, vẫn đang chờ…")).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Thử lại" })).toBeTruthy();
    release();
    expect(await screen.findByRole("radio", { name: /Shop Thử Nghiệm/ })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("HV4: Hủy trong hộp chọn Page về trang Kênh kết nối", async () => {
  fake.replies.push({ status: 200, body: PAGES });
  const { router } = open("?code=abc&state=xyz");
  const dlg = await picker();
  fireEvent.click(within(dlg).getByRole("button", { name: "Hủy" }));
  await waitFor(() => {
    expect(router.state.location.pathname).toBe("/settings/channels");
  });
});

/** Mở trang quay về, chọn Page ELIMAZ và bấm Kết nối; trả hộp chọn. */
async function connectElimaz() {
  open("?code=abc&state=xyz");
  const dlg = await picker();
  fireEvent.click(radio(dlg, /^ELIMAZ$/));
  fireEvent.click(within(dlg).getByRole("button", { name: "Kết nối ELIMAZ" }));
  return dlg;
}

it.each([
  [409, "page_connected_elsewhere", 'Page "ELIMAZ" đang nối với một CRM khác.', /Gỡ ở CRM kia trước rồi thử lại/],
  [422, "page_not_accessible", 'Chưa đủ quyền trên Page "ELIMAZ".', /cần quyền nhắn tin và kiểm duyệt comment/],
])("kết nối bị từ chối %i %s → câu theo mockup kèm tên Page, ở lại hộp chọn", async (status, error, title, detail) => {
  fake.replies.push({ status: 200, body: PAGES }, { status, body: { error, request_id: "r" } });
  const dlg = await connectElimaz();
  expect(await within(dlg).findByText(title)).toBeTruthy();
  expect(within(dlg).getByText(detail)).toBeTruthy();
  expect(screen.getByRole("dialog", { name: "Chọn Page để kết nối" })).toBeTruthy();
});

it("phiên hết hạn (400 oauth_state_invalid) → hộp lỗi, không có hộp chọn Page", async () => {
  fake.replies.push({ status: 400, body: { error: "oauth_state_invalid", request_id: "r" } });
  open("?code=abc&state=xyz");
  expect(await screen.findByText("Phiên kết nối đã hết hạn hoặc đã dùng.")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  // Lỗi báo ở đầu trang, có Thử lại và Đóng (không nằm mãi dưới danh sách).
  const box = screen.getByRole("alert");
  expect(within(box).getByRole("button", { name: "Thử lại" })).toBeTruthy();
  expect(within(box).getByRole("button", { name: "Đóng" })).toBeTruthy();
  expect(window.location.search).toBe("");
});

it("Facebook không trả code (người dùng hủy) → báo, không gọi API; tham số lỗi cũng bị xóa khỏi thanh địa chỉ", async () => {
  const { router } = open("?error=access_denied&state=xyz");
  expect(await screen.findByText(TEXT_NO_CODE)).toBeTruthy();
  expect(fake.writes).toHaveLength(0);
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Đóng" }));
  await waitFor(() => {
    expect(router.state.location.pathname).toBe("/settings/channels");
  });
  expect(window.location.search).toBe("");
});

it("lỗi kết nối giữ tên Page lúc lỗi, chọn Page khác sau đó không đổi tên trong câu báo", async () => {
  fake.replies.push(
    { status: 200, body: PAGES },
    { status: 409, body: { error: "page_connected_elsewhere", request_id: "r" } },
  );
  const dlg = await connectElimaz();
  expect(await within(dlg).findByText('Page "ELIMAZ" đang nối với một CRM khác.')).toBeTruthy();
  fireEvent.click(radio(dlg, /Shop Thử Nghiệm/));
  expect(within(dlg).getByText('Page "ELIMAZ" đang nối với một CRM khác.')).toBeTruthy();
  expect(within(dlg).queryByText(/Page "Shop Thử Nghiệm" đang nối/)).toBeNull();
});

it("Thử lại ở trang lỗi mà Facebook không mở được thì hiện lỗi, không im lặng", async () => {
  fake.replies.push(
    { status: 400, body: { error: "oauth_state_invalid", request_id: "r" } },
    { status: 500, body: { error: "internal", request_id: "r2" } },
  );
  open("?code=abc&state=xyz");
  await screen.findByText("Phiên kết nối đã hết hạn hoặc đã dùng.");
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Thử lại" }));
  await waitFor(() => {
    expect(fake.writes.some((w) => w.path === "/api/v1/channels/facebook/oauth/start")).toBe(true);
  });
  await waitFor(() => {
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(2);
  });
});
