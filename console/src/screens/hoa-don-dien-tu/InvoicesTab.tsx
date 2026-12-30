// Tab Hóa đơn của Hóa đơn điện tử (plan việc 7, 8): sáu tab trạng thái, lọc, bảng, nút Thao tác cho các dòng đã tích.
// Còn dòng Đang phát hành thì danh sách và số đếm tự đọc lại (pollMs); phát hành trả 202, kết quả về sau.
import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Eye, FileDown, FileText, RefreshCw, RotateCw, Send, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import type { Invoice } from "../../api";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  CodeLink,
  ColumnMenu,
  ColumnRows,
  ColumnTable,
  EmptyBlock,
  FilterSelect,
  ListBody,
  ListPager,
  ListTabs,
  LockedItem,
  LockedSection,
  Money,
  MoreFilters,
  PickAll,
  Popup,
  PopupFooter,
  RANGE_TEXT,
  RowMenuTrigger,
  SIZES,
  SearchBox,
  StatusBadge,
  TickBox,
  columnHeads,
  displayPhone,
  failToast,
  formatDateTime,
  patchParams,
  sizeParam,
  useColumns,
  useDebounced,
  usePerms,
  usePickedCursors,
  vnMidnight,
  type ColumnSpec,
  type Range,
} from "../../shared/khung";
import {
  ACTIONS,
  ACTION_TEXT,
  DAY_RANGES,
  INVOICE_PERM,
  REASONS,
  STATUS_HUE,
  STATUS_TEXT,
  TABS,
  asRange,
  bulkActs,
  bulkInvoices,
  bulkSummary,
  dayFilters,
  invoiceCountsQuery,
  invoiceFile,
  invoicesQuery,
  pollMs,
  reloadEntity,
  reloadInvoices,
  type InvoiceAct,
  type InvoiceTab,
} from "../../shared/invoice";
import { saveFile } from "../../shared/saveFile";
import { InvoiceDialog } from "./InvoiceDialog";

type Col = "pick" | "ref" | "channel" | "buyer" | "lines" | "total" | "action" | "status" | "number" | "error" | "menu";
const COLUMNS: readonly ColumnSpec<Col>[] = [
  { id: "pick", label: "Chọn", width: 44, fixed: true, locked: true },
  { id: "ref", label: "Mã tham chiếu", width: 136, locked: true },
  { id: "channel", label: "Kênh bán", width: 96 },
  { id: "buyer", label: "Khách hàng", width: 200 },
  { id: "lines", label: "Sản phẩm", width: 260, flex: true, locked: true },
  { id: "total", label: "Tổng tiền", width: 120 },
  { id: "action", label: "Hành động", width: 108 },
  { id: "status", label: "Trạng thái", width: 156, locked: true },
  { id: "number", label: "Số hóa đơn", width: 168 },
  { id: "error", label: "Lỗi", width: 220 },
  { id: "menu", label: "Thao tác", width: 56, locked: true, pin: "end" },
];
const ALIGN: Partial<Record<Col, string>> = { total: "text-right" };

const BULK = {
  refresh: { text: "Cập nhật thông tin", icon: RefreshCw, fail: "Chưa hỏi được hãng" },
  issue: { text: "Phát hành hóa đơn điện tử", icon: Send, fail: "Chưa phát hành được" },
  rebuild: { text: "Tạo lại hóa đơn điện tử", icon: RotateCw, fail: "Chưa tạo lại được hóa đơn" },
  remove: { text: "Xóa hóa đơn", icon: Trash2, fail: "Chưa xóa được hóa đơn" },
} as const;

/** Sau một lệnh: đọc lại nhanh chừng này lâu. */
const FAST_MS = 120_000;
const WATCH_MS = 20_000;

/** Mốc tự đọc lại sau một lệnh: phát hành và cập nhật có kết quả về sau nên canh thêm một lúc. */
function watchAfter(what: InvoiceAct) {
  const now = Date.now();
  return { fastUntil: now + FAST_MS, watchUntil: what === "issue" || what === "refresh" ? now + WATCH_MS : 0 };
}

const dayOptions = (label: string) => DAY_RANGES.map((r) => ({ id: r, label: `${label}: ${RANGE_TEXT[r]}` }));

export function InvoicesTab() {
  const qc = useQueryClient();
  const { can } = usePerms();
  const [sp, setSp] = useSearchParams();
  const phone = useIsMobile();
  const today = vnMidnight(useNow(), 0);
  const tab: InvoiceTab = TABS.find((t) => t.key === sp.get("tab"))?.key ?? "all";
  const reason = REASONS.find((r) => r.id === sp.get("ly-do"))?.id;
  const action = ACTIONS.find((a) => a.id === sp.get("hanh-dong"))?.id;
  const ref = sp.get("ma") ?? "";
  const number = sp.get("so") ?? "";
  const days: { sold: Range; created: Range; issued: Range } = {
    sold: asRange(sp.get("ban"), "all"),
    // Plan việc 7: Ngày tạo mặc định 30 ngày.
    created: asRange(sp.get("tao"), "30d"),
    issued: asRange(sp.get("xuat"), "all"),
  };
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const openId = sp.get("hd");
  const columns = useColumns("crm.hoa-don.danh-sach", COLUMNS, tab === "issued" ? ["error"] : ["number"]);
  const [asking, setAsking] = useState<{ what: "issue" | "remove"; ids: readonly string[] }>();
  const [downloading, setDownloading] = useState<string>();
  const [watch, setWatch] = useState(() => ({ fastUntil: Date.now() + FAST_MS, watchUntil: 0 }));

  const refQ = useDebounced(ref.trim());
  const numberQ = useDebounced(number.trim());
  const filter = {
    tab,
    ...(refQ === "" ? {} : { ref: refQ }),
    ...(numberQ === "" ? {} : { number: numberQ }),
    ...(reason === undefined ? {} : { reason }),
    ...(action === undefined ? {} : { action }),
    ...dayFilters(days, today),
    limit: Number(size),
  };
  const pages = usePickedCursors(filter);
  const list = useQuery({
    ...invoicesQuery({ ...filter, ...(pages.cursor === undefined ? {} : { cursor: pages.cursor }) }),
    placeholderData: keepPreviousData,
    refetchInterval: (q) =>
      pollMs({ issuing: q.state.data?.items.some((i) => i.status === "issuing") ?? false, now: Date.now(), ...watch }),
  });
  const counts = useQuery({
    ...invoiceCountsQuery,
    refetchInterval: (q) => pollMs({ issuing: (q.state.data?.issuing ?? 0) > 0, now: Date.now(), ...watch }),
  });
  const act = useWriteAction(bulkInvoices);
  const busy = act.pending;

  const rows = list.data?.items ?? [];
  const issuing = (counts.data?.issuing ?? 0) > 0;
  // Hết dòng Đang phát hành: hãng có thể vừa báo không nhận tài khoản, pháp nhân đổi trạng thái (tab Cài đặt đọc lại).
  useEffect(() => {
    if (!issuing) void reloadEntity(qc);
  }, [issuing, qc]);

  const set = (patch: Record<string, string>) => {
    setSp(patchParams(sp, patch), { replace: true });
  };
  const picked = rows.filter((i) => pages.picked.has(i.id)).map((i) => i.id);
  const acts = bulkActs(can);
  const filtered = tab !== "all" || refQ !== "" || numberQ !== "" || reason !== undefined || action !== undefined;

  const run = async (what: InvoiceAct, ids: readonly string[]) => {
    const r = await act.run({ what, ids: [...ids] });
    setAsking(undefined);
    if (!r.ok) {
      failToast(BULK[what].fail, r.error);
      return;
    }
    pages.pick(new Set());
    const s = bulkSummary(what, r.data);
    toast[s.tone](s.title, s.description === undefined ? {} : { description: s.description, duration: 10_000 });
    setWatch(watchAfter(what));
    void reloadInvoices(qc);
  };
  const start = (what: InvoiceAct, ids: readonly string[]) => {
    if (what === "issue" || what === "remove") setAsking({ what, ids });
    else void run(what, ids);
  };
  const open = (i: Invoice) => {
    setSp(patchParams(sp, { hd: i.id }));
  };
  const download = async (i: Invoice) => {
    setDownloading(i.id);
    try {
      saveFile(await invoiceFile(i.id), `hoa-don-${i.number ?? i.ref}.pdf`);
    } catch (e) {
      // Tệp do hãng dựng, CRM không che được SĐT trong tệp: người không có quyền xem SĐT bị máy chủ chặn (403).
      failToast(
        "Chưa tải được hóa đơn",
        e instanceof ApiError && e.status === 403
          ? "Hóa đơn này có số điện thoại người mua. Cần quyền xem số điện thoại khách mới tải được."
          : e,
      );
    } finally {
      setDownloading(undefined);
    }
  };

  const tick = (i: Invoice) => (
    <TickBox
      label={`Chọn ${i.ref}`}
      checked={pages.picked.has(i.id)}
      disabled={busy}
      onChange={(on) => {
        pages.toggle(i.id, on);
      }}
    />
  );
  const status = (i: Invoice) => <StatusBadge hue={STATUS_HUE[i.status]}>{STATUS_TEXT[i.status]}</StatusBadge>;
  const buyer = (i: Invoice) => (
    <div className="min-w-0">
      <div className="truncate font-semibold" title={i.buyer.name}>
        {i.buyer.name === "" ? "–" : i.buyer.name}
      </div>
      {i.buyer.phone !== "" && (
        <div className="text-xs text-foreground-mid tabular-nums">{displayPhone(i.buyer.phone)}</div>
      )}
    </div>
  );
  const lines = (i: Invoice) => (
    <ul className="flex flex-col gap-0.5">
      {i.lines.slice(0, 3).map((l) => (
        <li key={l.lineNo} className="flex gap-2">
          <span className="line-clamp-1 min-w-0 flex-1 break-words">{l.name}</span>
          <span className="shrink-0 text-foreground-mid tabular-nums">
            {l.qty} × <Money value={l.unitPrice} />
          </span>
        </li>
      ))}
      {i.lines.length > 3 && <li className="text-xs text-foreground-mid">và {i.lines.length - 3} dòng nữa</li>}
    </ul>
  );
  const menu = (i: Invoice) => (
    <DropdownMenu>
      <RowMenuTrigger code={i.ref} />
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem
          onSelect={() => {
            open(i);
          }}
        >
          <Eye /> Xem trước
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={i.status !== "issued" || downloading !== undefined}
          onSelect={() => void download(i)}
        >
          <FileDown /> Tải hóa đơn
        </DropdownMenuItem>
        {can(INVOICE_PERM.remove) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={busy || (i.status !== "draft" && i.status !== "todo")}
              onSelect={() => {
                start("remove", [i.id]);
              }}
            >
              <Trash2 /> Xóa hóa đơn
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const cell = (c: Col, i: Invoice) => {
    switch (c) {
      case "pick":
        return tick(i);
      case "ref":
        return (
          <div>
            <CodeLink
              code={i.ref}
              onOpen={() => {
                open(i);
              }}
            />
            <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(i.soldAt)}</div>
          </div>
        );
      case "channel":
        return "Đơn hàng";
      case "buyer":
        return buyer(i);
      case "lines":
        return lines(i);
      case "total":
        return <Money value={i.total} className="font-semibold" />;
      case "action":
        return ACTION_TEXT[i.action];
      case "status":
        return status(i);
      case "number":
        return i.number === undefined ? (
          <span className="text-foreground-mid">–</span>
        ) : (
          <div className="tabular-nums">
            <div className="font-semibold">{i.number}</div>
            <div className="text-xs break-all text-foreground-mid">{i.taxAuthCode}</div>
          </div>
        );
      case "error":
        return i.error === undefined ? null : (
          <span className="line-clamp-2 text-st-red-fg" title={i.error}>
            {i.error}
          </span>
        );
      case "menu":
        return menu(i);
    }
  };

  const dayFilter = (label: string, param: string, value: Range, fallback: Range) => (
    <FilterSelect
      label={label}
      value={value === "all" ? "" : value}
      options={dayOptions(label)}
      onChange={(v) => {
        const next = v === "" ? "all" : v;
        set({ [param]: next === fallback ? "" : next });
      }}
    />
  );
  const issuedFilter = dayFilter("Ngày xuất hóa đơn", "xuat", days.issued, "all");
  const filters = (
    <>
      <FilterSelect
        label="Lý do"
        value={reason ?? ""}
        options={[...REASONS, { id: "vat", label: "Sản phẩm chưa khai báo VAT", locked: true }]}
        onChange={(v) => {
          set({ "ly-do": v });
        }}
      />
      <FilterSelect
        label="Hành động"
        value={action ?? ""}
        options={[...ACTIONS, { id: "replace", label: "Thay thế", locked: true }]}
        onChange={(v) => {
          set({ "hanh-dong": v });
        }}
      />
      <SearchBox
        label="Số hóa đơn"
        placeholder="Số hóa đơn"
        maxLength={20}
        className="w-full md:w-40"
        value={number}
        onChange={(v) => {
          set({ so: v });
        }}
      />
      {dayFilter("Ngày bán", "ban", days.sold, "all")}
      {dayFilter("Ngày tạo", "tao", days.created, "30d")}
    </>
  );

  return (
    <Card className="min-h-0 flex-1 gap-0 overflow-hidden py-0">
      <ListTabs
        label="Trạng thái hóa đơn"
        tabs={TABS}
        value={tab}
        counts={counts.data}
        onChange={(t) => {
          set({ tab: t === "all" ? "" : t });
        }}
      />
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchBox
          label="Mã tham chiếu"
          placeholder="Mã tham chiếu, VD: DH1010"
          maxLength={40}
          className="w-full md:w-60"
          value={ref}
          onChange={(v) => {
            set({ ma: v });
          }}
        />
        {phone ? (
          <MoreFilters phone>
            {filters}
            {issuedFilter}
          </MoreFilters>
        ) : (
          <>
            {filters}
            <MoreFilters phone={false}>{issuedFilter}</MoreFilters>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <div className="max-md:hidden">
            <ColumnMenu c={columns} />
          </div>
          {acts.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="lg" className="h-10 max-md:h-11" disabled={busy}>
                  Thao tác {picked.length > 0 && <span className="tabular-nums">({picked.length})</span>}{" "}
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                {acts.map((what) => {
                  const Icon = BULK[what].icon;
                  return (
                    <DropdownMenuItem
                      key={what}
                      variant={what === "remove" ? "destructive" : "default"}
                      disabled={picked.length === 0}
                      onSelect={() => {
                        start(what, picked);
                      }}
                    >
                      <Icon /> {BULK[what].text}
                    </DropdownMenuItem>
                  );
                })}
                <DropdownMenuSeparator />
                <LockedSection items={["Xuất dữ liệu", "Tạo lại hóa đơn không khớp VAT - 2027"]} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {acts.length === 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="lg" variant="outline" className="h-10 max-md:h-11">
                  Thao tác <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <LockedItem text="Xuất dữ liệu" />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {acts.length > 0 && picked.length === 0 && rows.length > 0 && (
        <p className="border-b bg-muted px-4 py-1.5 text-xs text-foreground-mid">
          Tích các dòng rồi bấm Thao tác để phát hành, tạo lại, xóa nhiều hóa đơn một lượt.
        </p>
      )}
      <ListBody
        list={list}
        what="danh sách hóa đơn"
        at={pages.key + (pages.cursor ?? "")}
        empty={
          rows.length > 0 ? null : filtered || pages.cursors.length > 0 ? (
            <EmptyBlock title="Không có hóa đơn nào ở đây" text="Thử tab khác hoặc bỏ bớt ô lọc." />
          ) : (
            <EmptyBlock
              icon={FileText}
              title="Chưa có hóa đơn nào"
              text="Đơn hàng Thành công sẽ tự tạo hóa đơn nháp ở đây. Ô Ngày tạo đang lọc 30 ngày qua."
            />
          )
        }
      >
        {phone ? (
          <ul className="divide-y divide-input">
            {rows.map((i) => (
              <li key={i.id} className="flex gap-1 py-3 pr-1 pl-2">
                <div className="size-11 shrink-0">{tick(i)}</div>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <CodeLink
                      code={i.ref}
                      onOpen={() => {
                        open(i);
                      }}
                    />
                    {status(i)}
                    <Money value={i.total} className="ml-auto font-semibold" />
                  </div>
                  {buyer(i)}
                  {lines(i)}
                  {i.number !== undefined && (
                    <div className="text-xs text-foreground-mid tabular-nums">Số {i.number}</div>
                  )}
                  {i.error !== undefined && <div className="text-xs text-st-red-fg">{i.error}</div>}
                </div>
                {menu(i)}
              </li>
            ))}
          </ul>
        ) : (
          <ColumnTable
            measure={columns.measure}
            width={columns.total}
            head={columnHeads(columns.shown, ALIGN, (c) =>
              c.id === "pick" ? (
                <PickAll
                  picked={picked.length}
                  total={rows.length}
                  onPickAll={(on) => {
                    pages.pick(new Set(on ? rows.map((i) => i.id) : []));
                  }}
                />
              ) : c.id === "menu" ? (
                <span className="sr-only">{c.label}</span>
              ) : (
                c.label
              ),
            )}
          >
            <ColumnRows rows={rows} shown={columns.shown} align={ALIGN} cell={cell} />
          </ColumnTable>
        )}
      </ListBody>
      <ListPager
        list={list}
        pages={pages}
        size={size}
        onSize={(v) => {
          set(sizeParam(v));
        }}
      />

      {asking !== undefined && (
        <Popup
          icon={asking.what === "issue" ? Send : Trash2}
          tone={asking.what === "issue" ? "warning" : "danger"}
          title={
            asking.what === "issue"
              ? `Phát hành ${String(asking.ids.length)} hóa đơn?`
              : `Xóa ${String(asking.ids.length)} hóa đơn?`
          }
          text={
            asking.what === "issue"
              ? "Phát hành rồi không sửa, không xóa được. Hóa đơn gửi sang hãng và cơ quan thuế."
              : "Chỉ xóa được hóa đơn nháp và hóa đơn cần xử lý."
          }
          busy={busy}
          onClose={() => {
            setAsking(undefined);
          }}
        >
          <PopupFooter
            cancel="Quay lại"
            confirm={asking.what === "issue" ? "Phát hành" : "Xóa hóa đơn"}
            danger={asking.what === "remove"}
            busy={busy}
            focusCancel
            onCancel={() => {
              setAsking(undefined);
            }}
            onConfirm={() => void run(asking.what, asking.ids)}
          />
        </Popup>
      )}
      {openId !== null && openId !== "" && (
        <InvoiceDialog
          id={openId}
          busy={busy}
          downloading={downloading === openId}
          watch={watch}
          onAct={(what, i) => {
            start(what, [i.id]);
          }}
          onDownload={(i) => void download(i)}
          onRelated={(orderCode) => {
            setSp(patchParams(sp, { hd: "", ma: orderCode, tab: "", tao: "all" }));
          }}
          onClose={() => {
            setSp(patchParams(sp, { hd: "" }));
          }}
        />
      )}
    </Card>
  );
}
