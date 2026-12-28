// Một đợt flash sale. Nháp: sửa tên, giờ, món rồi lên lịch. Đã lên lịch, đang mở: xem số, thêm suất, đóng sớm. Đã đóng: chỉ
// xem.
import { useState, type ReactNode } from "react";
import { CalendarCheck, CircleStop, Pencil, Plus, Trash2 } from "lucide-react";
import type { FlashItem, FlashSale } from "../../api";
import { Button } from "@/components/ui/button";
import {
  EmptyBlock,
  ErrorBlock,
  Fact,
  FLASH_HUE,
  FormDialog,
  LoadingLines,
  LockedField,
  Section,
  StatusBadge,
  formatCount,
  formatDateTime,
} from "../../shared/khung";
import { AddItems } from "./AddItems";
import { DraftItems } from "./DraftItems";
import { AddSlots, AskWrite, EditItem } from "./FlashDialogs";
import { FlashLive } from "./FlashLive";
import { SaleForm } from "./SaleForm";
import { closeSale, deleteSale, removeItem, scheduleSale, useSale } from "./flashApi";
import { STATUS_TEXT, saleActions, totalUnits, type SaleAction } from "./flashRules";

type Open =
  | { kind: "sale" | "add" | "schedule" | "close" | "delete" }
  | { kind: "edit" | "remove" | "slots"; item: FlashItem }
  | null;

export function FlashEditor({ id, canManage, onClose }: { id: string; canManage: boolean; onClose: () => void }) {
  const q = useSale(id);
  return (
    <FormDialog title={q.data?.sale.name ?? "Đợt flash sale"} text="Giờ bán, món và số suất của đợt" onClose={onClose}>
      {q.data !== undefined ? (
        <Loaded data={q.data} canManage={canManage} onClose={onClose} />
      ) : q.isError ? (
        <ErrorBlock error={q.error} what="đợt flash sale" onRetry={() => void q.refetch()} />
      ) : (
        <div className="p-6">
          <LoadingLines n={6} />
        </div>
      )}
    </FormDialog>
  );
}

function Loaded({ data, canManage, onClose }: { data: FlashSale; canManage: boolean; onClose: () => void }) {
  const { sale, items } = data;
  const [open, setOpen] = useState<Open>(null);
  const can = (a: SaleAction) => canManage && saleActions(sale.status).includes(a);
  const draft = sale.status === "draft";
  const units = totalUnits(items);
  const close = () => {
    setOpen(null);
  };
  const show = (o: Open) => () => {
    setOpen(o);
  };
  const button = (label: string, icon: ReactNode, kind: "sale" | "add") => (
    <Button variant="outline" className="h-9 max-md:h-11" onClick={show({ kind })}>
      {icon} {label}
    </Button>
  );

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:gap-6 md:p-6">
          <Section title="Thông tin" aside={can("edit") && button("Sửa", <Pencil />, "sale")}>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-5">
              <Info label="Trạng thái">
                <StatusBadge hue={FLASH_HUE[sale.status]}>{STATUS_TEXT[sale.status]}</StatusBadge>
              </Info>
              <Info label="Giờ mở">{formatDateTime(sale.startsAt)}</Info>
              <Info label="Giờ đóng">{formatDateTime(sale.endsAt)}</Info>
              <Info label="Số món">{formatCount(items.length)}</Info>
              <Info label="Tổng số suất">{formatCount(units)}</Info>
            </dl>
          </Section>
          <Section
            title="Món trong đợt"
            className="px-0 py-0"
            aside={can("items") && items.length > 0 && button("Thêm món", <Plus />, "add")}
          >
            {items.length === 0 ? (
              <EmptyBlock
                title="Đợt chưa có món nào"
                text="Thêm món rồi mới lên lịch được."
                action={can("items") ? button("Thêm món", <Plus />, "add") : undefined}
              />
            ) : draft ? (
              <DraftItems
                items={items}
                canEdit={can("items")}
                onEdit={(item) => {
                  setOpen({ kind: "edit", item });
                }}
                onRemove={(item) => {
                  setOpen({ kind: "remove", item });
                }}
              />
            ) : (
              <FlashLive
                sale={sale}
                items={items}
                onAdd={
                  can("slots")
                    ? (item) => {
                        setOpen({ kind: "slots", item });
                      }
                    : undefined
                }
              />
            )}
          </Section>
          <div className="grid gap-4 sm:grid-cols-2">
            <LockedField label="Đơn nhân viên lên" text="Bán giá thường, không theo giá flash" />
            <LockedField label="Lặp lại" text="Không lặp lại hằng tuần" />
          </div>
        </div>
      </div>
      {(can("schedule") || can("close")) && (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t bg-background px-4 py-3 md:px-6">
          {can("delete") && (
            <Button
              variant="outline"
              className="mr-auto h-10 text-destructive max-md:h-11"
              onClick={show({ kind: "delete" })}
            >
              <Trash2 /> Xóa đợt
            </Button>
          )}
          {can("schedule") && (
            <Button className="h-10 max-md:h-11" disabled={items.length === 0} onClick={show({ kind: "schedule" })}>
              <CalendarCheck /> Lên lịch
            </Button>
          )}
          {can("close") && (
            <Button variant="outline" className="h-10 text-destructive max-md:h-11" onClick={show({ kind: "close" })}>
              <CircleStop /> Đóng sớm
            </Button>
          )}
        </div>
      )}
      {open !== null && <Dialogs open={open} data={data} units={units} onClose={close} onGone={onClose} />}
    </>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Fact
      label={label}
      className="min-w-0"
      labelClassName="text-xs text-foreground-mid"
      valueClassName="mt-0.5 tabular-nums"
    >
      {children}
    </Fact>
  );
}

function Dialogs({
  open,
  data: { sale, items },
  units,
  onClose,
  onGone,
}: {
  open: NonNullable<Open>;
  data: FlashSale;
  units: number;
  onClose: () => void;
  onGone: () => void;
}) {
  const ref = { id: sale.id, version: sale.version };
  switch (open.kind) {
    case "sale":
      return <SaleForm old={sale} onClose={onClose} onSaved={onClose} />;
    case "add":
      return <AddItems saleId={sale.id} has={new Set(items.map((i) => i.variantId))} onClose={onClose} />;
    case "edit":
      return <EditItem saleId={sale.id} item={open.item} onClose={onClose} />;
    case "slots":
      return <AddSlots saleId={sale.id} item={open.item} onClose={onClose} />;
    case "remove":
      return (
        <AskWrite
          icon={Trash2}
          danger
          title="Bỏ món này khỏi đợt?"
          text={open.item.name}
          confirm="Bỏ món"
          done="Đã bỏ món"
          body={{ id: sale.id, itemId: open.item.id }}
          write={removeItem}
          items={items}
          onClose={onClose}
        />
      );
    case "schedule":
      return (
        <AskWrite
          icon={CalendarCheck}
          title={`Lên lịch ${sale.name}?`}
          text={`Mở ${formatDateTime(sale.startsAt)}, đóng ${formatDateTime(sale.endsAt)}`}
          confirm="Lên lịch"
          done={`Đã lên lịch, giữ riêng ${formatCount(units)} cái`}
          body={ref}
          write={scheduleSale}
          items={items}
          onClose={onClose}
        >
          <p>
            CRM giữ riêng <b className="font-semibold tabular-nums">{formatCount(units)} cái</b> của{" "}
            {formatCount(items.length)} món ngay từ bây giờ. "Có thể bán" ở các kênh khác giảm đúng số đó.
          </p>
          <p className="text-foreground-mid">
            Lên lịch rồi thì không sửa giá, giờ và món được nữa, chỉ thêm suất hoặc đóng sớm.
          </p>
        </AskWrite>
      );
    case "close":
      return (
        <AskWrite
          icon={CircleStop}
          danger
          title={`Đóng ${sale.name}?`}
          text="Đóng rồi không mở lại được"
          confirm="Đóng đợt"
          done="Đã đóng đợt"
          body={ref}
          write={closeSale}
          items={items}
          onClose={onClose}
        >
          <p>Suất chưa bán về lại kho ngay. Suất khách đang đặt vẫn giữ cho tới khi khách đặt xong hoặc hết giờ giữ.</p>
        </AskWrite>
      );
    case "delete":
      return (
        <AskWrite
          icon={Trash2}
          danger
          title={`Xóa ${sale.name}?`}
          text="Xóa rồi không lấy lại được"
          confirm="Xóa đợt"
          done="Đã xóa đợt"
          body={ref}
          write={deleteSale}
          items={items}
          onClose={onClose}
          onDone={onGone}
        >
          <p>Đợt nháp chưa giữ hàng nên tồn kho không đổi.</p>
        </AskWrite>
      );
  }
}
