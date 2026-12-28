import { expect, it } from "vitest";
import { serviceName } from "./quoteRules";

it("dịch vụ của vận đơn: SPX hiện tên, mã lạ hay hãng khác giữ nguyên mã", () => {
  expect(serviceName("spx", "1")).toBe("Tiêu chuẩn");
  expect(serviceName("spx", "2")).toBe("Hỏa tốc");
  expect(serviceName("spx", "9")).toBe("9");
  expect(serviceName("vtp", "1")).toBe("1");
  expect(serviceName("spx", undefined)).toBeUndefined();
});
