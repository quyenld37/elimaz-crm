// Chữ đang gõ, ảnh đang chọn và tin đang chờ gửi, giữ theo từng hội thoại. Mọi thứ ở đây mang sẵn mã hội thoại lúc bấm,
// nên đổi hội thoại giữa chừng không làm chữ hay ảnh sang nhầm khách.
// - Chữ nằm trong sessionStorage: tải lại trang còn, đóng tab là mất (máy shop nhiều người dùng chung). Ảnh chỉ ở bộ nhớ.
// - Tin đang gửi mà trang bị tải lại thì thành "chưa rõ", giữ khóa chống trùng cũ, chờ nhân viên bấm Gửi lại.
// - Đăng xuất: gọi clear(). Người khác đăng nhập trên cùng tab: setOwner tự xóa.
import type { ChatMessage } from "../../../api";

/** Bản nháp của ô soạn: tin trả lời (hộp thư) hay trả lời công khai (bình luận), ghi chú, nhắn riêng. */
export type Box = "reply" | "note" | "private";

/** Trả lời bình luận nào, ra công khai hay nhắn riêng. */
export type ReplyMode = "public" | "private";
export interface ReplyTarget {
  commentId: string;
  mode: ReplyMode;
}

export interface PickedFile {
  kind: "image" | "video";
  name: string;
  blob: Blob;
  /** Địa chỉ xem trước (URL.createObjectURL). */
  url: string;
}

/** Ảnh của mẫu trả lời: đã nằm ở kho của CRM, gửi bằng mã tệp. */
export interface TemplateImage {
  fileId: string;
  /** Đường dẫn xem trước. */
  url: string;
}

/** Tin nhân viên đã bấm Gửi mà máy chủ chưa nhận. */
export interface Outgoing {
  /** Khóa chống trùng của lần bấm này, cũng là mã của mục. */
  key: string;
  conversationId: string;
  box: Box;
  /** Bình luận được trả lời (hội thoại bình luận, trừ ghi chú). */
  commentId?: string;
  /** Có `media` hay `image` thì đây là chữ gửi sau khi ảnh đã tới khách. */
  text: string;
  at: number;
  /** waiting: máy chủ đã nhận ảnh, chờ ảnh tới khách. unknown: mất mạng, chưa rõ máy chủ nhận chưa. failed: máy chủ từ chối. */
  phase: "queued" | "sending" | "waiting" | "unknown" | "failed";
  why?: string;
  /** Tin ảnh ở máy chủ (phase waiting). */
  messageId?: string;
  media?: PickedFile & { sendKey: string };
  image?: TemplateImage;
  /** Các tin của cùng một lần bấm Gửi (ảnh của mẫu rồi tới chữ): phải tới khách đúng thứ tự. */
  batch?: string;
  /** Chưa gửi lần nào: dừng lại vì ảnh trước trong cùng lần bấm bị hỏng. */
  held?: true;
  /** Gửi từ danh sách "Khách chưa trả lời". */
  followUp?: true;
}

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const DRAFTS_KEY = "crm.inbox.drafts";
const NONE: readonly Outgoing[] = [];
const NO_IMAGES: readonly TemplateImage[] = [];
const slot = (conversationId: string, box: Box) => `${box}:${conversationId}`;

type SavedItem = Pick<
  Outgoing,
  "key" | "conversationId" | "box" | "commentId" | "text" | "at" | "image" | "batch" | "followUp"
> & { media: boolean };
interface Saved {
  owner: string;
  texts: [string, string][];
  items: SavedItem[];
  /** Ô đang giữ chữ có dữ liệu riêng của khách (mã đơn, mã vận đơn). */
  privates?: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isPair = (v: unknown): v is [string, string] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isImage = (v: unknown): v is TemplateImage =>
  isRecord(v) && typeof v.fileId === "string" && typeof v.url === "string";
const isItem = (v: unknown): v is SavedItem =>
  isRecord(v) &&
  [v.key, v.conversationId, v.text].every((x) => typeof x === "string") &&
  (v.box === "reply" || v.box === "note" || v.box === "private") &&
  (v.commentId === undefined || typeof v.commentId === "string") &&
  typeof v.at === "number" &&
  (v.image === undefined || isImage(v.image)) &&
  (v.batch === undefined || typeof v.batch === "string") &&
  (v.followUp === undefined || v.followUp === true) &&
  typeof v.media === "boolean";

function parse(raw: string | null): Saved | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRecord(v) || typeof v.owner !== "string" || !Array.isArray(v.texts) || !Array.isArray(v.items)) return null;
    const privates = Array.isArray(v.privates) ? v.privates.filter((k) => typeof k === "string") : [];
    return { owner: v.owner, texts: v.texts.filter(isPair), items: v.items.filter(isItem), privates };
  } catch {
    return null;
  }
}

/** Mỗi ảnh một tin, chữ đi sau ảnh cuối. */
function withImages(item: Outgoing, pictures: readonly TemplateImage[]): Outgoing[] {
  if (pictures.length === 0) return [item];
  const one = { ...item, batch: item.key };
  return pictures.map((image, i) =>
    i === pictures.length - 1 ? { ...one, image } : { ...one, image, key: crypto.randomUUID(), text: "" },
  );
}

function requeue(o: Outgoing): Outgoing {
  const again: Outgoing = { ...o, phase: "queued" };
  delete again.held;
  delete again.why;
  return again;
}

const HELD = "Ảnh trước chưa gửi được nên dừng lại, để khách không nhận chữ mà thiếu ảnh.";

/** Phần chữ còn lại sau khi ảnh đã xong. */
const textOnly = (
  { conversationId, box, text, followUp }: Outgoing,
  key: string,
  rest: Pick<Outgoing, "phase"> & Partial<Pick<Outgoing, "why">>,
): Outgoing => ({
  key,
  conversationId,
  box,
  text,
  at: Date.now(),
  ...(followUp === undefined ? {} : { followUp }),
  ...rest,
});

export function createDrafts(storage: DraftStorage) {
  let owner = "";
  const texts = new Map<string, string>();
  const files = new Map<string, PickedFile>();
  /** Ảnh của mẫu đã chọn, đang chờ trong ô soạn. */
  const images = new Map<string, readonly TemplateImage[]>();
  /** Lúc gửi xong lời nhắn lại, theo hội thoại. */
  const followedUp = new Map<string, number>();
  /** Chỉ ở bộ nhớ: tải lại trang thì phải bấm chọn lại, không tự đoán gửi ra đâu. */
  const targets = new Map<string, ReplyTarget>();
  /** Mảng của một hội thoại chỉ thay khi hội thoại đó đổi (useSyncExternalStore so theo tham chiếu). */
  const items = new Map<string, readonly Outgoing[]>();
  const listeners = new Set<() => void>();
  /** Ô đang chờ máy chủ điền mẫu: chỉ ở bộ nhớ. Số phiếu để câu trả lời cũ (đã đăng xuất) bị bỏ. */
  const fills = new Map<string, number>();
  let tickets = 0;
  const privates = new Set<string>();
  let sending: readonly string[] = [];

  const all = () => [...items.values()].flat();
  const find = (key: string) => all().find((o) => o.key === key);

  const changed = () => {
    const ids = [...items].filter(([, l]) => l.some((o) => ["queued", "sending", "waiting"].includes(o.phase)));
    if (ids.map(([id]) => id).join() !== sending.join()) sending = ids.map(([id]) => id);
    const kept = [...texts].filter(([, v]) => v !== "");
    try {
      if (kept.length === 0 && items.size === 0) storage.removeItem(DRAFTS_KEY);
      else {
        const saved: Saved = {
          owner,
          texts: kept,
          privates: [...privates],
          items: all().map(({ key, conversationId, box, commentId, text, at, media, image, batch, followUp }) => ({
            key,
            conversationId,
            box,
            ...(commentId === undefined ? {} : { commentId }),
            text,
            at,
            media: media !== undefined,
            ...(image === undefined ? {} : { image }),
            ...(batch === undefined ? {} : { batch }),
            ...(followUp === undefined ? {} : { followUp }),
          })),
        };
        storage.setItem(DRAFTS_KEY, JSON.stringify(saved));
      }
    } catch {
      // Máy chặn lưu: chỉ nhớ trong lần mở này.
    }
    for (const fn of listeners) fn();
  };

  const setItems = (id: string, list: readonly Outgoing[]) => {
    if (list.length === 0) items.delete(id);
    else items.set(id, list);
  };
  const replace = (key: string, next: Outgoing | undefined) => {
    const cur = find(key);
    if (cur === undefined) return;
    const list = items.get(cur.conversationId) ?? NONE;
    setItems(
      cur.conversationId,
      list.flatMap((o) => (o.key === key ? (next ?? []) : o)),
    );
    if (cur.media !== undefined && next?.media === undefined) URL.revokeObjectURL(cur.media.url);
    changed();
  };
  /** Tin cur hỏng: các tin sau trong cùng lần bấm dừng lại. */
  const holdRest = (cur: Outgoing) => {
    if (cur.batch === undefined) return;
    const list = items.get(cur.conversationId) ?? NONE;
    const from = list.findIndex((o) => o.key === cur.key);
    setItems(
      cur.conversationId,
      list.map((o, i) =>
        i > from && o.batch === cur.batch && o.phase === "queued"
          ? { ...o, phase: "failed", held: true, why: HELD }
          : o,
      ),
    );
  };
  /** Chữ chưa gửi được về lại ô soạn, đứng trước chữ mới gõ. */
  const giveBack = (conversationId: string, box: Box, text: string) => {
    const k = slot(conversationId, box);
    texts.set(k, [text, texts.get(k) ?? ""].filter((t) => t !== "").join("\n"));
  };

  const push = (conversationId: string, more: readonly Outgoing[]) => {
    setItems(conversationId, [...(items.get(conversationId) ?? NONE), ...more]);
    changed();
  };

  let saved: Saved | null = null;
  try {
    saved = parse(storage.getItem(DRAFTS_KEY));
  } catch {
    // Máy chặn đọc: bắt đầu trống.
  }
  if (saved !== null) {
    owner = saved.owner;
    for (const [k, v] of saved.texts) texts.set(k, v);
    for (const k of saved.privates ?? []) privates.add(k);
    for (const { media, ...o } of saved.items) {
      if (media) giveBack(o.conversationId, o.box, o.text);
      else {
        const list = items.get(o.conversationId) ?? NONE;
        // Trong một lần bấm chỉ tin đứng đầu từng được gửi đi; các tin sau còn chờ nó.
        const after = o.batch !== undefined && list.some((p) => p.batch === o.batch);
        setItems(o.conversationId, [
          ...list,
          after ? { ...o, phase: "failed", held: true, why: HELD } : { ...o, phase: "unknown" },
        ]);
      }
    }
  }

  const clear = () => {
    for (const f of files.values()) URL.revokeObjectURL(f.url);
    for (const o of all()) if (o.media !== undefined) URL.revokeObjectURL(o.media.url);
    texts.clear();
    files.clear();
    images.clear();
    followedUp.clear();
    targets.clear();
    items.clear();
    fills.clear();
    privates.clear();
    changed();
  };

  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    clear,
    /** Người đang dùng; khác người để lại chữ thì xóa hết. */
    setOwner(userId: string) {
      if (userId === owner) return;
      if (owner !== "") clear();
      owner = userId;
    },
    text: (conversationId: string, box: Box) => texts.get(slot(conversationId, box)) ?? "",
    setText(conversationId: string, box: Box, text: string) {
      texts.set(slot(conversationId, box), text);
      if (text.trim() === "") privates.delete(slot(conversationId, box));
      changed();
    },
    filling: (conversationId: string, box: Box) => fills.has(slot(conversationId, box)),
    startFill(conversationId: string, box: Box): number {
      fills.set(slot(conversationId, box), ++tickets);
      changed();
      return tickets;
    },
    /** false: lần điền này không còn hiệu lực (đã đăng xuất, đổi người), bỏ câu trả lời. */
    endFill(conversationId: string, box: Box, ticket: number): boolean {
      if (fills.get(slot(conversationId, box)) !== ticket) return false;
      fills.delete(slot(conversationId, box));
      changed();
      return true;
    },
    isPrivate: (conversationId: string, box: Box) => privates.has(slot(conversationId, box)),
    markPrivate(conversationId: string, box: Box) {
      privates.add(slot(conversationId, box));
      changed();
    },
    file: (conversationId: string) => files.get(conversationId),
    setFile(conversationId: string, file: PickedFile | undefined) {
      const old = files.get(conversationId);
      if (old !== undefined) URL.revokeObjectURL(old.url);
      if (file === undefined) files.delete(conversationId);
      else files.set(conversationId, file);
      changed();
    },
    images: (conversationId: string): readonly TemplateImage[] => images.get(conversationId) ?? NO_IMAGES,
    /** Chọn mẫu khác thì ảnh của mẫu mới thay ảnh mẫu cũ. */
    setImages(conversationId: string, list: readonly TemplateImage[]) {
      if (list.length === 0) images.delete(conversationId);
      else images.set(conversationId, list);
      changed();
    },
    target: (conversationId: string) => targets.get(conversationId),
    setTarget(conversationId: string, target: ReplyTarget | undefined) {
      if (target === undefined) targets.delete(conversationId);
      else targets.set(conversationId, { ...target });
      changed();
    },
    /** Tin đang chờ của một hội thoại, cũ trước. */
    outbox: (conversationId: string): readonly Outgoing[] => items.get(conversationId) ?? NONE,
    /** Các hội thoại còn tin đang trên đường gửi. */
    sending: () => sending,
    /**
     * Bấm Gửi: chữ (và ảnh đang chọn) rời ô soạn, vào hàng chờ của đúng hội thoại này. Trả lời công khai thì giữ
     * bình luận đang chọn để trả lời tiếp (chủ shop 27/12/2026); nhắn riêng chỉ được một lần nên bỏ đích.
     */
    queue(conversationId: string, box: Box, text: string, key: string, commentId?: string) {
      const inbox = box === "reply" && commentId === undefined;
      const file = inbox ? files.get(conversationId) : undefined;
      const pictures = inbox ? (images.get(conversationId) ?? NO_IMAGES) : NO_IMAGES;
      if (box === "private") targets.delete(conversationId);
      if (file !== undefined) files.delete(conversationId);
      if (inbox) images.delete(conversationId);
      texts.delete(slot(conversationId, box));
      privates.delete(slot(conversationId, box));
      const item: Outgoing = { key, conversationId, box, text, at: Date.now(), phase: "queued" };
      if (commentId !== undefined) item.commentId = commentId;
      const media = file === undefined ? {} : { media: { ...file, sendKey: crypto.randomUUID() } };
      if (pictures.length === 0) push(conversationId, [{ ...item, ...media }]);
      else {
        const first = file === undefined ? [] : [{ ...item, ...media, batch: key, key: crypto.randomUUID(), text: "" }];
        push(conversationId, [...first, ...withImages(item, pictures)]);
      }
    },
    /** Nhắn lại từ danh sách "Khách chưa trả lời": không đụng chữ và ảnh nhân viên đang soạn dở. */
    queueFollowUp(conversationId: string, text: string, pictures: readonly TemplateImage[], key: string) {
      const item: Outgoing = {
        key,
        conversationId,
        box: "reply",
        text,
        at: Date.now(),
        phase: "queued",
        followUp: true,
      };
      push(conversationId, withImages(item, pictures));
    },
    /** Lúc lời nhắn lại gửi xong; undefined: chưa gửi ở tab này. */
    followedUpAt: (conversationId: string) => followedUp.get(conversationId),
    /** Máy chủ đã nhận tin. */
    sent(key: string) {
      const cur = find(key);
      if (cur?.followUp === true && cur.text !== "") followedUp.set(cur.conversationId, Date.now());
      replace(key, undefined);
    },
    mark(key: string, patch: Pick<Outgoing, "phase"> & Partial<Pick<Outgoing, "why" | "messageId">>) {
      const cur = find(key);
      if (cur === undefined) return;
      if (patch.phase === "failed" || patch.phase === "unknown") holdRest(cur);
      replace(key, { ...cur, ...patch });
    },
    /** Nhân viên bấm Bỏ. */
    done(key: string) {
      replace(key, undefined);
    },
    /**
     * Gửi lại: chưa rõ kết quả thì giữ khóa cũ (máy chủ không gửi hai lần); đã bị từ chối thì khóa mới. Các tin sau đang
     * dừng vì tin này thì chạy tiếp theo.
     */
    retry(key: string, newKey: string) {
      const cur = find(key);
      if (cur === undefined || (cur.phase !== "unknown" && cur.phase !== "failed")) return;
      if (cur.batch !== undefined) {
        const list = items.get(cur.conversationId) ?? NONE;
        const from = list.findIndex((o) => o.key === key);
        setItems(
          cur.conversationId,
          list.map((o, i) => (i > from && o.batch === cur.batch && o.held === true ? requeue(o) : o)),
        );
      }
      if (cur.phase === "unknown") {
        replace(key, { ...cur, phase: "queued" });
        return;
      }
      const media = cur.media === undefined ? {} : { media: { ...cur.media, sendKey: crypto.randomUUID() } };
      replace(key, { ...requeue(cur), ...media, key: newKey });
    },
    /** Ảnh chưa gửi được: chữ đi kèm về lại ô soạn, ảnh ở lại hàng chờ để gửi lại. */
    releaseText(key: string) {
      const cur = find(key);
      if (cur?.media === undefined || cur.text === "") return;
      giveBack(cur.conversationId, cur.box, cur.text);
      replace(key, { ...cur, text: "" });
    },
    /** Tin ảnh ở máy chủ vừa đổi trạng thái: đã tới khách thì tới lượt chữ, hỏng thì chữ về ô soạn. */
    mediaResult(key: string, m: ChatMessage, textKey: string) {
      const cur = find(key);
      if (cur?.phase !== "waiting") return;
      if (m.sendStatus === "queued" || m.sendStatus === "checking") return;
      const arrived = m.sendStatus === "sent" || m.sendStatus === undefined;
      if (!arrived) holdRest(cur);
      if (cur.text === "") replace(key, undefined);
      else if (arrived) {
        replace(key, textOnly(cur, textKey, { phase: "queued" }));
      } else if (cur.image !== undefined) {
        // Tin ảnh hỏng có nút gửi lại riêng trong khung chat; ở đây chỉ còn chữ.
        replace(key, textOnly(cur, textKey, { phase: "failed", why: "Ảnh của mẫu chưa tới khách nên chữ chưa gửi." }));
      } else {
        giveBack(cur.conversationId, cur.box, cur.text);
        replace(key, undefined);
      }
    },
  };
}

const noStorage: DraftStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

function tabStorage(): DraftStorage {
  try {
    return window.sessionStorage;
  } catch {
    return noStorage;
  }
}

/** Kho của tab này. */
export const drafts = createDrafts(tabStorage());
