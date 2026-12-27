// Bảng hoa hồng theo từng món (plan docs/plan/ctv.md việc 4), dùng cho Sổ hoa hồng và tab Đơn và hoa hồng của hồ sơ.
// Bấm dòng mở ngăn kéo "Vì sao ra số này" (?hh=…). Lọc trạng thái nằm trên đường link, chữ tìm thì không.
import { useState } from "react";
import { Download, ReceiptText, Search } from "lucide-react";
import { toast } from "sonner";
import {
  exportAffiliateCommissions,
  listAffiliateCommissions,
  type Commission,
  type CommissionStatus,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  Money,
  StatusBadge,
  failToast,
  formatDate,
  orderSlots,
  useColumns,
  useDebounced,
  type ColumnSpec,
  ListPager,
  OpenItem,
  OpenTable,
  useLinkParams,
} from "../../shared/khung";
import { CommissionDrawer } from "./CommissionDrawer";
import {
  COMMISSION_HUE,
  COMMISSION_STATUSES,
  COMMISSION_TEXT,
  NO_RULE,
  cancelText,
  rateText,
  waitingOf,
} from "./commissionRules";
import { CtvLink, OrderLink } from "./ledgerLinks";
import { useCtvList } from "./useCtvList";
import { OpenLink } from "./ctvParts";

type ColumnId = "order" | "ctv" | "product" | "eligible" | "rate" | "amount" | "status";

const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "order", label: "Đơn", width: 128, locked: true, pin: "start" },
  { id: "ctv", label: "CTV", width: 172 },
  { id: "product", label: "Sản phẩm", width: 220, flex: true },
  { id: "eligible", label: "Tiền tính hoa hồng", width: 140 },
  { id: "rate", label: "Tỷ lệ", width: 72 },
  { id: "amount", label: "Hoa hồng", width: 132 },
  { id: "status", label: "Trạng thái", width: 228 },
];
/** Trong hồ sơ một CTV thì không cần cột CTV. */
const OWN_COLUMNS = COLUMNS.filter((c) => c.id !== "ctv");

const ALIGN: Partial<Record<ColumnId, string>> = {
  order: "pl-4",
  eligible: "text-right",
  rate: "text-right",
  amount: "text-right",
};

const ALL = "all";

export function CommissionTable({ affiliateId }: { affiliateId?: string }) {
  const own = affiliateId !== undefined;
  const [sp, change] = useLinkParams();
  // Hồ sơ mở đè lên Sổ hoa hồng: chỉ bảng trên cùng vẽ ngăn kéo và chi tiết đơn.
  const onTop = own || !sp.has("ctv");
  const param = own ? "hh-tt" : "tt";
  const status = COMMISSION_STATUSES.find((s) => s === sp.get(param));
  const phone = useIsMobile();
  const columns = useColumns(own ? "crm.ctv.hoa-hong-ho-so.cot" : "crm.ctv.hoa-hong.cot", own ? OWN_COLUMNS : COLUMNS);
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const [size, setSize] = useState<string>(own ? "20" : "50");

  const filter = {
    ...(affiliateId === undefined ? {} : { affiliateId }),
    ...(status === undefined ? {} : { status }),
    ...(q === "" ? {} : { q }),
    limit: Number(size),
  };
  const { pages, list } = useCtvList("commissions", filter, (query) => unwrap(listAffiliateCommissions({ query })));
  const rows = list.data?.items ?? [];
  const open = (id: string) => {
    change({ hh: id });
  };
  const cell = (id: ColumnId, c: Commission) => <Cell id={id} c={c} onOpen={open} />;
  const drawer = sp.get("hh");
  const slots = orderSlots();
  const filtered = q !== "" || status !== undefined;

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
        {!own && (
          <InputGroup className="h-9 w-full md:w-72">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Tìm hoa hồng"
              placeholder="Tìm mã CTV hoặc mã đơn"
              autoComplete="off"
              maxLength={100}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </InputGroup>
        )}
        <Select
          value={status ?? ALL}
          onValueChange={(v) => {
            change({ [param]: v === ALL ? "" : v });
          }}
        >
          <SelectTrigger aria-label="Trạng thái hoa hồng" className="h-9! w-48 max-md:flex-1">
            <SelectValue placeholder="Chọn trạng thái" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Mọi trạng thái</SelectItem>
            {COMMISSION_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {COMMISSION_TEXT[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center gap-2 max-md:w-full">
          <Export affiliateId={affiliateId} status={status} />
          {!phone && <ColumnMenu c={columns} />}
        </div>
        <p className="w-full text-xs text-foreground-mid md:text-right">
          Tệp Excel lấy theo {own ? "CTV này và " : ""}Trạng thái đang lọc, tối đa 20.000 dòng.
          {!own && " Ô tìm không áp vào tệp."}
        </p>
      </div>
      <div
        className={cn(
          "border-t [&_[data-slot=table-container]]:overflow-visible",
          !own && "min-h-0 flex-1 md:overflow-y-auto",
        )}
      >
        {list.data === undefined && list.isError ? (
          <ErrorBlock error={list.error} what="sổ hoa hồng" onRetry={() => void list.refetch()} />
        ) : list.data === undefined ? (
          <div className="flex flex-col gap-4 p-4" role="status" aria-label="Đang tải">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyBlock
            icon={ReceiptText}
            title={filtered ? "Không có dòng nào khớp" : "Chưa có hoa hồng nào"}
            {...(filtered
              ? {
                  action: (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setText("");
                        change({ [param]: "" });
                      }}
                    >
                      Xóa lọc
                    </Button>
                  ),
                }
              : {})}
          />
        ) : (
          <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
            {phone ? (
              <ul className="divide-y divide-input">
                {rows.map((c) => (
                  <PhoneRow key={c.id} c={c} own={own} onOpen={open} />
                ))}
              </ul>
            ) : (
              <OpenTable
                rows={rows}
                columns={columns}
                measure={columns.measure}
                align={ALIGN}
                cell={cell}
                onOpen={open}
              />
            )}
          </div>
        )}
      </div>
      <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      {onTop && drawer !== null && (
        <CommissionDrawer
          id={drawer}
          onClose={() => {
            change({ hh: "" });
          }}
        />
      )}
      {onTop && slots !== undefined && <slots.Peek ids={[...new Set(rows.map((c) => c.orderId))]} />}
    </>
  );
}

function Export({ affiliateId, status }: { affiliateId: string | undefined; status: CommissionStatus | undefined }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const file = await unwrap(
        exportAffiliateCommissions({
          query: {
            ...(affiliateId === undefined ? {} : { affiliateId }),
            ...(status === undefined ? {} : { status }),
          },
          parseAs: "blob",
        }),
      );
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = `so-hoa-hong-${formatDate(new Date()).replaceAll("/", "-")}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Đã tải tệp Excel");
    } catch (e) {
      failToast("Chưa xuất được tệp", e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      variant="outline"
      size="lg"
      className="h-9 max-md:h-11 max-md:flex-1"
      disabled={busy}
      onClick={() => void run()}
    >
      {busy ? <Spinner /> : <Download />} Xuất Excel
    </Button>
  );
}

function Why({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  return (
    <OpenLink id={id} onOpen={onOpen} className="text-xs text-primary-strong max-md:h-9">
      Vì sao ra số này
    </OpenLink>
  );
}

function Amount({ c, className }: { c: Commission; className?: string }) {
  return (
    <>
      {c.amount === undefined ? (
        <span className="font-semibold text-st-amber-fg">{NO_RULE}</span>
      ) : (
        <Money
          value={c.amount}
          className={cn("font-semibold", c.status === "cancelled" && "text-foreground-mid line-through", className)}
        />
      )}
      {c.reversedAmount > 0 && (
        <div className="text-xs text-st-red-fg">
          Đã trừ <Money value={c.reversedAmount} className="[&>span]:text-st-red-fg" />
        </div>
      )}
    </>
  );
}

function Status({ c }: { c: Commission }) {
  const [now] = useState(() => Date.now());
  const waiting = waitingOf(c, now);
  return (
    <>
      <StatusBadge hue={COMMISSION_HUE[c.status]}>{COMMISSION_TEXT[c.status]}</StatusBadge>
      {waiting !== null ? (
        <div className="mt-1 text-xs text-foreground-mid">
          <div className="tabular-nums">{waiting.date}</div>
          <div>{waiting.reason}</div>
        </div>
      ) : c.status === "cancelled" ? (
        <div className="mt-1 text-xs text-foreground-mid">{cancelText(c.cancelReason)}</div>
      ) : (
        c.reviewStatus === "held" && <div className="mt-1 text-xs text-st-amber-fg">Đơn đang giữ lại</div>
      )}
    </>
  );
}

function Cell({ id, c, onOpen }: { id: ColumnId; c: Commission; onOpen: (id: string) => void }) {
  switch (id) {
    case "order":
      return (
        <>
          <OrderLink id={c.orderId} code={c.orderCode} />
          <div className="text-xs text-foreground-mid tabular-nums">{formatDate(c.createdAt)}</div>
          <Why id={c.id} onOpen={onOpen} />
        </>
      );
    case "ctv":
      return <CtvLink id={c.affiliateId} name={c.affiliateName} code={c.affiliateCode} />;
    case "product":
      return (
        <>
          <div className="line-clamp-3">{c.productName}</div>
          <div className="text-xs text-foreground-mid tabular-nums">
            {c.sku} · SL {c.quantity}
            {c.returnedQty > 0 && ` · trả ${String(c.returnedQty)}`}
          </div>
        </>
      );
    case "eligible":
      return <Money value={c.eligibleAmount} />;
    case "rate":
      return c.rateBp === undefined ? "—" : <span className="tabular-nums">{rateText(c.rateBp)}</span>;
    case "amount":
      return <Amount c={c} />;
    case "status":
      return <Status c={c} />;
  }
}

function PhoneRow({ c, own, onOpen }: { c: Commission; own: boolean; onOpen: (id: string) => void }) {
  return (
    <OpenItem id={c.id} onOpen={onOpen}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <OrderLink id={c.orderId} code={c.orderCode} />
          <div className="text-xs text-foreground-mid tabular-nums">{formatDate(c.createdAt)}</div>
        </div>
        <div className="shrink-0 text-right">
          <Amount c={c} className="text-base" />
        </div>
      </div>
      {!own && <CtvLink id={c.affiliateId} name={c.affiliateName} code={c.affiliateCode} />}
      <div>
        <div className="line-clamp-2">{c.productName}</div>
        <div className="text-xs text-foreground-mid tabular-nums">
          SL {c.quantity}
          {c.returnedQty > 0 && ` · trả ${String(c.returnedQty)}`} · <Money value={c.eligibleAmount} /> ×{" "}
          {rateText(c.rateBp)}
        </div>
      </div>
      <div>
        <Status c={c} />
      </div>
      <div>
        <Why id={c.id} onOpen={onOpen} />
      </div>
    </OpenItem>
  );
}
