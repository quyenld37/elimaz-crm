import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("cn", () => {
  it("giữ cả cỡ chữ riêng (text-md) và màu chữ", () => {
    expect(cn("text-md", "text-ink")).toBe("text-md text-ink");
  });
  it("lớp sau thắng lớp cùng việc", () => {
    expect(cn("rounded-lg", "rounded-box")).toBe("rounded-box");
    expect(cn("text-ink", "text-primary")).toBe("text-primary");
    expect(cn("text-small", "text-md")).toBe("text-md");
  });
  it("bỏ giá trị rỗng", () => {
    expect(cn("a", false, undefined, "b")).toBe("a b");
  });
});
