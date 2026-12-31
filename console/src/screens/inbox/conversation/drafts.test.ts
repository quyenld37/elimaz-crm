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
/** Ảnh kèm chữ ở A: ảnh đã lên máy chủ, đang chờ kết quả. */
function photoSent() {
  const d = open();
  d.setFile("A", image());
  d.queue("A", "reply", "mẫu này ạ", "k1");
  d.mark("k1", { phase: "waiting", messageId: "m1" });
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
    const d = photoSent();
    d.mediaResult("k1", message("queued"), "k2");
    expect(d.outbox("A")).toMatchObject([{ key: "k1", phase: "waiting" }]);
    d.mediaResult("k1", message("sent"), "k2");
    const [text] = d.outbox("A");
    expect(text).toMatchObject({ key: "k2", text: "mẫu này ạ", phase: "queued" });
    expect(text?.media).toBeUndefined();
  });

  it.each(["failed", "in_doubt", "expired", "discarded"] as const)("ảnh %s: chữ về lại ô soạn của A", (status) => {
    const d = photoSent();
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

describe("ảnh của mẫu trả lời", () => {
  const pictures = [
    { fileId: "f1", url: "/1.jpg" },
    { fileId: "f2", url: "/2.jpg" },
  ];
  /** Hai ảnh kèm chữ, ảnh cuối đã lên máy chủ. */
  function lastWaiting() {
    const d = open();
    d.setImages("A", pictures);
    d.queue("A", "reply", "Dạ mẫu đây ạ", "k1");
    d.sent(d.outbox("A")[0]?.key ?? "");
    d.mark("k1", { phase: "waiting", messageId: "m1" });
    return d;
  }

  it("mỗi ảnh một tin, chữ đi với ảnh cuối, ô soạn sạch", () => {
    const d = open();
    d.setImages("A", pictures);
    d.queue("A", "reply", "Dạ mẫu đây ạ", "k1");
    expect(d.outbox("A").map((o) => [o.image?.fileId, o.text])).toEqual([
      ["f1", ""],
      ["f2", "Dạ mẫu đây ạ"],
    ]);
    expect(d.images("A")).toHaveLength(0);
  });

  it("tệp nhân viên chọn đi trước ảnh mẫu", () => {
    const d = open();
    d.setFile("A", image());
    d.setImages("A", pictures.slice(0, 1));
    d.queue("A", "reply", "x", "k1");
    expect(d.outbox("A").map((o) => [o.media?.name, o.image?.fileId, o.text])).toEqual([
      ["vay.jpg", undefined, ""],
      [undefined, "f1", "x"],
    ]);
  });

  it("ghi chú và bình luận không kèm ảnh, ảnh ở lại ô soạn", () => {
    const d = open();
    d.setImages("A", pictures);
    d.queue("A", "note", "ghi chú", "k1");
    d.queue("A", "reply", "công khai", "k2", "bl-1");
    expect(d.outbox("A").every((o) => o.image === undefined)).toBe(true);
    expect(d.images("A")).toHaveLength(2);
  });

  it("ảnh tới khách thì tới lượt chữ", () => {
    const d = lastWaiting();
    d.mediaResult("k1", message("sent"), "k2");
    expect(d.outbox("A")).toMatchObject([{ key: "k2", text: "Dạ mẫu đây ạ", phase: "queued" }]);
    expect(d.outbox("A")[0]?.image).toBeUndefined();
  });

  it("ảnh hỏng: chữ dừng lại chờ bấm Gửi lại, không chen vào ô soạn", () => {
    const d = lastWaiting();
    d.setText("A", "reply", "đang gõ");
    d.mediaResult("k1", message("failed"), "k2");
    expect(d.outbox("A")).toMatchObject([{ key: "k2", phase: "failed" }]);
    expect(d.text("A", "reply")).toBe("đang gõ");
  });

  it.each(["failed", "unknown"] as const)(
    "ảnh đầu %s: ảnh sau và chữ dừng, bấm Gửi lại một lần thì chạy tiếp",
    (phase) => {
      const d = open();
      d.setImages("A", pictures);
      d.queue("A", "reply", "Dạ mẫu đây ạ", "k1");
      d.queue("A", "reply", "tin khác", "k9");
      const first = d.outbox("A")[0]?.key ?? "";
      d.mark(first, { phase });
      expect(d.outbox("A").map((o) => [o.phase, o.held])).toEqual([
        [phase, undefined],
        ["failed", true],
        ["queued", undefined],
      ]);
      d.retry(first, "k3");
      expect(d.outbox("A").map((o) => [o.phase, o.held, o.why])).toEqual(
        Array.from({ length: 3 }, () => ["queued", undefined, undefined]),
      );
    },
  );

  it("ảnh đầu máy chủ nhận nhưng không tới khách: phần sau dừng", () => {
    const d = open();
    d.setImages("A", pictures);
    d.queue("A", "reply", "Dạ mẫu đây ạ", "k1");
    const first = d.outbox("A")[0]?.key ?? "";
    d.mark(first, { phase: "waiting", messageId: "m1" });
    d.mediaResult(first, message("failed"), "k2");
    expect(d.outbox("A")).toMatchObject([{ key: "k1", phase: "failed", held: true, text: "Dạ mẫu đây ạ" }]);
  });

  it("tải lại trang: ảnh và chữ còn, thành chưa rõ, giữ khóa cũ", () => {
    const storage = memory();
    open(storage).queueFollowUp("A", "Dạ chị ơi", pictures.slice(0, 1), "k1");
    expect(open(storage).outbox("A")).toMatchObject([
      { key: "k1", text: "Dạ chị ơi", phase: "unknown", image: pictures[0], followUp: true },
    ]);
  });

  it("tải lại trang giữa lúc gửi nhiều ảnh: chỉ tin đầu chưa rõ, phần sau vẫn đợi nó", () => {
    const storage = memory();
    open(storage).queueFollowUp("A", "Dạ chị ơi", pictures, "k1");
    const d = open(storage);
    expect(d.outbox("A").map((o) => [o.phase, o.held])).toEqual([
      ["unknown", undefined],
      ["failed", true],
    ]);
    d.retry(d.outbox("A")[0]?.key ?? "", "k2");
    expect(d.outbox("A").map((o) => o.phase)).toEqual(["queued", "queued"]);
  });

  it("nhắn lại: chỉ ghi giờ khi chữ đã gửi, bấm Bỏ thì không", () => {
    const d = open();
    d.queueFollowUp("A", "Dạ chị ơi", [], "k1");
    d.done("k1");
    expect(d.followedUpAt("A")).toBeUndefined();
    d.queueFollowUp("A", "Dạ chị ơi", [], "k2");
    d.sent("k2");
    expect(d.followedUpAt("A")).toBeTypeOf("number");
  });
});
