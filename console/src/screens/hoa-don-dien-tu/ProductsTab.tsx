// Tab Sản phẩm của Hóa đơn điện tử (plan việc 5, 6): tên sản phẩm xuất hóa đơn, ghép sản phẩm của CRM vào tên, sản phẩm
// chưa ghép. Ba tab con như Nhanh, tab nằm trên đường link (?tab=).
import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2Off, MoreHorizontal, PackageSearch, Pencil, Plus, Save, Tag } from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { listCategories, type InvoiceName, type InvoiceVariant } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  ColumnMenu,
  ColumnRows,
  ColumnTable,
  EmptyBlock,
  FilterSelect,
  ListBody,
  ListPager,
  ListTabs,
  LockedItem,
  LockedItems,
  Money,
  PickAll,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  SearchBox,
  StatusBadge,
  TextField,
  TickBox,
  columnHeads,
  failToast,
  patchParams,
  useColumns,
  useCursors,
  useDebounced,
  usePerms,
  usePickedCursors,
  type ColumnSpec,
  keptState,
} from "../../shared/khung";
import {
  activeNamesQuery,
  addName,
  editName,
  matchVariant,
  namesQuery,
  reloadInvoices,
  unmatchVariants,
  variantCountsQuery,
  variantsQuery,
} from "../../shared/invoice";

const SUB_TABS = [
  { key: "ten", text: "Sản phẩm xuất hóa đơn" },
  { key: "ghep", text: "Ghép sản phẩm xuất hóa đơn" },
  { key: "chua-ghep", text: "Sản phẩm chưa ghép" },
] as const;
type SubTab = (typeof SUB_TABS)[number]["key"];

const without = (d: Readonly<Record<string, string>>, id: string) =>
  Object.fromEntries(Object.entries(d).filter(([k]) => k !== id));

type NameCol = "id" | "name" | "count" | "status" | "menu";
const NAME_COLUMNS: readonly ColumnSpec<NameCol>[] = [
  { id: "id", label: "ID", width: 96 },
  { id: "name", label: "Tên sản phẩm xuất hóa đơn", width: 280, flex: true, locked: true },
  { id: "count", label: "Số sản phẩm đang ghép", width: 176 },
  { id: "status", label: "Trạng thái", width: 160 },
  { id: "menu", label: "Thao tác", width: 64, locked: true, pin: "end" },
];

function NameDialog({ name, onClose }: { name: InvoiceName | undefined; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(name?.name ?? "");
  const [active, setActive] = useState(name?.active ?? true);
  const [empty, setEmpty] = useState(false);
  const [asked, setAsked] = useState(false);
  const add = useWriteAction(addName);
  const edit = useWriteAction(editName);
  const busy = add.pending || edit.pending;
  const failed = add.error ?? edit.error;
  const code = failed instanceof ApiError ? failed.code : undefined;
  const error = empty ? "Nhập tên sản phẩm xuất hóa đơn" : code === "invoice_name_taken" ? "Tên này đã có" : undefined;
  const message = code === "invoice_name_taken" ? null : (add.message ?? edit.message);
  const matched = name?.matchedCount ?? 0;
  const turningOff = name?.active === true && !active && matched > 0;
  const clear = () => {
    setEmpty(false);
    add.reset();
    edit.reset();
  };

  const save = async () => {
    const typed = text.trim();
    if (typed === "") {
      setEmpty(true);
      return;
    }
    if (turningOff && !asked) {
      setAsked(true);
      return;
    }
    if (name === undefined) {
      const r = await add.run({ name: typed, active });
      if (!r.ok) return;
      toast.success(`Đã thêm tên ${r.data.name}`);
    } else {
      // PATCH chỉ gửi trường đã đổi.
      const r = await edit.run({
        id: name.id,
        version: name.version,
        ...(typed === name.name ? {} : { name: typed }),
        ...(active === name.active ? {} : { active }),
      });
      if (!r.ok) {
        setAsked(false);
        return;
      }
      toast.success(
        `Đã lưu tên ${r.data.name.name}`,
        r.data.unmatched > 0 ? { description: `Đã gỡ ${String(r.data.unmatched)} sản phẩm đang ghép.` } : {},
      );
    }
    void reloadInvoices(qc);
    onClose();
  };

  return (
    <Popup
      icon={Tag}
      tone={asked ? "warning" : "primary"}
      title={name === undefined ? "Thêm sản phẩm xuất hóa đơn" : "Sửa sản phẩm xuất hóa đơn"}
      text={
        asked
          ? `Tắt tên này sẽ gỡ ${String(matched)} sản phẩm đang ghép.`
          : "Tên này in trên hóa đơn thay cho tên sản phẩm của shop"
      }
      busy={busy}
      dirty={text !== (name?.name ?? "")}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void save()}>
        <TextField
          id="ten-xuat"
          label="Tên sản phẩm xuất hóa đơn *"
          placeholder="VD: Áo sơ mi nữ"
          maxLength={200}
          data-focus-first=""
          disabled={busy}
          error={error}
          value={text}
          onChange={(e) => {
            clear();
            setText(e.target.value);
          }}
        />
        <Label className="font-normal">
          <Switch
            checked={active}
            disabled={busy}
            onCheckedChange={(v) => {
              setAsked(false);
              setActive(v);
            }}
          />
          Hoạt động
        </Label>
        {message !== null && <PopupError>{message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm={asked ? "Tắt và gỡ ghép" : "Lưu"}
        icon={Save}
        busy={busy}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}

const useNameText = keptState("");
const useNameStatus = keptState("");
const useNameSize = keptState("50");
const useMatchText = keptState("");
const useMatchCategory = keptState("");
const useMatchSize = keptState("50");

function NameList({ onMatched }: { onMatched: (nameId: string) => void }) {
  const columns = useColumns("crm.hoa-don.ten-xuat", NAME_COLUMNS);
  const phone = useIsMobile();
  const [q, setQ] = useNameText();
  const [status, setStatus] = useNameStatus();
  const [size, setSize] = useNameSize();
  const [form, setForm] = useState<{ name: InvoiceName | undefined }>();
  const text = useDebounced(q.trim());
  const filter = {
    ...(text === "" ? {} : { q: text }),
    ...(status === "" ? {} : { matched: status === "matched" }),
    limit: Number(size),
  };
  const pages = useCursors(filter);
  const list = useQuery({ ...namesQuery({ ...filter, ...pages.page }), placeholderData: keepPreviousData });
  const rows = list.data?.items ?? [];
  const filtered = text !== "" || status !== "";

  const menu = (n: InvoiceName) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={`Thao tác với ${n.name}`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem
          onSelect={() => {
            setForm({ name: n });
          }}
        >
          <Pencil /> Sửa
        </DropdownMenuItem>
        <LockedItem text="Xóa" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const countLink = (n: InvoiceName) =>
    n.matchedCount === 0 ? (
      <span className="text-foreground-mid tabular-nums">0</span>
    ) : (
      <Button
        variant="link"
        className="h-auto p-0 font-semibold tabular-nums"
        onClick={() => {
          onMatched(n.id);
        }}
      >
        {n.matchedCount} sản phẩm
      </Button>
    );
  const badge = (n: InvoiceName) => (
    <StatusBadge hue={n.active ? "green" : "gray"}>{n.active ? "Hoạt động" : "Không hoạt động"}</StatusBadge>
  );
  const cell = (c: NameCol, n: InvoiceName) => {
    switch (c) {
      case "id":
        return (
          <span className="text-foreground-mid tabular-nums" title={n.id}>
            {n.id.slice(-6)}
          </span>
        );
      case "name":
        return <span className="line-clamp-2 font-semibold break-words">{n.name}</span>;
      case "count":
        return countLink(n);
      case "status":
        return badge(n);
      case "menu":
        return menu(n);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchBox
          label="Tên sản phẩm xuất hóa đơn"
          placeholder="Tìm tên xuất hóa đơn"
          maxLength={80}
          className="w-full md:w-64"
          value={q}
          onChange={setQ}
        />
        <LockedItems items={["Id"]} />
        <FilterSelect
          label="Trạng thái ghép nối"
          value={status}
          options={[
            { id: "matched", label: "Đã ghép sản phẩm" },
            { id: "unmatched", label: "Chưa ghép sản phẩm" },
          ]}
          onChange={setStatus}
        />
        <div className="ml-auto flex items-center gap-2">
          <LockedItems items={["Nhập từ file", "Xuất dữ liệu"]} />
          <div className="max-md:hidden">
            <ColumnMenu c={columns} />
          </div>
          <Button
            size="lg"
            className="h-10 max-md:h-11"
            onClick={() => {
              setForm({ name: undefined });
            }}
          >
            <Plus /> Thêm mới
          </Button>
        </div>
      </div>
      <ListBody
        list={list}
        what="tên xuất hóa đơn"
        at={pages.key + (pages.cursor ?? "")}
        empty={
          rows.length > 0 ? null : filtered || pages.cursors.length > 0 ? (
            <EmptyBlock title="Không tìm thấy tên nào" text="Thử chữ khác hoặc bỏ bớt ô lọc." />
          ) : (
            <EmptyBlock icon={Tag} title="Chưa có tên xuất hóa đơn nào" text="Bấm Thêm mới để tạo tên đầu tiên." />
          )
        }
      >
        {phone ? (
          <ul className="divide-y divide-input">
            {rows.map((n) => (
              <li key={n.id} className="flex items-center gap-2 py-2 pr-1 pl-4">
                <div className="min-w-0 flex-1">
                  {cell("name", n)}
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {badge(n)} {countLink(n)}
                  </div>
                </div>
                {menu(n)}
              </li>
            ))}
          </ul>
        ) : (
          <ColumnTable
            measure={columns.measure}
            width={columns.total}
            head={columnHeads(columns.shown, { id: "pl-4" }, (c) =>
              c.id === "menu" ? <span className="sr-only">{c.label}</span> : c.label,
            )}
          >
            <ColumnRows rows={rows} shown={columns.shown} align={{ id: "pl-4" }} cell={cell} />
          </ColumnTable>
        )}
      </ListBody>
      <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      {form !== undefined && (
        <NameDialog
          name={form.name}
          onClose={() => {
            setForm(undefined);
          }}
        />
      )}
    </>
  );
}

type MatchCol = "pick" | "product" | "price" | "unit" | "trade" | "tax" | "name";
const MATCH_COLUMNS: readonly ColumnSpec<MatchCol>[] = [
  { id: "pick", label: "Chọn", width: 44, fixed: true, locked: true },
  { id: "product", label: "Tên sản phẩm", width: 280, flex: true, locked: true },
  { id: "price", label: "Giá bán", width: 112 },
  { id: "unit", label: "Đơn vị tính", width: 104 },
  { id: "trade", label: "Danh mục ngành nghề", width: 200 },
  { id: "tax", label: "Thuế cho hộ kinh doanh", width: 168 },
  { id: "name", label: "Tên sản phẩm xuất hóa đơn", width: 300, locked: true, pin: "end" },
];
const MATCH_LATER = ["VAT", "Giảm VAT"].map((label) => ({ after: "tax" as const, label }));
const NONE = "none";

/** Giá trị chung của shop (plan, câu hỏi 2): mọi sản phẩm cùng ngành. */
const TRADE = "Phân phối, cung cấp hàng hóa";
const TAX = "Theo ngành nghề của shop";

type Row = InvoiceVariant & { id: string };

function MatchList({
  unmatchedOnly,
  nameId,
  onNameId,
}: {
  unmatchedOnly: boolean;
  nameId: string;
  onNameId: (v: string) => void;
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const columns = useColumns("crm.hoa-don.ghep", MATCH_COLUMNS);
  const phone = useIsMobile();
  const [q, setQ] = useMatchText();
  const [category, setCategory] = useMatchCategory();
  const [size, setSize] = useMatchSize();
  /** Tên vừa chọn trên dòng, chưa lưu. */
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>({});
  const [asking, setAsking] = useState(false);
  const text = useDebounced(q.trim());
  const filter = {
    tab: unmatchedOnly ? ("unmatched" as const) : ("all" as const),
    ...(text === "" ? {} : { q: text }),
    ...(category === "" ? {} : { categoryId: category }),
    ...(nameId === "" || unmatchedOnly ? {} : { nameId }),
    limit: Number(size),
  };
  const pages = usePickedCursors(filter);
  const list = useQuery({
    ...variantsQuery({ ...filter, ...(pages.cursor === undefined ? {} : { cursor: pages.cursor }) }),
    placeholderData: keepPreviousData,
  });
  const names = useQuery(activeNamesQuery);
  const cats = useQuery({
    queryKey: queryKey("catalog.changed", "categories"),
    queryFn: () => unwrap(listCategories()),
    enabled: can("catalog.read"),
  });
  const match = useWriteAction(matchVariant);
  const unmatchAct = useWriteAction(unmatchVariants);
  const busy = match.pending || unmatchAct.pending;
  const usable = names.data?.items ?? [];
  const rows: Row[] = (list.data?.items ?? []).map((v) => ({ ...v, id: v.variantId }));
  const shownPicked = rows.filter((v) => pages.picked.has(v.id) && v.invoiceNameId !== undefined).map((v) => v.id);
  const categories = (cats.data ?? []).map((c) => ({ id: c.id, label: c.name }));
  const filtered = text !== "" || category !== "" || (nameId !== "" && !unmatchedOnly);

  const save = async (v: Row) => {
    const to = draft[v.id];
    if (to === undefined) return;
    const r = await match.run({ variantId: v.id, nameId: to });
    if (!r.ok) {
      failToast(`Chưa ghép được ${v.sku}`, r.error);
      // Tên vừa bị tắt hay danh sách đã đổi: đọc lại để ô chọn hết tên cũ.
      void reloadInvoices(qc);
      return;
    }
    setDraft((d) => without(d, v.id));
    toast.success(`Đã ghép ${v.sku} vào ${usable.find((n) => n.id === to)?.name ?? "tên đã chọn"}`);
    void reloadInvoices(qc);
  };
  const unmatch = async () => {
    const r = await unmatchAct.run({ variantIds: shownPicked });
    setAsking(false);
    if (!r.ok) {
      failToast("Chưa hủy ghép được", r.error);
      return;
    }
    toast.success(`Đã hủy ghép ${String(r.data.unmatched)} sản phẩm`);
    pages.pick(new Set());
    void reloadInvoices(qc);
  };

  const tick = (v: Row) => (
    <TickBox
      label={`Chọn ${v.sku}`}
      checked={pages.picked.has(v.id)}
      disabled={busy}
      onChange={(on) => {
        pages.toggle(v.id, on);
      }}
    />
  );
  const product = (v: Row) => (
    <div className="min-w-0">
      <div className="line-clamp-2 font-semibold break-words">{v.productName}</div>
      <div className="text-xs text-foreground-mid tabular-nums">
        {[v.color, v.size].filter((x) => x !== "").join(" / ")} · {v.sku}
      </div>
    </div>
  );
  const picker = (v: Row) => {
    const value = draft[v.id] ?? v.invoiceNameId ?? NONE;
    return (
      <div className="flex items-center gap-2">
        <Select
          value={value}
          disabled={busy}
          onValueChange={(to) => {
            setDraft((d) =>
              to === (v.invoiceNameId ?? NONE) || to === NONE ? without(d, v.id) : { ...d, [v.id]: to },
            );
          }}
        >
          <SelectTrigger
            aria-label={`Tên xuất hóa đơn của ${v.sku}`}
            className="min-w-0 flex-1 data-[size=default]:h-9 max-md:data-[size=default]:h-11"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE} disabled={v.invoiceNameId !== undefined}>
              Chọn tên xuất hóa đơn
            </SelectItem>
            {v.invoiceNameId !== undefined && !usable.some((n) => n.id === v.invoiceNameId) && (
              <SelectItem value={v.invoiceNameId}>{v.invoiceName}</SelectItem>
            )}
            {usable.map((n) => (
              <SelectItem key={n.id} value={n.id}>
                {n.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {draft[v.id] !== undefined && (
          <Button size="sm" className="max-md:h-11" disabled={busy} onClick={() => void save(v)}>
            <Save /> Lưu
          </Button>
        )}
      </div>
    );
  };
  const cell = (c: MatchCol, v: Row) => {
    switch (c) {
      case "pick":
        return tick(v);
      case "product":
        return product(v);
      case "price":
        return <Money value={v.price} />;
      case "unit":
        return v.unit === "" ? <StatusBadge hue="amber">Chưa có</StatusBadge> : v.unit;
      case "trade":
        return <span className="text-foreground-mid">{TRADE}</span>;
      case "tax":
        return <span className="text-foreground-mid tabular-nums">{TAX}</span>;
      case "name":
        return picker(v);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchBox
          label="Tên hoặc mã sản phẩm"
          placeholder="Tên hoặc mã sản phẩm"
          maxLength={80}
          className="w-full md:w-64"
          value={q}
          onChange={setQ}
        />
        <FilterSelect label="Danh mục" value={category} options={categories} onChange={setCategory} />
        {!unmatchedOnly && (
          <FilterSelect
            label="Tên sản phẩm xuất hóa đơn"
            value={nameId}
            options={usable.map((n) => ({ id: n.id, label: n.name }))}
            onChange={onNameId}
          />
        )}
        <LockedItems items={["Cha con", "Đặc điểm", "Mức thuế", "Thuế cho hộ kinh doanh"]} />
        <div className="ml-auto flex items-center gap-2">
          {unmatchedOnly ? (
            <LockedItems items={["Xuất dữ liệu", "Ghép sản phẩm từ file excel"]} />
          ) : (
            <Button
              variant="outline"
              size="lg"
              className="max-md:h-11"
              disabled={shownPicked.length === 0 || busy}
              onClick={() => {
                setAsking(true);
              }}
            >
              <Link2Off /> Huỷ ghép nối sản phẩm
              {shownPicked.length > 0 && <span className="tabular-nums">({shownPicked.length})</span>}
            </Button>
          )}
          <div className="max-md:hidden">
            <ColumnMenu c={columns} later={MATCH_LATER} />
          </div>
        </div>
      </div>
      <ListBody
        list={list}
        what="danh sách sản phẩm"
        at={pages.key + (pages.cursor ?? "")}
        empty={
          rows.length > 0 ? null : unmatchedOnly && !filtered && pages.cursors.length === 0 ? (
            <EmptyBlock icon={PackageSearch} title="Mọi sản phẩm đã ghép tên xuất hóa đơn" />
          ) : (
            <EmptyBlock title="Không tìm thấy sản phẩm nào" text="Thử chữ khác hoặc bỏ bớt ô lọc." />
          )
        }
      >
        {phone ? (
          <ul className="divide-y divide-input">
            {rows.map((v) => (
              <li key={v.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex items-start gap-2">
                  {!unmatchedOnly && <div className="size-11 shrink-0">{tick(v)}</div>}
                  {product(v)}
                  <Money value={v.price} className="ml-auto font-semibold" />
                </div>
                <div className="text-xs text-foreground-mid">
                  Đơn vị tính: {v.unit === "" ? "chưa có" : v.unit} · {TRADE}
                </div>
                {picker(v)}
              </li>
            ))}
          </ul>
        ) : (
          <ColumnTable
            measure={columns.measure}
            width={columns.total}
            head={columnHeads(columns.shown, { price: "text-right" }, (c) =>
              c.id === "pick" ? (
                <PickAll
                  picked={rows.filter((v) => pages.picked.has(v.id)).length}
                  total={rows.length}
                  onPickAll={(on) => {
                    pages.pick(new Set(on ? rows.map((v) => v.id) : []));
                  }}
                />
              ) : (
                c.label
              ),
            )}
          >
            <ColumnRows rows={rows} shown={columns.shown} align={{ price: "text-right" }} cell={cell} />
          </ColumnTable>
        )}
      </ListBody>
      <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      {asking && (
        <Popup
          icon={Link2Off}
          tone="warning"
          title={`Hủy ghép ${String(shownPicked.length)} sản phẩm?`}
          text="Các sản phẩm này sang tab Sản phẩm chưa ghép. Đơn có sản phẩm chưa ghép sẽ nằm ở Cần xử lý."
          busy={busy}
          onClose={() => {
            setAsking(false);
          }}
        >
          <PopupFooter
            confirm="Hủy ghép"
            cancel="Quay lại"
            busy={busy}
            focusCancel
            onCancel={() => {
              setAsking(false);
            }}
            onConfirm={() => void unmatch()}
          />
        </Popup>
      )}
    </>
  );
}

export function ProductsTab() {
  const [sp, setSp] = useSearchParams();
  const tab: SubTab = SUB_TABS.find((t) => t.key === sp.get("tab"))?.key ?? "ten";
  const nameId = sp.get("ten") ?? "";
  const go = (key: string, more: Record<string, string> = {}) => {
    setSp(patchParams(sp, { tab: key === "ten" ? "" : key, ...more }), { replace: true });
  };
  // Số ở tab: máy chủ đếm sản phẩm; tên thì đếm được khi một trang 200 tên là hết.
  const allNames = useQuery(namesQuery({ limit: 200 }));
  const variants = useQuery(variantCountsQuery);
  const counts =
    allNames.data === undefined || allNames.data.nextCursor !== undefined || variants.data === undefined
      ? undefined
      : {
          ten: allNames.data.items.length,
          // Như Nhanh: tab Ghép liệt kê mọi sản phẩm, đã ghép hay chưa.
          ghep: variants.data.all,
          "chua-ghep": variants.data.unmatched,
        };

  return (
    <Card className="min-h-0 flex-1 gap-0 overflow-hidden py-0">
      <ListTabs
        label="Phần của Sản phẩm"
        tabs={SUB_TABS}
        value={tab}
        counts={counts}
        onChange={(t) => {
          go(t);
        }}
      />
      {tab === "ten" ? (
        <NameList
          onMatched={(id) => {
            go("ghep", { ten: id });
          }}
        />
      ) : (
        <MatchList
          key={tab}
          unmatchedOnly={tab === "chua-ghep"}
          nameId={nameId}
          onNameId={(v) => {
            go(tab, { ten: v });
          }}
        />
      )}
    </Card>
  );
}
