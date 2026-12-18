// @vitest-environment jsdom
// Màn Inbox (Task 174; mockup docs/mockups/m4/inbox.html trạng thái A–C; HV03, HV04, HV06, HV07 đã sửa): bộ lọc trên
// URL và nhớ trên máy, "Của tôi" (CH06), lọc nhãn (CH07), số chưa đọc theo tài khoản kênh tăng khi có tin (CH01), băng
// mất kết nối có "Tải lại ngay", âm báo tắt mặc định, trạng thái trống, mở hội thoại.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onRealtimeChanged } from "../../app/queryClient";
import { renderScreens } from "../../app/screenTestkit";
import { RealtimeStateContext } from "../../shell/realtimeState";
import { FILTERS_STORAGE_KEY, SOUND_STORAGE_KEY } from "./inboxRules";
import { ME, P1, P2, account, all, conv, convId, inboxFake, stubInbox, tag, type InboxFake } from "./inboxTestkit";
import { screens } from "./route";
import { CONVERSATION_TOPIC } from "./useConversationList";
import { changeValue, optionNames, selectedValue } from "../../ui/selectTestkit";

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const lastList = (f: InboxFake) => f.listCalls.at(-1) ?? new URLSearchParams();

function fakeWithRows(extra: Partial<InboxFake> = {}) {
  return stubInbox(
    inboxFake({
      rows: [
        conv(1, { customer: { id: "c1", name: "Phạm Thu Trang" }, unreadCount: 1, pageId: P2 }),
        conv(2, { customer: { id: "c2", name: "Lê Hà My" }, assignee: { id: ME, name: "Trần Minh An" } }),
      ],
      counts: {
        byPage: [
          { pageId: P1, unread: 120, open: 150 },
          { pageId: P2, unread: 9, open: 50 },
        ],
        mine: 1,
        unassigned: 1,
      },
      tags: [tag(1, { name: "Hỏi size" }), tag(2, { name: "Đã lên đơn" })],
      ...extra,
    }),
  );
}

it("tài khoản kênh trong nút lọc (mockup ux-1612): mỗi tài khoản kèm số chưa đọc; chọn → lọc pageId, URL có page, nút lọc đếm 1", async () => {
  const f = fakeWithRows();
  const { router } = renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  // Tổng chưa đọc của nền tảng đang xem nằm trên ô chọn nền tảng.
  expect(screen.getByRole("button", { name: "Nền tảng" }).textContent).toContain("99+ chưa đọc");
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  const acc = screen.getByRole("combobox", { name: "Tài khoản kênh" });
  expect(selectedValue(acc)).toBe("*");
  expect(optionNames(acc)).toContain("ELIMAZ Sale · 9 chưa đọc");
  changeValue(acc, P2);
  await waitFor(() => {
    expect(lastList(f).get("pageId")).toBe(P2);
  });
  expect(router.state.location.search).toContain(`page=${P2}`);
  expect(screen.getByRole("button", { name: "Bộ lọc, đang bật 1" })).toBeTruthy();
});

it("chọn Của tôi → yêu cầu có assignee=me, URL có tham số, Bỏ lọc hiện; chọn nhãn → tagId", async () => {
  const f = fakeWithRows();
  const { router } = renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  expect(screen.queryByRole("button", { name: "Bỏ lọc" })).toBeNull();
  // HV6: "Của tôi" là nhãn lọc nhanh; nhãn, trạng thái, loại tin nằm trong nút Lọc.
  fireEvent.click(screen.getByRole("button", { name: "Của tôi" }));
  await waitFor(() => {
    expect(lastList(f).get("assignee")).toBe("me");
  });
  expect(router.state.location.search).toContain("assignee=me");
  await waitFor(() => {
    expect(screen.queryByText("Phạm Thu Trang")).toBeNull();
  });
  expect(screen.getByText("Lê Hà My")).toBeTruthy();
  // "Bỏ lọc" và bộ lọc phụ nằm trong nút lọc (phễu) cạnh ô tìm.
  fireEvent.click(screen.getByRole("button", { name: /^Bộ lọc/ }));
  expect(screen.getAllByRole("button", { name: "Bỏ lọc" }).length).toBeGreaterThan(0);
  changeValue(screen.getByLabelText("Nhãn"), tag(1).id);
  await waitFor(() => {
    expect(lastList(f).get("tagId")).toBe(tag(1).id);
  });
  expect(lastList(f).get("assignee")).toBe("me");
});

it("HV06: bộ lọc nhớ trên máy; mở /inbox không tham số → dùng bộ lọc đã lưu; Bỏ lọc về mặc định", async () => {
  const f = fakeWithRows();
  const first = renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  fireEvent.click(screen.getByRole("button", { name: /^Chưa đọc/ }));
  await waitFor(() => {
    expect(lastList(f).get("unread")).toBe("true");
  });
  expect(localStorage.getItem(FILTERS_STORAGE_KEY)).toContain("unread=1");
  first.unmount();

  f.listCalls.length = 0;
  const second = renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  expect(f.listCalls.every((q) => q.get("unread") === "true")).toBe(true);
  expect(second.router.state.location.search).toContain("unread=1");
  expect(screen.getByRole("button", { name: /^Chưa đọc/ }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /^Bộ lọc/ }));
  fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc" }));
  await waitFor(() => {
    expect(lastList(f).get("unread")).toBeNull();
  });
  expect(second.router.state.location.search).toBe("");
  expect(lastList(f).get("status")).toBe("open");
});

it("CH01: báo hiệu tin mới của X → X lên đầu, số chưa đọc của X và của Page tăng", async () => {
  const f = fakeWithRows();
  const { qc, container } = renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  const names = () => [...container.querySelectorAll(".cv-n")].map((n) => n.textContent);
  expect(names()).toEqual(["Phạm Thu Trang", "Lê Hà My"]);

  const x = convId(2);
  f.rows = f.rows.map((r) => (r.id === x ? { ...r, lastMessageAt: new Date().toISOString(), unreadCount: 1 } : r));
  f.counts = {
    ...f.counts,
    byPage: [
      { pageId: P1, unread: 121, open: 150 },
      { pageId: P2, unread: 9, open: 50 },
    ],
  };
  act(() => {
    onRealtimeChanged(qc, { topic: CONVERSATION_TOPIC, entity: { type: "conversation", id: x } });
  });
  await waitFor(() => {
    expect(names()).toEqual(["Lê Hà My", "Phạm Thu Trang"]);
  });
  const row = within(screen.getByText("Lê Hà My").closest("a") ?? document.body);
  expect(row.getByText("1").getAttribute("aria-label")).toBe("1 chưa đọc");
  await waitFor(() => {
    expect(optionNames(screen.getByRole("button", { name: "Nền tảng" }))).toContain("FacebookMặc định130");
  });
  expect(f.listCalls.filter((q) => q.get("updatedSince") !== null)).toHaveLength(1);
});

it("HV04, C1: âm báo là biểu tượng chuông (tắt mặc định); bấm → bật, nhớ trên máy; không còn tiêu đề to và câu mô tả", async () => {
  fakeWithRows();
  renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  expect(screen.queryByRole("heading", { name: "Hộp chat" })).toBeNull();
  expect(screen.queryByText(/Tin nhắn và comment của mọi tài khoản kênh chung một chỗ/)).toBeNull();
  const btn = screen.getByRole("button", { name: "Âm báo tin mới" });
  expect(btn.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(btn);
  expect(btn.getAttribute("aria-pressed")).toBe("true");
  expect(localStorage.getItem(SOUND_STORAGE_KEY)).toBe("1");
});

it("C1, C8: có ô #top-slot của khung thì chip và chuông dựng vào thanh trên (portal), không vẽ trong trang", async () => {
  fakeWithRows();
  const slot = document.createElement("span");
  slot.id = "top-slot";
  document.body.appendChild(slot);
  const { container } = renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  expect(within(slot).getByRole("button", { name: "Âm báo tin mới" })).toBeTruthy();
  expect(within(slot).getByRole("button", { name: /^Khách chưa trả lời/ })).toBeTruthy();
  expect(container.querySelector(".inbox-bar")).toBeNull();
  cleanup();
  slot.remove();
});

it("điện thoại (dưới 768px, vỏ Task 719): chip và chuông dựng vào ô #top-slot-phone, không vào ô máy tính đang ẩn", async () => {
  fakeWithRows();
  const wide = document.createElement("span");
  wide.id = "top-slot";
  const phone = document.createElement("span");
  phone.id = "top-slot-phone";
  document.body.append(wide, phone);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((q: string) => ({
      matches: q === "(max-width: 767px)",
      media: q,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  try {
    renderScreens(screens, "/inbox");
    await screen.findByText("Phạm Thu Trang");
    expect(within(phone).getByRole("button", { name: "Âm báo tin mới" })).toBeTruthy();
    expect(within(phone).getByRole("button", { name: /^Khách chưa trả lời/ })).toBeTruthy();
    expect(wide.childElementCount).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    cleanup();
    wide.remove();
    phone.remove();
  }
});

it("HV07: lớp realtime đang nối lại → băng Mất kết nối có Tải lại ngay; bấm → tải lại danh sách", async () => {
  const f = fakeWithRows();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    screens.map((s) => ({ path: s.path, element: s.element })),
    { initialEntries: ["/inbox"] },
  );
  render(
    <QueryClientProvider client={qc}>
      <RealtimeStateContext value="reconnecting">
        <RouterProvider router={router} />
      </RealtimeStateContext>
    </QueryClientProvider>,
  );
  await screen.findByText("Phạm Thu Trang");
  expect(screen.getByText("Mất kết nối, đang nối lại.")).toBeTruthy();
  const n = f.listCalls.length;
  fireEvent.click(screen.getByRole("button", { name: "Tải lại ngay" }));
  await waitFor(() => {
    expect(f.listCalls.length).toBe(n + 1);
  });
});

it("không có hội thoại nào khi đang lọc chưa đọc → trạng thái trống có Bỏ lọc", async () => {
  stubInbox(inboxFake({ counts: { byPage: [], mine: 0, unassigned: 0 } }));
  renderScreens(screens, "/inbox?unread=1");
  await screen.findByText("Không có hội thoại nào");
  expect(screen.getByText("Không còn tin chưa đọc. Bỏ lọc để xem cả hội thoại đã đọc.")).toBeTruthy();
});

it("Page mất kết nối (HV08, chủ shop 17/12): không còn băng đỏ; ô nền tảng ghi 'Mất kết nối', menu có dòng Kết nối lại; chip trong ô tài khoản", async () => {
  stubInbox(
    inboxFake({
      grants: [all("conversation.read"), all("channel.manage")],
      accounts: [
        account(P1, "ELIMAZ Official", { status: "degraded", statusReason: "token_invalid" }),
        account(P2, "ELIMAZ Sale", { sendMode: "read_only" }),
      ],
    }),
  );
  renderScreens(screens, "/inbox");
  const trigger = await screen.findByRole("button", { name: "Nền tảng" });
  await waitFor(() => {
    expect(trigger.textContent).toContain("Mất kết nối");
  });
  expect(screen.queryByText("Page ELIMAZ Official mất kết nối.")).toBeNull();
  expect(screen.queryByText(/ELIMAZ Sale đang ở chế độ chỉ xem/)).toBeNull();
  fireEvent.keyDown(trigger, { key: "Enter" });
  const fix = screen.getByRole("menuitem", { name: /ELIMAZ Official/ });
  expect(fix.textContent).toContain("Kết nối lại");
  expect(fix.hasAttribute("data-disabled")).toBe(false);
  expect(screen.queryByRole("menuitem", { name: /ELIMAZ Sale/ })).toBeNull();
  fireEvent.keyDown(fix, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: /^Bộ lọc/ }));
  const names = optionNames(screen.getByRole("combobox", { name: "Tài khoản kênh" }));
  expect(names.some((n) => n.startsWith("ELIMAZ Official · Mất kết nối"))).toBe(true);
  expect(names.some((n) => n.startsWith("ELIMAZ Sale · Chỉ xem"))).toBe(true);
});

it("/inbox/:id: dòng đang mở sáng, có khung hội thoại và nút quay lại danh sách giữ bộ lọc", async () => {
  fakeWithRows();
  const { container } = renderScreens(screens, `/inbox/${convId(2)}?assignee=me`);
  await screen.findByText("Lê Hà My");
  expect(container.querySelector(".chat")?.className).toContain("has-conv");
  expect(screen.getByText("Lê Hà My").closest("a")?.getAttribute("aria-current")).toBe("true");
  const back = await screen.findByRole("link", { name: "Về danh sách hội thoại" });
  expect(back.getAttribute("href")).toBe("/inbox?assignee=me");
});

it("lỗi API danh sách → câu lỗi tiếng Việt, không vẽ như danh sách rỗng", async () => {
  fakeWithRows({ listError: { status: 403, body: { error: "forbidden", request_id: "t" } } });
  renderScreens(screens, "/inbox");
  await screen.findByRole("alert");
  expect(screen.queryByText("Không có hội thoại nào")).toBeNull();
  expect(screen.queryByText("Đang tải hội thoại…")).toBeNull();
});

it("mockup ux-1612: ô tìm + nút phễu; 6 chip lọc nhanh; tài khoản, trạng thái, người, nhãn chỉ hiện khi mở nút phễu", async () => {
  const f = fakeWithRows();
  renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  expect(screen.getByRole("searchbox", { name: "Tìm theo tên, SĐT hoặc nội dung" })).toBeTruthy();
  const quick = within(screen.getByRole("group", { name: "Lọc nhanh" }));
  for (const n of ["Mọi tin", "Chưa đọc", "Của tôi", "Tin nhắn", "Bình luận", "Chưa nhận"]) {
    expect(quick.getByRole("button", { name: new RegExp(`^${n}`) })).toBeTruthy();
  }
  // Số chưa đọc ghi cạnh nhãn Chưa đọc (120 + 9 = 129 → 99+).
  expect(quick.getByRole("button", { name: /^Chưa đọc/ }).textContent).toContain("99+");
  expect(quick.getByRole("button", { name: "Mọi tin" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByLabelText("Trạng thái")).toBeNull();
  expect(screen.queryByLabelText("Tài khoản kênh")).toBeNull();
  // Tin nhắn / Bình luận thay ô "Loại" cũ.
  fireEvent.click(quick.getByRole("button", { name: "Bình luận" }));
  await waitFor(() => {
    expect(lastList(f).get("kind")).toBe("comment");
  });
  expect(quick.getByRole("button", { name: "Mọi tin" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(quick.getByRole("button", { name: "Mọi tin" }));
  await waitFor(() => {
    expect(lastList(f).get("kind")).toBeNull();
  });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  changeValue(screen.getByLabelText("Trạng thái"), "pending");
  await waitFor(() => {
    expect(lastList(f).get("status")).toBe("pending");
  });
  // Bộ lọc phụ được đếm trên nút phễu và hiện thành thẻ bỏ riêng.
  expect(screen.getByRole("button", { name: "Bộ lọc, đang bật 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc Chờ khách" }));
  await waitFor(() => {
    expect(lastList(f).get("status")).toBe("open");
  });
});

it("HV6: chưa nối Page nào → ô trống chỉ đường nối Page (có channel.manage); không có quyền thì chỉ nói nhờ quản trị", async () => {
  stubInbox(inboxFake({ accounts: [], grants: [all("conversation.read"), all("channel.manage")] }));
  renderScreens(screens, "/inbox");
  expect(await screen.findByText("Chưa nối Page nào")).toBeTruthy();
  const link = screen.getByRole("link", { name: "Mở trang kênh" });
  expect(link.getAttribute("href")).toBe("/settings/channels");
  cleanup();
  stubInbox(inboxFake({ accounts: [], grants: [all("conversation.read")] }));
  renderScreens(screens, "/inbox");
  expect(await screen.findByText("Chưa nối Page nào")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Mở trang kênh" })).toBeNull();
  expect(screen.getByText(/Nhờ quản trị nối page trên Pancake/)).toBeTruthy();
});

it("HV6: đã nối Page nhưng chưa có tin → ô trống nói chưa có tin, không bảo nối Page", async () => {
  stubInbox(inboxFake({ rows: [] }));
  renderScreens(screens, "/inbox");
  expect(await screen.findByText("Không có hội thoại nào")).toBeTruthy();
  expect(screen.getByText(/Chưa có tin nhắn hay comment nào/)).toBeTruthy();
  expect(screen.queryByText("Chưa nối Page nào")).toBeNull();
});

it("HV6: gõ vào ô tìm rồi URL cập nhật thì ô không bị dựng lại (giữ chữ đang gõ, không mất focus)", async () => {
  fakeWithRows();
  const { router } = renderScreens(screens, "/inbox");
  await screen.findByText("Phạm Thu Trang");
  const box = screen.getByRole<HTMLInputElement>("searchbox", { name: "Tìm theo tên, SĐT hoặc nội dung" });
  box.focus();
  changeValue(box, "Trang");
  await waitFor(() => {
    expect(router.state.location.search).toContain("q=Trang");
  });
  const after = screen.getByRole<HTMLInputElement>("searchbox", { name: "Tìm theo tên, SĐT hoặc nội dung" });
  expect(after).toBe(box);
  expect(after.value).toBe("Trang");
  expect(document.activeElement).toBe(box);
});
