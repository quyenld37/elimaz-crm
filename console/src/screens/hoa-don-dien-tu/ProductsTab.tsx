// Tab Sản phẩm của Hóa đơn điện tử (plan việc 5, 6): tên sản phẩm xuất hóa đơn, ghép sản phẩm của CRM vào tên, sản phẩm
// chưa ghép. Ba tab con như Nhanh, tab nằm trên đường link (?tab=).
import { useState } from "react";
import { Link2Off, MoreHorizontal, PackageSearch, Pencil, Plus, Save, Tag } from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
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
  ListTabs,
  LockedItem,
  LockedItems,
  Money,
  Popup,
  PopupBody,
  PopupFooter,
  SearchBox,
  StatusBadge,
  TextField,
  TickBox,
  columnHeads,
  patchParams,
  useColumns,
  type ColumnSpec,
} from "../../shared/khung";
import { demo, demoWait, useInvoiceDemo, without, type InvoiceName, type Variant } from "../../shared/invoiceDemo";

const SUB_TABS = [
  { key: "ten", text: "Sản phẩm xuất hóa đơn" },
  { key: "ghep", text: "Ghép sản phẩm xuất hóa đơn" },
  { key: "chua-ghep", text: "Sản phẩm chưa ghép" },
] as const;
type SubTab = (typeof SUB_TABS)[number]["key"];

/** So chữ không phân biệt hoa thường, không dấu. */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/gu, "d").toLowerCase();

type NameCol = "id" | "name" | "count" | "status" | "menu";
const NAME_COLUMNS: readonly ColumnSpec<NameCol>[] = [
  { id: "id", label: "ID", width: 96 },
  { id: "name", label: "Tên sản phẩm xuất hóa đơn", width: 280, flex: true, locked: true },
  { id: "count", label: "Số sản phẩm đang ghép", width: 176 },
  { id: "status", label: "Trạng thái", width: 160 },
  { id: "menu", label: "Thao tác", width: 64, locked: true, pin: "end" },
];

function NameDialog({ name, onClose }: { name: InvoiceName | undefined; onClose: () => void }) {
  const { variants } = useInvoiceDemo();
  const [text, setText] = useState(name?.name ?? "");
  const [active, setActive] = useState(name?.active ?? true);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const matched = name === undefined ? 0 : variants.filter((v) => v.nameId === name.id).length;
  const turningOff = name?.active === true && !active && matched > 0;

  const save = async () => {
    if (text.trim() === "") {
      setError("Nhập tên sản phẩm xuất hóa đơn");
      return;
    }
    if (turningOff && !asked) {
      setAsked(true);
      return;
    }
    setBusy(true);
    await demoWait();
    setBusy(false);
    const saved = demo.saveName({ ...(name === undefined ? {} : { id: name.id }), name: text, active });
    if (saved === null) {
      setError("Tên này đã có");
      setAsked(false);
      return;
    }
    toast.success(name === undefined ? `Đã thêm tên ${saved.name}` : `Đã lưu tên ${saved.name}`);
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
            setError(undefined);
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

function NameList({ onMatched }: { onMatched: (name: string) => void }) {
  const { names, variants } = useInvoiceDemo();
  const columns = useColumns("crm.hoa-don.ten-xuat", NAME_COLUMNS);
  const phone = useIsMobile();
  const [q, setQ] = useState("");
  const [id, setId] = useState("");
  const [status, setStatus] = useState("");
  const [form, setForm] = useState<{ name: InvoiceName | undefined }>();
  const count = (n: InvoiceName) => variants.filter((v) => v.nameId === n.id).length;
  const rows = names.filter(
    (n) =>
      fold(n.name).includes(fold(q.trim())) &&
      n.id.includes(id.trim()) &&
      (status === "" || (status === "matched") === count(n) > 0),
  );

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
    count(n) === 0 ? (
      <span className="text-foreground-mid tabular-nums">0</span>
    ) : (
      <Button
        variant="link"
        className="h-auto p-0 font-semibold tabular-nums"
        onClick={() => {
          onMatched(n.name);
        }}
      >
        {count(n)} sản phẩm
      </Button>
    );
  const badge = (n: InvoiceName) => (
    <StatusBadge hue={n.active ? "green" : "gray"}>{n.active ? "Hoạt động" : "Không hoạt động"}</StatusBadge>
  );
  const cell = (c: NameCol, n: InvoiceName) => {
    switch (c) {
      case "id":
        return <span className="text-foreground-mid tabular-nums">{n.id.slice(1)}</span>;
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
        <SearchBox label="Id" placeholder="Id" maxLength={20} className="w-full md:w-28" value={id} onChange={setId} />
        <FilterSelect
          label="Trạng thái ghép nối"
          value={status}
          options={[
            { id: "matched", label: "Đã ghép sản phẩm" },
            { id: "none", label: "Chưa ghép sản phẩm" },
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
      <div className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible">
        {names.length === 0 ? (
          <EmptyBlock icon={Tag} title="Chưa có tên xuất hóa đơn nào" text="Bấm Thêm mới để tạo tên đầu tiên." />
        ) : rows.length === 0 ? (
          <EmptyBlock title="Không tìm thấy tên nào" text="Thử chữ khác hoặc bỏ bớt ô lọc." />
        ) : phone ? (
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
      </div>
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

function MatchList({
  unmatchedOnly,
  nameQ,
  onNameQ,
}: {
  unmatchedOnly: boolean;
  nameQ: string;
  onNameQ: (v: string) => void;
}) {
  const { names, variants } = useInvoiceDemo();
  const columns = useColumns("crm.hoa-don.ghep", MATCH_COLUMNS);
  const phone = useIsMobile();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [picked, setPicked] = useState<readonly string[]>([]);
  /** Tên vừa chọn trên dòng, chưa lưu. */
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>({});
  const [saving, setSaving] = useState<string>();
  const [asking, setAsking] = useState(false);
  const usable = names.filter((n) => n.active);
  const nameOf = (v: Variant) => names.find((n) => n.id === v.nameId)?.name ?? "";
  const rows = variants.filter(
    (v) =>
      (unmatchedOnly ? v.nameId === undefined : true) &&
      (fold(v.product).includes(fold(q.trim())) || fold(v.sku).includes(fold(q.trim()))) &&
      (category === "" || v.category === category) &&
      fold(nameOf(v)).includes(fold(nameQ.trim())),
  );
  const shownPicked = picked.filter((id) => rows.some((v) => v.id === id && v.nameId !== undefined));
  const categories = [...new Set(variants.map((v) => v.category))].map((c) => ({ id: c, label: c }));

  const save = async (v: Variant) => {
    const to = draft[v.id];
    if (to === undefined) return;
    setSaving(v.id);
    await demoWait(400);
    setSaving(undefined);
    const name = names.find((n) => n.id === to);
    if (name?.active !== true) {
      toast.error("Tên này đã tắt, chọn tên khác");
      return;
    }
    demo.match(v.id, to);
    setDraft((d) => without(d, v.id));
    toast.success(`Đã ghép ${v.sku} vào ${name.name}`);
  };
  const unmatch = () => {
    demo.unmatch(shownPicked);
    toast.success(`Đã hủy ghép ${String(shownPicked.length)} sản phẩm`);
    setPicked([]);
    setAsking(false);
  };

  const tick = (v: Variant) => (
    <TickBox
      label={`Chọn ${v.sku}`}
      checked={picked.includes(v.id)}
      onChange={(on) => {
        setPicked(on ? [...picked, v.id] : picked.filter((x) => x !== v.id));
      }}
    />
  );
  const product = (v: Variant) => (
    <div className="min-w-0">
      <div className="line-clamp-2 font-semibold break-words">{v.product}</div>
      <div className="text-xs text-foreground-mid tabular-nums">
        {v.option} · {v.sku}
      </div>
    </div>
  );
  const picker = (v: Variant) => {
    const value = draft[v.id] ?? v.nameId ?? NONE;
    return (
      <div className="flex items-center gap-2">
        <Select
          value={value}
          disabled={saving !== undefined}
          onValueChange={(to) => {
            setDraft((d) => (to === (v.nameId ?? NONE) || to === NONE ? without(d, v.id) : { ...d, [v.id]: to }));
          }}
        >
          <SelectTrigger
            aria-label={`Tên xuất hóa đơn của ${v.sku}`}
            className="min-w-0 flex-1 data-[size=default]:h-9 max-md:data-[size=default]:h-11"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE} disabled={v.nameId !== undefined}>
              Chọn tên xuất hóa đơn
            </SelectItem>
            {usable.map((n) => (
              <SelectItem key={n.id} value={n.id}>
                {n.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {draft[v.id] !== undefined && (
          <Button size="sm" className="max-md:h-11" disabled={saving !== undefined} onClick={() => void save(v)}>
            <Save /> Lưu
          </Button>
        )}
      </div>
    );
  };
  const cell = (c: MatchCol, v: Variant) => {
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
          <SearchBox
            label="Tên sản phẩm xuất hóa đơn"
            placeholder="Tên xuất hóa đơn"
            maxLength={80}
            className="w-full md:w-56"
            value={nameQ}
            onChange={onNameQ}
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
              disabled={shownPicked.length === 0}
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
      <div className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible">
        {rows.length === 0 ? (
          unmatchedOnly && q === "" && category === "" ? (
            <EmptyBlock icon={PackageSearch} title="Mọi sản phẩm đã ghép tên xuất hóa đơn" />
          ) : (
            <EmptyBlock title="Không tìm thấy sản phẩm nào" text="Thử chữ khác hoặc bỏ bớt ô lọc." />
          )
        ) : phone ? (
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
              c.id === "pick" ? <span className="sr-only">{c.label}</span> : c.label,
            )}
          >
            <ColumnRows rows={rows} shown={columns.shown} align={{ price: "text-right" }} cell={cell} />
          </ColumnTable>
        )}
      </div>
      {asking && (
        <Popup
          icon={Link2Off}
          tone="warning"
          title={`Hủy ghép ${String(shownPicked.length)} sản phẩm?`}
          text="Các sản phẩm này sang tab Sản phẩm chưa ghép. Đơn có sản phẩm chưa ghép sẽ nằm ở Cần xử lý."
          onClose={() => {
            setAsking(false);
          }}
        >
          <PopupFooter
            confirm="Hủy ghép"
            cancel="Quay lại"
            focusCancel
            onCancel={() => {
              setAsking(false);
            }}
            onConfirm={unmatch}
          />
        </Popup>
      )}
    </>
  );
}

export function ProductsTab() {
  const { names, variants } = useInvoiceDemo();
  const [sp, setSp] = useSearchParams();
  const tab: SubTab = SUB_TABS.find((t) => t.key === sp.get("tab"))?.key ?? "ten";
  const [nameQ, setNameQ] = useState("");
  const go = (key: string) => {
    setSp(patchParams(sp, { tab: key === "ten" ? "" : key }), { replace: true });
  };
  const counts = {
    ten: names.length,
    // Như Nhanh: tab Ghép liệt kê mọi sản phẩm, đã ghép hay chưa.
    ghep: variants.length,
    "chua-ghep": variants.filter((v) => v.nameId === undefined).length,
  };

  return (
    <Card className="min-h-0 flex-1 gap-0 overflow-hidden py-0">
      <ListTabs label="Phần của Sản phẩm" tabs={SUB_TABS} value={tab} counts={counts} onChange={go} />
      {tab === "ten" ? (
        <NameList
          onMatched={(name) => {
            setNameQ(name);
            go("ghep");
          }}
        />
      ) : (
        <MatchList
          key={tab}
          unmatchedOnly={tab === "chua-ghep"}
          nameQ={tab === "ghep" ? nameQ : ""}
          onNameQ={setNameQ}
        />
      )}
    </Card>
  );
}
