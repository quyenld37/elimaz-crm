import { describe, expect, it } from "vitest";
import type { ChatMessage, MessagePage } from "../../../api";
import {
  commentNotice,
  mergeLatest,
  placeMessages,
  playableVideoUrl,
  prependOlder,
  statusView,
  unseenOutgoing,
} from "./conversationRules";
import type { Outgoing } from "./drafts";

const m = (n: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${String(n).padStart(3, "0")}`,
  conversationId: "c",
  direction: "in",
  kind: "message",
  origin: "customer",
  attachments: [],
  isHidden: false,
  removed: false,
  editedCount: 0,
  sentAt: new Date(Date.parse("2026-12-25T03:00:00Z") + n * 1_000).toISOString(),
  ...over,
});
const page = (from: number, to: number): MessagePage => ({
  items: Array.from({ length: to - from + 1 }, (_, i) => m(from + i)),
  olderCursor: `truoc-${String(from)}`,
});
const span = (p: MessagePage) => [p.items[0]?.id, p.items.at(-1)?.id, p.items.length, p.olderCursor];

describe("gộp trang tin", () => {
  it("tin mới tới sau khi đã xem tin cũ: không hụt tin ở giữa, con trỏ tin cũ giữ nguyên", () => {
    const seen = prependOlder(page(51, 100), page(1, 50));
    expect(span(mergeLatest(seen, page(54, 103)))).toEqual(["m001", "m103", 103, "truoc-1"]);
  });

  it("vắng lâu, hai phần không chạm nhau: bỏ phần cũ, xem lại từ trang mới", () => {
    expect(span(mergeLatest(page(1, 50), page(80, 129)))).toEqual(["m080", "m129", 50, "truoc-80"]);
  });

  it("trạng thái mới của tin thắng bản cũ", () => {
    const next = { ...page(1, 1), items: [m(1, { sendStatus: "sent" })] };
    expect(mergeLatest({ ...page(1, 1), items: [m(1, { sendStatus: "queued" })] }, next).items[0]?.sendStatus).toBe(
      "sent",
    );
  });

  it("hết tin cũ: không còn con trỏ", () => {
    expect(prependOlder(page(51, 100), { items: [m(50)] }).olderCursor).toBeUndefined();
  });
});

it("placeMessages: hai nhân viên trả lời liền nhau là hai nhóm; ghi chú đứng riêng", () => {
  const out = (n: number, senderName: string) => m(n, { direction: "out", origin: "staff", senderName });
  const placed = placeMessages(
    [m(1), m(2), out(3, "An"), out(4, "An"), out(5, "Bình"), m(6, { kind: "note", direction: "out", origin: "staff" })],
    Date.parse("2026-12-25T10:00:00Z"),
  );
  expect(placed.map((p) => [p.day, p.cont, p.last])).toEqual([
    ["Hôm nay", false, false],
    [null, true, true],
    [null, false, false],
    [null, true, true],
    [null, false, true],
    [null, false, true],
  ]);
});

it("kênh từ chối ảnh: báo thử ảnh khác, không cho gửi lại; tin chữ giữ câu cũ", () => {
  const no = { direction: "out", origin: "staff", sendStatus: "failed", failReason: "rejected" } as const;
  const image = { type: "image", status: "link", url: "x" } as const;
  expect(statusView(m(1, { ...no, attachments: [image] }))).toMatchObject({
    text: "Facebook không nhận ảnh này, thử ảnh khác",
    resend: false,
  });
  expect(statusView(m(1, { ...no, attachments: [{ ...image, type: "video" }] }))).toMatchObject({
    text: "Facebook không nhận video này, thử video khác",
  });
  expect(statusView(m(1, no))).toMatchObject({ text: "Facebook từ chối tin này" });
});

it("tin có tệp chờ lâu: báo đang gửi tới 3 phút, chưa cho gửi lại; quá hạn mới hỏi gửi lại", () => {
  const video = m(1, {
    direction: "out",
    origin: "staff",
    sendStatus: "checking",
    attachments: [{ type: "video", status: "pending" }],
  });
  expect(statusView(video)).toMatchObject({
    kind: "line",
    text: "Đang gửi…",
    note: "Facebook đang nhận tệp, có thể tới 3 phút, chưa cần gửi lại",
  });
  expect(statusView({ ...video, attachments: [] })).toMatchObject({ kind: "line", text: "Đang kiểm tra" });
  expect(statusView({ ...video, sendStatus: "in_doubt" })).toMatchObject({
    kind: "fix",
    text: "Chờ gần 3 phút vẫn chưa thấy Facebook xác nhận. CRM không tự gửi lại.",
    resend: true,
  });
});

describe("unseenOutgoing", () => {
  const o = (more: Partial<Outgoing> = {}): Outgoing => ({
    key: "k",
    conversationId: "c",
    box: "reply",
    text: "Dạ còn ạ",
    at: Date.parse("2026-12-25T03:00:00Z"),
    phase: "sending",
    ...more,
  });
  const own = (more: Partial<ChatMessage> = {}) => m(1, { direction: "out", body: "Dạ còn ạ", ...more });
  it("máy chủ đã có tin mà chưa trả lời: chỉ vẽ bản của máy chủ", () => {
    for (const sendStatus of ["queued", "sent"] as const)
      expect(unseenOutgoing([o()], [own({ sendStatus })])).toEqual([]);
  });
  it("tin cùng chữ gửi từ trước, tin của khách, tin chưa rõ hay hỏng: vẫn vẽ", () => {
    expect(unseenOutgoing([o()], [own({ sentAt: "2026-12-25T02:59:00Z" })])).toHaveLength(1);
    expect(unseenOutgoing([o()], [own({ direction: "in" })])).toHaveLength(1);
    expect(unseenOutgoing([o({ phase: "unknown" }), o({ phase: "failed" })], [own()])).toHaveLength(2);
  });
});

it("playableVideoUrl: link video Facebook gọi thẳng máy chủ phát được, giữ chữ ký; link khác giữ nguyên", () => {
  expect(playableVideoUrl("https://scontent.fdad5-1.fna.fbcdn.net/o1/v/t2/a.mp4?oh=1&oe=2")).toBe(
    "https://video.xx.fbcdn.net/o1/v/t2/a.mp4?oh=1&oe=2",
  );
  for (const url of ["https://video.xx.fbcdn.net/v.mp4", "https://content.pancake.vn/scontent.fbcdn.net/v.mp4"])
    expect(playableVideoUrl(url)).toBe(url);
});

describe("commentNotice", () => {
  const url = "https://facebook.com/reel/1/?comment_id=2";
  const body = `Bạn đang phản hồi bình luận của người dùng về bài viết trên Trang của mình. Xem bình luận.(${url})`;
  const shop = { direction: "out", origin: "page_external", body } as const;

  it("dòng Facebook tự chèn: trả link bình luận, đứng riêng, không gom với tin của shop", () => {
    expect(commentNotice(m(1, shop))).toBe(url);
    const placed = placeMessages([m(1, { ...shop, body: "Dạ còn ạ" }), m(2, shop)], Date.parse("2026-12-25T10:00:00Z"));
    expect(placed.map((p) => [p.cont, p.last])).toEqual([
      [false, true],
      [false, true],
    ]);
  });

  it("tin của khách, tin nhân viên gửi, tin viết thêm chữ, link ngoài Facebook: là tin thường", () => {
    expect(commentNotice(m(1, { body }))).toBeNull();
    expect(commentNotice(m(1, { ...shop, origin: "staff" }))).toBeNull();
    expect(commentNotice(m(1, { ...shop, body: `${body} Shop còn size M ạ` }))).toBeNull();
    expect(commentNotice(m(1, { ...shop, body: body.replace("facebook.com", "facebook.com.vn") }))).toBeNull();
  });
});
