// Danh sách khách /khach (plan docs/plan/khach-hang.md việc 1). Tab, các ô số và số trang nằm trong đường link; ô tìm và
// ô ID thì không, vì ô tìm có thể là SĐT khách và đường link vào log, lịch sử trình duyệt.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavigationType, useNavigationType, useSearchParams } from "react-router";
import { ChevronDown, Lock, Plus, Search, UserPlus, UserSearch } from "lucide-react";
import { queryKey } from "../../app/queryClient";
import { countCustomers, listCustomers, type CustomerCounts } from "../../api";
import { unwrap } from "../../app/errors";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  LockedItem,
  LockedItems,
  PageHeader,
  Pager,
  SIZES,
  TEXT_LATER,
  formatCount,
  pageNav,
  useColumns,
  useDebounced,
  usePerms,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import { CustomerDetail } from "./CustomerDetail";
import { CustomerForm } from "./CustomerForm";
import { DeleteCustomer } from "./DeleteCustomer";
import { DeletedCustomers, deletedCountText, useDeletedCustomers } from "./DeletedCustomers";
import { CUSTOMER_COLUMNS, CUSTOMER_COLUMNS_KEY, NARROW_HIDDEN } from "./customerColumns";
import { DesktopTable, PhoneRow } from "./CustomerTable";
import { openPatch, patchParams } from "./detailParams";
import {
  TAB_FIELDS,
  TAB_PRESET,
  TABS,
  parseCount,
  readUrl,
  searchable,
  urlOf,
  type Ranges,
  type TabKey,
} from "./tabRules";

const NARROW = "(width < 1440px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;

const BULK = [
  "Xuất dữ liệu",
  "Xóa",
  "Gửi SMS",
  "Gửi Email",
  "Gắn nhãn",
  "Gỡ nhãn",
  "Cập nhật nhóm",
  "Tặng/trừ điểm",
  "Tặng/trừ tiền tích lũy",
  "Nhắn tin",
  "Nhận cuộc gọi",
];

// Chữ đang tìm lúc rời màn (sang Tạo đơn chẳng hạn): quay lại bằng đóng form hay Back thì còn. Chỉ nằm trong bộ nhớ,
// không vào đường link hay lịch sử trình duyệt.
let kept = { text: "", code: "" };

export function CustomerList() {
  const [sp, setSp] = useSearchParams();
  const { tab, ranges } = readUrl(sp);
  const { can } = usePerms();
  const phone = useIsMobile();
  const narrow = useSyncExternalStore(onNarrow, isNarrow);
  const columns = useColumns(CUSTOMER_COLUMNS_KEY, CUSTOMER_COLUMNS, narrow ? NARROW_HIDDEN : []);
  const back = useNavigationType() === NavigationType.Pop;
  const [text, setText] = useState(back ? kept.text : "");
  const [code, setCode] = useState(back ? kept.code : "");
  useEffect(() => {
    kept = { text, code };
  }, [text, code]);
  const typed = useDebounced(text.trim());
  // Chữ quá ngắn máy chủ từ chối (422 query_too_short): chưa gửi.
  const q = searchable(typed) ? typed : "";
  const idText = useDebounced(code.trim());
  const [size, setSize] = useState<string>("50");

  const filter = { ...ranges, ...(q === "" ? {} : { q }), ...(idText === "" ? {} : { code: idText }) };
  // Con trỏ trang thuộc về một bộ lọc: đổi bộ lọc là về trang đầu.
  const filterKey = JSON.stringify([tab, filter, size]);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const show = (next: { tab: TabKey; ranges: Ranges; page: number }) => {
    setSp(urlOf(next), { replace: true });
  };
  const goTo = (next: string[]) => {
    setAt({ key: filterKey, cursors: next });
    show({ tab, ranges, page: next.length + 1 });
  };
  // Popup một khách nằm trên đường link; tab, ô số, ô tìm của danh sách giữ nguyên khi mở, đóng.
  const openId = sp.get("khach") ?? "";
  const open = (id: string) => {
    setSp((prev) => patchParams(prev, openPatch(id)), { replace: true });
  };
  // Form thêm, sửa nằm trên đường link; đang mở form thì popup khách (nếu có) chờ phía sau.
  const editId = can("customer.write") ? (sp.get("sua") ?? "") : "";
  const edit = (id: string) => {
    setSp((prev) => patchParams(prev, { sua: id }), { replace: true });
  };
  const firstPage = () => {
    setAt({ key: "", cursors: [] });
    show({ tab, ranges, page: 1 });
  };
  // Con trỏ không nằm trong đường link nên mở lại đường link có số trang thì về trang đầu, bỏ số trang cho khớp.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (sp.has("trang")) setSp(patchParams(sp, { trang: "" }), { replace: true });
  }, [sp, setSp]);

  // Khách đang hỏi xóa từ menu dòng.
  const [deleting, setDeleting] = useState("");
  const deletedTab = tab === "deleted";

  const cursor = cursors.at(-1);
  const query = { ...filter, limit: Number(size), ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey("customer.changed", "list", query),
    placeholderData: keepPreviousData,
    enabled: !deletedTab,
    queryFn: () => unwrap(listCustomers({ query })),
  });
  const counts = useQuery({
    queryKey: queryKey("customer.changed", "tab-counts"),
    queryFn: () => unwrap(countCustomers()),
  });
  const deleted = useDeletedCustomers();
  const rows = list.data?.items ?? [];
  const nextCursor = list.isPlaceholderData ? undefined : list.data?.nextCursor;
  const from = cursors.length * Number(size);

  // Xóa dòng cuối của trang cuối: lùi một trang thay vì đứng ở trang trống.
  const emptied = !deletedTab && !list.isPlaceholderData && list.data?.items.length === 0 && cursors.length > 0;
  if (emptied) setAt({ key: filterKey, cursors: cursors.slice(0, -1) });

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [filterKey, cursor]);

  const changed = q !== "" || idText !== "" || urlOf({ tab, ranges, page: 1 }).toString() !== presetUrl(tab);
  const clear = () => {
    setText("");
    setCode("");
    show({ tab, ranges: TAB_PRESET[tab], page: 1 });
  };

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Khách hàng"
        actions={
          can("customer.write") ? (
            <CreateButton
              onCreate={() => {
                edit("moi");
              }}
            />
          ) : undefined
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <CustomerTabs
          tab={tab}
          counts={counts.data}
          deleted={deleted.data?.length}
          onTab={(next) => {
            setAt({ key: "", cursors: [] });
            show({ tab: next, ranges: TAB_PRESET[next], page: 1 });
          }}
        />
        {deletedTab ? (
          <DeletedCustomers onOpen={open} />
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
              <Input
                aria-label="ID khách"
                placeholder="ID, VD: KH1024"
                autoComplete="off"
                maxLength={20}
                className="h-9 w-full md:w-36"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  firstPage();
                }}
              />
              <InputGroup className="h-9 w-full md:w-72">
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput
                  aria-label="Khách hàng"
                  placeholder="Khách hàng: tên, SĐT"
                  autoComplete="off"
                  maxLength={100}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    firstPage();
                  }}
                />
              </InputGroup>
              <LockedItems items={["Mã thẻ", "Loại", "Cấp độ", "Nhóm"]} />
              <div className="ml-auto flex items-center gap-2">
                <BulkMenu />
                {!phone && <ColumnMenu c={columns} />}
              </div>
            </div>
            {TAB_FIELDS[tab].length > 0 && (
              <RangeBar
                key={`${tab}?${urlOf({ tab, ranges, page: 1 }).toString()}`}
                tab={tab}
                ranges={ranges}
                onApply={(next) => {
                  setAt({ key: "", cursors: [] });
                  show({ tab, ranges: next, page: 1 });
                }}
              />
            )}
            <div
              ref={scroller}
              className="min-h-0 flex-1 border-t md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible"
            >
              {list.data === undefined && list.isError ? (
                <ErrorBlock error={list.error} what="danh sách khách" onRetry={() => void list.refetch()} />
              ) : list.data === undefined ? (
                <Loading />
              ) : rows.length === 0 ? (
                <EmptyBlock
                  icon={UserSearch}
                  title={changed || tab !== "all" ? "Không tìm thấy khách nào" : "Chưa có khách nào"}
                  {...(changed
                    ? {
                        text: "Thử đuôi SĐT, tên không dấu, hoặc bỏ bớt bộ lọc.",
                        action: (
                          <Button variant="outline" onClick={clear}>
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
                        <PhoneRow key={c.id} c={c} can={can} onOpen={open} onEdit={edit} onDelete={setDeleting} />
                      ))}
                    </ul>
                  ) : (
                    <DesktopTable
                      rows={rows}
                      columns={columns}
                      measure={columns.measure}
                      can={can}
                      onOpen={open}
                      onPurchases={(id) => {
                        setSp((prev) => patchParams(prev, { ...openPatch(id), the: "mua" }), { replace: true });
                      }}
                      onEdit={edit}
                      onDelete={setDeleting}
                    />
                  )}
                </div>
              )}
            </div>
            {rows.length > 0 && (
              <Pager
                from={from + 1}
                to={from + rows.length}
                total={list.data?.total}
                size={size}
                onSize={(v) => {
                  setSize(SIZES.find((s) => s === v) ?? "50");
                  firstPage();
                }}
                {...pageNav(cursors, nextCursor, goTo)}
              />
            )}
          </>
        )}
      </Card>
      {editId !== "" && (
        <CustomerForm
          key={editId}
          id={editId === "moi" ? undefined : editId}
          onClose={() => {
            edit("");
          }}
          onOpen={open}
        />
      )}
      {deleting !== "" && (
        <DeleteCustomer
          id={deleting}
          onDone={() => {
            setDeleting("");
          }}
          onClose={() => {
            setDeleting("");
          }}
        />
      )}
      {editId === "" && openId !== "" && (
        <CustomerDetail
          key={openId}
          id={openId}
          onEdit={edit}
          onClose={() => {
            open("");
          }}
        />
      )}
    </div>
  );
}

const presetUrl = (tab: TabKey) => urlOf({ tab, ranges: TAB_PRESET[tab], page: 1 }).toString();

/** Nhập tệp chưa làm: vẫn hiện, có khóa. */
function CreateButton({ onCreate }: { onCreate: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" className="h-10">
          <Plus /> Thêm mới <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem className="py-1.5" onSelect={onCreate}>
          <UserPlus /> Thêm khách hàng
        </DropdownMenuItem>
        <LockedItem text="Nhập excel" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BulkMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="lg">
          Thao tác <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {BULK.map((t) => (
          <LockedItem key={t} text={t} />
        ))}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CustomerTabs({
  tab,
  counts,
  deleted,
  onTab,
}: {
  tab: TabKey;
  counts: CustomerCounts | undefined;
  deleted: number | undefined;
  onTab: (tab: TabKey) => void;
}) {
  const count: Partial<Record<string, number>> = {
    all: counts?.total,
    many: counts?.tabs.buyMany,
    often: counts?.tabs.buyOften,
    lapsed: counts?.tabs.buyLapsed,
  };
  // Điện thoại: hàng tab dài hơn màn, mở thẳng đường link thì cuộn tới tab đang đứng. Số đếm về sau làm hàng dài thêm.
  const bar = useRef<HTMLDivElement>(null);
  const counted = counts !== undefined && deleted !== undefined;
  useEffect(() => {
    bar.current?.querySelector('[data-state="active"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab, counted]);
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => {
        const next = TABS.find((t) => t.key === v)?.key;
        if (next !== undefined && next !== "birthday") onTab(next);
      }}
    >
      <div ref={bar} className="no-scrollbar shrink-0 overflow-x-auto border-b">
        <TabsList
          variant="line"
          aria-label="Nhóm khách"
          className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
        >
          {TABS.map((t) => {
            const n = count[t.key];
            const text =
              t.key === "deleted"
                ? deleted === undefined
                  ? undefined
                  : deletedCountText(deleted)
                : n === undefined
                  ? undefined
                  : formatCount(n);
            return (
              <TabsTrigger
                key={t.key}
                value={t.key}
                disabled={t.locked === true}
                className="flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
              >
                {t.text}
                {t.locked === true && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />}
                {text !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{text}</span>}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </div>
    </Tabs>
  );
}

/** Các ô số của tab đang đứng; sửa xong bấm Lọc (hay Enter) mới chạy. Đổi tab là ô trở về số dựng sẵn. */
function RangeBar({ tab, ranges, onApply }: { tab: TabKey; ranges: Ranges; onApply: (next: Ranges) => void }) {
  const [draft, setDraft] = useState<Partial<Record<keyof Ranges, string>>>(() =>
    Object.fromEntries(Object.entries(ranges).map(([k, v]) => [k, String(v)])),
  );
  const apply = () => {
    const next: Ranges = {};
    for (const f of TAB_FIELDS[tab]) {
      for (const k of [f.from, f.to]) {
        const v = parseCount(draft[k] ?? "");
        if (v !== undefined) next[k] = v;
      }
    }
    onApply(next);
  };
  const box = (k: keyof Ranges, label: string, placeholder: string) => (
    <Input
      aria-label={label}
      placeholder={placeholder}
      inputMode="numeric"
      autoComplete="off"
      className="h-9 w-20 tabular-nums"
      value={draft[k] ?? ""}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/gu, "").slice(0, 6);
        setDraft((d) => ({ ...d, [k]: v }));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") apply();
      }}
    />
  );
  return (
    <div className="flex shrink-0 flex-wrap items-end gap-x-6 gap-y-2 px-3 pb-3">
      {TAB_FIELDS[tab].map((f) => (
        <div key={f.label} role="group" aria-label={f.label} className="flex flex-col gap-1">
          <span className="text-small font-semibold text-foreground-mid">{f.label}</span>
          <div className="flex items-center gap-2">
            {box(f.from, `${f.label} từ`, "Từ")}
            <span className="text-foreground-mid">–</span>
            {box(f.to, `${f.label} đến`, "Đến")}
          </div>
        </div>
      ))}
      <Button variant="secondary" className="h-9" onClick={apply}>
        Lọc
      </Button>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-4 p-4" role="status" aria-label="Đang tải">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}
