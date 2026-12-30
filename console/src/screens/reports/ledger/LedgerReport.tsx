// Báo cáo → Sổ kế toán (plan docs/plan/ke-toan.md việc 1): một màn cho ba sổ doanh thu S1a, S2a, S2b, đổi sổ bằng ô
// chọn. Việc 1 chạy bằng số giả (ledgerDemo.ts); Xuất dữ liệu, In báo cáo, Báo cáo đã lưu là việc 2, còn khóa.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FilePlus2, Info, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { getMe, listOrders } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { useNow } from "../../../app/useNow";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ColumnMenu,
  EmptyBlock,
  LoadingLines,
  LockedField,
  Money,
  PickField,
  TextField,
  dayText,
  orderSlots,
  vnToday,
} from "../../../shared/khung";
import { useReportAccess } from "../reportAccess";
import { ReportHead } from "../ReportFrame";
import { ReportPager, rowsBefore, useReportPage } from "../ReportPager";
import { ReportTable, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { LedgerActions } from "./LedgerActions";
import { DEMO_CHANNELS, demoLedger, demoWait, type LedgerRow } from "./ledgerDemo";
import { noteOf, periodText, type Made } from "./ledgerForm";
import { saveLedger, savedAtText, useSavedLedgers, type SavedLedger } from "./ledgerSaved";
import {
  INDUSTRIES,
  LEDGERS,
  TAX_LABEL,
  ledgerColumns,
  ledgerOf,
  ledgerPeriod,
  monthText,
  monthsBack,
  parseRate,
  rateError,
  type ColumnId,
  type Ledger,
  type TaxField,
} from "./ledgerRules";

/** Sổ, ngành và thuế suất dùng lần trước, để lần sau mở lại khỏi nhập. */
const REMEMBER = "bao-cao.so-ke-toan.nho";
const REMEMBERED = ["so", "nganh", "gtgt", "tncn"] as const;
const TAX_PARAM: Readonly<Record<TaxField, string>> = { vat: "gtgt", pit: "tncn" };
const ALL = "tat-ca";

function remembered(): URLSearchParams {
  try {
    return new URLSearchParams(localStorage.getItem(REMEMBER) ?? "");
  } catch {
    return new URLSearchParams();
  }
}

function remember(sp: URLSearchParams) {
  const keep = new URLSearchParams(REMEMBERED.flatMap((k) => (sp.has(k) ? [[k, sp.get(k) ?? ""]] : [])));
  try {
    localStorage.setItem(REMEMBER, keep.toString());
  } catch {
    // Trình duyệt chặn lưu thì lần sau nhập lại.
  }
}

function amount(value: number | undefined) {
  if (value === undefined) return null;
  return <Money value={value} {...(value < 0 ? { className: "text-destructive" } : {})} />;
}

const WIDTH: Readonly<Record<ColumnId, number>> = {
  code: 148,
  date: 116,
  channel: 120,
  note: 240,
  amount: 148,
  vat: 132,
  pit: 132,
};

function LedgerPicker({ ledger, onPick }: { ledger: Ledger; onPick: (id: string) => void }) {
  return (
    <Field className="col-span-2 gap-1.5">
      <FieldLabel>Sổ</FieldLabel>
      <Select value={ledger.id} onValueChange={onPick}>
        <SelectTrigger aria-label="Sổ" className="w-full data-[size=default]:h-9">
          <SelectValue placeholder="Chọn sổ">
            {ledger.code} · {ledger.name}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {LEDGERS.map((l) => (
            <SelectItem key={l.id} value={l.id} disabled={l.missing !== undefined} className="py-2">
              <span className="flex flex-col">
                <span className="flex items-center gap-1.5 font-medium">
                  {l.code} · {l.name}
                  {l.missing !== undefined && <Lock aria-label="Đang khóa" className="size-3.5" />}
                </span>
                <span className="text-xs text-foreground-mid">
                  {l.missing === undefined ? `Dùng khi: ${l.when}` : `Còn thiếu: ${l.missing}`}
                </span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function LedgerTable({ made, canOpen, actions }: { made: Made; canOpen: boolean; actions: React.ReactNode }) {
  const { ledger, result } = made;
  const [sp] = useSearchParams();
  const slots = orderSlots();
  const page = useReportPage([made.key], "50");
  const first = rowsBefore(page);
  const rows = result.rows.slice(first, first + Number(page.size));
  const linkTo = (id: string) => {
    const next = new URLSearchParams(sp);
    next.set("don", id);
    next.delete("tab");
    return `?${next.toString()}`;
  };
  const codeCell = (r: LedgerRow) =>
    r.orderId !== undefined && canOpen && slots !== undefined ? (
      <Link to={linkTo(r.orderId)} replace className="font-semibold text-primary-strong hover:underline">
        {r.code}
      </Link>
    ) : (
      <span className="font-semibold">{r.code}</span>
    );
  const cells: Readonly<Record<ColumnId, (r: LedgerRow) => React.ReactNode>> = {
    code: codeCell,
    date: (r) => dayText(r.date),
    channel: (r) => r.channel,
    note: noteOf,
    amount: (r) => amount(r.amount),
    vat: (r) => amount(r.vat),
    pit: (r) => amount(r.pit),
  };
  const specs = ledgerColumns(ledger).map((c): TableColumn<LedgerRow, ColumnId> => {
    const money = c.id === "amount" || c.id === "vat" || c.id === "pit";
    return {
      ...c,
      width: WIDTH[c.id],
      cell: cells[c.id],
      ...(money ? { align: "right" as const } : {}),
      ...(c.id === "code" ? { locked: true, pin: "start" as const } : {}),
      ...(c.id === "note" ? { locked: true, flex: true } : {}),
      ...(c.id === "amount" ? { locked: true } : {}),
    };
  });
  const columns = useReportColumns(`bao-cao.so-ke-toan.${ledger.id}`, specs);
  const total: SummaryRow<ColumnId> = {
    key: "total",
    cells: {
      code: "Tổng trong kỳ",
      amount: amount(result.total.amount),
      vat: amount(result.total.vat),
      pit: amount(result.total.pit),
    },
  };
  const pager = <ReportPager p={page} shown={rows.length} total={result.rows.length} />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        <div className="ml-auto max-md:hidden">
          <ColumnMenu c={columns} />
        </div>
      </div>
      <div className="max-md:hidden">
        <ReportTable c={columns} specs={specs} rows={rows} rowKey={(r) => r.key} bottom={[total]} footer={pager} />
      </div>
      {/* Điện thoại: mỗi chứng từ một thẻ, dòng tổng dính đáy. */}
      <div className="flex flex-col gap-2 md:hidden">
        {rows.map((r) => (
          <Card key={r.key} className="gap-1 px-3 py-2.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              {codeCell(r)}
              <span className="font-semibold">{amount(r.amount)}</span>
            </div>
            <div className="text-xs text-foreground-mid tabular-nums">
              {dayText(r.date)} · {r.channel} · {r.kind === "return" ? "Khách trả hàng" : "Bán hàng"}
            </div>
            {ledger.taxes.length > 0 && (
              <div className="flex flex-wrap gap-x-4 text-xs text-foreground-mid">
                {ledger.taxes.map((t) => (
                  <span key={t}>
                    {TAX_LABEL[t]}: {amount(r[t])}
                  </span>
                ))}
              </div>
            )}
          </Card>
        ))}
        <Card className="gap-0 overflow-hidden py-0">{pager}</Card>
        <Card className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 gap-1 border-input px-3 py-2.5 shadow-md">
          <div className="flex items-baseline justify-between gap-3 text-sm font-semibold">
            Tổng trong kỳ {amount(result.total.amount)}
          </div>
          {ledger.taxes.map((t) => (
            <div key={t} className="flex items-baseline justify-between gap-3 text-xs text-foreground-mid">
              {TAX_LABEL[t]} <span className="font-semibold text-foreground">{amount(result.total[t])}</span>
            </div>
          ))}
        </Card>
      </div>
      {slots !== undefined && canOpen && (
        <slots.Peek ids={rows.flatMap((r) => (r.orderId === undefined ? [] : [r.orderId]))} />
      )}
    </>
  );
}

const KEPT = ["so", "tu", "den", "kenh", "nganh", "gtgt", "tncn", "mau"] as const;

/** Bộ lọc đọc từ đường link: dùng cho màn, và để tạo lại một sổ đã lưu. */
function readFilters(sp: URLSearchParams, today: string) {
  const ledger = ledgerOf(sp.get("so"));
  const period = ledgerPeriod(sp.get("tu"), sp.get("den"), today);
  const channel = DEMO_CHANNELS.find((c) => c.id === sp.get("kenh"));
  const industry = INDUSTRIES.find((i) => i.id === sp.get("nganh"));
  const rateText = (t: TaxField) => sp.get(TAX_PARAM[t]) ?? "";
  const taxes = ledger.taxes;
  const industryError = taxes.length > 0 && industry === undefined ? "Chọn nhóm ngành nghề của hộ" : undefined;
  return {
    ledger,
    period,
    channel,
    industry,
    rateText,
    industryError,
    invalid: industryError !== undefined || taxes.some((t) => rateError(t, rateText(t)) !== undefined),
    sample: sp.get("mau"),
    viewKey: [
      ledger.id,
      period.from,
      period.to,
      channel?.id ?? "",
      ...(taxes.length > 0 ? [industry?.id ?? ""] : []),
      ...taxes.map(rateText),
      sp.get("mau") ?? "",
    ].join("|"),
    params: new URLSearchParams(KEPT.flatMap((k) => (sp.has(k) ? [[k, sp.get(k) ?? ""]] : []))).toString(),
  };
}

function SavedList({ items, onOpen }: { items: readonly SavedLedger[]; onOpen: (id: string) => void }) {
  if (items.length === 0) {
    return (
      <Card className="p-4">
        <EmptyBlock
          title="Chưa lưu sổ nào"
          text="Tạo sổ ở tab Bộ lọc rồi bấm Lưu sổ. Sổ đã lưu giữ nguyên số lúc lưu."
        />
      </Card>
    );
  }
  return (
    <Card className="gap-0 divide-y overflow-hidden py-0">
      {items.map((s) => (
        <Button
          key={s.id}
          variant="ghost"
          className="h-auto justify-start gap-3 rounded-none px-4 py-3 text-left whitespace-normal"
          onClick={() => {
            onOpen(s.id);
          }}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-semibold">
              {s.made.ledger.code} · {s.made.ledger.name}
            </span>
            <span className="text-xs font-normal text-foreground-mid tabular-nums">
              {periodText(s.made.from, s.made.to)} · {s.savedBy} lưu lúc {savedAtText(s.savedAt)}
            </span>
          </span>
          <Money value={s.made.result.total.amount} className="text-sm font-semibold" />
          <ChevronRight className="text-muted-foreground" aria-hidden />
        </Button>
      ))}
    </Card>
  );
}

export function LedgerReport() {
  const [sp, setSp] = useSearchParams();
  const today = vnToday(new Date(useNow()));
  const access = useReportAccess();
  const canOpen = access.can("order.read");
  const [made, setMade] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const [pressed, setPressed] = useState(false);

  // Mở màn không kèm sổ nào trên đường link: lấy lại sổ, ngành, thuế suất dùng lần trước.
  useEffect(() => {
    if (sp.has("so")) return;
    const old = remembered();
    if (old.size === 0) return;
    const next = new URLSearchParams(sp);
    for (const [k, v] of old) if (!next.has(k)) next.set(k, v);
    setSp(next, { replace: true });
    // Chỉ chạy lúc mở màn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const f = readFilters(sp, today);
  const { ledger, period, channel, industry, rateText, industryError } = f;
  const tab = sp.get("tab") === "da-luu" ? "saved" : "filter";
  const savedItems = useSavedLedgers();
  const viewing = savedItems.find((x) => x.id === sp.get("xem"));
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const set = (values: Readonly<Record<string, string>>) => {
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(values)) {
          if (v === "") next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };

  // Đơn có thật của dữ liệu giả, để bấm số hiệu mở được popup đơn.
  const known = useQuery({
    queryKey: queryKey("order.changed", "list", { limit: 20 }),
    queryFn: () => unwrap(listOrders({ query: { limit: 20 } })),
    enabled: canOpen,
  });

  const taxes = ledger.taxes;
  const stale = made !== null && made.key !== f.viewKey;

  /** Tạo sổ theo bộ lọc `from` (mặc định: bộ lọc đang hiện). */
  const create = async (from = f, link = sp) => {
    setPressed(true);
    if (from.invalid || busy) return;
    setBusy(true);
    await demoWait();
    const rates: Partial<Record<TaxField, number>> = {};
    for (const t of from.ledger.taxes) rates[t] = parseRate(from.rateText(t)) ?? 0;
    const result = demoLedger({
      from: from.period.from,
      to: from.period.to,
      channel: from.channel?.name ?? "",
      rates,
      today,
      sample: from.sample,
      known: (known.data?.items ?? []).map((o) => ({
        id: o.id,
        code: o.code,
        isReturn: o.kind === "customer_return",
      })),
    });
    remember(link);
    setMade({
      key: from.viewKey,
      ledger: from.ledger,
      result,
      from: from.period.from,
      to: from.period.to,
      industry: from.ledger.taxes.length > 0 ? (from.industry?.name ?? "") : "",
      rates,
      params: from.params,
    });
    setBusy(false);
    setPressed(false);
  };

  const save = (m: Made) => {
    const who = me.data?.displayName ?? me.data?.email ?? "";
    const item = saveLedger(m, who === "" ? "Bạn" : who, Date.now());
    toast.success("Đã lưu sổ", {
      description: `${m.ledger.code} · ${periodText(m.from, m.to)}, số liệu lúc ${savedAtText(item.savedAt)}`,
      action: {
        label: "Xem",
        onClick: () => {
          set({ tab: "da-luu", xem: item.id });
        },
      },
    });
  };

  /** Tính lại sổ đã lưu bằng đúng bộ lọc cũ, để so với số lúc lưu. */
  const recreate = (s: SavedLedger) => {
    const next = new URLSearchParams(s.made.params);
    setSp(next, { replace: true });
    void create(readFilters(next, today), next);
  };

  const monthOptions = monthsBack(today, 24).map((m) => ({ id: m, name: `Tháng ${monthText(m)}` }));
  const fromOptions = monthOptions.filter((m) => m.id <= period.to);

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:px-6 md:pt-5">
      <ReportHead
        title="Sổ kế toán"
        sub="Theo Thông tư 152/2025/TT-BTC, sổ của hộ kinh doanh"
        actions={
          tab === "filter" && (
            <Button size="lg" disabled={busy} onClick={() => void create()} className="max-md:h-11 max-md:w-full">
              {busy ? <Spinner /> : made === null ? <FilePlus2 /> : <RefreshCw />}
              Tạo sổ
            </Button>
          )
        }
      />

      <Alert>
        <Info />
        <AlertDescription>Số liệu mẫu để xem màn, chưa phải số thật của shop. Không dùng để kê khai.</AlertDescription>
      </Alert>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          set({ tab: v === "saved" ? "da-luu" : "", xem: "" });
        }}
      >
        <div className="no-scrollbar overflow-x-auto border-b">
          <TabsList variant="line" aria-label="Sổ đang tạo hay sổ đã lưu" className="h-11 min-w-max justify-start">
            <TabsTrigger value="filter" className="flex-none px-3 after:bg-primary data-active:text-primary-strong">
              Bộ lọc
            </TabsTrigger>
            <TabsTrigger
              value="saved"
              className="flex-none gap-1.5 px-3 after:bg-primary data-active:text-primary-strong"
            >
              Báo cáo đã lưu <span className="tabular-nums">{savedItems.length}</span>
            </TabsTrigger>
          </TabsList>
        </div>
      </Tabs>

      {tab === "saved" ? (
        viewing === undefined ? (
          <SavedList
            items={savedItems}
            onOpen={(id) => {
              set({ xem: id });
            }}
          />
        ) : (
          <>
            <Alert>
              <Info />
              <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="mr-auto">
                  {viewing.made.ledger.code} · {periodText(viewing.made.from, viewing.made.to)}. Số liệu lúc{" "}
                  {savedAtText(viewing.savedAt)}, {viewing.savedBy} lưu. Đơn đổi sau giờ này không có trong sổ.
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    set({ xem: "" });
                  }}
                >
                  <ChevronLeft /> Sổ đã lưu
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    recreate(viewing);
                  }}
                >
                  <RefreshCw /> Tạo lại
                </Button>
              </AlertDescription>
            </Alert>
            <LedgerTable
              key={viewing.id}
              made={viewing.made}
              canOpen={canOpen}
              actions={<LedgerActions made={viewing.made} disabled={false} />}
            />
          </>
        )
      ) : (
        <>
          <Card className="grid grid-cols-2 gap-x-3 gap-y-4 p-4 lg:grid-cols-4">
            <LedgerPicker
              ledger={ledger}
              onPick={(id) => {
                set({ so: id });
              }}
            />
            <PickField
              label="Từ tháng"
              empty="Chọn tháng"
              value={period.from}
              options={fromOptions}
              disabled={busy}
              onChange={(v) => {
                set({ tu: v, den: period.to });
              }}
            />
            <PickField
              label="Đến tháng"
              empty="Chọn tháng"
              value={period.to}
              options={monthOptions}
              disabled={busy}
              onChange={(v) => {
                set({ den: v, tu: period.from <= v ? period.from : v });
              }}
            />
            <LockedField label="Cửa hàng" text="ELIMAZ" />
            <PickField
              label="Kênh bán"
              empty="Chọn kênh bán"
              value={channel?.id ?? ALL}
              options={[{ id: ALL, name: "Tất cả kênh bán" }, ...DEMO_CHANNELS]}
              disabled={busy}
              onChange={(v) => {
                set({ kenh: v === ALL ? "" : v });
              }}
            />
            {taxes.length > 0 && (
              <div className="col-span-2 flex flex-col gap-1.5 lg:col-span-1">
                <PickField
                  label="Nhóm ngành nghề"
                  empty="Chọn nhóm ngành nghề"
                  value={industry?.id ?? ""}
                  options={INDUSTRIES}
                  disabled={busy}
                  onChange={(v) => {
                    set({ nganh: v });
                  }}
                />
                {pressed && industryError !== undefined && <p className="text-sm text-destructive">{industryError}</p>}
              </div>
            )}
            {taxes.map((t) => {
              const text = rateText(t);
              return (
                <TextField
                  key={t}
                  id={`thue-${t}`}
                  label={`${TAX_LABEL[t]} (%)`}
                  placeholder="VD: 1"
                  inputMode="decimal"
                  value={text}
                  disabled={busy}
                  error={pressed || text !== "" ? rateError(t, text) : undefined}
                  onChange={(e) => {
                    set({ [TAX_PARAM[t]]: e.target.value });
                  }}
                />
              );
            })}
          </Card>

          {stale && !busy && (
            <Alert>
              <Info />
              <AlertDescription>Bộ lọc đã đổi, bấm Tạo sổ để tính lại.</AlertDescription>
            </Alert>
          )}

          {busy ? (
            <Card className="gap-3 p-4">
              <p className="flex items-center gap-2 text-sm text-foreground-mid">
                <Spinner /> Đang tính sổ…
              </p>
              <LoadingLines n={8} />
            </Card>
          ) : made === null ? (
            <Card className="p-4">
              <EmptyBlock
                icon={FilePlus2}
                title="Chưa tạo sổ"
                text="Chọn sổ, kỳ và thuế suất rồi bấm Tạo sổ."
                action={
                  <Button variant="outline" onClick={() => void create()}>
                    Tạo sổ
                  </Button>
                }
              />
            </Card>
          ) : made.result.rows.length === 0 ? (
            <Card className={stale ? "p-4 opacity-50" : "p-4"}>
              <EmptyBlock
                title="Kỳ này chưa có doanh thu"
                text="Không có đơn giao thành công hay hàng trả lại trong kỳ."
              />
            </Card>
          ) : (
            <div className={stale ? "flex flex-col gap-4 opacity-50" : "flex flex-col gap-4"} aria-disabled={stale}>
              <LedgerTable
                key={made.key}
                made={made}
                canOpen={canOpen}
                actions={
                  <LedgerActions
                    made={made}
                    disabled={stale}
                    onSave={() => {
                      save(made);
                    }}
                  />
                }
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
