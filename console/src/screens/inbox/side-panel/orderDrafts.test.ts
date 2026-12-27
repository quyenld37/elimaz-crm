// @vitest-environment jsdom
// Đơn đang soạn trong Hộp chat: của hội thoại nào ở nguyên hội thoại đó, không ghi xuống máy.
import { afterEach, describe, expect, it } from "vitest";
import { createOrderDrafts } from "./orderDrafts";

const open = () => {
  const d = createOrderDrafts();
  d.setOwner("an");
  return d;
};
/** Form cất nội dung vào ngăn rồi báo có chữ, như OrderForm. */
const type = (d: ReturnType<typeof open>, id: string, content: object) => {
  d.get(id).box.content = content;
  d.setDirty(id, true);
};

/** A đang lưu đơn. */
const savingA = () => {
  const d = open();
  type(d, "A", { of: "A" });
  const { box } = d.get("A");
  expect(d.start("A")).toBe(true);
  return { d, box };
};

describe("đơn đang soạn theo từng hội thoại", () => {
  it("gõ dở ở A, sang B, về A: A còn nguyên, B là form trống", () => {
    const d = open();
    const a = { line: "12 Hàng Bông" };
    type(d, "A", a);
    expect(d.get("B").box.content).toBeUndefined();
    expect(d.get("A").box.content).toBe(a);
    expect([d.drafting("A"), d.drafting("B")]).toEqual([true, false]);
  });

  it("mở tab mà chưa gõ gì thì không tính là dở", () => {
    const d = open();
    d.get("A").box.content = {};
    expect(d.drafting("A")).toBe(false);
    expect(d.busy()).toBe(false);
  });

  it("lưu xong chậm ở A lúc đang gõ ở B: chỉ bản của A hết, B còn nguyên", () => {
    const { d, box } = savingA();
    type(d, "B", { of: "B" });
    d.saved("A", box, { id: "o1", code: "DH1" });
    d.end("A", box, null);
    expect(d.get("A")).toMatchObject({ dirty: false, saving: false, round: 1, saved: { id: "o1", code: "DH1" } });
    expect(d.get("A").box.content).toBeUndefined();
    expect(d.get("B").box.content).toEqual({ of: "B" });
    expect(d.get("B").saved).toBeUndefined();
  });

  it("đang lưu thì không bắt đầu lưu lần hai; lỗi thì giữ nguyên bản dở và lỗi", () => {
    const { d, box } = savingA();
    expect(d.start("A")).toBe(false);
    expect(d.start("B")).toBe(true);
    d.end("A", box, "mất mạng");
    expect(d.get("A")).toMatchObject({ dirty: true, saving: false, failed: "mất mạng" });
    expect(d.get("A").box).toBe(box);
    expect(d.start("A")).toBe(true);
  });

  it("bỏ đơn đang soạn, lưu xong rồi lưu đơn nữa: dải đơn vừa lưu là đơn mới nhất", () => {
    const d = open();
    type(d, "A", {});
    d.drop("A");
    expect(d.drafting("A")).toBe(false);
    d.saved("A", d.get("A").box, { id: "o1", code: "DH1" });
    d.saved("A", d.get("A").box, { id: "o2", code: "DH2" });
    expect(d.get("A").saved?.code).toBe("DH2");
    d.dismiss("A");
    expect(d.get("A").saved).toBeUndefined();
  });

  it("người khác đăng nhập trên cùng tab: hết sạch, lệnh lưu của người cũ về muộn không để lại gì", () => {
    const d = open();
    type(d, "A", { phone: "0900000000" });
    const { box } = d.get("A");
    d.start("A");
    d.setOwner("binh");
    d.saved("A", box, { id: "o1", code: "DH1" });
    d.end("A", box, "lỗi");
    expect(d.get("A")).toMatchObject({ dirty: false, saving: false, failed: null, round: 0 });
    expect(d.get("A").saved).toBeUndefined();
  });

  it("cùng một bản ghi cho tới khi đổi (useSyncExternalStore so theo tham chiếu)", () => {
    const d = open();
    const first = d.get("A");
    d.setDirty("A", false);
    expect(d.get("A")).toBe(first);
  });
});

describe("chỉ ở bộ nhớ", () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  it("không vào localStorage hay sessionStorage; còn dở thì báo bận để hỏi trước khi tải lại trang", () => {
    const d = open();
    type(d, "A", { phone: "0900000000", line: "12 Hàng Bông" });
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    expect(d.busy()).toBe(true);
  });
});
