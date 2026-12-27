import { expect, it } from "vitest";
import type { Fits } from "../../shared/in/printFit";
import { cutKindsText, cutText } from "./cutText";

const order = (code: string, n: number) => ({ code, items: Array.from({ length: n }, () => ({})) });
const fits = (x: Fits): Fits => ({ a4: ["vua"], a5: ["vua"], k80: ["vua"], a4x4: ["vua"], nhan: ["vua"], ...x });

it("một đơn bị cắt: nêu mã, số món, khổ nên in", () => {
  expect(cutText([order("DH123", 20)], "nhan", fits({ nhan: ["cat"] }))).toBe(
    "Đơn DH123 có 20 món, khổ này không in đủ. Nên in A4 hoặc A5.",
  );
});

it("khổ đủ chỗ, khổ sang tờ hai (không mất dòng) và khổ không đo được thì không báo", () => {
  const o = [order("DH1", 20)];
  expect(cutText(o, "a4", fits({ nhan: ["cat"] }))).toBeNull();
  expect(cutText(o, "a5", fits({ a5: ["dai"] }))).toBeNull();
  expect(cutText(o, "nhan", {})).toBeNull();
});

it("không gợi ý khổ cũng tràn", () => {
  const o = [order("DH1", 60)];
  expect(cutText(o, "nhan", fits({ nhan: ["cat"], a5: ["dai"] }))).toMatch(/Nên in A4\.$/u);
  expect(cutText(o, "nhan", fits({ nhan: ["cat"], a4: ["dai"], a5: ["cat"] }))).toMatch(/Nên in khổ 80mm\.$/u);
  expect(cutText(o, "nhan", { nhan: ["cat"] })).toBe("Đơn DH1 có 60 món, khổ này không in đủ.");
});

it("nhiều đơn: chỉ nêu đơn bị cắt; khổ có một đơn tràn thì không gợi ý", () => {
  const o = [order("DH1", 1), order("DH2", 20), order("DH3", 30)];
  expect(
    cutText(o, "nhan", {
      nhan: ["vua", "cat", "cat"],
      a4: ["vua", "vua", "vua"],
      a5: ["vua", "vua", "dai"],
    }),
  ).toBe("2 đơn không in đủ món ở khổ này: DH2, DH3. Nên in A4.");
});

it("nhiều quá thì nêu ba mã đầu và số còn lại; đúng năm đơn thì nêu hết", () => {
  const o = (n: number) => Array.from({ length: n }, (_, i) => order(`D${String(i + 1)}`, 20));
  const cut = (n: number): Fits => ({ nhan: Array.from({ length: n }, () => "cat" as const) });
  expect(cutText(o(5), "nhan", cut(5))).toBe("5 đơn không in đủ món ở khổ này: D1, D2, D3, D4, D5.");
  expect(cutText(o(50), "nhan", cut(50))).toBe("50 đơn không in đủ món ở khổ này: D1, D2, D3 và 47 đơn nữa.");
});

it("chỗ bấm là in luôn: nêu tên các khổ in thiếu", () => {
  expect(cutKindsText(order("DH1", 20), fits({ a4x4: ["cat"], nhan: ["cat"], a5: ["dai"] }))).toBe(
    'Đơn DH1 có 20 món, kiểu "In 4 phiếu gửi 1 trang A4", "In nhãn" không in đủ. Nên in A4.',
  );
  expect(cutKindsText(order("DH1", 1), fits({}))).toBeNull();
});
