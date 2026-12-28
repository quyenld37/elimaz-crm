// @vitest-environment jsdom
// Bảng giá: lỗi ghi tên hãng, số ngày chỉ hiện khi hãng cho biết.
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import type { ShippingQuote } from "../../api";
import { buildRows } from "../shipping/quoteRules";
import { QuoteTable, type QuoteBoard } from "./QuoteList";

const quote = (q: Partial<ShippingQuote>): ShippingQuote => ({
  carrierAccountId: "a1",
  accountName: "SPX thử",
  carrierKey: "spx",
  status: "ok",
  ...q,
});

const show = (items: ShippingQuote[]) => {
  const board: QuoteBoard = {
    rows: buildRows(items, []),
    pick: null,
    onPick: () => undefined,
    problem: null,
    loading: false,
    stale: false,
    expired: false,
    invalid: false,
    message: null,
    done: true,
    recalc: () => Promise.resolve(),
    ready: null,
  };
  render(
    <MemoryRouter>
      <QuoteTable b={board} />
    </MemoryRouter>,
  );
};

afterEach(() => {
  cleanup();
});

describe("QuoteTable", () => {
  it("dòng lỗi ghi tên hãng, không lẫn với hãng đang có giá", () => {
    show([
      quote({ feeTotal: 50000 }),
      quote({
        carrierAccountId: "a2",
        accountName: "Hãng giả",
        carrierKey: "fake",
        status: "error",
        errorCode: "address_unmapped",
      }),
    ]);
    expect(screen.getByRole("alert").textContent).toBe("Hãng giả: Địa chỉ chưa khớp địa giới của hãng");
  });

  it("hãng không cho biết số ngày (0) thì không hiện 0 ngày", () => {
    show([quote({ feeTotal: 50000, expectedDays: 0 })]);
    expect(screen.queryByText("0 ngày")).toBeNull();
  });

  it("có số ngày thì hiện", () => {
    show([quote({ feeTotal: 50000, expectedDays: 2 })]);
    expect(screen.getAllByText("2 ngày").length).toBeGreaterThan(0);
  });
});
