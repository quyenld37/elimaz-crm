// Tab Hóa đơn của Hóa đơn điện tử (plan việc 7, 8): sáu tab trạng thái, lọc, bảng, nút Thao tác cho các dòng đã tích.
import { useState } from "react";
import { ChevronDown, Eye, FileDown, FileText, RefreshCw, RotateCw, Send, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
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
  ListTabs,
  LockedItems,
  LockedSection,
  Money,
  MoreFilters,
  Popup,
  PopupFooter,
  RowMenuTrigger,
  SearchBox,
  StatusBadge,
  TickBox,
  columnHeads,
  displayPhone,
  formatDateTime,
  patchParams,
  useColumns,
  type ColumnSpec,
} from "../../shared/khung";
import { InvoiceDialog, STATUS_HUE } from "./InvoiceDialog";
import {
  ACTIONS,
  REASONS,
  STATUS_TEXT,
  TABS,
  demo,
  demoWait,
  useInvoiceDemo,
  type Invoice,
  type InvoiceStatus,
} from "../../shared/invoiceDemo";

type Tab = (typeof TABS)[number]["key"];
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

const ACTION_TEXT: Readonly<Record<Invoice["action"], string>> = {
  draft: "Nháp",
  issue: "Phát hành",
  adjust: "Điều chỉnh",
};

type Bulk = "issue" | "rebuild" | "refresh" | "remove";
const BULK_DONE: Readonly<Record<Exclude<Bulk, "refresh">, string>> = {
  issue: "Đã gửi phát hành",
  rebuild: "Đã tạo lại",
  remove: "Đã xóa",
};

export function InvoicesTab() {
  const { invoices } = useInvoiceDemo();
  const [sp, setSp] = useSearchParams();
  const phone = useIsMobile();
  const tab: Tab = TABS.find((t) => t.key === sp.get("tab"))?.key ?? "all";
  const reason = sp.get("ly-do") ?? "";
  const action = sp.get("hanh-dong") ?? "";
  const openId = sp.get("hd");
  const columns = useColumns("crm.hoa-don.danh-sach", COLUMNS, tab === "issued" ? ["error"] : ["number"]);
  const [ref, setRef] = useState("");
  const [number, setNumber] = useState("");
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [asking, setAsking] = useState<{ what: "issue" | "remove"; ids: readonly string[] }>();
  const [busy, setBusy] = useState(false);

  const set = (patch: Record<string, string>) => {
    setSp(patchParams(sp, patch), { replace: true });
    setPicked([]);
  };
  const count = (s: InvoiceStatus) => invoices.filter((x) => x.status === s).length;
  const counts: Record<Tab, number> = {
    all: invoices.length,
    todo: count("todo"),
    draft: count("draft"),
    issuing: count("issuing"),
    issued: count("issued"),
    skipped: count("skipped"),
  };
  const rows = invoices.filter(
    (i) =>
      (tab === "all" || i.status === tab) &&
      (reason === "" || i.reason === reason) &&
      (action === "" || i.action === action) &&
      i.ref.toLowerCase().includes(ref.trim().toLowerCase()) &&
      (i.number ?? "").includes(number.trim()),
  );
  const shownPicked = picked.filter((id) => rows.some((i) => i.id === id));
  const opened = invoices.find((i) => i.id === openId);

  const run = async (what: Bulk, ids: readonly string[]) => {
    setBusy(true);
    await demoWait(what === "refresh" ? 900 : 500);
    setBusy(false);
    setAsking(undefined);
    setPicked([]);
    if (what === "refresh") {
      demo.refresh(ids);
      toast.success(`Đã cập nhật ${String(ids.length)} hóa đơn từ hãng`);
      return;
    }
    const r = demo[what](ids);
    const text = `${BULK_DONE[what]} ${String(r.done)} hóa đơn`;
    if (r.skipped.length === 0) toast.success(text);
    else if (r.done === 0)
      toast.error(`Không làm được với ${r.skipped.join(", ")}`, {
        description: "Trạng thái của các hóa đơn này không cho thao tác đó.",
      });
    else toast.warning(`${text}, bỏ qua ${String(r.skipped.length)}`, { description: r.skipped.join(", ") });
  };
  const start = (what: Bulk, ids: readonly string[]) => {
    if (what === "issue" || what === "remove") setAsking({ what, ids });
    else void run(what, ids);
  };
  const open = (i: Invoice) => {
    setSp(patchParams(sp, { hd: i.id }));
  };

  const tick = (i: Invoice) => (
    <TickBox
      label={`Chọn ${i.ref}`}
      checked={picked.includes(i.id)}
      disabled={busy}
      onChange={(on) => {
        setPicked(on ? [...picked, i.id] : picked.filter((x) => x !== i.id));
      }}
    />
  );
  const status = (i: Invoice) => <StatusBadge hue={STATUS_HUE[i.status]}>{STATUS_TEXT[i.status]}</StatusBadge>;
  const buyer = (i: Invoice) => (
    <div className="min-w-0">
      <div className="truncate font-semibold" title={i.buyer.name}>
        {i.buyer.name}
      </div>
      {i.buyer.phone !== "" && (
        <div className="text-xs text-foreground-mid tabular-nums">{displayPhone(i.buyer.phone)}</div>
      )}
    </div>
  );
  const lines = (i: Invoice) => (
    <ul className="flex flex-col gap-0.5">
      {i.lines.slice(0, 3).map((l) => (
        <li key={l.variantId} className="flex gap-2">
          <span className="line-clamp-1 min-w-0 flex-1 break-words">{l.name}</span>
          <span className="shrink-0 text-foreground-mid tabular-nums">
            {l.qty} × <Money value={l.price} />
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
          disabled={i.status !== "issued"}
          onSelect={() => {
            toast.info(`Hãng thử chưa có tệp PDF cho hóa đơn ${i.number ?? ""}`);
          }}
        >
          <FileDown /> Tải hóa đơn
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={i.status !== "draft" && i.status !== "todo"}
          onSelect={() => {
            start("remove", [i.id]);
          }}
        >
          <Trash2 /> Xóa hóa đơn
        </DropdownMenuItem>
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

  const filters = (
    <>
      <FilterSelect
        label="Lý do"
        value={reason}
        options={[...REASONS, { id: "vat", label: "Sản phẩm chưa khai báo VAT", locked: true }]}
        onChange={(v) => {
          set({ "ly-do": v });
        }}
      />
      <FilterSelect
        label="Hành động"
        value={action}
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
        onChange={setNumber}
      />
      <LockedItems items={["Ngày bán", "Ngày tạo", "Ngày xuất hóa đơn"]} />
    </>
  );

  return (
    <Card className="min-h-0 flex-1 gap-0 overflow-hidden py-0">
      <ListTabs
        label="Trạng thái hóa đơn"
        tabs={TABS}
        value={tab}
        counts={counts}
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
          onChange={setRef}
        />
        {phone ? <MoreFilters phone>{filters}</MoreFilters> : filters}
        <div className="ml-auto flex items-center gap-2">
          <div className="max-md:hidden">
            <ColumnMenu c={columns} />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="lg" className="h-10 max-md:h-11" disabled={busy}>
                Thao tác {shownPicked.length > 0 && <span className="tabular-nums">({shownPicked.length})</span>}{" "}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              {(
                [
                  ["refresh", "Cập nhật thông tin", RefreshCw],
                  ["issue", "Phát hành hóa đơn điện tử", Send],
                  ["rebuild", "Tạo lại hóa đơn điện tử", RotateCw],
                ] as const
              ).map(([what, text, Icon]) => (
                <DropdownMenuItem
                  key={what}
                  disabled={shownPicked.length === 0}
                  onSelect={() => {
                    start(what, shownPicked);
                  }}
                >
                  <Icon /> {text}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem
                variant="destructive"
                disabled={shownPicked.length === 0}
                onSelect={() => {
                  start("remove", shownPicked);
                }}
              >
                <Trash2 /> Xóa hóa đơn
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <LockedSection items={["Xuất dữ liệu", "Tạo lại hóa đơn không khớp VAT - 2027"]} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {shownPicked.length === 0 && rows.length > 0 && (
        <p className="border-b bg-muted px-4 py-1.5 text-xs text-foreground-mid">
          Tích các dòng rồi bấm Thao tác để phát hành, tạo lại, xóa nhiều hóa đơn một lượt.
        </p>
      )}
      <div className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible">
        {rows.length === 0 ? (
          invoices.length === 0 ? (
            <EmptyBlock
              icon={FileText}
              title="Chưa có hóa đơn nào"
              text="Đơn hàng Thành công sẽ tự tạo hóa đơn nháp ở đây."
            />
          ) : (
            <EmptyBlock title="Không có hóa đơn nào ở đây" text="Thử tab khác hoặc bỏ bớt ô lọc." />
          )
        ) : phone ? (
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
              c.id === "pick" || c.id === "menu" ? <span className="sr-only">{c.label}</span> : c.label,
            )}
          >
            <ColumnRows rows={rows} shown={columns.shown} align={ALIGN} cell={cell} />
          </ColumnTable>
        )}
      </div>
      <p className="shrink-0 border-t px-4 py-2.5 text-small text-muted-foreground tabular-nums">
        {rows.length} hóa đơn
      </p>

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
              : "Chỉ xóa được hóa đơn nháp và hóa đơn cần xử lý. CRM xóa bên hãng trước, được rồi mới xóa ở đây."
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
      {opened !== undefined && (
        <InvoiceDialog
          invoice={opened}
          busy={busy}
          onAct={(what) => {
            start(what, [opened.id]);
          }}
          onClose={() => {
            setSp(patchParams(sp, { hd: "" }));
          }}
        />
      )}
    </Card>
  );
}
