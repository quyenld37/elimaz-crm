// @vitest-environment jsdom
// Số đỏ chưa đọc cạnh mục "Hộp chat" của menu (Task 592): cộng số hội thoại chưa đọc của mọi Page máy chủ trả về
// (máy chủ đã lọc theo Page của người xem), 0 hay chưa đọc được → không vẽ gì, tải lại khi có báo hiệu.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryKey } from "../../app/queryClient";
import { ChatNavCount } from "./ChatNavCount";
import { CONVERSATION_TOPIC } from "./useConversationList";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PAGE_A = "11111111-1111-4111-8111-111111111111";
const PAGE_B = "22222222-2222-4222-8222-222222222222";

function stubCounts(byPage: { pageId: string; unread: number; open: number }[], status = 200) {
  const fetchMock = vi.fn((req: Request) => {
    expect(new URL(req.url).pathname).toBe("/api/v1/conversations/counts");
    const body = status === 200 ? { byPage, mine: 0, unassigned: 0 } : { error: "forbidden", request_id: "t" };
    return Promise.resolve(
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function view(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <ChatNavCount />
      </QueryClientProvider>,
    ),
  };
}

describe("ChatNavCount", () => {
  it("cộng số hội thoại chưa đọc của mọi Page được thấy, nền không đỏ", async () => {
    stubCounts([
      { pageId: PAGE_A, unread: 3, open: 5 },
      { pageId: PAGE_B, unread: 4, open: 4 },
    ]);
    const { container } = view();
    await screen.findByText(", 7 việc");
    expect(container.querySelector(".nav-n")?.textContent).toBe("7");
    expect(container.querySelector(".nav-n.is-late")).toBeNull();
  });

  it("không có hội thoại chưa đọc, không có Page nào, hay lỗi quyền → không vẽ gì", async () => {
    const fetchMock = stubCounts([{ pageId: PAGE_A, unread: 0, open: 2 }]);
    const a = view();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(a.client.isFetching()).toBe(0);
    });
    expect(a.container.innerHTML).toBe("");
    cleanup();
    stubCounts([]);
    const b = view();
    await waitFor(() => {
      expect(b.client.isFetching()).toBe(0);
    });
    expect(b.container.innerHTML).toBe("");
    cleanup();
    stubCounts([], 403);
    const c = view();
    await waitFor(() => {
      expect(c.client.isFetching()).toBe(0);
    });
    expect(c.container.innerHTML).toBe("");
  });

  it("tải lại khi báo hiệu conversation.changed làm mất hiệu lực khóa số đếm", async () => {
    stubCounts([{ pageId: PAGE_A, unread: 2, open: 2 }]);
    const { client } = view();
    await screen.findByText(", 2 việc");
    stubCounts([{ pageId: PAGE_A, unread: 0, open: 2 }]);
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKey(CONVERSATION_TOPIC) });
    });
    await waitFor(() => {
      expect(screen.queryByText(", 2 việc")).toBeNull();
    });
  });
});
