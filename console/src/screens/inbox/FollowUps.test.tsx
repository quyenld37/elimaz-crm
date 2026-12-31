// @vitest-environment jsdom
// Bấm Gửi ở "Khách chưa trả lời": điền mẫu, ảnh đi trước, chữ đi sau khi ảnh tới khách; chữ đang soạn dở giữ nguyên.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FollowUpItem, ReplyTemplate } from "../../api";
import { renderScreens, reply } from "../../app/screenTestkit";
import { drafts } from "./conversation/drafts";
import { Outbox } from "./conversation/Outbox";
import { FollowUps, useFollowUps } from "./FollowUps";
import { P1, SALE, account, convId } from "./inboxTestkit";

afterEach(() => {
  cleanup();
  drafts.clear();
  vi.unstubAllGlobals();
});

const image = { fileId: "f-1", url: "https://qa.invalid/1.jpg" };
const template: ReplyTemplate = {
  id: "t-1",
  shortcut: "nhac",
  title: "Nhắc chốt đơn",
  body: "Dạ {ten_khach} ơi",
  quickReplies: [],
  images: [image],
  version: 1,
  createdAt: "2027-01-01T00:00:00Z",
};
const customer: FollowUpItem = {
  conversationId: convId(1),
  pageId: P1,
  customer: { id: "k-1", name: "Khách Một" },
  lastStaffMessageAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  windowEndsAt: new Date(Date.now() + 20 * 3_600_000).toISOString(),
};

function Screen({ readOnly }: { readOnly: boolean }) {
  const state = useFollowUps("", true);
  const page = account(P1, "ELIMAZ", readOnly ? { sendMode: "read_only" } : {});
  return (
    <>
      <Outbox />
      <FollowUps state={state} accounts={[page]} pageIds={[P1]} search="" />
    </>
  );
}

function stub() {
  const sent: unknown[] = [];
  const message = (id: string, sendStatus: string) => ({
    id,
    conversationId: convId(1),
    direction: "out",
    kind: "message",
    origin: "staff",
    attachments: [],
    isHidden: false,
    removed: false,
    editedCount: 0,
    sendStatus,
    sentAt: "2027-01-01T00:00:00Z",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (r: Request) => {
      const path = new URL(r.url).pathname;
      if (path.endsWith("/me")) return reply({ userId: "u", email: "", grants: SALE });
      if (path.endsWith("/follow-ups")) return reply({ items: [customer] });
      if (path.endsWith("/reply-templates")) return reply({ items: [template] });
      if (path.endsWith("/render")) return reply({ text: "Dạ Khách Một ơi", images: [image], quickReplies: [] });
      if (r.method === "GET") return reply({ items: [message("m-1", "sent")] });
      sent.push(JSON.parse(await r.text()));
      return reply(message(`m-${String(sent.length)}`, "queued"), 201);
    }),
  );
  return sent;
}

it("gửi ảnh rồi gửi chữ, báo Đã gửi, không đụng chữ đang soạn", async () => {
  const sent = stub();
  drafts.setText(convId(1), "reply", "đang gõ dở");
  renderScreens([], "/x", [{ path: "/x", element: <Screen readOnly={false} /> }]);
  fireEvent.click(await screen.findByRole("button", { name: "Gửi cho Khách Một" }));
  await waitFor(
    () => {
      expect(screen.getByText(/Đã gửi/)).toBeTruthy();
    },
    { timeout: 5_000 },
  );
  expect(sent).toEqual([{ attachmentFileId: "f-1" }, { text: "Dạ Khách Một ơi" }]);
  expect(drafts.text(convId(1), "reply")).toBe("đang gõ dở");
});

it("trang chỉ xem: nút Gửi khóa", async () => {
  stub();
  renderScreens([], "/x", [{ path: "/x", element: <Screen readOnly /> }]);
  const lock = await screen.findByRole("button", { name: "Gửi" });
  expect(lock.hasAttribute("disabled")).toBe(true);
  expect(screen.queryByRole("button", { name: "Gửi cho Khách Một" })).toBeNull();
});
