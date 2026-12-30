// Menu trạng thái của đơn (nút Trạng thái ở danh sách, nút Thao tác ở chi tiết): mục làm được, rồi mục còn khóa.
import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LockedItem, TEXT_LATER } from "../../shared/khung";
import { useOrderInvoiceMenu, type InvoiceOrder } from "../../shared/OrderInvoice";
import { PAY_DEMO } from "../payments/pendingApi";
import { LATER, TEXT_PAY_LINK, orderMenu, type ActKey, type MenuOrder } from "./orderMenu";

const INVOICE_ITEMS = ["Hóa đơn điện tử nháp", "Phát hành hóa đơn điện tử"];

export function StatusMenu({
  o,
  can,
  hide = [],
  invoice,
  onAct,
  children,
}: {
  o: MenuOrder;
  can: (perm: string) => boolean;
  /** Việc đã có chỗ bấm riêng ở màn đang mở. */
  hide?: readonly ActKey[];
  /** Đơn để tạo hóa đơn điện tử; có thì hai mục hóa đơn bấm được ở `npm run dev:gia` (plan hoa-don-dien-tu.md, việc 9). */
  invoice?: InvoiceOrder | undefined;
  onAct: (act: ActKey) => void;
  children: ReactNode;
}) {
  const invoiceMenu = useOrderInvoiceMenu(invoice);
  const items = orderMenu(o, can).filter((m) => m.act === undefined || !hide.includes(m.act));
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {items.map(({ text, act, why, danger }) =>
            act === undefined ? (
              <LockedItem key={text} text={text} why={why} />
            ) : (
              <DropdownMenuItem
                key={act}
                className="py-1.5"
                variant={danger === true ? "destructive" : "default"}
                onSelect={() => {
                  onAct(act);
                }}
              >
                {text}
              </DropdownMenuItem>
            ),
          )}
          {invoiceMenu.items !== null && <DropdownMenuSeparator />}
          {invoiceMenu.items}
          <DropdownMenuSeparator />
          {LATER.filter(
            (m) =>
              (invoiceMenu.items === null || !INVOICE_ITEMS.includes(m.text)) &&
              !(PAY_DEMO && m.text === TEXT_PAY_LINK),
          ).map((m) => (
            <LockedItem key={m.text} text={m.text} />
          ))}
          <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
        </DropdownMenuContent>
      </DropdownMenu>
      {invoiceMenu.popup}
    </>
  );
}
