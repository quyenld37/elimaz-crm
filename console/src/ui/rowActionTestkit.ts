// Test: bấm một thao tác của dòng bảng. Laptop (jsdom không khớp media điện thoại): mục có icon là nút bấm thẳng
// (RowActions), mục khác nằm trong "⋯".
import { fireEvent, screen, within } from "@testing-library/react";

export function clickRowAction(row: HTMLElement, menu: string | RegExp, item: string): void {
  const direct = within(row).queryByRole("button", { name: item.replace(/…$/u, "") });
  if (direct !== null) {
    fireEvent.click(direct);
    return;
  }
  fireEvent.click(within(row).getByRole("button", { name: menu }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}
