// Trang một đợt flash sale /khuyen-mai/flash-sale/:id (kế hoạch M5 Task 206, M5-23; mockup
// docs/mockups/m5/flash-sales.html trạng thái B–H; HV27–HV31). Nháp: sửa tên, giờ; thêm, sửa, bỏ món; Lên lịch. Đã lên
// lịch hay đang mở: chỉ Thêm suất, Đóng sớm (số trực tiếp). Đã đóng: chỉ xem. Nút ghi ẩn khi thiếu promotion.flash.manage
// (máy chủ vẫn chặn). Mọi hộp thoại ở FlashDialogs.tsx.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import type { FlashItem } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import { useNow } from "../live/LivePage";
import {
  Button,
  EmptyState,
  LoadingState,
  NotFoundState,
  Notice,
  PageHeader,
  StatusChip,
  statusTone,
  DataTable,
  type DataColumn,
} from "../../ui";
import { formatMoney } from "../products/productRules";
import { PERM_MANAGE, reloadFlash, useFlashLive, useFlashSale, usePerms } from "./flashData";
import {
  AddSlotsDialog,
  CloseDialog,
  ItemFormDialog,
  RemoveItemDialog,
  SaleFormDialog,
  ScheduleDialog,
} from "./FlashDialogs";
import { FlashSaleLive } from "./FlashSaleLive";
import { RetryBox } from "./RetryBox";
import { actionsOf, longTime, remainingText, statusChip } from "./flashRules";
import "../don/don.css";
import "./flash-sales.css";

type Dlg =
  { kind: "sale" | "add" | "schedule" | "close" } | { kind: "edit" | "remove" | "slots"; item: FlashItem } | null;

const num = (n: number) => new Intl.NumberFormat("vi-VN").format(n);
const clock = (ms: number) =>
  ms === 0
    ? ""
    : new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", timeStyle: "medium", hourCycle: "h23" }).format(
        ms,
      );

function DraftTable(o: {
  items: readonly FlashItem[];
  canEdit: boolean;
  onEdit: (i: FlashItem) => void;
  onRemove: (i: FlashItem) => void;
}) {
  const columns: DataColumn<FlashItem>[] = [
    {
      key: "name",
      header: "Món",
      cell: (i) => (
        <div className="sp">
          <span className="nm clamp2" title={i.name}>
            {i.name}
          </span>
          <span className="code">{i.sku}</span>
        </div>
      ),
    },
    {
      key: "list",
      header: "Giá thường",
      align: "right",
      cell: (i) => <span className="money">{formatMoney(i.listPrice)}</span>,
    },
    {
      key: "sale",
      header: "Giá flash",
      align: "right",
      cell: (i) => <b className="money">{formatMoney(i.salePrice)}</b>,
    },
    { key: "qty", header: "Suất", align: "right", cell: (i) => <span className="num">{num(i.quantity)}</span> },
    {
      key: "limit",
      header: "Mỗi khách",
      align: "right",
      cell: (i) => <span className="num">{i.perCustomerLimit}</span>,
    },
    {
      key: "hold",
      header: "Hạn giữ",
      align: "right",
      cell: (i) => <span className="num">{`${String(i.holdMinutes)} phút`}</span>,
    },
    {
      key: "sellable",
      header: "Có thể bán lúc này",
      align: "right",
      cell: (i) => <span className={i.sellable < i.quantity ? "num err-text" : "num"}>{num(i.sellable)}</span>,
    },
    {
      key: "act",
      header: "Thao tác",
      cell: (i) =>
        o.canEdit && (
          <span className="row">
            <Button
              variant="text"
              size="sm"
              onClick={() => {
                o.onEdit(i);
              }}
            >
              Sửa
            </Button>
            <Button
              variant="text"
              size="sm"
              onClick={() => {
                o.onRemove(i);
              }}
            >
              Bỏ
            </Button>
          </span>
        ),
    },
  ];
  return <DataTable caption="Món của đợt" columns={columns} rows={o.items} rowKey={(i) => i.id} />;
}

export function FlashSaleEditor() {
  const { id = "" } = useParams();
  const perms = usePerms();
  const qc = useQueryClient();
  const q = useFlashSale(id);
  const sale = q.data?.sale;
  const items = q.data?.items ?? [];
  const live = useFlashLive(id, sale !== undefined && sale.status !== "draft", sale?.status);
  const now = useNow(30_000);
  const [dlg, setDlg] = useState<Dlg>(null);
  const canManage = perms.can(PERM_MANAGE);
  const close = () => {
    setDlg(null);
  };
  const done = () => {
    setDlg(null);
    reloadFlash(qc);
  };

  if (q.isError && sale === undefined) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="fs">
        <PageHeader
          title="Flash sale"
          crumbs={[{ label: "Khuyến mãi" }, { label: "Flash sale", to: "/khuyen-mai/flash-sale" }]}
        />
        {gone ? (
          <NotFoundState
            title="Không tìm thấy đợt flash sale."
            back={{ label: "Về danh sách", to: "/khuyen-mai/flash-sale" }}
          />
        ) : (
          <RetryBox
            title="Chưa tải được đợt."
            text={errorMessage(q.error)}
            onRetry={() => {
              void q.refetch();
            }}
          />
        )}
      </div>
    );
  }
  if (sale === undefined) {
    return (
      <div className="fs">
        <LoadingState active label="Đang tải đợt" kind="lines" rows={3} />
      </div>
    );
  }

  const chip = statusChip(sale.status);
  const act = actionsOf(sale.status, canManage);
  const total = items.reduce((n, i) => n + i.quantity, 0);
  const taken = new Set(items.map((i) => i.variantId));
  const sub = [
    `${longTime(sale.startsAt)} → ${longTime(sale.endsAt)} (giờ VN)`,
    `${String(items.length)} món`,
    `${num(total)} suất`,
    sale.status === "draft" ? "chưa giữ suất nào" : null,
    sale.status === "open" ? remainingText(sale.endsAt, now) : null,
    sale.status === "closed" ? (sale.closedReason === "manual" ? "đóng sớm bằng tay" : "đã hết giờ") : null,
  ]
    .filter((x): x is string => x !== null)
    .join(" · ");
  const liveItems = live.data?.items;
  // Món của hộp Thêm suất lấy theo số mới nhất của đợt, không dùng bản chụp lúc bấm.
  const slotsItem = dlg?.kind === "slots" ? (items.find((i) => i.id === dlg.item.id) ?? dlg.item) : undefined;

  return (
    <div className="fs">
      {q.isError && (
        <Notice
          tone="err"
          title="Chưa làm mới được đợt."
          action={{ label: "Thử lại", onClick: () => void q.refetch() }}
        >
          {errorMessage(q.error)} Đang hiện dữ liệu đã tải trước đó.
        </Notice>
      )}
      <PageHeader
        title={sale.name}
        crumbs={[{ label: "Khuyến mãi" }, { label: "Flash sale", to: "/khuyen-mai/flash-sale" }]}
        actions={
          <>
            {act.edit && (
              <>
                <Button
                  onClick={() => {
                    setDlg({ kind: "sale" });
                  }}
                >
                  Sửa tên, giờ
                </Button>
                <Button
                  onClick={() => {
                    setDlg({ kind: "add" });
                  }}
                >
                  + Thêm món
                </Button>
              </>
            )}
            {act.schedule && (
              <Button
                variant="primary"
                disabled={items.length === 0}
                onClick={() => {
                  setDlg({ kind: "schedule" });
                }}
              >
                Lên lịch
              </Button>
            )}
            {act.close && (
              <Button
                variant="danger-line"
                onClick={() => {
                  setDlg({ kind: "close" });
                }}
              >
                Đóng sớm
              </Button>
            )}
          </>
        }
      />
      <p className="sub num">
        <StatusChip tone={statusTone("flashSale", sale.status)}>{chip.label}</StatusChip> {sub}
        {sale.status === "open" &&
          live.isSuccess &&
          ` · cập nhật ${clock(live.dataUpdatedAt)}, tự làm mới mỗi 5 giây · `}
        {sale.status === "open" && (
          <Button
            variant="text"
            size="sm"
            onClick={() => {
              reloadFlash(qc);
            }}
          >
            Tải lại
          </Button>
        )}
      </p>

      {perms.loaded && !canManage && (
        <Notice tone="info">Bạn chỉ có quyền xem flash sale (thiếu quyền "Quản lý flash sale").</Notice>
      )}
      {sale.status === "scheduled" && (
        <Notice tone="info">
          Đợt đã lên lịch nên không sửa được món, giá, giờ. Cần đổi thì Đóng sớm (suất trả về bán thường) rồi tạo đợt
          mới.
        </Notice>
      )}
      {sale.status === "open" && (
        <Notice tone="info">Đợt đang mở nên không sửa được món, giá, giờ; chỉ Thêm suất hoặc Đóng sớm.</Notice>
      )}
      {sale.status === "closed" && <Notice tone="info">Đợt đã đóng: chỉ xem. Muốn bán tiếp thì tạo đợt mới.</Notice>}

      {sale.status === "draft" ? (
        <>
          {items.length === 0 ? (
            <EmptyState title="Đợt chưa có món" text="Thêm ít nhất một món rồi bấm Lên lịch." />
          ) : (
            <DraftTable
              items={items}
              canEdit={act.edit}
              onEdit={(item) => {
                setDlg({ kind: "edit", item });
              }}
              onRemove={(item) => {
                setDlg({ kind: "remove", item });
              }}
            />
          )}
          <p className="small muted fs-gap">
            "Có thể bán lúc này" là tồn bán thường hiện tại của biến thể (chữ đỏ: ít hơn số suất, Lên lịch sẽ bị từ
            chối). Mỗi lượt mua flash là một đơn riêng chỉ có món đó, không vào giỏ chung, không dùng kèm mã giảm giá.
          </p>
        </>
      ) : (
        <FlashSaleLive
          status={sale.status}
          items={items}
          live={liveItems}
          error={live.error}
          canAddSlots={act.addSlots}
          onRetry={() => {
            void live.refetch();
          }}
          onAddSlots={(item) => {
            setDlg({ kind: "slots", item });
          }}
        />
      )}

      {dlg?.kind === "sale" && <SaleFormDialog sale={sale} onClose={close} onDone={done} />}
      {dlg?.kind === "add" && <ItemFormDialog sale={sale} taken={taken} onClose={close} onDone={done} />}
      {dlg?.kind === "edit" && (
        <ItemFormDialog sale={sale} item={dlg.item} taken={taken} onClose={close} onDone={done} />
      )}
      {dlg?.kind === "remove" && <RemoveItemDialog sale={sale} item={dlg.item} onClose={close} onDone={done} />}
      {dlg?.kind === "schedule" && <ScheduleDialog sale={sale} items={items} onClose={close} onDone={done} />}
      {dlg?.kind === "close" && <CloseDialog sale={sale} live={liveItems} onClose={close} onDone={done} />}
      {slotsItem !== undefined && (
        <AddSlotsDialog
          sale={sale}
          item={slotsItem}
          live={liveItems?.find((l) => l.itemId === slotsItem.id)}
          onClose={close}
          onDone={done}
        />
      )}
    </div>
  );
}
