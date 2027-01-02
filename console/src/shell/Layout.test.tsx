// @vitest-environment jsdom
// Mục menu đang mở có danh sách con: bấm lại vào mục thì thu gọn, bấm nữa thì mở ra, không rời màn đang xem.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, it } from "vitest";
import type { Grant } from "../api";
import type { Screen } from "../app/nav";
import { Layout } from "./Layout";

const man = (path: string, label: string, group: Screen["group"]): Screen => ({
  path,
  label,
  group,
  permission: "x.view",
  element: null,
});
const screens: readonly Screen[] = [
  man("/orders", "Danh sách đơn", "Đơn hàng"),
  man("/orders-b", "Màn đơn B", "Đơn hàng"),
  man("/products", "Danh sách sản phẩm", "Sản phẩm"),
  man("/products-b", "Màn sản phẩm B", "Sản phẩm"),
];

const grants: readonly Grant[] = [{ permission: "x.view", scope: { type: "all", id: "" } }];

function Where() {
  return <output>{useLocation().pathname}</output>;
}

afterEach(cleanup);

it("bấm lại mục đang mở thì thu gọn, bấm nữa thì mở; sang mục khác rồi quay lại thì mở", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/orders-b"]}>
        <Layout screens={screens} grants={grants} email="a@b.c" banner={null}>
          <Where />
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const menu = screen.getByRole("navigation", { name: "Menu" });
  const muc = (ten: string) => {
    const a = [...menu.querySelectorAll<HTMLElement>('[data-sidebar="menu-button"]')].find((e) =>
      e.textContent.includes(ten),
    );
    if (a === undefined) throw new Error(`thiếu mục ${ten}`);
    return a;
  };
  const bam = (ten: string) => fireEvent.click(muc(ten));
  const o = () => screen.getByRole("status", { name: "" }).textContent;

  expect(screen.queryByText("Màn đơn B")).not.toBeNull();
  expect(muc("Đơn hàng").getAttribute("aria-expanded")).toBe("true");

  bam("Đơn hàng");
  expect(screen.queryByText("Màn đơn B")).toBeNull();
  expect(muc("Đơn hàng").getAttribute("aria-expanded")).toBe("false");
  expect(o()).toBe("/orders-b");

  bam("Đơn hàng");
  expect(screen.queryByText("Màn đơn B")).not.toBeNull();

  bam("Đơn hàng");
  bam("Sản phẩm");
  expect(o()).toBe("/products");
  expect(screen.queryByText("Màn sản phẩm B")).not.toBeNull();
  bam("Đơn hàng");
  expect(screen.queryByText("Màn đơn B")).not.toBeNull();
});
