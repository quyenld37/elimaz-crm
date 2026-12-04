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
    expect(screen.getByText("a").parentElement?.className).toBe("ui-stack ui-stack-md");
    expect(screen.getByText("b").parentElement?.className).toBe("ui-stack ui-stack-lg");
  });
});
