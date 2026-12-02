// @vitest-environment jsdom
// Luật soát một trang của bộ kiểm check-ui (Task 634). jsdom không dàn trang, nên test giả lập khung (rect), độ rộng
// cuộn và phần tử ở một điểm; trình duyệt thật đo bằng chính các hàm này.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditDom, type AuditTokens, type Finding } from "./audit.ts";

const TOKENS: AuditTokens = {
  colors: ["43,38,36", "255,255,255", "192,57,43"],
  radii: [2, 8, 14],
  fontSizes: [12, 13, 14],
};

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

let rects: Map<Element, DOMRect>;

beforeEach(() => {
  rects = new Map();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return rects.get(this) ?? rect(0, 0, 100, 20);
  });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
  Object.defineProperty(document.documentElement, "scrollWidth", { configurable: true, value: 390 });
  document.elementFromPoint = () => null;
});

afterEach(() => {
  document.body.innerHTML = "";
});

const kinds = (f: Finding[]) => f.map((x) => x.kind);
const html = (s: string) => {
  document.body.innerHTML = s;
};

describe("auditDom: ô nhập, nút", () => {
  it("ô không có nhãn bị báo; nhãn for, nhãn bọc, aria-label đều được", () => {
    html(`
      <input id="a" type="text" placeholder="VD: 1">
      <label for="b">Tên</label><input id="b" type="text" placeholder="VD: 2">
      <label>SĐT <input type="tel" placeholder="0912 345 678"></label>
      <input aria-label="Tìm" type="search" placeholder="Tìm đơn">
      <select></select>`);
    const f = auditDom(TOKENS);
    expect(f.filter((x) => x.kind === "thieu-nhan").map((x) => x.where)).toEqual(["input#a", "select"]);
  });

  it("ô chữ thiếu placeholder bị báo; ô khóa, chỉ đọc, ô tích, ô chọn không cần", () => {
    html(`
      <input aria-label="Tên" type="text">
      <textarea aria-label="Ghi chú"></textarea>
      <input aria-label="Khóa" type="text" disabled>
      <input aria-label="Đọc" type="text" readonly>
      <input aria-label="Tích" type="checkbox">`);
    const f = auditDom(TOKENS).filter((x) => x.kind === "thieu-placeholder");
    expect(f.map((x) => x.detail)).toEqual([
      'ô "Tên" không có chữ gợi ý (VD: …)',
      'ô "Ghi chú" không có chữ gợi ý (VD: …)',
    ]);
  });

  it("nút, liên kết không có tên đọc được bị báo", () => {
    html(`
      <button></button>
      <button aria-label="Đóng">✕</button>
      <button>Lưu</button>
      <a href="/x"></a>
      <div role="button"><svg></svg></div>`);
    expect(kinds(auditDom(TOKENS)).filter((k) => k === "nut-khong-ten")).toHaveLength(3);
  });
});

describe("auditDom: cuộn ngang, tràn, che", () => {
  it("trang rộng hơn khung: báo cuộn ngang và phần tử ngoài cùng vượt mép phải", () => {
    html(`<div id="wrap"><table id="t"><tr><td>x</td></tr></table></div>`);
    Object.defineProperty(document.documentElement, "scrollWidth", { configurable: true, value: 520 });
    const t = document.getElementById("t");
    if (t === null) throw new Error("thiếu bảng");
    rects.set(t, rect(0, 0, 520, 40));
    const f = auditDom(TOKENS);
    expect(f).toContainEqual({ kind: "cuon-ngang", where: "trang", detail: "trang rộng 520px > khung 390px" });
    const edge = f.filter((x) => x.kind === "tran-mep");
    expect(edge.map((x) => x.where)).toEqual(["table#t"]);
  });

  it("phần tử nằm trong khung tự cuộn (overflow auto) thì không tính là tràn mép", () => {
    html(`<div style="overflow-x:auto"><table id="t"><tr><td>x</td></tr></table></div>`);
    const t = document.getElementById("t");
    if (t === null) throw new Error("thiếu bảng");
    rects.set(t, rect(0, 0, 900, 40));
    expect(kinds(auditDom(TOKENS))).not.toContain("tran-mep");
  });

  it("chữ dài hơn khung: tràn ra ngoài bị báo; bị cắt không có '…' bị báo; cắt có '…' thì được", () => {
    html(`
      <div id="spill">Đầmsuôngcôngsởcổvuông</div>
      <div id="cut" style="overflow:hidden">Đầmsuôngcôngsởcổvuông</div>
      <div id="ok" style="overflow:hidden;text-overflow:ellipsis">Đầmsuôngcôngsởcổvuông</div>`);
    for (const id of ["spill", "cut", "ok"]) {
      const el = document.getElementById(id);
      if (el === null) throw new Error(id);
      Object.defineProperty(el, "scrollWidth", { value: 300 });
      Object.defineProperty(el, "clientWidth", { value: 120 });
    }
    const f = auditDom(TOKENS);
    expect(f.filter((x) => x.kind === "tran-chu").map((x) => x.where)).toEqual(['div#spill "Đầmsuôngcôngsởcổvuông"']);
    expect(f.filter((x) => x.kind === "cat-chu").map((x) => x.where)).toEqual(['div#cut "Đầmsuôngcôngsởcổvuông"']);
  });

  it("chữ trong phần tử dòng (liên kết trong ô bảng): khung chữ thật vượt khối chứa có khung cắt thì là bị cắt", () => {
    html(`<div id="cell" style="overflow:hidden"><a id="name" href="/don/1">Đầmsuôngcôngsởcổvuông</a></div>`);
    const cell = document.getElementById("cell");
    if (cell === null) throw new Error("thiếu ô");
    rects.set(cell, rect(0, 0, 120, 20));
    Range.prototype.getBoundingClientRect = () => rect(0, 0, 300, 20);
    try {
      const f = auditDom(TOKENS);
      expect(f.filter((x) => x.kind === "cat-chu").map((x) => x.where)).toEqual(['a#name "Đầmsuôngcôngsởcổvuông"']);
      cell.style.textOverflow = "ellipsis";
      expect(kinds(auditDom(TOKENS))).not.toContain("cat-chu");
    } finally {
      Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
    }
  });

  it("khung tự cuộn ngang bên trong trang được báo riêng (cuon-ngang-trong), không tính là cuộn trang", () => {
    html(`<div id="wrap" style="overflow-x:auto"><table><tr><td>x</td></tr></table></div>`);
    const wrap = document.getElementById("wrap");
    if (wrap === null) throw new Error("thiếu khung");
    Object.defineProperty(wrap, "scrollWidth", { value: 700 });
    Object.defineProperty(wrap, "clientWidth", { value: 358 });
    const f = auditDom(TOKENS);
    expect(f).toContainEqual({
      kind: "cuon-ngang-trong",
      where: "div#wrap",
      detail: "khung cuộn ngang: nội dung 700px, khung 358px",
    });
    expect(kinds(f)).not.toContain("cuon-ngang");
  });

  it("chữ chỉ cho trình đọc (khung 1×1, sr-only) và ô tích thật nằm dưới hình vẽ trong cùng nhãn: không báo", () => {
    html(`
      <span id="sr" class="sr-only" style="overflow:hidden">Chọn tất cả các đơn</span>
      <label><input id="ck" type="checkbox"><span id="box">x</span> Chọn</label>`);
    const sr = document.getElementById("sr");
    if (sr === null) throw new Error("thiếu sr");
    rects.set(sr, rect(0, 0, 1, 1));
    Object.defineProperty(sr, "scrollWidth", { value: 200 });
    const box = document.getElementById("box");
    document.elementFromPoint = () => box;
    const layout = auditDom(TOKENS).filter((x) => !x.kind.startsWith("ngoai-token"));
    expect(layout).toEqual([]);
  });

  it("nút bị phần tử khác đè lên (điểm giữa không phải nút) bị báo; phần tử dính (sticky) đè thì bỏ qua", () => {
    html(
      `<button id="b">Lưu</button><div id="cover">toast</div><div id="sticky" style="position:sticky">đầu bảng</div>`,
    );
    const cover = document.getElementById("cover");
    document.elementFromPoint = () => cover;
    expect(auditDom(TOKENS).filter((x) => x.kind === "che")).toEqual([
      { kind: "che", where: 'button#b "Lưu"', detail: 'bị div#cover "toast" đè lên' },
    ]);
    const sticky = document.getElementById("sticky");
    document.elementFromPoint = () => sticky;
    expect(kinds(auditDom(TOKENS))).not.toContain("che");
  });
});

describe("auditDom: màu, cỡ chữ, bo góc ngoài bộ token", () => {
  it("báo giá trị ngoài token; giá trị trong token, bo tròn hẳn (viên thuốc) thì được", () => {
    html(`
      <span id="c" style="color: rgb(18, 52, 86)">màu lạ</span>
      <span id="ok" style="color: rgb(43, 38, 36); font-size: 13px">đúng</span>
      <span id="fs" style="font-size: 15px">cỡ lạ</span>
      <div id="r" style="border-radius: 5px; background: rgb(255, 255, 255)"></div>
      <div id="pill" style="border-radius: 999px; background: rgb(255, 255, 255)"></div>`);
    const f = auditDom(TOKENS);
    expect(f).toContainEqual({ kind: "ngoai-token-mau", where: 'span#c "màu lạ"', detail: "màu chữ rgb(18,52,86)" });
    expect(f).toContainEqual({ kind: "ngoai-token-chu", where: 'span#fs "cỡ lạ"', detail: "cỡ chữ 15px" });
    expect(f).toContainEqual({ kind: "ngoai-token-bo-goc", where: "div#r", detail: "bo góc 5px" });
    expect(f.map((x) => x.where)).not.toContain('span#ok "đúng"');
    expect(f.map((x) => x.where)).not.toContain("div#pill");
  });

  it("phần tử trong [data-qa-ignore] bị bỏ qua", () => {
    html(`<div data-qa-ignore><span style="color: rgb(18, 52, 86)">x</span><button></button></div>`);
    expect(auditDom(TOKENS)).toEqual([]);
  });
});
