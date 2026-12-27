// @vitest-environment jsdom
// Ảnh trong hàng chờ: tải nguyên byte lên trước (application/octet-stream, máy chủ từ chối kiểu khác), rồi gửi tin bằng
// mediaId với khóa chống trùng riêng.
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../../app/screenTestkit";
import { convId } from "../inboxTestkit";
import { drafts } from "./drafts";
import { Outbox } from "./Outbox";

afterEach(() => {
  cleanup();
  drafts.clear();
  vi.unstubAllGlobals();
});

it("gửi ảnh: tải tệp rồi gửi mediaId", async () => {
  const writes: { path: string; type: string | null; key: string | null; body: string }[] = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (r: Request) => {
      if (r.method !== "POST") return reply({ items: [] });
      const path = new URL(r.url).pathname;
      writes.push({
        path,
        type: r.headers.get("content-type"),
        key: r.headers.get("idempotency-key"),
        body: await r.text(),
      });
      return path.endsWith("/media")
        ? reply({ mediaId: "m-1", kind: "image", expiresAt: "2026-12-28T10:00:00Z" }, 201)
        : reply({ id: "t-1", conversationId: convId(1), attachments: [], sentAt: "2026-12-28T09:00:00Z" }, 201);
    }),
  );
  drafts.setFile(convId(1), {
    kind: "image",
    name: "a.png",
    blob: new Blob(["anh"], { type: "image/png" }),
    url: "blob:x",
  });
  drafts.queue(convId(1), "reply", "", "khoa-1");
  renderScreens([], "/x", [{ path: "/x", element: <Outbox /> }]);
  await waitFor(() => {
    expect(drafts.outbox(convId(1))).toHaveLength(0);
  });
  expect(writes.map((w) => w.path.split("/").at(-1))).toEqual(["media", "messages"]);
  expect(writes[0]).toMatchObject({ type: "application/octet-stream", key: "khoa-1" });
  expect(JSON.parse(writes[1]?.body ?? "")).toEqual({ mediaId: "m-1" });
  expect(writes[1]?.key).not.toBe("khoa-1");
});
