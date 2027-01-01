// Danh sách khách /khach (plan docs/plan/khach-hang.md việc 1). Tab, các ô số và số trang nằm trong đường link; ô tìm và
// ô ID thì không, vì ô tìm có thể là SĐT khách và đường link vào log, lịch sử trình duyệt.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavigationType, useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router";
import { Lock, Search, UserPlus, UserSearch } from "lucide-react";
import { queryKey } from "../../app/queryClient";
import { countCustomers, listCustomers, type CustomerCounts } from "../../api";
import { unwrap } from "../../app/errors";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  FilterSelect,
  LockedMenu,
  LockedItems,
  PageHeader,
  formatCount,
  useColumns,
  useDebounced,
  usePerms,
  PERM,
  patchParams,
  CreateMenu,
  TableLoading,
  ListPager,
  useTabInView,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import { careKey, listCareGroups } from "./cham-soc/careApi";
import { CustomerDetail } from "./CustomerDetail";
import { CustomerForm } from "./CustomerForm";
import { DeleteCustomer } from "./DeleteCustomer";
import { DeletedCustomers, deletedCountText, useDeletedCustomers } from "./DeletedCustomers";
import { levelsQuery, loyaltySettingsQuery, type CustomerLevel } from "../../shared/loyalty";
import { CUSTOMER_COLUMNS, CUSTOMER_COLUMNS_KEY, LATER_COLUMNS, NARROW_HIDDEN } from "./customerColumns";
import { DesktopTable, PhoneRow } from "./CustomerTable";
import { FROM_LIST, isFromList, openPatch } from "./detailParams";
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

const byRankDesc = (levels: readonly CustomerLevel[]) => [...levels].sort((a, b) => b.position - a.position);

// Chữ đang tìm lúc rời màn (sang Tạo đơn chẳng hạn): quay lại bằng đóng form hay Back thì còn. Chỉ nằm trong bộ nhớ,
// không vào đường link hay lịch sử trình duyệt.
let kept = { text: "", code: "" };

export function CustomerList() {
  const [sp, setSp] = useSearchParams();
  const from: unknown = useLocation().state;
  const navigate = useNavigate();
  const url = readUrl(sp);
  const { ranges } = url;
  const { can } = usePerms();
  const canCreate = can(PERM.customerCreate);
  const seeDetail = can(PERM.customerDetail);
  const canEdit = seeDetail && can(PERM.customerUpdate);
  // Hộp xóa đọc hồ sơ để lấy phiên bản nên cần cả quyền xem chi tiết.
  const canDelete = seeDetail && can(PERM.customerDelete);
  const seeDeleted = can(PERM.customerDelete);
  const tab = url.tab === "deleted" && !seeDeleted ? "all" : url.tab;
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

  const group = sp.get("nhom") ?? "";
  const groups = useQuery({ queryKey: careKey("groups"), enabled: can("customer.care.read"), queryFn: listCareGroups });
  const level = sp.get("capDo") ?? "";
  const levels = useQuery(levelsQuery);
  const loyalty = useQuery(loyaltySettingsQuery);
  const filter = {
    ...ranges,
    ...(group === "" ? {} : { tagId: group }),
    ...(level === "" ? {} : { levelId: level }),
    ...(q === "" ? {} : { q }),
    ...(idText === "" ? {} : { code: idText }),
  };
  // Con trỏ trang thuộc về một bộ lọc: đổi bộ lọc là về trang đầu.
  const filterKey = JSON.stringify([tab, filter, size]);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const show = (next: { tab: TabKey; ranges: Ranges; page: number; group?: string; level?: string }) => {
    setSp(patchParams(urlOf(next), { nhom: next.group ?? group, capDo: next.level ?? level }), { replace: true });
  };
  const goTo = (next: string[]) => {
    setAt({ key: filterKey, cursors: next });
    show({ tab, ranges, page: next.length + 1 });
  };
  // Popup một khách nằm trên đường link; tab, ô số, ô tìm của danh sách giữ nguyên khi mở, đóng.
  const openId = seeDetail ? (sp.get("khach") ?? "") : "";
  const open = (id: string) => {
    setSp((prev) => patchParams(prev, openPatch(id)), { replace: true, state: from });
  };
  // Bấm một dòng thì thêm một bước lịch sử: Back của trình duyệt về danh sách, không nhảy sang màn đứng trước.
  const openFromList = (id: string, the = "") => {
    setSp((prev) => patchParams(prev, { ...openPatch(id), the }), { state: FROM_LIST });
  };
  // Đóng thì lùi đúng bước đó. Mỗi lần mở chỉ lùi một lần: bấm đúp X hay xóa xong sau khi đã Back không lùi quá.
  const canGoBack = useRef(false);
  useEffect(() => {
    canGoBack.current = openId !== "" && isFromList(from);
  }, [openId, from]);
  const closeDetail = () => {
    if (canGoBack.current) {
      canGoBack.current = false;
      void navigate(-1);
    } else open("");
  };
  // Form thêm, sửa nằm trên đường link; đang mở form thì popup khách (nếu có) chờ phía sau.
  const asked = sp.get("sua") ?? "";
  const editId = (asked === "moi" ? canCreate : canEdit) ? asked : "";
  const edit = (id: string) => {
    setSp((prev) => patchParams(prev, { sua: id }), { replace: true, state: from });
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
    if (sp.has("trang")) setSp(patchParams(sp, { trang: "" }), { replace: true, state: from });
  }, [sp, setSp, from]);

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
  const deleted = useDeletedCustomers(seeDeleted);
  const rows = list.data?.items ?? [];

  // Xóa dòng cuối của trang cuối: lùi một trang thay vì đứng ở trang trống.
  const emptied = !deletedTab && !list.isPlaceholderData && list.data?.items.length === 0 && cursors.length > 0;
  if (emptied) setAt({ key: filterKey, cursors: cursors.slice(0, -1) });

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [filterKey, cursor]);

  const changed =
    q !== "" ||
    idText !== "" ||
    group !== "" ||
    level !== "" ||
    urlOf({ tab, ranges, page: 1 }).toString() !== presetUrl(tab);
  const clear = () => {
    setText("");
    setCode("");
    show({ tab, ranges: TAB_PRESET[tab], page: 1, group: "", level: "" });
  };

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Khách hàng"
        actions={
          canCreate ? (
            <CreateMenu later="Nhập excel">
              <DropdownMenuItem
                className="py-1.5"
                onSelect={() => {
                  edit("moi");
                }}
              >
                <UserPlus /> Thêm khách hàng
              </DropdownMenuItem>
            </CreateMenu>
          ) : undefined
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <CustomerTabs
          tab={tab}
          counts={counts.data}
          seeDeleted={seeDeleted}
          deleted={deleted.data?.length}
          onTab={(next) => {
            setAt({ key: "", cursors: [] });
            show({ tab: next, ranges: TAB_PRESET[next], page: 1 });
          }}
        />
        {deletedTab ? (
          <DeletedCustomers onOpen={openFromList} />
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
              {can("customer.care.read") && (
                <FilterSelect
                  label="Nhóm"
                  value={group}
                  options={(groups.data?.items ?? [])
                    .filter((g) => g.enabled)
                    .map((g) => ({ id: g.id, label: g.name }))}
                  onChange={(v) => {
                    setAt({ key: "", cursors: [] });
                    show({ tab, ranges, page: 1, group: v });
                  }}
                />
              )}
              <FilterSelect
                label="Cấp độ"
                value={level}
                options={byRankDesc(levels.data?.items ?? []).map((l) => ({ id: l.id, label: l.name }))}
                onChange={(v) => {
                  setAt({ key: "", cursors: [] });
                  show({ tab, ranges, page: 1, level: v });
                }}
              />
              <LockedItems items={["Mã thẻ", "Loại"]} />
              {loyalty.data?.enabled === false && (columns.has("points") || columns.has("level")) && (
                <span className="text-xs text-muted-foreground">Tích điểm đang tắt</span>
              )}
              <div className="ml-auto flex items-center gap-2">
                <LockedMenu label="Thao tác" size="lg" items={BULK} />
                {!phone && <ColumnMenu c={columns} later={LATER_COLUMNS} />}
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
                <TableLoading />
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
                        <PhoneRow
                          key={c.id}
                          c={c}
                          can={can}
                          onOpen={openFromList}
                          onEdit={edit}
                          onDelete={setDeleting}
                        />
                      ))}
                    </ul>
                  ) : (
                    <DesktopTable
                      rows={rows}
                      columns={columns}
                      measure={columns.measure}
                      can={can}
                      onOpen={openFromList}
                      onPurchases={(id) => {
                        openFromList(id, "mua");
                      }}
                      onEdit={edit}
                      onDelete={setDeleting}
                    />
                  )}
                </div>
              )}
            </div>
            <ListPager
              list={list}
              pages={{ cursors, goTo }}
              size={size}
              onSize={(v) => {
                setSize(v);
                firstPage();
              }}
            />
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
      {deleting !== "" && canDelete && (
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
        <CustomerDetail key={openId} id={openId} onEdit={edit} onClose={closeDetail} />
      )}
    </div>
  );
}

const presetUrl = (tab: TabKey) => urlOf({ tab, ranges: TAB_PRESET[tab], page: 1 }).toString();

function CustomerTabs({
  tab,
  counts,
  deleted,
  seeDeleted,
  onTab,
}: {
  tab: TabKey;
  counts: CustomerCounts | undefined;
  seeDeleted: boolean;
  deleted: number | undefined;
  onTab: (tab: TabKey) => void;
}) {
  const count: Partial<Record<string, number>> = {
    all: counts?.total,
    many: counts?.tabs.buyMany,
    often: counts?.tabs.buyOften,
    lapsed: counts?.tabs.buyLapsed,
  };
  const bar = useTabInView(tab, counts !== undefined && (!seeDeleted || deleted !== undefined));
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
          {TABS.filter((t) => t.key !== "deleted" || seeDeleted).map((t) => {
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
