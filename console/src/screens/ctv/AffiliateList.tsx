// Danh sách CTV /ctv (plan docs/plan/ctv.md việc 1). Tab, nhóm, ô Đã xóa và hồ sơ đang mở (?ctv=<mã nội bộ>) nằm trên
// đường link; chữ tìm thì không. Popup hồ sơ (AffiliateDialog) đọc ?ctv=.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useSearchParams } from "react-router";
import { Plus, Search, UserSearch, Users } from "lucide-react";
import { listAffiliates, type AffiliateListItem } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  ColumnHead,
  ColumnMenu,
  ColumnTable,
  EmptyBlock,
  ErrorBlock,
  LockedMenu,
  Money,
  PageHeader,
  Pager,
  SIZES,
  StatusBadge,
  formatCount,
  formatDate,
  pageNav,
  patchParams,
  useColumns,
  useCursors,
  useDebounced,
  usePerms,
  type ColumnSpec,
  type Columns,
} from "../../shared/khung";
import { AffiliateDialog } from "./AffiliateDialog";
import { AffiliateForm } from "./AffiliateForm";
import { OPEN_TIERS, STATUS_HUE, STATUS_TEXT, TABS, TIER_TEXT, readUrl } from "./ctvRules";

type ColumnId = "ctv" | "joined" | "papers" | "recent" | "pending" | "approved" | "status";

const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "ctv", label: "CTV", width: 220, flex: true, locked: true, pin: "start" },
  { id: "joined", label: "Đăng ký", width: 128 },
  { id: "papers", label: "Giấy tờ", width: 184 },
  { id: "recent", label: "30 ngày qua", width: 128 },
  { id: "pending", label: "Chờ duyệt", width: 112 },
  { id: "approved", label: "Được duyệt", width: 120 },
  { id: "status", label: "Trạng thái", width: 156 },
];

const ALIGN: Partial<Record<ColumnId, string>> = {
  ctv: "pl-4",
  recent: "text-right",
  pending: "text-right",
  approved: "text-right",
};

const ALL_TIERS = "all";

export function AffiliateList() {
  const [sp, setSp] = useSearchParams();
  const { tab, tier, erased } = readUrl(sp);
  const { can } = usePerms();
  const phone = useIsMobile();
  const columns = useColumns("crm.ctv.cot", COLUMNS);
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const [size, setSize] = useState<string>("50");
  const [adding, setAdding] = useState(false);
  const canAdd = can("affiliate.manage");

  const change = (patch: Record<string, string>) => {
    setSp((prev) => patchParams(prev, patch), { replace: true });
  };
  const open = (id: string) => {
    change({ ctv: id, the: "" });
  };
  const opened = sp.get("ctv");

  const filter = {
    ...(tab === "all" ? {} : { status: tab }),
    ...(tier === undefined ? {} : { tier }),
    ...(erased ? { erased: true } : {}),
    ...(q === "" ? {} : { q }),
    limit: Number(size),
  };
  const pages = useCursors(filter);
  const query = { ...filter, ...pages.page };
  const list = useQuery({
    queryKey: queryKey("affiliate", "list", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listAffiliates({ query })),
  });
  const rows = list.data?.items ?? [];
  const from = pages.cursors.length * Number(size);
  const counts = list.data?.counts;
  const countOf = (key: string) =>
    counts === undefined
      ? undefined
      : key === "all"
        ? Object.values(counts).reduce((n, x) => n + x, 0)
        : (counts[key] ?? 0);

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [pages.key, pages.cursor]);

  const filtered = q !== "" || tier !== undefined;
  const clear = () => {
    setText("");
    change({ nhom: "" });
  };

  const addButton = (
    <Button
      size="lg"
      className="h-10 max-md:h-11"
      onClick={() => {
        setAdding(true);
      }}
    >
      <Plus /> Thêm CTV
    </Button>
  );

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Danh sách CTV" actions={canAdd ? addButton : undefined} />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <StatusTabs
          tab={tab}
          countOf={countOf}
          onTab={(next) => {
            change({ "trang-thai": next === "all" ? "" : next });
          }}
        />
        <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
          <InputGroup className="h-9 w-full md:w-72">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Tìm CTV"
              placeholder="Tìm mã hoặc họ tên"
              autoComplete="off"
              maxLength={100}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </InputGroup>
          <Select
            value={tier ?? ALL_TIERS}
            onValueChange={(v) => {
              change({ nhom: v === ALL_TIERS ? "" : v });
            }}
          >
            <SelectTrigger aria-label="Nhóm" className="h-9! w-48 max-md:flex-1">
              <SelectValue placeholder="Chọn nhóm" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TIERS}>Mọi nhóm</SelectItem>
              {OPEN_TIERS.map((t) => (
                <SelectItem key={t} value={t}>
                  {TIER_TEXT[t]}
                </SelectItem>
              ))}
              <SelectItem value="referrer" disabled>
                {TIER_TEXT.referrer} (đang khóa)
              </SelectItem>
            </SelectContent>
          </Select>
          <Label className="flex h-9 cursor-pointer items-center gap-2 px-1 font-normal">
            <Checkbox
              checked={erased}
              onCheckedChange={(v) => {
                change({ "da-xoa": v === true ? "1" : "" });
              }}
            />
            Đã xóa
          </Label>
          <div className="ml-auto flex items-center gap-2">
            <LockedMenu label="Thao tác" size="lg" items={["Xuất dữ liệu", "Gửi tin hàng loạt"]} />
            {!phone && <ColumnMenu c={columns} />}
          </div>
        </div>
        <div
          ref={scroller}
          className="min-h-0 flex-1 border-t md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible"
        >
          {list.data === undefined && list.isError ? (
            <ErrorBlock error={list.error} what="danh sách CTV" onRetry={() => void list.refetch()} />
          ) : list.data === undefined ? (
            <Loading />
          ) : rows.length === 0 ? (
            filtered ? (
              <EmptyBlock
                icon={UserSearch}
                title="Không tìm thấy CTV nào"
                text="Thử mã CTV, một phần họ tên, hoặc bỏ bớt bộ lọc."
                action={
                  <Button variant="outline" onClick={clear}>
                    Xóa lọc
                  </Button>
                }
              />
            ) : erased ? (
              <EmptyBlock icon={Users} title="Không có hồ sơ đã xóa ở mục này" />
            ) : tab !== "all" ? (
              <EmptyBlock icon={Users} title="Không có CTV ở mục này" />
            ) : (
              <EmptyBlock icon={Users} title="Chưa có CTV nào" {...(canAdd ? { action: addButton } : {})} />
            )
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y divide-input">
                  {rows.map((c) => (
                    <PhoneRow key={c.id} c={c} onOpen={open} />
                  ))}
                </ul>
              ) : (
                <DesktopTable rows={rows} columns={columns} measure={columns.measure} onOpen={open} />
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
            }}
            {...pageNav(pages.cursors, list.isPlaceholderData ? undefined : list.data?.nextCursor, pages.goTo)}
          />
        )}
      </Card>
      {opened !== null && (
        <AffiliateDialog
          key={opened}
          id={opened}
          onClose={() => {
            change({ ctv: "", the: "", "hh-tt": "", hh: "" });
          }}
        />
      )}
      {adding && canAdd && (
        <AffiliateForm
          onClose={() => {
            setAdding(false);
          }}
          onOpen={(id) => {
            setAdding(false);
            open(id);
          }}
        />
      )}
    </div>
  );
}

function StatusTabs({
  tab,
  countOf,
  onTab,
}: {
  tab: string;
  countOf: (key: string) => number | undefined;
  onTab: (tab: string) => void;
}) {
  // Điện thoại: hàng tab dài hơn màn, mở thẳng đường link thì cuộn tới tab đang đứng.
  const bar = useRef<HTMLDivElement>(null);
  const counted = countOf("all") !== undefined;
  useEffect(() => {
    bar.current?.querySelector('[data-state="active"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab, counted]);
  return (
    <Tabs value={tab} onValueChange={onTab}>
      <div ref={bar} className="no-scrollbar shrink-0 overflow-x-auto border-b">
        <TabsList
          variant="line"
          aria-label="Trạng thái CTV"
          className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
        >
          {TABS.map((t) => {
            const n = countOf(t.key);
            return (
              <TabsTrigger
                key={t.key}
                value={t.key}
                className="flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
              >
                {t.text}
                {n !== undefined && (
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      t.key === "pending" && n > 0
                        ? "rounded-full bg-primary px-1.5 font-semibold text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {formatCount(n)}
                  </span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </div>
    </Tabs>
  );
}

/** Bấm chỗ trống của dòng là mở hồ sơ; nút trong dòng làm việc của chúng. */
function openRow(e: MouseEvent<HTMLElement>, open: () => void) {
  const t = e.target;
  if (t instanceof Element && e.currentTarget.contains(t) && t.closest("a, button") === null) open();
}

function Name({ c, onOpen }: { c: AffiliateListItem; onOpen: (id: string) => void }) {
  return (
    <Button
      variant="link"
      className="h-auto max-w-full justify-start p-0 font-semibold text-foreground"
      onClick={() => {
        onOpen(c.id);
      }}
    >
      <span className="truncate">{c.fullName}</span>
    </Button>
  );
}

const codeAndTier = (c: AffiliateListItem) => `${c.code ?? "Chưa có mã"} · ${TIER_TEXT[c.tier]}`;

/** Số dư âm (hoàn hàng sau khi đã trả) chữ đỏ. */
const Balance = ({ value, className }: { value: number; className?: string }) => (
  <Money value={value} className={cn(value < 0 && "text-st-red-fg [&>span]:text-st-red-fg", className)} />
);

const profileText = (c: AffiliateListItem) =>
  !c.hasProfile ? "Chưa có" : c.profileVerified ? "Đã duyệt" : "Chờ duyệt";

function Cell({ id, c, onOpen }: { id: ColumnId; c: AffiliateListItem; onOpen: (id: string) => void }) {
  switch (id) {
    case "ctv":
      return (
        <>
          <Name c={c} onOpen={onOpen} />
          <div className="truncate text-xs text-foreground-mid tabular-nums">{codeAndTier(c)}</div>
        </>
      );
    case "joined":
      return (
        <>
          <div className="tabular-nums">{formatDate(c.createdAt)}</div>
          <div className="text-xs text-foreground-mid">{c.appliedVia === "web" ? "Trên web" : "Nhân viên nhập"}</div>
        </>
      );
    case "papers":
      return (
        <>
          <div>{c.identityVerified ? "Đã xác thực" : "Chưa xác thực"}</div>
          <div className="text-xs text-foreground-mid">Nhận tiền: {profileText(c)}</div>
        </>
      );
    case "recent":
      return (
        <>
          <div className="tabular-nums">{formatCount(c.ordersRecent)} đơn</div>
          <Money value={c.deliveredRecent} className="text-xs text-foreground-mid" />
        </>
      );
    case "pending":
      return <Money value={c.pending} />;
    case "approved":
      return <Balance value={c.approved} className="font-semibold" />;
    case "status":
      return <StatusBadge hue={STATUS_HUE[c.status]}>{STATUS_TEXT[c.status]}</StatusBadge>;
  }
}

function DesktopTable({
  rows,
  columns,
  measure,
  onOpen,
}: {
  rows: readonly AffiliateListItem[];
  columns: Columns<ColumnId>;
  measure: Columns<ColumnId>["measure"];
  onOpen: (id: string) => void;
}) {
  return (
    <ColumnTable
      measure={measure}
      width={columns.total}
      head={columns.shown.map((col) => (
        <ColumnHead key={col.id} col={col} align={ALIGN[col.id]}>
          {col.label}
        </ColumnHead>
      ))}
    >
      <TableBody>
        {rows.map((c) => (
          // Nền phải đặc: cột ghim lấy nền này để che phần cuộn bên dưới.
          <TableRow
            key={c.id}
            className="cursor-pointer border-0 bg-card transition-none hover:bg-muted"
            onClick={(e) => {
              openRow(e, () => {
                onOpen(c.id);
              });
            }}
          >
            {columns.shown.map((col) => (
              <TableCell
                key={col.id}
                style={col.style}
                className={cn("border-b py-3 align-middle whitespace-normal", ALIGN[col.id], col.className)}
              >
                <Cell id={col.id} c={c} onOpen={onOpen} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ColumnTable>
  );
}

function PhoneRow({ c, onOpen }: { c: AffiliateListItem; onOpen: (id: string) => void }) {
  return (
    <li
      className="flex flex-col gap-2 p-3"
      onClick={(e) => {
        openRow(e, () => {
          onOpen(c.id);
        });
      }}
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Name c={c} onOpen={onOpen} />
          <div className="text-xs text-foreground-mid tabular-nums">{c.code ?? "Chưa có mã"}</div>
        </div>
        <StatusBadge hue={STATUS_HUE[c.status]} className="shrink-0">
          {STATUS_TEXT[c.status]}
        </StatusBadge>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-foreground-mid">Được duyệt</span>
        <Balance value={c.approved} className="text-base font-semibold" />
      </div>
    </li>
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
