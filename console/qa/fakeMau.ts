// Mẫu trả lời và nhãn giả cho Hộp chat (dev:gia): danh sách, thêm, sửa, xóa, điền mẫu; chặn quyền, trùng tên, version như
// máy chủ. Nội dung bịa.
import type { ChannelAccount, ConversationSummary, ConversationTag, ReplyTemplate } from "../src/api/index.ts";
import type { Reply } from "./fakeTinNhan.ts";

interface World {
  pages: readonly ChannelAccount[];
  /** Danh sách nhãn dùng chung, sửa tại chỗ. */
  tags: ConversationTag[];
  conversations: () => readonly ConversationSummary[];
  find: (conversationId: string) => ConversationSummary | undefined;
  /** Khách mới chưa có đơn. */
  hasOrder: (conversationId: string) => boolean;
  hasTracking: (conversationId: string) => boolean;
  signal: (topic: string, conversationId: string) => void;
  lacks: (permission: string) => boolean;
  /** Trang được sửa mẫu khi quyền cài đặt chỉ theo trang; undefined: cả shop. */
  settingsPage: () => string | undefined;
}

const uid = (group: number, n: number) => `0195f3b2-00${String(group)}-7000-8000-${n.toString(16).padStart(12, "0")}`;
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Reply => ({
  status,
  body: { error, request_id: "gia-mau", ...extra },
});

const photo = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="${color}"/></svg>`)}`;
/** Ảnh có sẵn của mẫu /gia. */
const PHOTOS: Readonly<Record<string, string>> = { [uid(92, 1)]: photo("#c9b8a8"), [uid(92, 2)]: photo("#8fa3b0") };

const LONG =
  "Dạ chào {ten_khach}, bên em có đủ size S đến XL, màu be, đen, trắng ngà. Chị cho em xin chiều cao, cân nặng và số đo vòng eo để em tư vấn size chuẩn nhất ạ. Hàng được kiểm trước khi thanh toán, đổi size trong 7 ngày nếu còn nguyên tem mác. Bảng size: https://shop.example/bang-size/dam-linen-co-vuong-moi-nhat-2026 ";

export function createTemplates(w: World) {
  let next = 0;
  let items: ReplyTemplate[] = [];
  let listMode: "tot" | "cham" | "loi" = "tot";
  let renderMode: "tot" | "cham" | "loi" = "tot";
  const done = new Map<string, Reply>();

  const make = (shortcut: string, title: string, body: string, pageId?: string): ReplyTemplate => ({
    id: uid(91, ++next),
    shortcut,
    title,
    body,
    quickReplies: [],
    version: 1,
    createdAt: "2026-12-01T03:00:00Z",
    ...(pageId === undefined ? {} : { pageId }),
  });
  const fill = (n: number) => {
    const base = [
      make("gia", "Báo giá", "Dạ chào {ten_khach}, mẫu này giá 350.000đ ạ, shop giao 2 đến 3 ngày."),
      make("don", "Báo mã đơn", "Đơn {ma_don} của mình đã lên rồi ạ. Mã vận đơn: {ma_van_don}."),
      make("size", "Bảng size đầy đủ", LONG, w.pages[1]?.id),
    ];
    const [gia] = base;
    if (gia !== undefined) gia.images = Object.entries(PHOTOS).map(([fileId, url]) => ({ fileId, url }));
    items = base.slice(0, n);
    if (n > 0)
      items.push(
        make("nhac", "Nhắc chốt đơn", "Dạ {ten_khach} ơi, mẫu mình hỏi bên em còn đủ size, em giữ hàng cho mình nhé"),
      );
    if (n > 3) {
      items.push(make("chao", "Chào khách", "Dạ {ten_page} chào {ten_khach}, em là {nhan_vien} ạ."));
      items.push(make("ma-don", "Chỉ mã đơn", "Mã đơn của chị là {ma_don}"));
      items.push(
        make(
          "ten-goi-tat-rat-dai_32-ky-tu-xxx",
          "Tên mẫu rất dài để thử cắt chữ trên bảng và danh sách chọn mẫu trong ô soạn tin nhắn",
          LONG.repeat(5).slice(0, 2000),
        ),
      );
      while (items.length < n) {
        const k = items.length + 1;
        items.push(make(`m${String(k)}`, `Mẫu số ${String(k)}`, `Nội dung mẫu số ${String(k)} ngày 24/12`));
      }
    }
  };
  fill(3);

  /** Quyền cài đặt: mẫu, nhãn chung cần cả shop; mẫu của trang cần đúng trang. */
  const may = (pageId: string | undefined) => {
    if (w.lacks("conversation.settings")) return false;
    const only = w.settingsPage();
    return only === undefined || only === pageId;
  };
  const ordered = () => [...items].sort((a, b) => a.shortcut.localeCompare(b.shortcut));

  const sameShortcut = (s: string, except?: string) =>
    items.some((t) => t.id !== except && t.shortcut === s.toLowerCase());
  const badBody = (body: string) =>
    [...body.matchAll(/\{([a-z_]+)\}/g)].some(
      (m) => !["ten_khach", "ten_page", "ma_don", "nhan_vien", "ma_van_don"].includes(m[1] ?? ""),
    );
  /** Ảnh vừa tải lên nằm ở kho giả của màn sản phẩm. */
  const imagesOf = (v: unknown) =>
    Array.isArray(v)
      ? v
          .filter((x) => typeof x === "string")
          .map((fileId) => ({ fileId, url: PHOTOS[fileId] ?? `/api/v1/gia/san-pham/anh/${fileId}` }))
      : undefined;
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);

  function render(t: ReplyTemplate, b: Record<string, unknown>): Reply {
    const c = w.find(text(b.conversationId) ?? "");
    if (c === undefined || (t.pageId !== undefined && t.pageId !== c.pageId)) return fail(404, "not_found");
    const values: Record<string, string | undefined> = {
      ten_khach: c.customer.name,
      ten_page: w.pages.find((p) => p.id === c.pageId)?.name,
      nhan_vien: "An",
      ma_don: w.hasOrder(c.id) ? "DH261224-0042" : undefined,
      ma_van_don: w.hasTracking(c.id) ? "SPXVN049912345678" : undefined,
    };
    let missing: string | undefined;
    const out = t.body.replace(/\{([a-z_]+)\}/g, (whole, name: string) => {
      const v = values[name];
      if (v === undefined) missing ??= name;
      return v ?? whole;
    });
    if (missing !== undefined) return fail(422, "template_variable_missing", { name: missing });
    return {
      status: 200,
      body: { text: out, quickReplies: [], ...(t.images === undefined ? {} : { images: t.images }) },
    };
  }

  function tagAnswer(method: string, id: string | undefined, b: Record<string, unknown>): Reply {
    if (!may(undefined)) return fail(403, "forbidden");
    const name = text(b.name)?.trim();
    const taken =
      name !== undefined &&
      w.tags.some((t) => t.id !== id && t.name.toLocaleLowerCase("vi") === name.toLocaleLowerCase("vi"));
    if (method === "POST") {
      if (taken) return fail(409, "already_exists");
      const tag: ConversationTag = {
        id: uid(83, 100 + ++next),
        name: name ?? "",
        color: text(b.color) ?? "surface",
        sort: typeof b.sort === "number" ? b.sort : 0,
        version: 1,
      };
      w.tags.push(tag);
      return { status: 201, body: tag };
    }
    const tag = w.tags.find((t) => t.id === id);
    if (tag === undefined) return fail(404, "not_found");
    if (method === "PATCH") {
      if (b.expectedVersion !== tag.version) return fail(409, "version_conflict");
      if (taken) return fail(409, "already_exists");
      if (name !== undefined) tag.name = name;
      tag.color = text(b.color) ?? tag.color;
      tag.version++;
    } else {
      w.tags.splice(w.tags.indexOf(tag), 1);
    }
    for (const c of w.conversations()) {
      if (!c.tags.some((t) => t.id === tag.id)) continue;
      c.tags = c.tags.flatMap((t) => (t.id !== tag.id ? t : method === "DELETE" ? [] : tag));
      w.signal("conversation.changed", c.id);
    }
    return method === "DELETE" ? { status: 204 } : { status: 200, body: tag };
  }

  function templateAnswer(method: string, id: string | undefined, b: Record<string, unknown>): Reply {
    const shortcut = text(b.shortcut);
    const body = text(b.body);
    const pageId = text(b.pageId);
    if (body !== undefined && badBody(body)) return fail(422, "invalid_input");
    if (method === "POST") {
      if (!may(pageId)) return fail(403, "forbidden");
      if (sameShortcut(shortcut ?? "")) return fail(409, "already_exists");
      const t = make(shortcut ?? "", text(b.title) ?? "", body ?? "", pageId);
      t.images = imagesOf(b.imageFileIds) ?? [];
      items.push(t);
      return { status: 201, body: t };
    }
    const t = items.find((x) => x.id === id);
    if (t === undefined) return fail(404, "not_found");
    if (!may(t.pageId)) return fail(403, "forbidden");
    if (method === "DELETE") {
      items = items.filter((x) => x !== t);
      return { status: 204 };
    }
    if (b.expectedVersion !== t.version) return fail(409, "version_conflict");
    if (shortcut !== undefined && sameShortcut(shortcut, t.id)) return fail(409, "already_exists");
    if ("pageId" in b && !may(pageId)) return fail(403, "forbidden");
    if ("pageId" in b) {
      if (pageId === undefined) delete t.pageId;
      else t.pageId = pageId;
    }
    t.shortcut = shortcut ?? t.shortcut;
    t.title = text(b.title) ?? t.title;
    t.body = body ?? t.body;
    t.images = imagesOf(b.imageFileIds) ?? t.images ?? [];
    t.version++;
    return { status: 200, body: t };
  }

  return {
    control: (key: string, value: string) => {
      if (key === "mau") {
        if (value === "tot" || value === "cham" || value === "loi") listMode = value;
        else fill(Number(value));
      } else if (value === "tot" || value === "cham" || value === "loi") renderMode = value;
    },
    /** Đường dẫn ảnh của mẫu theo mã tệp. */
    photo: (fileId: string) => PHOTOS[fileId] ?? `/api/v1/gia/san-pham/anh/${fileId}`,
    /** Trả lời nếu là đường của mẫu, nhãn; đường khác thì undefined. */
    answer(method: string, url: URL, b: Record<string, unknown>, key: string): Reply | undefined {
      const m = /^\/api\/v1\/(reply-templates|conversation-tags)(?:\/([^/]+)(\/render)?)?$/u.exec(url.pathname);
      if (m === null) return undefined;
      const [, what, id, isRender] = m;
      if (method === "GET") {
        if (what === "conversation-tags") return { status: 200, body: { items: w.tags } };
        const page = url.searchParams.get("pageId");
        const list = ordered().filter((t) => page === null || t.pageId === undefined || t.pageId === page);
        if (listMode === "loi") return fail(500, "internal");
        return { status: 200, body: { items: list }, ...(listMode === "cham" ? { wait: 4_000 } : {}) };
      }
      const seen = done.get(key);
      if (seen !== undefined) return seen;
      let r: Reply;
      if (isRender !== undefined) {
        const t = items.find((x) => x.id === id);
        if (renderMode === "loi") return fail(500, "internal");
        r = t === undefined ? fail(404, "not_found") : render(t, b);
        if (renderMode === "cham") r = { ...r, wait: 4_000 };
      } else if (what === "conversation-tags") r = tagAnswer(method, id, b);
      else r = templateAnswer(method, id, b);
      done.set(key, r);
      return r;
    },
  };
}
