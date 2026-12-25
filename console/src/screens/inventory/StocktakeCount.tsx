// Màn đếm của một phiếu kiểm: quét (mỗi lần +1) hay gõ số. Mọi lần ghi đi qua một hàng đợi theo thứ tự; mất mạng thì
// dòng báo chưa lưu, gửi lại cùng khóa. Còn số chưa lưu thì khóa Bù trừ và hỏi trước khi rời.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, RotateCw, ScanBarcode, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  getStocktake,
  incrementStocktakeLine,
  listWarehouses,
  recordStocktakeCount,
  type Stocktake,
  type StocktakeLine,
  type StocktakeShortage,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import { beep } from "../../shared/beep";
import {
  EmptyBlock,
  ErrorBlock,
  FullDialog,
  LoadingLines,
  LockedMenu,
  StatusBadge,
  Thumb,
  formatCount,
  formatDateTime,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import type { ProductRowApi } from "../../shared/productRows";
import { formatUnits, type EditLine } from "./documentRules";
import { SizeGrid } from "./SizeGrid";
import { ShortageDialog, StocktakeConfirm } from "./StocktakeConfirm";
import { STOCKTAKE_STATUS, TABS, diffTabs, signed } from "./stocktakeRules";
import { useScanQueue, type ScanBody, type ScanItem, type ScanQueue } from "./useScanQueue";
import { useStocktakeNames, type NamedVariant } from "./useStocktakeNames";
import { VariantFinder } from "./VariantFinder";

const LATER = ["In phiếu", "Báo cáo", "Xuất Excel", "Nhập từ Excel", "Tìm sản phẩm thiếu", "Giá trị lệch", "Xóa"];
const RECENT = 8;

function send(key: string, { stocktakeId, code, by, set }: ScanBody) {
  const headers = { "Idempotency-Key": key };
  if (set === undefined)
    return unwrap(incrementStocktakeLine({ path: { id: stocktakeId }, body: { code, by }, headers }));
  const { variantId, counted, lineVersion } = set;
  return unwrap(
    recordStocktakeCount({
      path: { id: stocktakeId, variantId },
      body: { counted, ...(lineVersion === undefined ? {} : { lineVersion }) },
      headers,
    }),
  );
}

const isPending = (i: ScanItem) => i.status === "waiting" || i.status === "sending";

export function StocktakeCount({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { can, userId } = usePerms();
  const phone = useIsMobile();
  const [sp, setSp] = useSearchParams();
  const [confirm, setConfirm] = useState<"apply" | "cancel">();
  const [shortages, setShortages] = useState<readonly StocktakeShortage[]>([]);
  const [grid, setGrid] = useState<{ product: ProductRowApi; lines: StocktakeLine[] }>();

  const detailKey = queryKey(TOPICS.balance, "stocktake", id);
  const detail = useQuery({ queryKey: detailKey, queryFn: () => unwrap(getStocktake({ path: { id } })) });
  const data = detail.data;
  const warehouses = useQuery({
    queryKey: queryKey(TOPICS.balance, "warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: detailKey });
  const queue = useScanQueue({ userId, stocktakeId: id, send, onSaved: refresh, onClosed: refresh });

  const wanted = [
    ...(data?.lines.map((l) => l.variantId) ?? []),
    ...queue.items.flatMap((i) => (i.result === null ? [] : [i.result.variantId])),
  ];
  const names = useStocktakeNames(data?.warehouseId, wanted);
  const byId = names.data ?? new Map<string, NamedVariant>();
  const byCode = new Map<string, string>();
  for (const v of byId.values()) {
    byCode.set(v.sku.toLowerCase(), v.variantId);
    if (v.barcode !== "") byCode.set(v.barcode.toLowerCase(), v.variantId);
  }
  const variantOf = (i: ScanItem) => i.set?.variantId ?? byCode.get(i.code.toLowerCase());

  // Số chưa lưu, gom theo dòng.
  const pending = new Map<string, ScanItem[]>();
  for (const i of queue.items.filter(isPending).reverse()) {
    const v = variantOf(i) ?? "";
    pending.set(v, [...(pending.get(v) ?? []), i]);
  }
  const errors = queue.items.filter((i) => i.status === "error");

  // Mã lạ, số bị người khác sửa: kêu và đọc lại phiếu.
  const errorCount = useRef(0);
  useEffect(() => {
    if (errors.length > errorCount.current) {
      beep();
      void qc.invalidateQueries({ queryKey: [TOPICS.balance, "stocktake", id] });
    }
    errorCount.current = errors.length;
  }, [errors.length, qc, id]);

  const leave = useLeaveGuard("Phiếu", "Còn số đếm chưa lưu", {
    text:
      grid === undefined
        ? "Máy này giữ các số đó và gửi tiếp khi mở lại đúng phiếu. Trước lúc đó người khác chưa thấy."
        : "Số vừa gõ trong lưới màu, size chưa vào phiếu, rời đi là mất.",
    leave: "Vẫn rời",
  });
  const unsaved = queue.waiting > 0;
  // Số đang gõ dở cũng tính là chưa lưu.
  const [typing, setTyping] = useState(false);
  const dirty = unsaved || typing;
  useEffect(() => {
    leave.setDirty(dirty);
  });
  useLeaveBlock(leave);
  const close = () => {
    void qc.invalidateQueries({ queryKey: queryKey(TOPICS.balance, "stocktakes") });
    onClose();
  };

  const tab = TABS.find((t) => t.param !== "" && t.param === sp.get("loc"))?.id ?? "all";
  const setTab = (next: string) => {
    // Đổi tab không phải rời trang: tạm tắt chặn cho đúng lần đổi đường link này.
    leave.setDirty(false);
    setSp(
      (prev) => {
        const p = new URLSearchParams(prev);
        const param = TABS.find((t) => t.id === next)?.param ?? "";
        if (param === "") p.delete("loc");
        else p.set("loc", param);
        return p;
      },
      { replace: true },
    );
    leave.setDirty(dirty);
  };

  const open = data?.status === "open";
  const canCount = open && can("inventory.stocktake");
  const canApply = open && can("inventory.stocktake.apply");
  const d = diffTabs(data?.lines ?? []);
  const sku = (variantId: string) => byId.get(variantId)?.sku ?? variantId;
  const rows = [...d.tabs[tab]].sort((a, b) => sku(a.variantId).localeCompare(sku(b.variantId)));
  const lineProps = { byId, pending, offline: queue.offline, canCount, queue, onTyping: setTyping };
  const applyButton = canApply && (
    <Button
      className="h-10 max-md:h-11 max-md:flex-1"
      disabled={unsaved || data.lines.length === 0}
      onClick={() => {
        setConfirm("apply");
      }}
    >
      <ArrowLeftRight /> Bù trừ kiểm kho
    </Button>
  );

  const pickGrid = (entries: EditLine[]) => {
    if (grid === undefined) return;
    for (const e of entries) {
      const line = grid.lines.find((l) => l.variantId === e.variantId);
      if (e.qty === "" || Number(e.qty) === line?.counted) continue;
      const code = grid.product.variants.find((v) => v.id === e.variantId)?.sku ?? e.variantId;
      queue.enqueueCount(code, {
        variantId: e.variantId,
        counted: Number(e.qty),
        ...(line === undefined ? {} : { lineVersion: line.version }),
      });
    }
    setTyping(false);
    setGrid(undefined);
  };

  const recent = [...(data?.lines ?? [])].sort((a, b) => b.countedAt.localeCompare(a.countedAt)).slice(0, RECENT);

  return (
    <FullDialog title="Phiếu kiểm kho" text="Đếm hàng, xem thừa thiếu rồi bù trừ" onClose={close}>
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-3 md:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold break-all tabular-nums">
              {data === undefined ? "Phiếu kiểm kho" : `Phiếu kiểm ${data.code}`}
            </h2>
            {data !== undefined && (
              <StatusBadge hue={STOCKTAKE_STATUS[data.status].hue}>{STOCKTAKE_STATUS[data.status].text}</StatusBadge>
            )}
          </div>
          {data !== undefined && (
            <div className="text-xs text-foreground-mid tabular-nums">
              {warehouses.data?.find((w) => w.id === data.warehouseId)?.name} · {formatDateTime(data.createdAt)}
              {data.appliedAt !== undefined && ` · bù trừ ${formatDateTime(data.appliedAt)}`}
            </div>
          )}
        </div>
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" className="self-start md:order-last" onClick={close}>
          <X />
        </Button>
        {data !== undefined && (
          <div className="flex flex-wrap items-center gap-2 max-md:w-full max-md:justify-end">
            <LockedMenu items={LATER} />
            {canCount && (
              <Button
                variant="outline"
                className="h-10 text-destructive max-md:h-9"
                disabled={unsaved}
                onClick={() => {
                  setConfirm("cancel");
                }}
              >
                <Trash2 /> Hủy phiếu
              </Button>
            )}
            {!phone && applyButton}
          </div>
        )}
      </header>

      {data === undefined ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
          {detail.error instanceof ApiError && detail.error.status === 404 ? (
            <EmptyBlock
              title="Không tìm thấy phiếu kiểm"
              text="Đường link sai hoặc phiếu không còn."
              action={
                <Button variant="outline" onClick={close}>
                  Về danh sách
                </Button>
              }
            />
          ) : detail.isError ? (
            <ErrorBlock error={detail.error} what="phiếu kiểm" onRetry={() => void detail.refetch()} />
          ) : (
            <LoadingLines n={8} />
          )}
        </div>
      ) : (
        <>
          {canCount && (
            <div className="shrink-0 border-b bg-card px-4 py-3 md:px-6">
              <VariantFinder
                warehouseId={data.warehouseId}
                verb="kiểm"
                anyStatus
                disabled={false}
                invalid={false}
                autoFocus
                onCode={(code) => {
                  queue.enqueue(code, 1);
                }}
                onVariant={(_, v) => {
                  queue.enqueue(v.sku, 1);
                }}
                onProduct={(product) => {
                  setGrid({ product, lines: data.lines });
                }}
              />
            </div>
          )}
          <Notices
            queue={queue}
            errors={errors}
            unlisted={[...pending].filter(([v]) => !rows.some((l) => l.variantId === v)).flatMap(([, items]) => items)}
            label={(i) => {
              const v = byId.get(variantOf(i) ?? "");
              return v === undefined ? i.code : `${v.productName} (${i.code})`;
            }}
          />
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-card">
              <Tabs value={tab} onValueChange={setTab}>
                <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
                  <TabsList
                    variant="line"
                    aria-label="Lọc theo chênh lệch"
                    className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
                  >
                    {TABS.map((t) => (
                      <TabsTrigger
                        key={t.id}
                        value={t.id}
                        className="flex-none px-2.5 tabular-nums after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong md:px-3"
                      >
                        {t.label} ({formatCount(d.tabs[t.id].length)})
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </div>
              </Tabs>
              <div className="min-h-0 flex-1 overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
                {names.isError && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center gap-2 bg-st-amber-bg px-4 py-2 text-st-amber-fg"
                  >
                    Chưa đọc được tên sản phẩm.
                    <Button variant="outline" size="sm" onClick={() => void names.refetch()}>
                      Thử lại
                    </Button>
                  </div>
                )}
                {names.data === undefined && !names.isError && data.lines.length > 0 ? (
                  <div className="p-4">
                    <LoadingLines n={8} />
                  </div>
                ) : rows.length === 0 ? (
                  <EmptyBlock
                    icon={ScanBarcode}
                    title={data.lines.length === 0 ? "Chưa đếm sản phẩm nào" : "Không có dòng nào"}
                    text={
                      data.lines.length === 0 && canCount
                        ? "Quét mã vạch hoặc tìm sản phẩm để bắt đầu."
                        : "Chọn tab khác để xem."
                    }
                  />
                ) : phone ? (
                  <ul className="divide-y">
                    {rows.map((l) => (
                      <PhoneLine key={l.variantId} line={l} {...lineProps} />
                    ))}
                  </ul>
                ) : (
                  <LineTable rows={rows} {...lineProps} />
                )}
              </div>
            </div>
            {!phone && recent.length > 0 && (
              <aside className="hidden w-72 shrink-0 overflow-y-auto border-l bg-card lg:block">
                <h3 className="sticky top-0 border-b bg-card px-4 py-3 text-base font-semibold">Kiểm gần đây</h3>
                <ul className="divide-y">
                  {recent.map((l) => {
                    const v = byId.get(l.variantId);
                    return (
                      <li key={l.variantId} className="flex gap-2 px-4 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{v?.productName ?? "—"}</div>
                          <div className="truncate text-xs text-foreground-mid">
                            {[v?.color, v?.size].filter(Boolean).join(" - ")} · {formatDateTime(l.countedAt)}
                          </div>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums">{formatCount(l.counted)}</span>
                      </li>
                    );
                  })}
                </ul>
              </aside>
            )}
          </div>
          <footer className="shrink-0 border-t bg-card px-4 py-3 md:px-6">
            {phone && recent[0] !== undefined && canCount && (
              <div className="mb-1 flex gap-2 text-xs text-foreground-mid">
                <span className="min-w-0 flex-1 truncate">
                  Kiểm gần đây:{" "}
                  {[byId.get(recent[0].variantId)?.sku, byId.get(recent[0].variantId)?.productName]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="shrink-0 font-semibold text-foreground tabular-nums">
                  {formatCount(recent[0].counted)}
                </span>
              </div>
            )}
            <dl className="flex justify-between gap-4 md:justify-end md:gap-10">
              <Sum label="Tổng thực tế" value={formatCount(d.counted)} />
              <Sum label="Thừa" value={signed(d.over)} className="text-st-green-fg" />
              <Sum label="Thiếu" value={signed(0 - d.under)} className="text-destructive" />
            </dl>
            {canApply && unsaved && (
              <p className="pt-1 text-right text-xs text-foreground-mid">Lưu xong mọi số thì mới bù trừ được.</p>
            )}
            {phone && canApply && <div className="mt-2 flex">{applyButton}</div>}
          </footer>
        </>
      )}
      {grid !== undefined && (
        <SizeGrid
          product={grid.product}
          lines={grid.lines.map((l) => ({ variantId: l.variantId, qty: String(l.counted), cost: "" }))}
          showStock
          sellable={false}
          anyStatus
          onTyping={() => {
            setTyping(true);
          }}
          onClose={() => {
            setTyping(false);
            setGrid(undefined);
          }}
          onDone={pickGrid}
        />
      )}
      {confirm !== undefined && (
        <StocktakeConfirm
          id={id}
          kind={confirm}
          onClose={() => {
            setConfirm(undefined);
          }}
          onDone={(stocktake: Stocktake, short) => {
            setConfirm(undefined);
            setShortages(short);
            qc.setQueryData(detailKey, stocktake);
            void qc.invalidateQueries({ queryKey: [TOPICS.balance] });
            void qc.invalidateQueries({ queryKey: [TOPICS.product] });
          }}
        />
      )}
      {shortages.length > 0 && (
        <ShortageDialog
          shortages={shortages}
          names={byId}
          canOrder={can("order.read")}
          onClose={() => {
            setShortages([]);
          }}
        />
      )}
      {leave.ask}
    </FullDialog>
  );
}

function Sum({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="flex flex-col md:items-end">
      <dt className="text-small font-semibold text-foreground-mid">{label}</dt>
      <dd className={cn("text-base font-semibold tabular-nums", className)}>{value}</dd>
    </div>
  );
}

/** Số chưa lưu của dòng không đang hiện, lần ghi bị từ chối. */
function Notices({
  queue,
  errors,
  unlisted,
  label,
}: {
  queue: ScanQueue;
  errors: readonly ScanItem[];
  unlisted: readonly ScanItem[];
  label: (i: ScanItem) => string;
}) {
  if (!queue.offline && errors.length === 0) return null;
  return (
    <div className="max-h-40 shrink-0 overflow-y-auto border-b">
      {queue.offline && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 bg-st-amber-bg px-4 py-2 text-st-amber-fg md:px-6"
        >
          <div className="min-w-0 flex-1">
            <span className="font-semibold">Mất kết nối: {formatCount(queue.waiting)} lần ghi chưa lưu.</span>
            {unlisted.length > 0 && (
              <div className="text-xs [overflow-wrap:anywhere]">
                {unlisted.map((i) => `${label(i)} ${pendingText(i)}`).join("; ")}
              </div>
            )}
          </div>
          <Button variant="outline" size="sm" className="max-md:h-9" onClick={queue.retry}>
            <RotateCw /> Gửi lại
          </Button>
        </div>
      )}
      {errors.map((i) => (
        <div key={i.id} role="alert" className="flex items-center gap-2 bg-st-red-bg px-4 py-2 text-st-red-fg md:px-6">
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <span className="font-semibold">
              {label(i)} {pendingText(i)}
            </span>
            : không ghi được.{" "}
            {i.errorCode === "version_conflict" ? "Người khác vừa đếm dòng này, xem số mới." : i.message}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="max-md:h-9"
            onClick={() => {
              queue.dismiss(i.id);
            }}
          >
            Đã hiểu
          </Button>
        </div>
      ))}
    </div>
  );
}

const pendingText = (i: ScanItem) => (i.set === undefined ? signed(i.by) : `số ${formatCount(i.set.counted)}`);

interface LineProps {
  byId: ReadonlyMap<string, NamedVariant>;
  pending: ReadonlyMap<string, ScanItem[]>;
  offline: boolean;
  canCount: boolean;
  queue: ScanQueue;
  onTyping: (v: boolean) => void;
}

/** Chữ dưới ô Thực tế khi dòng còn số chưa lưu. */
function Unsaved({ items, offline, retry }: { items: readonly ScanItem[]; offline: boolean; retry: () => void }) {
  if (items.length === 0) return null;
  const set = items.findLast((i) => i.set !== undefined);
  const by = items.reduce((n, i) => n + i.by, 0);
  const what = [set === undefined ? "" : pendingText(set), by === 0 ? "" : signed(by)].filter(Boolean).join(", ");
  if (!offline) return <div className="text-xs text-foreground-mid tabular-nums">Đang lưu {what}</div>;
  return (
    <div role="alert" className="text-xs text-st-amber-fg tabular-nums">
      <span className="font-semibold">Chưa lưu {what}</span>{" "}
      <Button variant="link" className="h-auto p-0 text-xs max-md:min-h-9" onClick={retry}>
        Gửi lại
      </Button>
    </div>
  );
}

function CountInput({
  line,
  name,
  items,
  queue,
  onTyping,
}: {
  line: StocktakeLine;
  name: NamedVariant | undefined;
  items: readonly ScanItem[];
  queue: ScanQueue;
  onTyping: (v: boolean) => void;
}) {
  // version lúc bắt đầu gõ: người khác đếm chen vào thì máy chủ báo, không ghi đè ngầm.
  const [draft, setDraft] = useState<{ text: string; version: number }>();
  const typed = useRef(draft);
  const edit = (next: typeof draft) => {
    typed.current = next;
    setDraft(next);
    onTyping(next !== undefined);
  };
  const sent = items.findLast((i) => i.set !== undefined)?.set?.counted;
  const commit = () => {
    const now = typed.current;
    if (now === undefined) return;
    edit(undefined);
    if (now.text === "" || (Number(now.text) === line.counted && now.version === line.version)) return;
    queue.enqueueCount(name?.sku ?? line.variantId, {
      variantId: line.variantId,
      counted: Number(now.text),
      lineVersion: now.version,
    });
  };
  // Ô biến mất khi đang gõ (bấm Back rồi "Vẫn rời", dòng sang tab khác): số vẫn vào hàng đợi, không rơi.
  const last = useRef(commit);
  useEffect(() => {
    last.current = commit;
  });
  useEffect(
    () => () => {
      last.current();
    },
    [],
  );
  return (
    <Input
      aria-label={`Thực tế ${name?.sku ?? ""}`}
      inputMode="numeric"
      placeholder="0"
      maxLength={6}
      disabled={items.length > 0}
      className="h-9 w-20 text-right font-semibold tabular-nums max-md:h-11"
      value={draft?.text ?? String(sent ?? line.counted)}
      onChange={(e) => {
        const text = e.target.value.replace(/\D/gu, "");
        edit({ text, version: draft?.version ?? line.version });
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
    />
  );
}

const Delta = ({ value }: { value: number }) => (
  <span className={cn("font-semibold tabular-nums", value > 0 && "text-st-green-fg", value < 0 && "text-destructive")}>
    {signed(value)}
  </span>
);

const optionText = (v: NamedVariant | undefined) => [v?.color, v?.size].filter(Boolean).join(" - ");

function LineTable({
  rows,
  byId,
  pending,
  offline,
  canCount,
  queue,
  onTyping,
}: LineProps & { rows: readonly StocktakeLine[] }) {
  return (
    <Table className="table-fixed border-separate border-spacing-0">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="bg-inherit hover:bg-inherit [&>th]:border-b [&>th]:px-1.5 [&>th]:text-small [&>th]:font-semibold [&>th]:whitespace-normal [&>th]:text-foreground-mid">
          <TableHead className="!pl-4">Sản phẩm</TableHead>
          <TableHead className="w-16 text-right">Tồn kho</TableHead>
          <TableHead className="w-16 text-right">Đang giao</TableHead>
          <TableHead className="w-16 text-right">Trong kho</TableHead>
          <TableHead className="w-16 text-right">Tạm giữ</TableHead>
          <TableHead className="w-32 text-right">Thực tế</TableHead>
          <TableHead className="w-16 !pr-4 text-right">Lệch</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((l) => {
          const v = byId.get(l.variantId);
          const items = pending.get(l.variantId) ?? [];
          return (
            <TableRow
              key={l.variantId}
              className={cn(
                "[&>td]:border-b [&>td]:px-1.5 [&>td]:text-right [&>td]:whitespace-normal [&>td]:tabular-nums",
                items.length > 0 && offline && "bg-st-amber-bg hover:bg-st-amber-bg",
              )}
            >
              <TableCell className="!pl-4 !text-left">
                <div className="flex items-center gap-2">
                  <Thumb src={v?.image} className="max-lg:hidden" />
                  <div className="min-w-0">
                    <div className="line-clamp-2 [overflow-wrap:anywhere]">{v?.productName ?? "—"}</div>
                    <div className="text-xs [overflow-wrap:anywhere] text-foreground-mid">
                      {[optionText(v), v?.sku].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell>{formatUnits(l.onHand)}</TableCell>
              <TableCell>{formatUnits(l.inTransit)}</TableCell>
              <TableCell>{formatUnits(l.onHand - l.inTransit)}</TableCell>
              <TableCell>{formatUnits(l.held)}</TableCell>
              <TableCell>
                <div className="flex flex-col items-end">
                  {canCount ? (
                    <CountInput line={l} name={v} items={items} queue={queue} onTyping={onTyping} />
                  ) : (
                    <span className="font-semibold">{formatCount(l.counted)}</span>
                  )}
                  <Unsaved items={items} offline={offline} retry={queue.retry} />
                </div>
              </TableCell>
              <TableCell className="!pr-4">
                <Delta value={l.delta} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function PhoneLine({
  line: l,
  byId,
  pending,
  offline,
  canCount,
  queue,
  onTyping,
}: LineProps & { line: StocktakeLine }) {
  const v = byId.get(l.variantId);
  const items = pending.get(l.variantId) ?? [];
  return (
    <li className={cn("flex gap-3 p-3", items.length > 0 && offline && "bg-st-amber-bg")}>
      <Thumb src={v?.image} />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 [overflow-wrap:anywhere]">{v?.productName ?? "—"}</div>
        <div className="text-xs [overflow-wrap:anywhere] text-foreground-mid">
          {[optionText(v), v?.sku].filter(Boolean).join(" · ")}
        </div>
        <div className="text-xs text-foreground-mid tabular-nums">
          Tồn {formatUnits(l.onHand)} · Đang giao {formatUnits(l.inTransit)} · Trong kho{" "}
          {formatUnits(l.onHand - l.inTransit)} · Tạm giữ {formatUnits(l.held)}
        </div>
        <Unsaved items={items} offline={offline} retry={queue.retry} />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {canCount ? (
          <CountInput line={l} name={v} items={items} queue={queue} onTyping={onTyping} />
        ) : (
          <span className="text-base font-semibold tabular-nums">{formatCount(l.counted)}</span>
        )}
        <div className="text-xs">
          Lệch <Delta value={l.delta} />
        </div>
      </div>
    </li>
  );
}
