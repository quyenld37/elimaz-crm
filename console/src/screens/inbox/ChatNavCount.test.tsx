// @vitest-environment jsdom
// Số chưa đọc báo lên mục "Hộp chat" của menu: cộng số hội thoại chưa đọc của mọi Page máy chủ trả về
// (máy chủ đã lọc theo Page của người xem), chưa đọc được → không báo số, tải lại khi có báo hiệu.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryKey } from "../../app/queryClient";
import { NavCountSink } from "../../shell/NavCount";
import { ChatNavCount } from "./ChatNavCount";
import { CONVERSATION_TOPIC } from "./useConversationList";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sink.mockClear();
});

const sink = vi.fn<(n: number, late: number) => void>();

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
        <NavCountSink value={sink}>
          <ChatNavCount />
        </NavCountSink>
      </QueryClientProvider>,
    ),
  };
}

describe("ChatNavCount", () => {
  it("cộng số hội thoại chưa đọc của mọi Page được thấy, không báo quá hạn", async () => {
    stubCounts([
      { pageId: PAGE_A, unread: 3, open: 5 },
      { pageId: PAGE_B, unread: 4, open: 4 },
    ]);
    view();
    await waitFor(() => {
      expect(sink).toHaveBeenLastCalledWith(7, 0);
    });
  });

  it("không có hội thoại chưa đọc, không có Page nào → báo 0; lỗi quyền → không báo số", async () => {
    const fetchMock = stubCounts([{ pageId: PAGE_A, unread: 0, open: 2 }]);
    const a = view();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(a.client.isFetching()).toBe(0);
    });
    expect(sink).toHaveBeenLastCalledWith(0, 0);
    cleanup();
    stubCounts([]);
    const b = view();
    await waitFor(() => {
      expect(b.client.isFetching()).toBe(0);
    });
    expect(sink).toHaveBeenLastCalledWith(0, 0);
    cleanup();
    sink.mockClear();
    stubCounts([], 403);
    const c = view();
    await waitFor(() => {
      expect(c.client.isFetching()).toBe(0);
    });
    expect(sink).not.toHaveBeenCalled();
  });

  it("tải lại khi báo hiệu conversation.changed làm mất hiệu lực khóa số đếm", async () => {
    stubCounts([{ pageId: PAGE_A, unread: 2, open: 2 }]);
    const { client } = view();
    await waitFor(() => {
      expect(sink).toHaveBeenLastCalledWith(2, 0);
    });
    stubCounts([{ pageId: PAGE_A, unread: 0, open: 2 }]);
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKey(CONVERSATION_TOPIC) });
    });
    await waitFor(() => {
      expect(sink).toHaveBeenLastCalledWith(0, 0);
    });
  });
});
