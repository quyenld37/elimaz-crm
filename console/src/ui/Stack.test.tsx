// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Stack } from "./Stack";

afterEach(cleanup);

describe("Stack (ux-0312)", () => {
  it("mặc định khoảng md; khai gap thì theo thang", () => {
    render(
      <>
        <Stack>
          <p>a</p>
        </Stack>
        <Stack gap="lg">
          <p>b</p>
        </Stack>
      </>,
    );
    const a = screen.getByText("a").parentElement?.className ?? "";
    const b = screen.getByText("b").parentElement?.className ?? "";
    expect(a).toContain("ui-stack-md");
    expect(a.split(" ")).toContain("gap-4");
    expect(b).toContain("ui-stack-lg");
    expect(b.split(" ")).toContain("gap-6");
  });
});
