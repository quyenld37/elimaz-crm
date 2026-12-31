// Hộp chat giả cho hồ sơ "thuong" của dev:gia: 2 page Facebook, 1 Zalo OA, hội thoại với tên, SĐT bịa. Trang điều khiển
// /api/v1/gia/hop-chat đổi số hội thoại (0, 5, 200), bơm tin mới, làm hỏng page, cắt kênh realtime, đổi kiểu gửi tin, cho
// đồng nghiệp cùng mở. Nội dung tin: fakeTinNhan.ts. Chỉ dev server nạp tệp này, bản dựng không có.
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  ChannelAccount,
  ChatPostRef,
  ConversationSummary,
  ConversationTag,
  FollowUpItem,
} from "../src/api/index.ts";
import { platformOf } from "../src/screens/inbox/platform.ts";
import { BIG_CUSTOMER, NEW_CUSTOMER, TAKEN_PHONE, createSidePanel } from "./fakeKhungPhai.ts";
import { createChannels } from "./fakeKenh.ts";
import { createAutomation } from "./fakeTuDong.ts";
import { createTemplates } from "./fakeMau.ts";
import { CASES, WRITES, createMessages, type Reply } from "./fakeTinNhan.ts";

const ME = "0195f3b2-0000-7000-8000-000000000001";
const id = (group: number, n: number) => `0195f3b2-00${String(group)}-7000-8000-${n.toString(16).padStart(12, "0")}`;

const page = (n: number, name: string, externalId: string): ChannelAccount => ({
  id: id(81, n),
  channel: "pancake",
  externalId,
  name,
  status: "active",
  sendMode: "enabled",
  features: {
    messages: true,
    comments: true,
    liveComments: false,
    privateReply: true,
    hideComment: false,
    quickReplies: false,
    humanAgent: false,
    // Trang số 2: máy chủ chưa bật nhận tệp, nút Ảnh/Video khóa.
    mediaUpload: n !== 2,
  },
  humanAgentEnabled: false,
  subscribedFields: [],
  tokenCheckedAt: new Date(Date.now() - n * 17 * 60_000).toISOString(),
  version: 1,
});
const PAGES = [
  page(1, "ELIMAZ Official", "100000000000001"),
  page(2, "ELIMAZ Outlet Hà Nội", "100000000000002"),
  page(3, "ELIMAZ Zalo OA", "zl_000000000000000001"),
  page(4, "ELIMAZ Sài Gòn", "100000000000004"),
  page(5, "ELIMAZ Đầm Dự Tiệc", "100000000000005"),
  page(6, "ELIMAZ Thời Trang Công Sở Cao Cấp Chi Nhánh Đà Nẵng", "100000000000006"),
  page(7, "ELIMAZ Bán Sỉ", "100000000000007"),
];

const PEOPLE = [
  { id: ME, name: "An" },
  { id: id(82, 2), name: "Bình" },
  { id: id(82, 3), name: "Chi" },
];

/** Danh sách "Giao cho…": thêm người để thử cuộn. */
const ASSIGNABLE = [
  ...PEOPLE,
  ..."Dung,Giang,Hà,Khánh,Lan,Mai,Nga,Oanh,Phương Thảo (nhân viên bán hàng ca tối cửa hàng Cầu Giấy)"
    .split(",")
    .map((name, i) => ({
      id: id(82, 10 + i),
      name,
      ...(i % 4 === 3 ? {} : { roleName: i % 3 === 1 ? "Chăm sóc khách hàng" : "Nhân viên bán hàng" }),
    })),
];

const TAGS: ConversationTag[] = [
  ..."Đã lên đơn,Hỏi size,Khách sỉ,Đổi trả,Chờ hàng về,Hẹn gọi lại,Đã cọc,Hỏi giá,Khách quen lâu năm mua nhiều,Khiếu nại".split(
    ",",
  ),
  "Nhãn thứ mười một",
].map((name, i) => ({
  id: id(83, i + 1),
  name,
  color: ["success", "edge", "soft", "surface"][i % 4] ?? "surface",
  sort: i,
  version: 1,
}));

const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô"];
const GIVEN = ["Hạnh", "Vân", "Trang", "Yến", "Nhung", "Loan", "Thảo", "Quỳnh", "Tâm", "Huệ", "Ly", "Sen", "Xuân"];
const SNIPPETS = [
  "Shop ơi mẫu này còn size M không ạ?",
  "Cho chị xin giá với",
  "[Tệp đính kèm]",
  "Ok em, gửi về địa chỉ cũ cho chị nhé",
  "Chị đổi sang màu be được không em, màu hồng chị mặc hơi chói",
  "Bao giờ hàng về vậy shop",
];
const LONG_NAME = "Công Tằng Tôn Nữ Hoàng Thị Bích Phượng Linh Đan (Shop Sỉ Lẻ Thời Trang Công Sở Biên Hòa)";

interface Row {
  c: ConversationSummary;
  phone: string;
}

const LONG_POST =
  "Đầm linen dáng suông cổ vuông mới về, đủ màu be, đen, trắng ngà, size S đến XL, đặt trước hôm nay được tặng kèm thắt lưng";

const POST_IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#c9b8a8"/></svg>')}`;

/** Ca 39: bài chỉ có chữ, không ảnh, không link. */
function postOf(i: number, at: number): ChatPostRef {
  const post: ChatPostRef = { id: id(86, i + 1), snippet: i === 25 ? LONG_POST : "Đầm linen mới về" };
  if (i === 39) return post;
  return {
    ...post,
    postedAt: new Date(at - 2 * 86_400_000).toISOString(),
    permalink: "https://www.facebook.com/100000000000001",
    // Page qua Pancake chỉ có link ảnh; page nối thẳng có tệp đã chép.
    ...(i % 2 === 0 ? { imageUrl: POST_IMAGE } : { imageFileId: id(87, i + 1) }),
  };
}

function make(i: number, now: number): Row {
  const pageNo = i % 5 === 3 ? 2 : i < 4 ? i % 2 : (i * 3) % PAGES.length === 2 ? 0 : (i * 3) % PAGES.length;
  // Zalo OA không có bình luận.
  const comment = i % 7 === 4 && pageNo !== 2;
  const out = i % 4 === 2;
  // Dòng đầu cách nhau vài phút, càng xa càng thưa (tới nhiều ngày trước).
  const at = now - (i * 4 + Math.max(0, i - 8) ** 2 * 3) * 60_000 - 20_000;
  const c: ConversationSummary = {
    id: id(84, i + 1),
    pageId: PAGES[pageNo]?.id ?? "",
    kind: comment ? "comment" : "inbox",
    status: i % 11 === 9 ? "pending" : i % 13 === 12 ? "done" : "open",
    customer: {
      id: id(85, i + 1),
      name:
        i === 1 || i === 25
          ? LONG_NAME
          : `${FAMILY[i % FAMILY.length] ?? ""} Thị ${GIVEN[(i * 3) % GIVEN.length] ?? ""}`,
    },
    ...(i % 3 === 0 ? {} : { assignee: PEOPLE[i % 3 === 1 ? 0 : 1 + (i % 2)] }),
    tags: i % 4 === 1 ? TAGS.slice(i % 3, (i % 3) + 1) : [],
    unreadCount: out ? 0 : i === 0 ? 2 : i === 1 ? 120 : i % 6 === 5 ? 1 : 0,
    lastMessageAt: new Date(at).toISOString(),
    lastSnippet: SNIPPETS[i % SNIPPETS.length] ?? "",
    lastDirection: out ? "out" : "in",
    ...(i % 9 === 2 && out ? { lastSendFailed: true } : {}),
    ...(comment ? { post: postOf(i, at) } : {}),
    hasOpenDraft: false,
    version: 1,
  };
  if (i === NEW_CUSTOMER) {
    delete c.assignee;
    c.newLead = true;
  }
  if (i === BIG_CUSTOMER) c.tags = TAGS.slice(0, 8);
  return { c, phone: `09${String(10_000_000 + ((i * 7_654_321) % 89_999_999))}` };
}

/** Các ca "tên=giá trị" của trang chọn ca. */
const modes = <M extends string>(name: string, values: readonly M[], set: (m: M) => void) =>
  Object.fromEntries(
    values.map((m) => [
      `${name}=${m}`,
      () => {
        set(m);
      },
    ]),
  );

const state = {
  rows: [] as Row[],
  noPages: false,
  broken: false,
  offline: false,
  pumped: 0,
  pump: undefined as ReturnType<typeof setInterval> | undefined,
  streams: new Set<ServerResponse>(),
};
const fill = (n: number) => {
  state.rows = Array.from({ length: n }, (_, i) => make(i, Date.now()));
  messages.reset();
  side.reset();
  const big = state.rows[BIG_CUSTOMER];
  if (big !== undefined) side.seed(big.c.id);
};

const signal = (topic: string, conversationId: string) => {
  const data = JSON.stringify({ topic, entity: { type: "conversation", id: conversationId } });
  for (const s of state.streams) s.write(`event: changed\ndata: ${data}\n\n`);
};
const messages = createMessages({
  me: ME,
  people: PEOPLE,
  assignable: ASSIGNABLE,
  tags: TAGS,
  find: (cid) => state.rows.find((r) => r.c.id === cid)?.c,
  caseOf: (cid) => state.rows.findIndex((r) => r.c.id === cid),
  page: (pid) => PAGES.find((p) => p.id === pid),
  signal,
  photo: (fileId) => templates.photo(fileId),
  lacks: (p) => without.includes(p),
  hasMedia: (pid) => PAGES.find((p) => p.id === pid)?.features?.mediaUpload === true,
  inboxOf: (c) => {
    let row = state.rows.find((r) => r.c.kind === "inbox" && r.c.customer.id === c.customer.id);
    if (row === undefined) {
      row = make(2_000 + state.rows.length, Date.now());
      row.c.kind = "inbox";
      row.c.customer = c.customer;
      row.c.pageId = c.pageId;
      row.c.unreadCount = 0;
      delete row.c.post;
      state.rows.push(row);
    }
    return row.c;
  },
});
/** Quyền bị bỏ để thử "thiếu quyền thì ẩn". */
let without: readonly string[] = [];
const side = createSidePanel({
  me: ME,
  myName: "An",
  row: (cid) => state.rows.find((r) => r.c.id === cid),
  rowOfCustomer: (cid) => state.rows.find((r) => r.c.customer.id === cid),
  caseOf: (cid) => state.rows.findIndex((r) => r.c.id === cid),
  signal,
  lacks: (p) => without.includes(p),
});
const channels = createChannels({ pages: PAGES, page, lacks: (p) => without.includes(p) });
const automation = createAutomation({
  page: (id) => channels.all().find((p) => p.id === id),
  lacks: (p) => without.includes(p),
});
/** Quyền cài đặt hộp chat chỉ ở một trang (null: cả shop). */
let settingsPage: string | undefined;
const caseOf = (cid: string) => state.rows.findIndex((r) => r.c.id === cid);
const templates = createTemplates({
  pages: PAGES,
  tags: TAGS,
  conversations: () => state.rows.map((r) => r.c),
  find: (cid) => state.rows.find((r) => r.c.id === cid)?.c,
  hasOrder: (cid) => caseOf(cid) !== NEW_CUSTOMER,
  hasTracking: (cid) => caseOf(cid) !== NEW_CUSTOMER && caseOf(cid) % 2 === 0,
  signal,
  lacks: (p) => without.includes(p),
  settingsPage: () => settingsPage,
});
/** POST /orders của mọi màn: khóa chống trùng, mã hội thoại, cách trả lời đang chọn ở trang điều khiển. */
export const hopChatOrder = side.order;
/** Quyền đang bị tắt ở trang điều khiển. */
export const hopChatLacks = (p: string): boolean => without.includes(p);
/** Bỏ các quyền đang tắt khỏi câu trả lời /api/v1/me. */
export function hopChatGrants(body: unknown): unknown {
  if (typeof body !== "object" || body === null || !("grants" in body) || !Array.isArray(body.grants)) return body;
  const off = (g: unknown) =>
    typeof g === "object" && g !== null && "permission" in g && without.includes(String(g.permission));
  const narrow = (g: unknown) =>
    settingsPage !== undefined &&
    typeof g === "object" &&
    g !== null &&
    "permission" in g &&
    g.permission === "conversation.settings"
      ? { ...g, scope: { type: "page", id: settingsPage } }
      : g;
  return { ...body, grants: body.grants.filter((g: unknown) => !off(g)).map(narrow) };
}
fill(200);

/** Kênh realtime: mở và giữ nhịp tim; "mất kết nối" thì từ chối. */
export function hopChatStream(res: ServerResponse): void {
  if (state.offline) {
    res.writeHead(503);
    res.end();
    return;
  }
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  res.write(":\n\n");
  state.streams.add(res);
  const beat = setInterval(() => res.write(":\n\n"), 20_000);
  res.on("close", () => {
    clearInterval(beat);
    state.streams.delete(res);
  });
}

/** Một tin khách mới: lần lượt một hội thoại đang mở ở phía dưới, lần thứ tư là một khách chưa từng nhắn. */
function pumpOne(): void {
  state.pumped++;
  const k = state.pumped;
  const open = state.rows.filter((r) => r.c.status === "open");
  let row = k % 4 === 0 ? undefined : open[(k * 7) % Math.max(open.length, 1)];
  if (row === undefined) {
    row = make(1_000 + k, Date.now());
    row.c.status = "open";
    row.c.unreadCount = 0;
    row.c.newLead = true;
    delete row.c.assignee;
    state.rows.push(row);
  }
  arrive(row.c, `Tin mới số ${String(k)}`);
}

function arrive(c: ConversationSummary, text: string): void {
  messages.inbound(c, text);
  c.lastMessageAt = new Date().toISOString();
  c.lastSnippet = text;
  c.lastDirection = "in";
  c.status = "open";
  delete c.lastSendFailed;
  c.unreadCount++;
  signal("conversation.changed", c.id);
}

/** Khách của hội thoại đang mở nhắn thêm. */
function pumpOpened(): void {
  const c = state.rows.find((r) => r.c.id === messages.opened())?.c;
  if (c !== undefined) arrive(c, `Khách nhắn thêm lúc ${new Date().toLocaleTimeString("vi-VN")}`);
}

const ACTIONS: Readonly<Record<string, () => void>> = {
  "n=0": () => {
    fill(0);
  },
  "n=5": () => {
    fill(5);
  },
  "n=200": () => {
    fill(200);
  },
  tin: pumpOne,
  "bom=1": () => {
    state.pump ??= setInterval(pumpOne, 3_000);
  },
  "bom=0": () => {
    clearInterval(state.pump);
    state.pump = undefined;
  },
  "page=hong": () => {
    state.broken = true;
  },
  "page=khong": () => {
    state.noPages = true;
  },
  "page=tot": () => {
    state.broken = false;
    state.noPages = false;
  },
  "mang=mat": () => {
    state.offline = true;
    for (const s of state.streams) s.end();
  },
  "mang=co": () => {
    state.offline = false;
  },
  "tin=dang-mo": pumpOpened,
  "bl=xoa": () => {
    messages.removeComment();
  },
  ...modes("the", ["tot", "cham", "loi"] as const, (m) => {
    side.setMode(m);
  }),
  ...Object.fromEntries(
    Object.entries({
      "quyen=du": [],
      "quyen=khong-quan-ly": ["conversation.settings"],
      "quyen=khong-xem-khach": ["customer.read", "customer.write"],
      "quyen=khong-xem-don": ["order.read", "order.create"],
      "quyen=chi-doc": ["conversation.reply", "conversation.assign", "customer.write", "order.create"],
      "quyen=khong-tao-don": ["order.create"],
      "quyen=khong-sua-gia": ["order.price"],
      "quyen=khong-chiet-khau": ["order.discount"],
      "quyen=khong-sua-khach": ["customer.write"],
      "quyen=khong-chi-tiet-khach": ["customer.detail", "customer.read"],
      "quyen=che-sdt": ["customer.phone.read"],
      "quyen=khong-tra-loi": ["conversation.reply"],
      "quyen=khong-mo-gui": ["channel.golive"],
      "quyen=khong-kenh": ["channel.manage"],
    }).map(([k, off]) => [
      k,
      () => {
        without = off;
        settingsPage = undefined;
      },
    ]),
  ),
  "quyen=theo-trang": () => {
    without = [];
    settingsPage = PAGES[1]?.id;
  },
  ...Object.fromEntries(
    ["mau=0", "mau=3", "mau=60", "mau=tot", "mau=cham", "mau=loi", "dien=tot", "dien=cham", "dien=loi"].map((k) => [
      k,
      () => {
        const [key = "", value = ""] = k.split("=");
        templates.control(key, value);
      },
    ]),
  ),
  ...modes("gui", ["tot", "cham", "loi", "tu-choi", "chua-ro", "dut"] as const, (m) => {
    messages.setMode(m);
  }),
  "ban=xem": () => {
    messages.setColleague("viewing");
  },
  "ban=go": () => {
    messages.setColleague("typing");
  },
  "ban=khong": () => {
    messages.setColleague(undefined);
  },
};

const BUTTONS: readonly [string, string][] = [
  ["n=0", "0 hội thoại"],
  ["n=5", "5 hội thoại"],
  ["n=200", "200 hội thoại"],
  ["tin", "Một tin mới"],
  ["bom=1", "Bơm tin liên tục (3 giây một tin)"],
  ["bom=0", "Dừng bơm"],
  ["page=hong", "Một page mất kết nối"],
  ["page=khong", "Chưa nối page nào (chọn thêm 0 hội thoại)"],
  ["page=tot", "Page bình thường"],
  ["mang=mat", "Mất kết nối"],
  ["mang=co", "Có kết nối lại"],
  ["tin=dang-mo", "Khách của hội thoại đang mở nhắn thêm"],
  ["bl=xoa", "Khách của hội thoại đang mở xóa bình luận mới nhất"],
  ["gui=tot", "Gửi tin: bình thường"],
  ["gui=cham", "Gửi tin: máy chủ trả lời chậm 4 giây"],
  ["gui=loi", "Gửi tin: lỗi, gửi lại được"],
  ["gui=tu-choi", "Gửi tin: bị từ chối, không gửi lại được"],
  ["gui=chua-ro", "Gửi tin: không rõ đã gửi chưa"],
  ["gui=dut", "Gửi tin: máy chủ đã nhận nhưng mất mạng"],
  ["ban=xem", "Đồng nghiệp đang xem"],
  ["ban=go", "Đồng nghiệp đang trả lời"],
  ["ban=khong", "Không có đồng nghiệp"],
  ["the=tot", "Thẻ khách: bình thường"],
  ["the=cham", "Thẻ khách: tải chậm 8 giây"],
  ["the=loi", "Thẻ khách: lỗi tải"],
  ["mau=0", "Mẫu trả lời: 0 mẫu"],
  ["mau=3", "Mẫu trả lời: 3 mẫu"],
  ["mau=60", "Mẫu trả lời: 60 mẫu"],
  ["mau=tot", "Danh sách mẫu: bình thường"],
  ["mau=cham", "Danh sách mẫu: tải chậm 4 giây"],
  ["mau=loi", "Danh sách mẫu: lỗi tải"],
  ["dien=tot", "Điền mẫu: bình thường"],
  ["dien=cham", "Điền mẫu: chậm 4 giây"],
  ["dien=loi", "Điền mẫu: lỗi"],
  ["don=tot", "Lưu đơn: bình thường"],
  ["don=cham", "Lưu đơn: chậm 4 giây"],
  ["don=dut", "Lưu đơn: máy chủ đã lưu nhưng mất mạng"],
  ["don=mat", "Lưu đơn: mất mạng, chưa tới máy chủ"],
  ["don=loi", "Lưu đơn: máy chủ từ chối"],
  ["nen=tot", "Mở tab Tạo đơn: bình thường"],
  ["nen=cham", "Mở tab Tạo đơn: chậm 3 giây"],
  ["nen=loi", "Mở tab Tạo đơn: lỗi tải"],
  ["dchi=tot", "Lưu địa chỉ vào hồ sơ khách: bình thường"],
  ["dchi=loi", "Lưu địa chỉ vào hồ sơ khách: lỗi"],
  ["quyen=khong-tao-don", "Quyền: không tạo đơn (tải lại trang)"],
  ["quyen=khong-sua-gia", "Quyền: không sửa giá (tải lại trang)"],
  ["quyen=khong-chiet-khau", "Quyền: không chiết khấu (tải lại trang)"],
  ["quyen=khong-sua-khach", "Quyền: không sửa khách (tải lại trang)"],
  ["quyen=khong-chi-tiet-khach", "Quyền: không xem hồ sơ khách (tải lại trang)"],
  ["quyen=che-sdt", "Quyền: SĐT bị che (tải lại trang)"],
  ["quyen=khong-quan-ly", "Quyền: không sửa được mẫu, nhãn (tải lại trang)"],
  ["quyen=theo-trang", "Quyền: chỉ sửa mẫu của page Outlet (tải lại trang)"],
  ["quyen=du", "Quyền: đủ (tải lại trang)"],
  ["quyen=khong-mo-gui", "Quyền: không bật được gửi thật (tải lại trang)"],
  ["quyen=khong-kenh", "Quyền: không quản lý kênh (tải lại trang)"],
  ["trang=mac-dinh", "Kênh: 3 trang mặc định"],
  ["trang=0", "Kênh: 0 trang"],
  ["trang=1", "Kênh: 1 trang"],
  ["trang=20", "Kênh: 20 trang"],
  ["trang=du", "Kênh: đủ mọi trạng thái"],
  ["trang=dao", "Kênh: đảo thứ tự danh sách"],
  ["ds=tot", "Danh sách kênh: bình thường"],
  ["ds=cham", "Danh sách kênh: tải chậm 4 giây"],
  ["ds=loi", "Danh sách kênh: lỗi tải"],
  ["ds=403", "Danh sách kênh: bị chặn quyền"],
  ["ghi=tot", "Bật, tắt, ngắt: bình thường"],
  ["ghi=cham", "Bật, tắt, ngắt: chậm 4 giây"],
  ["ghi=loi", "Bật, tắt, ngắt: máy chủ lỗi"],
  ["ghi=tu-choi", "Bật, tắt, ngắt: người khác vừa đổi"],
  ["ghi=chua-ro", "Bật, tắt, ngắt: mất mạng, máy chủ chưa làm"],
  ["ghi=dut", "Bật, tắt, ngắt: máy chủ đã làm nhưng mất mạng"],
  ["kiem=tot", "Kiểm tra kết nối: tốt"],
  ["kiem=hong", "Kiểm tra kết nối: hỏng"],
  ["kiem=cham", "Kiểm tra kết nối: không có kết quả"],
  ["quyen=khong-xem-khach", "Quyền: không xem được khách (tải lại trang)"],
  ["quyen=khong-xem-don", "Quyền: không xem được đơn (tải lại trang)"],
  ["quyen=chi-doc", "Quyền: chỉ đọc (tải lại trang)"],
];

const panel = () => `<!doctype html><meta charset="utf-8"><title>Điều khiển Hộp chat giả</title>
<body style="font:16px system-ui;padding:16px">${BUTTONS.map(([k, text]) => `<p><a href="?${k}">${text}</a></p>`).join(
  "",
)}<p>Bấm xong quay lại tab Hộp chat (đổi số hội thoại thì tải lại trang).</p>
<p>Thêm SĐT ${TAKEN_PHONE} cho khách mới thì báo trùng hồ sơ khác.</p>
<h2>Ca có sẵn</h2>${Object.entries(CASES)
  .map(([i, text]) => `<p><a href="/inbox/${state.rows[Number(i)]?.c.id ?? ""}">${text}</a></p>`)
  .join("")}`;

function list(q: URLSearchParams) {
  const is = (k: string, v: string | undefined) => !q.has(k) || q.get(k) === v;
  const text = (q.get("q") ?? "").toLocaleLowerCase("vi-VN");
  const since = Date.parse(q.get("updatedSince") ?? "");
  const platform = new Map(PAGES.map((p) => [p.id, platformOf(p)]));
  const all = state.rows
    .filter(({ c, phone }) => {
      const who = q.get("assignee");
      return (
        is("status", c.status) &&
        is("kind", c.kind) &&
        is("pageId", c.pageId) &&
        is("platform", platform.get(c.pageId)) &&
        (who === null || (who === "none" ? c.assignee === undefined : c.assignee?.id === (who === "me" ? ME : who))) &&
        (!q.has("tagId") || c.tags.some((t) => t.id === q.get("tagId"))) &&
        (!q.has("unread") || c.unreadCount > 0) &&
        (text === "" ||
          (/^\d+$/.test(text) ? phone.endsWith(text) : c.customer.name.toLocaleLowerCase("vi-VN").includes(text))) &&
        (Number.isNaN(since) || Date.parse(c.lastMessageAt) >= since)
      );
    })
    .map((r) => r.c)
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt) || b.id.localeCompare(a.id));
  const limit = Number(q.get("limit") ?? "50");
  const from = Number(q.get("cursor") ?? "0");
  const items = all.slice(from, from + limit);
  return from + limit < all.length ? { items, nextCursor: String(from + limit) } : { items };
}

/** Khách im sau tin cuối của shop, còn trong hạn gửi (Zalo 48 giờ, còn lại 24 giờ), sắp hết hạn trước. */
function followUps(q: URLSearchParams): FollowUpItem[] {
  const now = Date.now();
  const hour = 3_600_000;
  const quietAfter = Number(q.get("afterHours") ?? "3") * hour;
  return state.rows
    .flatMap(({ c }): FollowUpItem[] => {
      if (c.kind !== "inbox" || c.status === "done" || c.lastDirection !== "out") return [];
      if (q.has("pageId") && q.get("pageId") !== c.pageId) return [];
      const page = PAGES.find((p) => p.id === c.pageId);
      const staff = Date.parse(c.lastMessageAt);
      const ends = staff - 10 * 60_000 + (page !== undefined && platformOf(page) === "zalo" ? 48 : 24) * hour;
      if (now - staff < quietAfter || ends - now < 5 * 60_000) return [];
      return [
        {
          conversationId: c.id,
          pageId: c.pageId,
          customer: c.customer,
          lastStaffMessageAt: c.lastMessageAt,
          lastStaffSnippet: c.lastSnippet ?? "",
          windowEndsAt: new Date(ends).toISOString(),
        },
      ];
    })
    .sort((a, b) => a.windowEndsAt.localeCompare(b.windowEndsAt))
    .slice(0, Number(q.get("limit") ?? "50"));
}

function read(url: URL): unknown {
  const pages = state.noPages
    ? []
    : channels.all().map((p, i) => (state.broken && i === 1 ? { ...p, status: "degraded" as const } : p));
  const path = url.pathname;
  if (path === "/api/v1/conversations") return list(url.searchParams);
  if (path === "/api/v1/conversations/counts") {
    const open = state.rows.filter((r) => r.c.status === "open").map((r) => r.c);
    return {
      byPage: PAGES.map((p) => ({
        pageId: p.id,
        open: open.filter((c) => c.pageId === p.id).length,
        unread: open.filter((c) => c.pageId === p.id && c.unreadCount > 0).length,
      })),
      mine: open.filter((c) => c.assignee?.id === ME).length,
      unassigned: open.filter((c) => c.assignee === undefined).length,
    };
  }
  if (path === "/api/v1/follow-ups") return { items: followUps(url.searchParams) };
  if (path === "/api/v1/channels") return { items: pages };
  if (/^\/api\/v1\/channels\/[^/]+\/assignable-users$/u.test(path)) return { items: ASSIGNABLE };
  return undefined;
}

const SIDE_PANEL =
  /^\/api\/v1\/(conversations\/[^/]+\/(customer-card|reminders|order-context)|(me\/)?reminders(\/[^/]+\/done)?$|customers\/0195f3b2-0085-)/u;

/** Trả lời nếu là đường của Hộp chat; đường khác thì false. */
/** Đọc thân yêu cầu dạng JSON. */
function readJson(req: IncomingMessage, use: (body: Record<string, unknown>) => void) {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    use(raw === "" ? {} : (JSON.parse(raw) as Record<string, unknown>));
  });
}

export function hopChatGia(req: IncomingMessage, res: ServerResponse, url: URL): boolean {
  if (url.pathname === "/api/v1/gia/hop-chat") {
    ACTIONS[url.search.slice(1)]?.();
    channels.control(url.search.slice(1));
    automation.control(url.search.slice(1));
    const [key = "", value = ""] = url.search.slice(1).split("=");
    side.control(key, value);
    if (key === "dem") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(side.counts()));
      return true;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(panel());
    return true;
  }
  const method = req.method ?? "GET";
  const key = req.headers["idempotency-key"];
  const idem = typeof key === "string" ? key : "";
  const send = (r: Reply) => {
    setTimeout(() => {
      if (r.drop === true) {
        res.destroy();
        return;
      }
      res.writeHead(r.status, { "content-type": "application/json" });
      res.end(r.body === undefined ? "" : JSON.stringify(r.body));
    }, r.wait ?? 0);
  };
  // Đường của khung phải (thẻ khách, SĐT, cuộc gọi, nhắc việc) xử lý ở fakeKhungPhai.ts.
  if (SIDE_PANEL.test(url.pathname)) {
    readJson(req, (b) => {
      send(side.answer(method, url, b, idem) ?? { status: 404, body: { error: "not_found", request_id: "gia" } });
    });
    return true;
  }
  if (/^\/api\/v1\/(reply-templates|conversation-tags)/u.test(url.pathname)) {
    readJson(req, (b) => {
      send(templates.answer(method, url, b, idem) ?? { status: 404, body: { error: "not_found", request_id: "gia" } });
    });
    return true;
  }
  if (/^\/api\/v1\/channels\/[^/]+\/(automation-rules|page-settings|posts)/u.test(url.pathname)) {
    readJson(req, (b) => {
      send(automation.answer(method, url, b) ?? { status: 404, body: { error: "not_found", request_id: "gia" } });
    });
    return true;
  }
  if (method === "GET" && url.pathname === "/api/v1/channels") {
    const r = channels.list();
    send(r.status === 200 ? { ...r, body: read(url) } : r);
    return true;
  }
  if (url.pathname.startsWith("/api/v1/channels/") && method !== "GET") {
    readJson(req, (b) => {
      send(
        channels.answer(method, url.pathname, b, idem) ?? {
          status: 404,
          body: { error: "not_found", request_id: "gia" },
        },
      );
    });
    return true;
  }
  const body = method === "GET" ? read(url) : undefined;
  if (body !== undefined) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
    return true;
  }
  const ask = (raw: Buffer) =>
    messages.answer({
      method,
      path: url.pathname,
      query: url.searchParams,
      body: raw,
      type: req.headers["content-type"] ?? "",
      key: idem,
    });
  if (method === "GET") {
    const r = ask(Buffer.alloc(0));
    if (r !== undefined) send(r);
    return r !== undefined;
  }
  if (!WRITES.test(url.pathname)) return false;
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    send(ask(Buffer.concat(chunks)) ?? { status: 404, body: { error: "not_found", request_id: "gia-hop-chat" } });
  });
  return true;
}
