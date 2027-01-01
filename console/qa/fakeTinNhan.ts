// Tin nhắn giả của Hộp chat (qa/fakeHopChat.ts gọi): nội dung từng hội thoại, đường gửi, trạng thái, nhãn, hiện diện.
// Mấy hội thoại đầu danh sách là ca khó có sẵn (CASES, có link ở trang điều khiển); đổi kiểu gửi ở trang điều khiển.
import type {
  Actor,
  ChannelAccount,
  ChatAttachment,
  ChatMessage,
  ConversationDetail,
  ConversationSummary,
  ConversationTag,
  MessageRevision,
  PresenceEntry,
  SendDenyReason,
} from "../src/api/index.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Ca có sẵn theo thứ tự hội thoại trong danh sách. */
export const CASES: Readonly<Record<number, string>> = {
  0: "200 tin",
  1: "Tin 1 chữ, 2.000 chữ, tên khách dài",
  2: "5 ảnh, ảnh hết hạn, video",
  3: "Còn dưới 1 giờ (Zalo OA)",
  5: "Quá 24 giờ",
  6: "Người khác nhận trước khi bấm Nhận xử lý hay Giao cho",
  7: "Khách chặn",
  8: "Đồng nghiệp đang xem",
  10: "Đồng nghiệp đang trả lời",
  11: "Khách mới, chưa có gì",
  12: "Khách 40 đơn, 8 nhãn, không liên hệ, hay hoàn, có nhắc việc",
  13: "Không rõ đã gửi, gửi lỗi, quá hạn chờ, bị từ chối",
  14: "Trang chỉ xem",
  16: "Tạo đơn: khách nhắn địa chỉ đủ phường, tỉnh",
  17: "Tạo đơn: khách nhắn địa chỉ có phường không còn trong danh mục",
  20: "Tạo đơn: hội thoại chưa có hồ sơ khách",
  21: "Tạo đơn: khách đã có địa chỉ, vừa nhắn địa chỉ khác",
  15: "Ghi chú, tin tự động, hai nhân viên, tin hệ thống",
  4: "Bình luận: vài bình luận, đã trả lời",
  25: "Bình luận khó: chỉ có ảnh, đã xóa, đã sửa, đã ẩn, đã nhắn riêng, quá 7 ngày, rất dài, tên dài",
  32: "Bài 50 bình luận",
  39: "Bài không có ảnh, link; một bình luận",
  46: "Bình luận ở trang chỉ xem",
};

/** Các đường ghi tệp này trả lời. */
export const WRITES =
  /^\/api\/v1\/(messages\/[^/]+\/(resend|discard)|conversations\/[^/]+\/(messages|media|notes|read|status|claim|assign|presence|comment-replies|private-replies|tags\/[^/]+))$/u;

/** Cách máy chủ xử lý tin gửi đi từ giờ. */
export type SendMode = "tot" | "cham" | "loi" | "tu-choi" | "chua-ro" | "dut";

export interface Reply {
  status: number;
  body?: unknown;
  /** Chờ chừng này rồi mới trả lời (ms). */
  wait?: number;
  /** Đã làm xong nhưng cắt mạng, màn không nhận được câu trả lời. */
  drop?: true;
}

export interface Ask {
  method: string;
  path: string;
  query: URLSearchParams;
  body: Buffer;
  type: string;
  key: string;
}

interface World {
  me: string;
  people: readonly Actor[];
  assignable: readonly Actor[];
  tags: readonly ConversationTag[];
  find: (id: string) => ConversationSummary | undefined;
  /** Vị trí trong danh sách ban đầu, để biết ca. */
  caseOf: (id: string) => number;
  page: (id: string) => ChannelAccount | undefined;
  signal: (topic: string, id: string) => void;
  lacks: (permission: string) => boolean;
  /** Kênh của trang nhận ảnh, video (features.mediaUpload). */
  /** Đường dẫn ảnh của mẫu trả lời. */
  photo: (fileId: string) => string;
  hasMedia: (pageId: string) => boolean;
  /** Hội thoại tin nhắn của khách bên hội thoại bình luận c; chưa có thì tạo. */
  inboxOf: (c: ConversationSummary) => ConversationSummary;
}

const picture = (n: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="hsl(${String(n * 67)} 45% 78%)"/><path d="M220 120h160l40 180 60 380H120l60-380z" fill="hsl(${String(n * 67)} 50% 45%)"/><text x="300" y="770" font-size="48" text-anchor="middle">Mẫu ${String(n)}</text></svg>`,
  )}`;
const link = (type: string, url: string, name?: string): ChatAttachment => ({
  type,
  status: "link",
  url,
  ...(name === undefined ? {} : { name }),
});
/** Loại tệp theo nội dung, như máy chủ; loại không nhận thì undefined. */
function sniff(b: Buffer): string | undefined {
  if (b.subarray(4, 8).toString("latin1") === "ftyp")
    return b.subarray(8, 10).toString("latin1") === "qt" ? "video/quicktime" : "video/mp4";
  const head = b.subarray(0, 12).toString("latin1");
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("\x89PNG")) return "image/png";
  return head.startsWith("RIFF") && head.endsWith("WEBP") ? "image/webp" : undefined;
}
const CHAT = [
  "Shop ơi còn mẫu này không ạ?",
  "Dạ còn chị ơi, chị mặc size gì ạ?",
  "Chị cao 1m58 nặng 52kg",
  "Dạ chị mặc size M là vừa đẹp ạ",
  "Vải có dày không em, chị sợ nóng",
  "Dạ vải linen thoáng lắm chị, có lót trong ạ",
  "Ok em",
  "Dạ chị cho em xin SĐT và địa chỉ em lên đơn nhé",
];
const LONG = "Chị kể em nghe, lần trước chị mua đầm size L về mặc hơi rộng phần eo nên phải mang ra tiệm sửa. "
  .repeat(30)
  .slice(0, 2_000);

export function createMessages(w: World) {
  let seq = 0;
  let mode: SendMode = "tot";
  let colleague: PresenceEntry["state"] | undefined;
  let opened = "";
  const threads = new Map<string, ChatMessage[]>();
  const answers = new Map<string, Reply>();
  const media = new Map<string, ChatAttachment>();
  const uuid = () => `0195f3b2-0090-7000-8000-${(++seq).toString(16).padStart(12, "0")}`;
  const [me, binh, chi] = w.people;

  const make = (c: string, at: number, over: Partial<ChatMessage>): ChatMessage => ({
    id: uuid(),
    conversationId: c,
    direction: "in",
    kind: "message",
    origin: "customer",
    attachments: [],
    isHidden: false,
    removed: false,
    editedCount: 0,
    sentAt: new Date(at).toISOString(),
    ...over,
  });
  const shop = (body: string, by = me, over: Partial<ChatMessage> = {}): Partial<ChatMessage> => ({
    direction: "out",
    origin: "staff",
    body,
    sendStatus: "sent",
    ...(by === undefined ? {} : { sender: by, senderName: by.name }),
    ...over,
  });

  const revisions = new Map<string, MessageRevision[]>();

  /** Hội thoại bình luận: bình luận của khách và trả lời công khai của shop. */
  function comments(c: ConversationSummary): ChatMessage[] {
    const end = Date.parse(c.lastMessageAt);
    const ask = (minutesAgo: number, body: string, over: Partial<ChatMessage> = {}) =>
      make(c.id, end - minutesAgo * 60_000, {
        kind: "comment",
        ...(body === "" ? {} : { body }),
        privateReply: { state: "none" },
        ...over,
      });
    const answer = (minutesAgo: number, to: ChatMessage, body: string, by = me) =>
      make(c.id, end - minutesAgo * 60_000, { ...shop(body, by), kind: "comment", parentMessageId: to.id });
    const day = 24 * 60;
    switch (w.caseOf(c.id)) {
      case 25: {
        const old = ask(9 * day, "Mẫu này còn không shop?");
        const used = ask(3 * day, "Ib giá em nhé", { privateReply: { state: "sent" } });
        const photo = ask(2 * day, "", { attachments: [link("image", picture(3))] });
        const gone = ask(300, "Đắt quá, thôi chị không lấy", { removed: true });
        const edited = ask(200, "Chị lấy size L màu be nhé", { editedCount: 1 });
        revisions.set(edited.id, [
          {
            body: "Chị lấy size M màu be nhé",
            isHidden: false,
            removed: false,
            source: "customer",
            recordedAt: new Date(end - 220 * 60_000).toISOString(),
          },
        ]);
        const hidden = ask(100, "Sđt chị 0912 000 345, gọi chị nhé", { isHidden: true, hiddenReason: "auto_phone" });
        const failed = ask(50, "Ship về Nghệ An mấy ngày em?", { privateReply: { state: "failed" } });
        return [
          old,
          answer(9 * day - 30, old, "Dạ còn chị ơi"),
          used,
          photo,
          gone,
          edited,
          hidden,
          failed,
          ask(5, LONG),
          answer(2, edited, `${LONG.slice(0, 300)} ${"https://elimaz.example/san-pham/".padEnd(150, "a")}`, binh),
          ask(0, c.lastSnippet ?? "Còn size không em?"),
        ];
      }
      case 32: {
        const all = Array.from({ length: 50 }, (_, i) =>
          ask((50 - i) * 41, `${CHAT[(i * 2) % CHAT.length] ?? ""} (${String(i + 1)})`),
        );
        const replies = all.flatMap((q, i) => (i % 4 === 1 ? [answer((50 - i) * 41 - 7, q, "Dạ còn ạ")] : []));
        return [...all, ...replies].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
      }
      case 39:
      case 11:
        return [ask(0, c.lastSnippet ?? "Giá bao nhiêu shop?")];
      default: {
        const first = ask(180, "Đầm này có size XL không shop?");
        return [
          first,
          answer(170, first, "Dạ có chị nhé, XL cho 60 đến 66kg ạ"),
          ask(20, "Chị cao 1m60 nặng 63kg mặc vừa không?"),
          ask(0, c.lastSnippet ?? "Còn màu đen không em?"),
        ];
      }
    }
  }

  /** Nội dung lúc mở lần đầu; tin cuối khớp dòng ở danh sách, trừ các ca có sẵn. */
  function build(c: ConversationSummary): ChatMessage[] {
    const end = Date.parse(c.lastMessageAt);
    const at = (minutesAgo: number, over: Partial<ChatMessage>) => make(c.id, end - minutesAgo * 60_000, over);
    const usual = (n: number, gap: number) =>
      Array.from({ length: n }, (_, i) => {
        const body = CHAT[i % CHAT.length] ?? "";
        return at((n - i) * gap, i % 2 === 0 ? { body } : shop(body, i % 6 === 5 ? binh : me));
      });
    if (c.kind === "comment") return comments(c);
    const last = at(
      0,
      c.lastDirection === "out"
        ? shop(
            c.lastSnippet ?? "",
            me,
            c.lastSendFailed === true ? { sendStatus: "failed", failReason: "not_sent" } : {},
          )
        : { body: c.lastSnippet ?? "" },
    );
    switch (w.caseOf(c.id)) {
      case 0:
        return [...usual(199, 37), last];
      case 1:
        return [...usual(4, 60), at(9, { body: "K" }), at(6, shop("Dạ")), at(3, { body: LONG }), last];
      case 2:
        return [
          ...usual(4, 90),
          at(40, { attachments: [1, 2, 3, 4, 5].map((n) => link("image", picture(n))) }),
          at(39, { body: "5 mẫu này chị lấy hết nhé" }),
          at(30, { attachments: [link("image", "https://qa.invalid/het-han.jpg")] }),
          at(20, { attachments: [link("video", "https://qa.invalid/video.mp4")] }),
          at(10, { attachments: [link("image", picture(6))], body: "Mẫu này nữa em" }),
          at(5, { attachments: [link("file", "https://qa.invalid/bang-size.pdf", "bang-size-shop-gui-khach-si.pdf")] }),
          last,
        ];
      case 3:
        return [at(23 * 60 + 20, { body: "Cho chị xin giá với" }), at(0, shop("Dạ mẫu này 350.000đ chị ơi"))];
      case 5:
        return [at(26 * 60, { body: "Để chị xem lại rồi nhắn em" }), at(0, shop("Dạ vâng ạ", binh))];
      case 13:
        return [
          at(60, { body: "Bao giờ có hàng em?" }),
          at(50, shop("Dạ thứ hai hàng về ạ")),
          at(8, shop("Chị cọc trước 100.000đ giúp em nhé", me, { sendStatus: "in_doubt", failReason: "in_doubt" })),
          at(6, shop("Dạ em giữ size M cho chị", me, { sendStatus: "failed", failReason: "not_sent" })),
          at(4, shop("Chị ơi", me, { sendStatus: "expired", failReason: "expired" })),
          at(2, shop("Chị xem giúp em tin trên ạ", me, { sendStatus: "failed", failReason: "rejected" })),
        ];
      case 15:
        return [
          at(3 * 24 * 60, { body: "Alo shop" }),
          at(3 * 24 * 60 - 1, { ...shop("ELIMAZ chào chị, chị cần tư vấn mẫu nào ạ?"), origin: "automation" }),
          at(120, { body: "Chị muốn đổi size" }),
          at(118, shop("Dạ chị gửi em mã đơn ạ", binh)),
          at(117, shop("Hoặc SĐT đặt hàng cũng được ạ", binh)),
          at(100, { kind: "system", origin: "system", direction: "out", body: "Bình giao hội thoại cho An" }),
          at(90, shop("Em An hỗ trợ chị tiếp nhé")),
          // Facebook tự chèn dòng đầu khi nhắn riêng từ bình luận; CRM nhận về như tin của Page.
          at(86, {
            direction: "out",
            origin: "page_external",
            body: "Bạn đang phản hồi bình luận của người dùng về bài viết trên Trang của mình. Xem bình luận.(https://facebook.com/100/posts/200/?comment_id=300)",
          }),
          at(85, { ...shop("Dạ chào chị, em thấy mình hỏi mẫu trên bài viết ạ"), origin: "automation" }),
          at(80, shop("Khách này hay đổi hàng, kiểm kỹ trước khi gửi", chi, { kind: "note" })),
          last,
        ].map((m) => {
          if (m.kind === "note" || m.kind === "system") delete m.sendStatus;
          return m;
        });
      case 16:
      case 20:
        return [...usual(6, 25), at(3, { body: "12 Lê Lợi, phường Bến Thành, TP HCM nhé shop" }), last];
      case 17:
      case 21:
        return [...usual(6, 25), at(3, { body: "Số 8 ngõ 45 Trần Duy Hưng, phường Trung Hòa, Hà Nội" }), last];
      default:
        return [...usual(6, 25), last];
    }
  }
  const thread = (c: ConversationSummary) => {
    let t = threads.get(c.id);
    if (t === undefined) {
      t = build(c);
      threads.set(c.id, t);
      const end = t.at(-1);
      if (end?.kind === "message" || end?.kind === "comment") {
        c.lastDirection = end.direction;
        c.lastSnippet = end.body ?? "[Tệp đính kèm]";
      }
    }
    return t;
  };

  function detail(c: ConversationSummary): ConversationDetail | undefined {
    const p = w.page(c.pageId);
    if (p === undefined) return undefined;
    const n = w.caseOf(c.id);
    const lastIn = thread(c).findLast((m) => m.direction === "in");
    const until = lastIn === undefined ? 0 : Date.parse(lastIn.sentAt) + DAY;
    const deny: SendDenyReason | undefined =
      n === 14 || n === 46
        ? "read_only"
        : n === 7
          ? "blocked_by_user"
          : until <= Date.now()
            ? "window_closed"
            : undefined;
    return {
      conversation: c,
      page: n === 14 || n === 46 ? { ...p, sendMode: "read_only" } : p,
      sendPolicy:
        deny === undefined
          ? { allowed: true, mode: "standard", until: new Date(until).toISOString() }
          : { allowed: false, reason: deny },
      humanAgentAvailable: false,
      blockedByUser: n === 7,
      doNotContact: false,
    };
  }

  const later = (c: ConversationSummary, m: ChatMessage, ms: number, patch: Partial<ChatMessage>) =>
    setTimeout(() => {
      if (m.sendStatus === "discarded") return;
      Object.assign(m, patch);
      if (m.kind === "private_reply" && patch.sendStatus !== undefined) {
        const to = [...threads.values()].flat().find((x) => x.id === m.parentMessageId);
        if (to !== undefined) {
          to.privateReply = { state: patch.sendStatus, messageId: m.id };
          w.signal("conversation.changed", to.conversationId);
        }
      }
      if (patch.sendStatus === "failed") c.lastSendFailed = true;
      w.signal("conversation.changed", c.id);
    }, ms);

  /** Tin của shop vào hàng chờ rồi tới khách, theo kiểu gửi đang chọn. */
  function post(c: ConversationSummary, over: Partial<ChatMessage>): ChatMessage {
    const m = make(c.id, Date.now(), { ...shop(""), body: "", ...over, sendStatus: "queued" });
    if (m.body === "") delete m.body;
    thread(c).push(m);
    // Trả lời hội thoại chưa ai nhận thì tự thành người phụ trách.
    if (c.assignee === undefined && me !== undefined) {
      c.assignee = me;
      c.version++;
    }
    c.lastMessageAt = m.sentAt;
    c.lastSnippet = m.body ?? "[Tệp đính kèm]";
    c.lastDirection = "out";
    delete c.lastSendFailed;
    if (mode === "loi") later(c, m, 1_200, { sendStatus: "failed", failReason: "not_sent" });
    else if (mode === "tu-choi") later(c, m, 1_200, { sendStatus: "failed", failReason: "rejected" });
    else if (mode === "chua-ro") {
      later(c, m, 800, { sendStatus: "checking" });
      later(c, m, 3_500, { sendStatus: "in_doubt", failReason: "in_doubt" });
    } else later(c, m, 1_200, { sendStatus: "sent" });
    w.signal("conversation.changed", c.id);
    return m;
  }

  const lost = (r: Reply): Reply =>
    mode === "dut" ? { ...r, drop: true } : mode === "cham" ? { ...r, wait: 4_000 } : r;
  const error = (status: number, code: string, more: object = {}): Reply => ({
    status,
    body: { error: code, request_id: "gia-hop-chat", ...more },
  });
  const json = (b: Buffer): Record<string, unknown> => {
    const v: unknown = b.length === 0 ? {} : JSON.parse(b.toString("utf8"));
    return typeof v === "object" && v !== null ? { ...v } : {};
  };

  /** Trả lời công khai, nhắn riêng: kiểm theo thứ tự của máy chủ (send/comment_reply.go, private_reply.go). */
  function commentAction(c: ConversationSummary, kind: "comment-replies" | "private-replies", raw: Buffer): Reply {
    const secret = kind === "private-replies";
    const b = json(raw);
    const text = typeof b.text === "string" ? b.text : "";
    if (c.kind !== "comment" || text === "" || Array.from(text).length > (secret ? 2_000 : 8_000))
      return error(422, "invalid_input");
    const to = thread(c).find((x) => x.id === b.commentMessageId);
    if (to?.kind !== "comment" || to.direction !== "in") return error(422, "invalid_input");
    const p = w.page(c.pageId);
    if (detail(c)?.page.sendMode === "read_only") return error(409, "channel_read_only");
    if (!secret) {
      if (to.removed) return error(409, "send_not_allowed", { denyReason: "comment_removed" });
      return lost({ status: 201, body: post(c, { body: text, kind: "comment", parentMessageId: to.id }) });
    }
    if (["queued", "sent", "checking", "in_doubt"].includes(to.privateReply?.state ?? ""))
      return error(409, "private_reply_used");
    if (Date.now() - Date.parse(to.sentAt) > 7 * DAY)
      return error(409, "send_not_allowed", { denyReason: "private_reply_expired" });
    if (p?.externalId.startsWith("zl_") === true)
      return error(409, "send_not_allowed", { denyReason: "no_permission" });
    const box = w.inboxOf(c);
    const m = post(box, { body: text, kind: "private_reply", parentMessageId: to.id });
    to.privateReply = { state: "queued", messageId: m.id };
    w.signal("conversation.changed", c.id);
    return lost({ status: 201, body: m });
  }

  function write(a: Ask): Reply | undefined {
    const fix = /^\/api\/v1\/messages\/([^/]+)\/(resend|discard)$/u.exec(a.path);
    if (fix !== null) {
      const old = [...threads.values()].flat().find((m) => m.id === fix[1]);
      const c = old === undefined ? undefined : w.find(old.conversationId);
      if (old === undefined || c === undefined) return undefined;
      const bad = ["in_doubt", "expired", "failed"].includes(old.sendStatus ?? "");
      if (!bad || (fix[2] === "resend" && ["rejected", "blocked_by_user"].includes(old.failReason ?? "")))
        return error(409, "version_conflict");
      const mayDuplicate = old.sendStatus === "in_doubt";
      old.sendStatus = "discarded";
      delete c.lastSendFailed;
      if (fix[2] === "discard") {
        w.signal("conversation.changed", c.id);
        return { status: 200, body: old };
      }
      const again = post(c, {
        ...(old.body === undefined ? {} : { body: old.body }),
        ...(old.parentMessageId === undefined ? {} : { parentMessageId: old.parentMessageId }),
        kind: old.kind,
        attachments: old.attachments,
      });
      return { status: 201, body: { message: again, mayDuplicate } };
    }
    const m =
      /^\/api\/v1\/conversations\/([^/]+)\/(messages|media|notes|read|status|claim|assign|presence|comment-replies|private-replies|tags\/([^/]+))$/u.exec(
        a.path,
      );
    const c = m === null ? undefined : w.find(m[1] ?? "");
    if (m === null || c === undefined) return undefined;
    const d = detail(c);
    // Thiếu quyền trả lời thì máy chủ coi như không có hội thoại.
    if (m[2] !== "read" && m[2] !== "presence" && w.lacks("conversation.reply")) return error(404, "not_found");
    switch (m[2]) {
      case "comment-replies":
      case "private-replies":
        return commentAction(c, m[2], a.body);
      case "messages":
      case "media": {
        if (d?.page.sendMode === "read_only") return error(409, "channel_read_only");
        if (d?.sendPolicy.allowed !== true) return error(409, "send_not_allowed", { denyReason: d?.sendPolicy.reason });
        if (m[2] === "media") {
          if (!w.hasMedia(c.pageId)) return error(422, "media_not_supported");
          const mime = sniff(a.body);
          if (mime === undefined) return error(422, "file_type_not_allowed");
          const mediaId = uuid();
          const kind = mime.startsWith("video/") ? "video" : "image";
          if (a.body.length > (kind === "image" ? 500_000 : 15_000_000)) return error(413, "body_too_large");
          media.set(mediaId, link(kind, `data:${mime};base64,${a.body.toString("base64")}`));
          return lost({ status: 201, body: { mediaId, kind, expiresAt: new Date(Date.now() + HOUR).toISOString() } });
        }
        const b = json(a.body);
        const file =
          typeof b.mediaId === "string"
            ? media.get(b.mediaId)
            : typeof b.attachmentFileId === "string"
              ? link("image", w.photo(b.attachmentFileId))
              : undefined;
        if (file !== undefined) {
          // Như máy chủ: tin mới gửi chưa có link, link về sau cùng bản sao của tin.
          const sent = post(c, { attachments: [{ type: file.type, status: "pending" }] });
          setTimeout(() => {
            sent.attachments = [file];
            w.signal("conversation.changed", c.id);
          }, 6_000);
          return lost({ status: 201, body: { ...sent } });
        }
        const text = typeof b.text === "string" ? b.text : "";
        if (text === "" || Array.from(text).length > 2_000) return error(400, "bad_request");
        return lost({ status: 201, body: post(c, { body: text }) });
      }
      case "notes": {
        const { text } = json(a.body);
        const n = make(c.id, Date.now(), shop(typeof text === "string" ? text : "", me, { kind: "note" }));
        delete n.sendStatus;
        thread(c).push(n);
        w.signal("conversation.changed", c.id);
        return lost({ status: 201, body: n });
      }
      case "read":
        c.unreadCount = 0;
        w.signal("conversation.changed", c.id);
        return { status: 204 };
      case "status": {
        const b = json(a.body);
        if (b.expectedVersion !== c.version) return error(409, "version_conflict");
        const to = (["open", "pending", "done", "spam"] as const).find((s) => s === b.status);
        if (to === undefined) return error(400, "bad_request");
        c.status = to;
        c.version++;
        w.signal("conversation.changed", c.id);
        return { status: 200, body: detail(c) };
      }
      case "claim":
        if (w.caseOf(c.id) === 6 && binh !== undefined) c.assignee ??= binh;
        if (c.assignee !== undefined && c.assignee.id !== w.me) {
          w.signal("conversation.changed", c.id);
          return error(409, "already_assigned", { assignee: c.assignee });
        }
        if (me !== undefined) c.assignee = me;
        c.version++;
        w.signal("conversation.changed", c.id);
        return { status: 200, body: detail(c) };
      case "assign": {
        const b = json(a.body);
        // Ca 6: người khác vừa nhận đúng lúc đang giao.
        if (w.caseOf(c.id) === 6 && c.assignee === undefined && binh !== undefined) {
          c.assignee = binh;
          c.version++;
        }
        if (b.expectedVersion !== c.version) {
          w.signal("conversation.changed", c.id);
          return error(409, "version_conflict");
        }
        const to = w.assignable.find((p) => p.id === b.userId);
        if (to === undefined) delete c.assignee;
        else c.assignee = to;
        c.version++;
        w.signal("conversation.changed", c.id);
        return { status: 200, body: detail(c) };
      }
      case "presence":
        return { status: 204 };
      default: {
        const tag = w.tags.find((t) => t.id === m[3]);
        if (tag === undefined) return error(404, "not_found");
        const rest = c.tags.filter((t) => t.id !== tag.id);
        c.tags = a.method === "DELETE" ? rest : [...rest, tag];
        w.signal("conversation.changed", c.id);
        return { status: 204 };
      }
    }
  }

  function read(a: Ask): Reply | undefined {
    const file = /^\/api\/v1\/conversations\/[^/]+\/attachments\/([^/]+)\/url$/u.exec(a.path);
    if (file !== null)
      return {
        status: 200,
        body: { url: picture(2), expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() },
      };
    const rev = /^\/api\/v1\/messages\/([^/]+)\/revisions$/u.exec(a.path);
    if (rev !== null) return { status: 200, body: { items: revisions.get(rev[1] ?? "") ?? [] } };
    const m = /^\/api\/v1\/conversations\/([^/]+)(?:\/(messages|presence))?$/u.exec(a.path);
    const c = m === null ? undefined : w.find(m[1] ?? "");
    if (m === null || m[1] === "counts") return undefined;
    if (c === undefined) return error(404, "not_found");
    if (m[2] === "presence") {
      const state = { 8: "viewing", 10: "typing" } as const;
      const n = w.caseOf(c.id);
      const own = n === 8 || n === 10 ? state[n] : undefined;
      const now = colleague ?? own;
      const who = binh;
      return {
        status: 200,
        body: {
          items: now === undefined || who === undefined ? [] : [{ userId: who.id, displayName: who.name, state: now }],
        },
      };
    }
    if (m[2] === undefined) {
      opened = c.id;
      return { status: 200, body: detail(c) };
    }
    const t = thread(c);
    const before = a.query.get("before");
    const end =
      before === null
        ? t.length
        : Math.max(
            0,
            t.findIndex((x) => x.id === before),
          );
    const from = Math.max(0, end - Number(a.query.get("limit") ?? "50"));
    const items = t.slice(from, end);
    return {
      status: 200,
      body: { items, ...(from > 0 && items[0] !== undefined ? { olderCursor: items[0].id } : {}) },
    };
  }

  return {
    /** undefined: không phải đường của tệp này. */
    answer(a: Ask): Reply | undefined {
      if (a.method === "GET") return read(a);
      // Cùng khóa thì trả đúng câu trả lời cũ, không làm lần hai (như máy chủ thật).
      const slot = `${a.path} ${a.key}`;
      const old = a.key === "" ? undefined : answers.get(slot);
      if (old !== undefined) return lost({ status: old.status, body: old.body });
      // origin.go: đường tải tệp chỉ nhận nguyên byte, kiểu khác bị chặn trước khi vào xử lý.
      if (a.path.endsWith("/media") && a.type !== "application/octet-stream") return error(403, "bad_origin");
      const r = write(a);
      if (r !== undefined && r.status < 300) answers.set(slot, r);
      return r;
    },
    /** Khách nhắn tới hội thoại c. */
    inbound(c: ConversationSummary, body: string) {
      const extra: Partial<ChatMessage> =
        c.kind === "comment" ? { kind: "comment", privateReply: { state: "none" } } : {};
      thread(c).push(make(c.id, Date.now(), { body, ...extra }));
    },
    /** Khách xóa bình luận mới nhất của hội thoại đang mở. */
    removeComment() {
      const last = threads.get(opened)?.findLast((x) => x.kind === "comment" && x.direction === "in" && !x.removed);
      if (last === undefined) return;
      last.removed = true;
      w.signal("conversation.changed", opened);
    },
    /** Hội thoại màn đang mở (lần đọc chi tiết gần nhất). */
    opened: () => opened,
    setMode(m: SendMode) {
      mode = m;
    },
    setColleague(s: PresenceEntry["state"] | undefined) {
      colleague = s;
      w.signal("conversation.presence", opened);
    },
    reset() {
      threads.clear();
    },
  };
}
