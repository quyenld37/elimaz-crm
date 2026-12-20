// API giả và dữ liệu mẫu cho test vitest của màn Inbox (Task 174). Chỉ test nhập tệp này. Trả đúng kiểu client sinh.
import type {
  ChannelAccount,
  ChatMessage,
  ConversationCounts,
  ConversationCustomerCard,
  ConversationDetail,
  ConversationSummary,
  ConversationTag,
  FollowUpItem,
  Grant,
  ReplyTemplate,
  StaffMember,
} from "../../api";
import { NOT_FOUND, emptyWrites, page, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";

const pad = (n: number) => String(n).padStart(4, "0");
export const ME = "0195f3b2-0000-7000-8000-0000000000e1";
export const U2 = "0195f3b2-0000-7000-8000-0000000000e2";
export const P1 = "0195f3b2-0000-7000-8000-00000000a001";
export const P2 = "0195f3b2-0000-7000-8000-00000000a002";

/** Tên khách 60 ký tự không dấu cách (dữ liệu cứng của mockup). */
export const NAME_60 = "NguyễnThịThuHàShopThờiTrangCôngSởXuấtKhẩuHàNộiChiNhánhSố0205";

export const convId = (i: number) => `0195f3b2-0000-7000-8000-00000001${pad(i)}`;

export function conv(i: number, extra: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: convId(i),
    pageId: P1,
    kind: "inbox",
    status: "open",
    customer: { id: `0195f3b2-0000-7000-8000-00000002${pad(i)}`, name: `Khách ${pad(i)}` },
    tags: [],
    unreadCount: 0,
    // Mới nhất trước: i nhỏ là mới hơn.
    lastMessageAt: new Date(Date.parse("2026-11-26T03:00:00Z") - i * 60_000).toISOString(),
    lastSnippet: `Tin cuối ${pad(i)}`,
    hasOpenDraft: false,
    version: 1,
    ...extra,
  };
}

export function tag(i: number, extra: Partial<ConversationTag> = {}): ConversationTag {
  return {
    id: `0195f3b2-0000-7000-8000-00000003${pad(i)}`,
    name: `Nhãn ${String(i)}`,
    color: "soft",
    sort: i,
    version: 1,
    ...extra,
  };
}

export function account(id: string, name: string, extra: Partial<ChannelAccount> = {}): ChannelAccount {
  return {
    id,
    channel: "facebook",
    externalId: "256660660862565",
    name,
    status: "active",
    sendMode: "enabled",
    humanAgentEnabled: false,
    subscribedFields: [],
    version: 1,
    ...extra,
  };
}

export const all = (permission: string): Grant => ({ permission, scope: { type: "all", id: "" } });
export const SALE: Grant[] = [all("conversation.read"), all("conversation.reply")];

export interface InboxFake extends WriteQueue {
  grants: Grant[];
  /** Mọi hội thoại máy chủ có (đã sắp mới nhất trước); bộ lọc giả chỉ áp updatedSince, assignee=me, unread. */
  rows: ConversationSummary[];
  accounts: ChannelAccount[];
  counts: ConversationCounts;
  tags: ConversationTag[];
  staff: StaffMember[];
  /** Tham số của mỗi lần gọi listConversations. */
  listCalls: URLSearchParams[];
  countCalls: number;
  /** Khách chưa trả lời (CH16, listFollowUps) và mẫu trả lời; renderReplyTemplate trả chữ theo mã mẫu. */
  followUps: FollowUpItem[];
  templates: ReplyTemplate[];
  rendered: Record<string, string>;
  followUpCalls: URLSearchParams[];
  /** Có thì listConversations trả lỗi này. */
  listError?: { status: number; body: unknown };
  /** Chi tiết, tin, thẻ khách của hội thoại đang mở (Task 725), theo id hội thoại. */
  details: Record<string, ConversationDetail>;
  messages: Record<string, ChatMessage[]>;
  cards: Record<string, ConversationCustomerCard>;
}

/** Chi tiết của hội thoại i: Page P1 gửi được, không hạn trả lời. */
export function detail(
  i: number,
  extra: Partial<ConversationSummary> = {},
  page: Partial<ChannelAccount> = {},
): ConversationDetail {
  return {
    conversation: conv(i, extra),
    page: account(P1, "ELIMAZ Official", page),
    sendPolicy: { allowed: true },
    humanAgentAvailable: false,
    blockedByUser: false,
    doNotContact: false,
  };
}

/** Tin j của hội thoại i (khách gửi trừ khi extra đổi). */
export function msg(i: number, j: number, extra: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: `0195f3b2-0000-7000-8000-00${String(i).padStart(2, "0")}${pad(j)}0000`,
    conversationId: convId(i),
    direction: "in",
    kind: "message",
    origin: "customer",
    body: `Tin ${String(j)}`,
    attachments: [],
    isHidden: false,
    removed: false,
    editedCount: 0,
    sentAt: `2026-11-26T07:${String(j).padStart(2, "0")}:00Z`,
    ...extra,
  };
}

/** Thẻ khách của hội thoại i. */
export function card(i: number, extra: Partial<ConversationCustomerCard["customer"]> = {}): ConversationCustomerCard {
  const c = conv(i).customer;
  return {
    customer: {
      id: c.id,
      rootId: c.id,
      name: c.name,
      nameSource: "channel",
      doNotContact: false,
      phones: ["0912345678"],
      orderCount: 12,
      deliveredCount: 10,
      returnedCount: 2,
      returnRateBp: 1666,
      totalSpent: 18_450_000,
      ...extra,
    },
    recentOrders: [],
    openDrafts: [],
  };
}

export function inboxFake(p: Partial<InboxFake> = {}): InboxFake {
  return {
    ...emptyWrites(),
    grants: SALE,
    rows: [],
    accounts: [account(P1, "ELIMAZ Official"), account(P2, "ELIMAZ Sale")],
    counts: { byPage: [], mine: 0, unassigned: 0 },
    tags: [],
    staff: [],
    listCalls: [],
    countCalls: 0,
    followUps: [],
    templates: [],
    rendered: {},
    followUpCalls: [],
    details: {},
    messages: {},
    cards: {},
    ...p,
  };
}

function readApi(f: InboxFake, path: string, q: URLSearchParams): Response {
  switch (path) {
    case "/api/v1/me":
      return reply({ userId: ME, email: "an@elimaz.vn", grants: f.grants });
    case "/api/v1/conversations": {
      f.listCalls.push(q);
      if (f.listError !== undefined) return reply(f.listError.body, f.listError.status);
      const since = q.get("updatedSince");
      let rows = f.rows;
      if (since !== null) rows = rows.filter((r) => Date.parse(r.lastMessageAt) >= Date.parse(since) - 30_000);
      if (q.get("assignee") === "me") rows = rows.filter((r) => r.assignee?.id === ME);
      if (q.get("unread") === "true") rows = rows.filter((r) => r.unreadCount > 0);
      return reply(page(rows, q));
    }
    case "/api/v1/conversations/counts":
      f.countCalls++;
      return reply(f.counts);
    case "/api/v1/channels":
      return reply({ items: f.accounts });
    case "/api/v1/conversation-tags":
      return reply({ items: f.tags });
    case "/api/v1/identity/users":
      return reply(f.staff);
    case "/api/v1/follow-ups":
      f.followUpCalls.push(q);
      return reply({ items: f.followUps });
    case "/api/v1/reply-templates":
      return reply({ items: f.templates });
    case "/api/v1/me/reminders":
      return reply({ items: [] });
    default:
      return openConversation(f, path);
  }
}

/** Đọc của hội thoại đang mở: chi tiết, tin, thẻ khách, ai đang xem, cuộc gọi của khách. */
function openConversation(f: InboxFake, path: string): Response {
  const m = /^\/api\/v1\/conversations\/([^/]+)(\/[a-z-]+)?$/u.exec(path);
  if (m !== null) {
    const id = m[1] ?? "";
    const d = f.details[id];
    if (d === undefined) return reply(NOT_FOUND, 404);
    switch (m[2]) {
      case undefined:
        return reply(d);
      case "/messages":
        return reply({ items: f.messages[id] ?? [] });
      case "/customer-card":
        return f.cards[id] === undefined ? reply(NOT_FOUND, 404) : reply(f.cards[id]);
      case "/presence":
        return reply({ items: [] });
      default:
        return reply(NOT_FOUND, 404);
    }
  }
  if (/^\/api\/v1\/customers\/[^/]+\/calls$/u.test(path)) return reply({ items: [] });
  return reply(NOT_FOUND, 404);
}

/** Ghi của Inbox: chỉ gửi mẫu cho khách chưa trả lời (render mẫu rồi gửi tin); đường khác → 404. */
function writeApi(f: InboxFake, path: string): Response {
  const tpl = /^\/api\/v1\/reply-templates\/([^/]+)\/render$/.exec(path);
  if (tpl !== null) return reply({ text: f.rendered[tpl[1] ?? ""] ?? "", quickReplies: [] });
  if (path.endsWith("/messages"))
    return reply(
      {
        id: "0195f3b2-0000-7000-8000-000000050099",
        conversationId: path.split("/")[4] ?? "",
        direction: "out",
        kind: "message",
        origin: "staff",
        attachments: [],
        isHidden: false,
        removed: false,
        editedCount: 0,
        sendStatus: "queued",
        sentAt: "2026-11-26T07:05:00Z",
      },
      201,
    );
  return reply(NOT_FOUND, 404);
}

/** Thay fetch bằng API giả của Inbox. */
export function stubInbox(f: InboxFake): InboxFake {
  return stubApi(f, readApi, writeApi);
}
