// Các dòng của danh sách khách. Máy tính: một bảng; điện thoại: mỗi khách một thẻ.
import type { MouseEvent } from "react";
import { Link } from "react-router";
import type { CustomerListItem } from "../../api";
import { ChevronDown, Ellipsis, Filter, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { oftenReturns } from "../../shared/CustomerBar";
import { newOrderLink } from "../../shared/newOrder";
import { type Columns, Money, StatusBadge, displayPhone, formatCount, formatDate } from "../../shared/khung";
import type { CustomerColumnId } from "./customerColumns";

interface RowProps {
  can: (perm: string) => boolean;
}
interface Openable {
  onOpen: (id: string) => void;
  onPurchases: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
}

/** Bấm chỗ trống của dòng là mở khách; nút, liên kết và menu (vẽ ngoài dòng) làm việc của chúng. */
function openRow(e: MouseEvent<HTMLElement>, open: () => void) {
  const t = e.target;
  if (t instanceof Element && e.currentTarget.contains(t) && t.closest("a, button") === null) open();
}

const addressText = (c: CustomerListItem) => {
  const a = c.defaultAddress?.address;
  const text = [a?.line, a?.wardName, a?.provinceName].filter((x) => x !== undefined && x !== "").join(", ");
  return text === "" ? "Chưa có địa chỉ" : text;
};

const None = ({ text = "–" }: { text?: string }) => <span className="text-foreground-mid">{text}</span>;

/** Menu của một số như màn Đơn hàng. Đường sang Đơn hàng chỉ mang mã khách, không mang SĐT. */
function PhoneMenu({ c, phone, can }: RowProps & { c: CustomerListItem; phone: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="-ml-1 h-6 gap-1 px-1 text-primary-strong tabular-nums hover:text-primary-strong max-md:h-9"
        >
          {displayPhone(phone)}
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {can("order.read") && (
          <DropdownMenuItem asChild className="py-1.5">
            <Link to={`/don?khach=${c.id}&ky=all`}>
              <Filter /> Lọc đơn của khách
            </Link>
          </DropdownMenuItem>
        )}
        {can("order.create") && (
          <DropdownMenuItem asChild className="py-1.5">
            <Link {...newOrderLink(c.id)}>
              <Plus /> Tạo đơn cho khách
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild className="py-1.5">
          <a href={`tel:${phone}`}>
            <Phone /> Gọi điện
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Phones({ c, can }: RowProps & { c: CustomerListItem }) {
  if (c.phones.length === 0) return <None text="Chưa có SĐT" />;
  return (
    <div className="flex flex-col items-start gap-0.5">
      {c.phones.map((p) => (
        <PhoneMenu key={p} c={c} phone={p} can={can} />
      ))}
    </div>
  );
}

function RowMenu({
  c,
  can,
  onEdit,
  onDelete,
}: RowProps & Pick<Openable, "onEdit" | "onDelete"> & { c: CustomerListItem }) {
  if (!can("customer.write")) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="max-md:size-9" aria-label={`Thao tác với ${c.fullName}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          className="py-1.5"
          onSelect={() => {
            onEdit(c.id);
          }}
        >
          <Pencil /> Sửa
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          className="py-1.5"
          onSelect={() => {
            onDelete(c.id);
          }}
        >
          <Trash2 /> Xóa
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Name({ c, onOpen }: Pick<Openable, "onOpen"> & { c: CustomerListItem }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Button
        variant="link"
        className="h-auto min-w-0 shrink justify-start p-0 font-semibold text-foreground"
        onClick={() => {
          onOpen(c.id);
        }}
      >
        <span className="truncate">{c.fullName}</span>
      </Button>
      {oftenReturns(c.stats) && <StatusBadge hue="orange">Hay hoàn</StatusBadge>}
    </div>
  );
}

const ALIGN: Partial<Record<CustomerColumnId, string>> = {
  code: "pl-4",
  total: "text-right",
  buys: "text-right",
  cycle: "text-right",
  idle: "text-right",
};

function CustomerCell({
  id,
  c,
  columns,
  can,
  onOpen,
  onPurchases,
  onEdit,
  onDelete,
}: RowProps & Openable & { id: CustomerColumnId; c: CustomerListItem; columns: Columns<CustomerColumnId> }) {
  const s = c.stats;
  switch (id) {
    case "code":
      return <span className="tabular-nums">{c.code}</span>;
    case "name":
      return (
        <>
          <Name c={c} onOpen={onOpen} />
          {!columns.has("address") && <div className="line-clamp-2 text-xs text-foreground-mid">{addressText(c)}</div>}
        </>
      );
    case "address":
      return <div className="line-clamp-2">{addressText(c)}</div>;
    case "phone":
      return <Phones c={c} can={can} />;
    case "birthday":
      return c.birthday === undefined ? <None /> : <span className="tabular-nums">{formatDate(c.birthday)}</span>;
    case "total":
      return <Money value={s.totalSpent} className="font-semibold" />;
    case "buys":
      // Lịch sử mua cần quyền xem đơn: thiếu thì chỉ hiện số.
      return s.deliveredCount === 0 || !can("order.read") ? (
        <span className="tabular-nums">{formatCount(s.deliveredCount)}</span>
      ) : (
        <Button
          variant="link"
          className="h-auto p-0 font-normal text-primary-strong tabular-nums"
          aria-label={`Lịch sử mua của ${c.fullName}: ${formatCount(s.deliveredCount)} lần`}
          onClick={() => {
            onPurchases(c.id);
          }}
        >
          {formatCount(s.deliveredCount)}
        </Button>
      );
    case "last":
      return s.lastPurchaseAt === undefined ? (
        <None text="Chưa mua" />
      ) : (
        <span className="tabular-nums">{formatDate(s.lastPurchaseAt)}</span>
      );
    case "cycle":
      // Máy chủ trả số lẻ và lọc "đến" trên số lẻ đó: làm tròn lên để số hiện ra khớp với bộ lọc.
      return s.cycleDays === undefined ? (
        <None />
      ) : (
        <span className="tabular-nums">{formatCount(Math.ceil(s.cycleDays))}</span>
      );
    case "idle":
      return s.idleDays === undefined ? <None /> : <span className="tabular-nums">{formatCount(s.idleDays)}</span>;
    case "menu":
      return <RowMenu c={c} can={can} onEdit={onEdit} onDelete={onDelete} />;
  }
}

export function DesktopTable({
  rows,
  columns,
  measure,
  can,
  onOpen,
  onPurchases,
  onEdit,
  onDelete,
}: RowProps &
  Openable & {
    rows: readonly CustomerListItem[];
    columns: Columns<CustomerColumnId>;
    measure: Columns<CustomerColumnId>["measure"];
  }) {
  return (
    <div ref={measure}>
      {/* Kẻ nằm ở từng ô (border-separate): kẻ của dòng không đi theo cột ghim khi cuộn. */}
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: columns.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {columns.shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                className={cn("border-b text-small font-semibold text-foreground-mid", ALIGN[col.id], col.className)}
              >
                {col.id === "menu" ? <span className="sr-only">{col.label}</span> : col.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            // Nền phải đặc: cột ghim lấy nền này để che phần cuộn bên dưới.
            <TableRow
              key={c.id}
              className="cursor-pointer border-0 bg-card transition-none hover:bg-muted"
              onClick={(e) => {
                openRow(e, () => {
                  onOpen(c.id);
                });
              }}
            >
              {columns.shown.map((col) => (
                <TableCell
                  key={col.id}
                  style={col.style}
                  className={cn("border-b py-3 align-middle whitespace-normal", ALIGN[col.id], col.className)}
                >
                  <CustomerCell
                    id={col.id}
                    c={c}
                    columns={columns}
                    can={can}
                    onOpen={onOpen}
                    onPurchases={onPurchases}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function PhoneRow({
  c,
  can,
  onOpen,
  onEdit,
  onDelete,
}: RowProps & Omit<Openable, "onPurchases"> & { c: CustomerListItem }) {
  const s = c.stats;
  return (
    <li
      className="flex flex-col gap-1.5 p-3"
      onClick={(e) => {
        openRow(e, () => {
          onOpen(c.id);
        });
      }}
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Name c={c} onOpen={onOpen} />
          <div className="text-xs text-foreground-mid tabular-nums">{c.code}</div>
        </div>
        <RowMenu c={c} can={can} onEdit={onEdit} onDelete={onDelete} />
      </div>
      <Phones c={c} can={can} />
      <div className="line-clamp-2 text-xs text-foreground-mid">{addressText(c)}</div>
      <div className="flex items-end justify-between gap-3 border-t pt-2">
        <div className="text-xs text-foreground-mid tabular-nums">
          {s.lastPurchaseAt === undefined
            ? "Chưa mua"
            : [
                `${formatCount(s.deliveredCount)} lần mua`,
                `gần nhất ${formatDate(s.lastPurchaseAt)}`,
                s.idleDays === undefined ? "" : `${formatCount(s.idleDays)} ngày chưa mua`,
              ]
                .filter((x) => x !== "")
                .join(" · ")}
        </div>
        <Money value={s.totalSpent} className="text-base font-semibold" />
      </div>
    </li>
  );
}
