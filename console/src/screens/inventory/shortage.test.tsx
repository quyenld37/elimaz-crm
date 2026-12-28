// @vitest-environment jsdom
// Bù trừ kiểm kho: máy chủ bỏ đơn ngoài giới hạn xem khỏi danh sách đơn đang giữ.
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";
import { ShortageDialog } from "./StocktakeConfirm";

afterEach(cleanup);

it("mã không còn đơn nào xem được thì nói rõ, mã còn đơn thì không", () => {
  render(
    <MemoryRouter>
      <ShortageDialog
        shortages={[
          { variantId: "v1", available: -1, orders: [] },
          { variantId: "v2", available: -2, orders: [{ orderId: "o1", orderCode: "DH1", quantity: 2 }] },
        ]}
        names={new Map()}
        canOrder
        onClose={() => undefined}
      />
    </MemoryRouter>,
  );
  expect(screen.getAllByText("Đơn đang giữ nằm ngoài phần bạn được xem")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "DH1" })).toBeDefined();
});
