// @vitest-environment jsdom
// Quy tắc thuần của màn Kho (HV23): câu vận đơn bỏ qua khi in nhãn, đường dẫn tệp nhãn an toàn.
import { describe, expect, it } from "vitest";
import { safeFileUrl, skippedMessages } from "./warehouseRules";

describe("skippedMessages", () => {
  it("gom theo lý do: tự giao, nhập tay, chưa có mã hãng, đã hủy", () => {
    const carrier: Record<string, string> = { s1: "self", s2: "vtp", s3: "vtp", s4: "best", s5: "self" };
    const code = (id: string) => `DH-${id}`;
    expect(
      skippedMessages(
        [
          { shipmentId: "s1", reason: "no_carrier_label" },
          { shipmentId: "s2", reason: "no_carrier_label" },
          { shipmentId: "s3", reason: "no_tracking_code" },
          { shipmentId: "s4", reason: "cancelled" },
          { shipmentId: "s5", reason: "no_carrier_label" },
        ],
        (id) => carrier[id] ?? "",
        code,
      ),
    ).toEqual([
      "2 vận đơn tự giao không có nhãn hãng (DH-s1, DH-s5).",
      "1 vận đơn nhập tay không có nhãn hãng (DH-s2).",
      "1 vận đơn chưa có mã của hãng, chưa in được (DH-s3).",
      "1 vận đơn đã hủy, không in (DH-s4).",
    ]);
  });
});

describe("safeFileUrl", () => {
  it.each([
    ["https://f.example/a.pdf?x=1", "https://f.example/a.pdf?x=1"],
    ["javascript:alert(1)", null],
    ["data:text/html,x", null],
  ])("%j → %j", (u, want) => {
    expect(safeFileUrl(u)).toBe(want);
  });
  it("không có đường dẫn → null", () => {
    expect(safeFileUrl(undefined)).toBeNull();
  });
});
