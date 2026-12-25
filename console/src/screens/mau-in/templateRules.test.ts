// @vitest-environment jsdom
// Luật của màn Mẫu in: soạn xong không làm hỏng phần lặp sản phẩm; từ khóa sai bị nêu tên; mã lạ không lọt vào mẫu;
// chữ của khách chèn vào mẫu shop sửa vẫn là chữ.
import { expect, it } from "vitest";
import { printKeywords } from "../../../qa/mauInKeywords.ts";
import { ORDER_KINDS, RETURN_KIND_PRINT, fill, printDoc } from "../../shared/in/printTemplates";
import { scanTemplate } from "./templateCheck";
import {
  cleanPaste,
  fromEditable,
  openBlocks,
  outsideWord,
  snippetOf,
  toEditable,
  unknownKeywords,
} from "./templateRules";

const KINDS = [...ORDER_KINDS, RETURN_KIND_PRINT];
const A5 = printKeywords("a5");

/** Đi qua cây DOM như trong ô soạn. */
const trip = (body: string, edit?: (root: HTMLElement) => void) => {
  const root = document.createElement("div");
  root.innerHTML = toEditable(body);
  edit?.(root);
  return fromEditable(root.innerHTML);
};

it.each(KINDS.map((k) => [k.key, k] as const))("mẫu gốc %s: soạn rồi về đúng chuỗi ban đầu, hợp lệ", (key, kind) => {
  expect(trip(kind.body)).toBe(kind.body);
  expect(scanTemplate(kind.body, printKeywords(key))).toEqual({ words: [], problem: null, broken: false });
});

it("phần lặp nằm trên phần tử, không còn chữ {{# trong bảng lúc soạn", () => {
  const root = document.createElement("div");
  root.innerHTML = toEditable(RETURN_KIND_PRINT.body);
  expect(root.textContent).not.toContain("{{#");
  expect(root.querySelector("tbody > tr")?.getAttribute("data-khoi")).toMatch(/^sanPham:/u);
});

it("sửa trong phần lặp thì vẫn lặp; thêm một dòng cạnh dòng lặp thì vào cùng phần lặp", () => {
  const body = "<table><tbody>{{#sanPham}}<tr><td>{{ten}}</td></tr>{{/sanPham}}</tbody></table>";
  const bold = trip(body, (r) => {
    const td = r.querySelector("td");
    if (td !== null) td.innerHTML = "<b>{{ten}}</b> x {{sl}}";
  });
  expect(bold).toBe("<table><tbody>{{#sanPham}}<tr><td><b>{{ten}}</b> x {{sl}}</td></tr>{{/sanPham}}</tbody></table>");
  expect(
    fill(bold, {
      sanPham: [
        { ten: "A", sl: "1" },
        { ten: "B", sl: "2" },
      ],
    }).split("<tr>"),
  ).toHaveLength(3);
  const twice = trip(body, (r) => {
    const tr = r.querySelector("tr");
    tr?.after(tr.cloneNode(true));
  });
  expect(twice.split("{{#sanPham}}")).toHaveLength(2);
  expect(twice.split("<tr>")).toHaveLength(3);
});

it.each([
  "{{#ghiChu}}. {{ghiChu}}{{/ghiChu}}",
  "a{{#ghiChu}}<br>Ghi chú: {{ghiChu}}{{/ghiChu}}b",
  "{{#sanPham}}{{#ma}}[{{ma}}] {{/ma}}{{ten}}<br>{{/sanPham}}",
  "{{#sanPham}}{{#ma}}<div>{{ma}}</div>{{/ma}}{{/sanPham}}",
  "{{#coMa}}<b>1</b>{{/coMa}}{{#coMa}}<b>2</b>{{/coMa}}",
  "<table><tbody>{{#sanPham}}<tr><td>1</td></tr>\n<tr><td>2</td></tr>{{/sanPham}}</tbody></table>",
  "<p>{{#ghiChu}}đang gõ dở</p>",
  "<p>a{{/ghiChu}} {{#ghiChu}}<b>b</b></p>",
  '<p style="text-align: center;">A &amp; B &lt;c&gt;&nbsp;</p>',
  '<img src="data:image/png;base64,AAAA" alt="Logo A&amp;B" width="40">',
])("đi rồi về giữ nguyên: %s", (body) => {
  expect(trip(body)).toBe(body);
});

it("unknownKeywords: nêu đúng từ sai, thiếu thẻ đóng nêu tên phần lặp", () => {
  const cases: [string, string[]][] = [
    ["<p>{{tenn}}</p>", ["tenn"]],
    ["<p>{{#sanPham}}{{ten}}</p>", ["sanPham"]],
    ["{{#sanPham}}{{ten}}", ["sanPham"]],
    ["{{/sanPham}}", ["sanPham"]],
    ["{{ten}}", ["ten"]],
    ["{{#ghiChu}}{{#ghiChu}}a{{/ghiChu}}{{/ghiChu}}", ["ghiChu"]],
    ["{{{tenKhach}}}", ["tenKhach"]],
    ["{{maQR}}", ["maQR"]],
    ["{{sanPham}}", ["sanPham"]],
    ["{{maPhieu}} {{tenn}} {{tenn}}", ["maPhieu", "tenn"]],
    ["{{ tenKhach }}", ["{{ tenKhach }}"]],
    ["{{tên}}", ["{{tên}}"]],
    ["{{tenKhach}}}", ["}"]],
    ["{", ["{"]],
    ["{{{#ghiChu}}a{{/ghiChu}}{{tenKhach}}}", ["{{{#ghiChu}}", "ghiChu", "}"]],
    ["{{tenKhach}} {{{maQR}}}", []],
  ];
  for (const [body, words] of cases) expect(unknownKeywords(body, A5), body).toEqual(words);
});

it("mẫu có mã, đường dẫn ngoài hay thẻ hỏng thì bị từ chối như máy chủ", () => {
  const png = (n: number) => btoa("\0".repeat(n));
  for (const bad of [
    "<script>alert(1)</script>",
    "<ScRiPt>alert(1)</sCrIpT>",
    "<script",
    '<img src="data:image/png;base64,AAAA" onerror="alert(1)">',
    '<div ONCLICK="x()">a</div>',
    '<img alt="a"onerror="alert(1)">',
    "<img/onerror=alert(1)>",
    '<img src="&#106;ava&#x73;cript&colon;alert(1)">',
    '<img src="https://evil.test/a.png">',
    '<img src="//evil.test/a.png">',
    '<img src="data:image/svg+xml;base64,AAAA">',
    '<img src="data:image/png;base64,AAAAA">',
    `<img src="data:image/png;base64,${png(50 * 1024 + 1)}">`,
    '<img src="data:image/png;base64,AAAA" src="https://evil.test/">',
    '<div style="background:url(https://evil.test/a)">a</div>',
    '<div style="color:url(https://evil.test/a)">a</div>',
    '<div style="color:\\75rl(https://evil.test/a)">a</div>',
    '<div style="color:&#117;rl&lpar;//evil.test&rpar;">a</div>',
    '<div style="color:urgb(1,2,3)rl(//evil.test)">a</div>',
    '<div style="width:expression(alert(1))">a</div>',
    '<div style="position:fixed">a</div>',
    '<iframe src="https://evil.test"></iframe>',
    "<svg><circle/></svg>",
    "<style>*{display:none}</style>",
    '<a href="//evil.test">x</a>',
    "<!-- a -->",
    '<p id="a">x</p>',
    "<p>a < b</p>",
    "<div><b>a</div>",
    "<div>a",
    "a</section>",
    "<div/>a",
    "{{#ghiChu}}<div>{{/ghiChu}}a</div>",
    "<table>chào<tbody></tbody></table>",
    "<table><tr>{{tenKhach}}</tr></table>",
    '<div class="{{maDon}}">a</div>',
    '<img alt="{{tenKhach}}">',
    "<div {{tenKhach}}>a</div>",
    '<table><tr><td colspan="x">a</td></tr></table>',
    "<p>a\0</p>",
    " \n ",
    "a".repeat(100 * 1024 + 1),
    "ộ".repeat(50 * 1024),
  ]) {
    const r = scanTemplate(bad, A5);
    expect(r.problem !== null || r.words.length > 0, bad.slice(0, 80)).toBe(true);
  }
  for (const good of [
    '<p style="font-family: &quot;Be Vietnam Pro&quot;, Arial; color: rgb(255, 0, 0); text-align: center;">Chào</p>',
    '<div style="border:.3mm solid black;padding:2mm 3mm;margin-top:-1mm;width:50%">x</div>',
    `<img src="data:image/png;base64,${png(50 * 1024)}" alt="Logo A&amp;B" width="40" height="20">`,
    "<TABLE><tr><TD colspan=2 rowspan='1'>x</td></tr></TABLE>",
    "<hr/><br />a",
    "<p>&lt;script&gt; &#123;&#123;ten&#125;&#125; 5 > 3 & 2</p>",
    "{{#sanPham}}{{#ma}}[{{ma}}] {{/ma}}{{ten}} {{maDon}}{{/sanPham}}",
    "<table>\n <tbody>\r\n\t<tr> <td>x</td> </tr></tbody></table>",
    "a".repeat(100 * 1024),
  ]) {
    expect(scanTemplate(good, A5), good.slice(0, 80)).toEqual({ words: [], problem: null, broken: false });
  }
});

it("broken: chỉ mẫu có thẻ hay khối hỏng mới không vẽ được ở ô soạn; từ khóa lạ vẫn soạn tiếp được", () => {
  const broken = (b: string) => scanTemplate(b, A5).broken;
  expect(["<div>a", "<script>", "<p>{{#sanPham}}a</p>", "{{/ghiChu}}"].map(broken)).toEqual([true, true, true, true]);
  expect(["<p>{{tenn}}</p>", "", "a".repeat(100 * 1024 + 1)].map(broken)).toEqual([false, false, false]);
});

it("dán từ Word, web: chỉ giữ thẻ và kiểu chữ được phép, kết quả lưu được", () => {
  const word = `<html xmlns:o="urn:x"><head><style>p.MsoNormal{color:red}</style><title>t</title></head><body lang=VI>
<!--StartFragment--><p class=MsoNormal style='margin:0cm;mso-pagination:none;text-align:center;background:url(http://evil.test/a)'><b>Đổi trả</b><o:p></o:p></p>
<a href="http://evil.test" onclick="x()">link</a><img src="http://evil.test/a.png" onerror="alert(1)"><script>alert(1)</script>
<font color=red>đỏ</font><svg onload=alert(1)></svg><span data-khoi="sanPham:1" style="font-size: 12pt; position: fixed">to {a}</span><!--EndFragment--></body></html>`;
  const out = cleanPaste(word);
  expect(out).toContain('<p style="margin: 0cm; text-align: center"><b>Đổi trả</b></p>');
  expect(out).toContain('<span style="font-size: 12pt">to {a}</span>');
  expect(out).not.toMatch(/evil|alert|onclick|class|data-khoi|<a|<font|<o:p|mso|StartFragment|position/u);
  expect(scanTemplate(out.replace("{a}", ""), A5).problem).toBeNull();
});

it("đưa về mẫu: bỏ thẻ, thuộc tính lạ mà trình duyệt hay ô soạn thêm vào", () => {
  expect(
    trip("<p>a</p>", (r) => {
      r.innerHTML =
        '<p id="x" contenteditable="true" style="font-size: 9pt; text-wrap: auto;" onclick="x()"><font size="7">a</font><script>b</script></p>';
    }),
  ).toBe('<p style="font-size: 9pt">a</p>');
});

it("chèn từ khóa: con trỏ nằm giữa một từ khóa thì dời ra sau từ khóa đó", () => {
  expect(outsideWord("Đến {{tenKhach}} ạ", 8)).toBe(16);
  expect(outsideWord("Đến {{tenKhach}} ạ", 4)).toBe(4);
  expect(outsideWord("Đến {{tenKhach}} ạ", 16)).toBe(16);
  expect(outsideWord("{{{maQR}}}", 9)).toBe(10);
});

it("dấu cách cứng trình duyệt tự đặt lúc gõ về lại dấu cách thường; chỗ cố ý (nhiều cách liền, cuối dòng) thì giữ", () => {
  expect(fromEditable("ID đơn:&nbsp;<b>{{maDon}}</b>&nbsp;ạ, giao&nbsp;ngay")).toBe(
    "ID đơn: <b>{{maDon}}</b> ạ, giao ngay",
  );
  for (const keep of ["a &nbsp;b", "a&nbsp;", "a<br>&nbsp;b", "<b>a </b>&nbsp;b"])
    expect(fromEditable(keep)).toBe(keep);
});

it.each(["a5", "tra"])("đoạn chèn của mọi từ khóa phiếu %s đều lưu được, đặt trong phần lặp nếu cần", (kind) => {
  for (const k of printKeywords(kind)) {
    const text = snippetOf(k);
    const body = k.list === undefined ? text : `{{#${k.list}}}${text}{{/${k.list}}}`;
    expect(scanTemplate(body, printKeywords(kind)), k.key).toEqual({ words: [], problem: null, broken: false });
    expect(trip(body), k.key).toBe(body);
  }
});

it("openBlocks: con trỏ ở Mã nguồn đang trong phần lặp nào", () => {
  expect(openBlocks("<tbody>{{#sanPham}}<tr><td>")).toEqual(["sanPham"]);
  expect(openBlocks("{{#sanPham}}{{ten}}{{/sanPham}}<p>")).toEqual([]);
});

it("chữ của khách chèn vào mẫu shop sửa vẫn là chữ; khung in không cho chạy mã, không tải thứ gì từ ngoài", () => {
  const base = ORDER_KINDS[1] ?? RETURN_KIND_PRINT;
  const kind = { ...base, body: '<p style="font-size: 12pt">{{tenKhach}} {{#ghiChu}}{{ghiChu}}{{/ghiChu}}</p>' };
  const doc = printDoc(kind, [
    { tenKhach: "<img src=x onerror=alert(1)>", ghiChu: "</p><script>1</script>{{sdt}}", sdt: "lộ" },
  ]);
  expect(doc).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(doc).not.toMatch(/<img|<script|lộ/u);
  expect(doc).toContain(`content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"`);
});

it("số bản in: mỗi đơn ra đủ số bản, 4 phiếu một trang vẫn dồn đủ tờ", () => {
  const sheets = (key: string, copies: number, n: number) => {
    const kind = KINDS.find((k) => k.key === key);
    return kind === undefined ? 0 : printDoc({ ...kind, copies }, Array(n).fill({})).split('class="to"').length - 1;
  };
  expect([sheets("a5", 2, 3), sheets("a4x4", 2, 3), sheets("k80", 1, 3)]).toEqual([6, 2, 3]);
});
