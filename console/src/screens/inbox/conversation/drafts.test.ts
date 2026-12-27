// Bản nháp và tin đang chờ gửi: không bao giờ sang nhầm hội thoại, không mất chữ, gửi lại giữ khóa cũ.
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../api";
import { createDrafts, type DraftStorage } from "./drafts";

const AN = "an";
function memory(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}
function open(storage = memory()) {
  const d = createDrafts(storage);
  d.setOwner(AN);
  return d;
}
const image = () => ({ kind: "image" as const, name: "vay.jpg", blob: new Blob(["x"]), url: "blob:1" });
const message = (sendStatus: ChatMessage["sendStatus"]): ChatMessage => ({
  id: "m1",
  conversationId: "A",
  direction: "out",
  kind: "message",
  origin: "staff",
  attachments: [],
  isHidden: false,
  removed: false,
  editedCount: 0,
  sentAt: "2026-12-25T03:00:00Z",
  ...(sendStatus === undefined ? {} : { sendStatus }),
});

describe("bản nháp theo từng hội thoại", () => {
  it("gõ ở A, sang B, về A: còn chữ của A, B trống", () => {
    const d = open();
    d.setText("A", "reply", "Dạ còn size M");
    expect(d.text("B", "reply")).toBe("");
    expect(d.text("A", "reply")).toBe("Dạ còn size M");
  });

  it("Trả lời và Ghi chú nội bộ là hai bản nháp riêng", () => {
    const d = open();
    d.setText("A", "note", "khách hay bom hàng");
    expect(d.text("A", "reply")).toBe("");
    d.queue("A", "reply", "Dạ", "k1");
    expect(d.text("A", "note")).toBe("khách hay bom hàng");
  });

  it("gửi ở A, đã sang B gõ, A gửi xong: chỉ bản của A hết", () => {
    const d = open();
    d.setText("A", "reply", "Dạ 350k ạ");
    d.queue("A", "reply", "Dạ 350k ạ", "k1");
    d.setText("B", "reply", "Chào chị");
    d.mark("k1", { phase: "sending" });
    expect(d.outbox("B")).toEqual([]);
    expect(d.outbox("A").map((o) => [o.conversationId, o.text])).toEqual([["A", "Dạ 350k ạ"]]);
    d.done("k1");
    expect(d.outbox("A")).toEqual([]);
    expect(d.text("A", "reply")).toBe("");
    expect(d.text("B", "reply")).toBe("Chào chị");
  });

  it("gõ câu mới ở A lúc câu trước đang gửi: gửi xong không xóa câu mới", () => {
    const d = open();
    d.queue("A", "reply", "câu một", "k1");
    d.setText("A", "reply", "câu hai");
    d.done("k1");
    expect(d.text("A", "reply")).toBe("câu hai");
  });

  it("ảnh đang chọn theo đúng hội thoại, gửi thì đi cùng hội thoại đó", () => {
    const d = open();
    d.setFile("A", image());
    expect(d.file("B")).toBeUndefined();
    d.queue("A", "reply", "mẫu này ạ", "k1");
    expect(d.file("A")).toBeUndefined();
    expect(d.outbox("A")).toMatchObject([{ key: "k1", text: "mẫu này ạ", media: { name: "vay.jpg" } }]);
  });

  it("đăng xuất: xóa hết, cả trên máy", () => {
    const s = memory();
    const d = open(s);
    d.setText("A", "reply", "chữ");
    d.setFile("A", image());
    d.queue("B", "note", "ghi chú", "k1");
    d.clear();
    expect([d.text("A", "reply"), d.file("A"), d.outbox("B")]).toEqual(["", undefined, []]);
    expect(s.data.size).toBe(0);
  });

  it("người khác đăng nhập trên cùng tab: không thấy chữ của người trước", () => {
    const s = memory();
    open(s).setText("A", "reply", "chữ của An");
    const d = createDrafts(s);
    d.setOwner("binh");
    expect(d.text("A", "reply")).toBe("");
    expect(s.data.size).toBe(0);
  });
});

describe("tin đang chờ gửi", () => {
  it("tải lại trang giữa lúc gửi: chữ còn, thành không rõ, giữ khóa cũ, không tự gửi", () => {
    const s = memory();
    const d = open(s);
    d.setText("B", "reply", "đang gõ");
    d.queue("A", "reply", "Dạ", "k1");
    d.mark("k1", { phase: "sending" });
    const again = open(s);
    expect(again.outbox("A")).toMatchObject([{ key: "k1", text: "Dạ", phase: "unknown" }]);
    expect(again.text("B", "reply")).toBe("đang gõ");
  });

  it("gửi lại sau mất mạng giữ khóa cũ; máy chủ đã từ chối thì khóa mới", () => {
    const d = open();
    d.queue("A", "reply", "một", "k1");
    d.mark("k1", { phase: "unknown" });
    d.retry("k1", "k2");
    expect(d.outbox("A")).toMatchObject([{ key: "k1", phase: "queued" }]);
    d.mark("k1", { phase: "failed", why: "Page chỉ xem" });
    d.retry("k1", "k2");
    expect(d.outbox("A")).toMatchObject([{ key: "k2", phase: "queued" }]);
  });

  it("ảnh kèm chữ: ảnh đã gửi mới tới lượt chữ, bằng khóa khác", () => {
    const d = open();
    d.setFile("A", image());
    d.queue("A", "reply", "mẫu này ạ", "k1");
    d.mark("k1", { phase: "waiting", messageId: "m1" });
    d.mediaResult("k1", message("queued"), "k2");
    expect(d.outbox("A")).toMatchObject([{ key: "k1", phase: "waiting" }]);
    d.mediaResult("k1", message("sent"), "k2");
    const [text] = d.outbox("A");
    expect(text).toMatchObject({ key: "k2", text: "mẫu này ạ", phase: "queued" });
    expect(text?.media).toBeUndefined();
  });

  it.each(["failed", "in_doubt", "expired", "discarded"] as const)("ảnh %s: chữ về lại ô soạn của A", (status) => {
    const d = open();
    d.setFile("A", image());
    d.queue("A", "reply", "mẫu này ạ", "k1");
    d.mark("k1", { phase: "waiting", messageId: "m1" });
    d.setText("A", "reply", "câu mới");
    d.setText("B", "reply", "chữ của B");
    d.mediaResult("k1", message(status), "k2");
    expect(d.outbox("A")).toEqual([]);
    expect(d.text("A", "reply")).toBe("mẫu này ạ\ncâu mới");
    expect(d.text("B", "reply")).toBe("chữ của B");
  });

  it("tải lại trang lúc đang gửi ảnh: mất ảnh, chữ về ô soạn", () => {
    const s = memory();
    const d = open(s);
    d.setFile("A", image());
    d.queue("A", "reply", "mẫu này ạ", "k1");
    const again = open(s);
    expect(again.outbox("A")).toEqual([]);
    expect(again.text("A", "reply")).toBe("mẫu này ạ");
  });

  it("máy chặn lưu: vẫn gõ và gửi được trong lần mở này", () => {
    const no = () => {
      throw new Error("chặn");
    };
    const d = createDrafts({ getItem: no, setItem: no, removeItem: no });
    d.setText("A", "reply", "chữ");
    expect(d.text("A", "reply")).toBe("chữ");
  });
});

describe("bình luận: trả lời công khai và nhắn riêng", () => {
  it("hai bản nháp riêng, bỏ đích thì chữ còn ở đúng bản", () => {
    const d = open();
    d.setTarget("A", { commentId: "c1", mode: "public" });
    d.setText("A", "reply", "Dạ còn ạ");
    d.setTarget("A", { commentId: "c1", mode: "private" });
    expect(d.text("A", "private")).toBe("");
    d.setText("A", "private", "giá của chị 350k");
    d.setTarget("A", undefined);
    expect([d.text("A", "reply"), d.text("A", "private")]).toEqual(["Dạ còn ạ", "giá của chị 350k"]);
  });

  it("đích trả lời theo từng hội thoại; đăng xuất thì mất", () => {
    const d = open();
    d.setTarget("A", { commentId: "c1", mode: "public" });
    expect(d.target("B")).toBeUndefined();
    expect(d.target("A")).toEqual({ commentId: "c1", mode: "public" });
    d.clear();
    expect(d.target("A")).toBeUndefined();
  });

  it("tin mang mã bình luận và hội thoại lúc bấm; nhắn riêng xong thì bỏ đích", () => {
    const d = open();
    d.setTarget("A", { commentId: "c1", mode: "private" });
    d.queue("A", "private", "giá ạ", "k1", "c1");
    expect(d.target("A")).toBeUndefined();
    expect(d.outbox("A")).toMatchObject([{ conversationId: "A", box: "private", commentId: "c1" }]);
  });

  it("trả lời công khai xong vẫn giữ bình luận đang chọn, ô soạn trống", () => {
    const d = open();
    d.setTarget("A", { commentId: "c1", mode: "public" });
    d.setText("A", "reply", "Dạ còn ạ");
    d.queue("A", "reply", "Dạ còn ạ", "k1", "c1");
    expect(d.target("A")).toEqual({ commentId: "c1", mode: "public" });
    expect(d.text("A", "reply")).toBe("");
  });

  it("tải lại trang lúc chưa rõ: vẫn nhớ bình luận nào, công khai hay riêng, khóa cũ", () => {
    const s = memory();
    open(s).queue("A", "private", "giá ạ", "k1", "c1");
    expect(open(s).outbox("A")).toMatchObject([{ key: "k1", box: "private", commentId: "c1", phase: "unknown" }]);
  });

  it("trả lời bình luận không cuốn theo ảnh đang chọn", () => {
    const d = open();
    d.setFile("A", image());
    d.queue("A", "reply", "Dạ", "k1", "c1");
    expect(d.outbox("A")[0]?.media).toBeUndefined();
  });
});

describe("đang điền mẫu trả lời", () => {
  it("đánh dấu theo đúng hội thoại, đúng bản nháp", () => {
    const d = open();
    const ticket = d.startFill("A", "reply");
    expect([d.filling("A", "reply"), d.filling("A", "note"), d.filling("B", "reply")]).toEqual([true, false, false]);
    expect(d.endFill("A", "reply", ticket)).toBe(true);
    expect(d.filling("A", "reply")).toBe(false);
  });

  it("đăng xuất, đổi người dùng giữa lúc chờ: câu trả lời về bị bỏ, không sang người sau", () => {
    const d = open();
    const ticket = d.startFill("A", "reply");
    d.setOwner("binh");
    expect(d.endFill("A", "reply", ticket)).toBe(false);
  });

  it("chữ có dữ liệu riêng được nhớ tới khi ô trống hay đã gửi", () => {
    const s = memory();
    const d = open(s);
    d.setText("A", "reply", "Đơn DH1 đang giao");
    d.markPrivate("A", "reply");
    expect(d.isPrivate("A", "reply")).toBe(true);
    expect(d.isPrivate("A", "private")).toBe(false);
    expect(open(s).isPrivate("A", "reply")).toBe(true);
    d.setText("A", "reply", "");
    expect(d.isPrivate("A", "reply")).toBe(false);
    d.setText("A", "reply", "DH2");
    d.markPrivate("A", "reply");
    d.queue("A", "reply", "DH2", "k1");
    expect(d.isPrivate("A", "reply")).toBe(false);
  });
});
