// Danh sách coupon (plan docs/plan/khuyen-mai.md việc 1): mã lẻ và đợt mã trong một bảng như Nhanh. Thêm, sửa, xem mở
// popup trên danh sách bằng đường link (?sua=, ?xem=); chữ đang tìm không nằm trên đường link.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { ChevronDown, Ellipsis, Lock, Plus, Search, Settings2, X } from "lucide-react";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItem,
  PageHeader,
  Pager,
  SIZES,
  TEXT_LATER,
  formatCount,
  pageNav,
  pageRange,
  useColumns,
  useDebounced,
  usePerms,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import { DateField } from "./DateField";
import { LockedField } from "./LockedField";
import { ProgramDetail } from "./ProgramDetail";
import { ProgramForm } from "./ProgramForm";
import { DesktopTable, PhoneRow, type RowProps } from "./ProgramTable";
import { countPrograms, listPrograms, type ProgramRef } from "./pendingApi";
import { LATER_COLUMNS, NARROW_HIDDEN, PROGRAM_COLUMNS, PROGRAM_COLUMNS_KEY } from "./programColumns";
import { PROGRAM_TOPIC } from "./programData";
import { TABS } from "./programRules";
import { useProgramJobs } from "./useProgramJobs";

const NARROW = "(width < 1440px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;

const refText = (p: ProgramRef) => `${p.kind}.${p.id}`;
function parseRef(s: string | null): ProgramRef | null {
  const [kind, id] = (s ?? "").split(".");
  return (kind === "coupon" || kind === "batch") && id !== undefined && id !== "" ? { kind, id } : null;
}

export function ProgramList() {
  const [sp, setSp] = useSearchParams();
  /** Chuỗi rỗng: bỏ khỏi đường link. */
  const set = (patch: Record<string, string>) => {
    setSp(
      (old) => {
        const next = new URLSearchParams(old);
        for (const [k, v] of Object.entries(patch)) {
          if (v === "") next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };
  const tab = TABS.find((t) => t.key === sp.get("tab"))?.key ?? "all";
  const rawDay = sp.get("ngay") ?? "";
  const day = /^\d{4}-\d{2}-\d{2}$/u.test(rawDay) ? rawDay : "";
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const viewing = parseRef(sp.get("xem"));
  const editing = sp.get("sua");
  const editRef = parseRef(editing);

  const { can } = usePerms();
  const canManage = can("promotion.manage");
  const formOpen = canManage && (editing === "moi" || editRef !== null);
  const phone = useIsMobile();
  const narrow = useSyncExternalStore(onNarrow, isNarrow);
  const columns = useColumns(PROGRAM_COLUMNS_KEY, PROGRAM_COLUMNS, narrow ? NARROW_HIDDEN : []);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const q = useDebounced(name.trim());
  const codeQ = useDebounced(code.trim());
  const jobs = useProgramJobs((p) => {
    if (viewing?.id === p.id) set({ xem: "" });
  });

  const counts = useQuery({ queryKey: queryKey(PROGRAM_TOPIC, "counts"), staleTime: 0, queryFn: countPrograms });
  const filter = {
    tab,
    ...(q === "" ? {} : { q }),
    ...(codeQ === "" ? {} : { code: codeQ }),
    ...(day === "" ? {} : { day }),
    limit: Number(size),
  };
  const filtered = q !== "" || codeQ !== "" || day !== "";
  const filterKey = JSON.stringify(filter);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const cursor = cursors.at(-1);
  const query = { ...filter, ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey(PROGRAM_TOPIC, "list", query),
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => listPrograms(query),
  });
  const rows = list.data?.items ?? [];
  const nextCursor = list.isPlaceholderData ? undefined : list.data?.nextCursor;

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [filterKey, cursor]);

  const row: RowProps = {
    linkTo: (p) => {
      const next = new URLSearchParams(sp);
      next.set("xem", refText(p));
      return `?${next.toString()}`;
    },
    open: (p) => {
      set({ xem: refText(p) });
    },
    canManage,
    busy: jobs.busy,
    onAct: (a, p) => {
      if (a === "edit") set({ sua: refText(p) });
      else jobs.run(a, p);
    },
  };

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Coupon"
        actions={
          <>
            <MoreMenu />
            {canManage && (
              <CreateMenu
                onCoupon={() => {
                  set({ sua: "moi" });
                }}
              />
            )}
          </>
        }
      />
      <CouponSettings />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={tab}
          onValueChange={(v) => {
            set({ tab: v === "all" ? "" : v });
          }}
        >
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Trạng thái chương trình"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              {TABS.map((t) => (
                <TabsTrigger
                  key={t.key}
                  value={t.key}
                  className="flex-none gap-1.5 px-3 group-data-horizontal/tabs:after:bottom-[-2px] after:bg-primary data-active:text-primary-strong"
                >
                  {t.text}
                  {counts.data !== undefined && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatCount(counts.data[t.key])}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <div className="grid shrink-0 grid-cols-2 items-center gap-2 border-b p-3 md:flex md:flex-wrap">
          <LockedFilter text="Kho hàng" />
          <SearchField
            label="ID"
            placeholder="ID, mã coupon"
            className="md:w-40 md:shrink-0"
            value={code}
            onChange={setCode}
          />
          <DateField
            label="Ngày thực hiện"
            placeholder="Ngày thực hiện"
            className="md:w-40"
            clearable
            value={day}
            onChange={(v) => {
              set({ ngay: v });
            }}
          />
          <SearchField
            label="Tên"
            placeholder="Tên chương trình"
            className="max-md:order-first max-md:col-span-2 md:min-w-48 md:flex-1"
            value={name}
            onChange={setName}
          />
          <LockedFilter text="Sản phẩm" />
          {!phone && <ColumnMenu c={columns} later={LATER_COLUMNS} />}
        </div>
        <div
          ref={scroller}
          className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible"
        >
          {list.data === undefined && list.isError ? (
            <ErrorBlock error={list.error} what="danh sách coupon" onRetry={() => void list.refetch()} />
          ) : list.data === undefined ? (
            <div className="p-4">
              <LoadingLines n={9} />
            </div>
          ) : rows.length === 0 ? (
            <EmptyBlock
              title={filtered ? "Không có chương trình nào khớp" : "Chưa có chương trình nào"}
              text={filtered ? "Bỏ bớt bộ lọc hoặc xem tab Tất cả." : "Bấm Thêm mới để tạo mã giảm giá."}
              action={
                filtered ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setName("");
                      setCode("");
                      set({ ngay: "" });
                    }}
                  >
                    Xóa lọc
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y divide-input">
                  {rows.map((p) => (
                    <PhoneRow key={p.id} p={p} {...row} />
                  ))}
                </ul>
              ) : (
                <DesktopTable rows={rows} columns={columns} measure={columns.measure} {...row} />
              )}
            </div>
          )}
        </div>
        {rows.length > 0 && (
          <Pager
            {...pageRange(cursors.length, size, rows.length)}
            // Số đếm của tab không tính bộ lọc, nên đang lọc thì không ghi tổng.
            total={filtered ? undefined : counts.data?.[tab]}
            size={size}
            onSize={(v) => {
              set({ dong: v === "50" ? "" : v });
            }}
            {...pageNav(cursors, nextCursor, (next) => {
              setAt({ key: filterKey, cursors: next });
            })}
          />
        )}
      </Card>
      {/* Mỗi lúc một popup: hai popup cùng dựng khi tải lại trang thì trình đọc màn hình không vào được cái nào. */}
      {viewing !== null && !formOpen && (
        <ProgramDetail
          key={viewing.id}
          of={viewing}
          canManage={canManage}
          jobs={jobs}
          onEdit={() => {
            set({ sua: refText(viewing) });
          }}
          onClose={() => {
            set({ xem: "" });
          }}
        />
      )}
      {formOpen && (
        <ProgramForm
          key={editing}
          of={editRef}
          onClose={() => {
            set({ sua: "" });
          }}
          onView={(p) => {
            set({ sua: "", xem: refText(p) });
          }}
          onListed={() => {
            // Chương trình vừa tạo phải thấy được ngay ở đầu danh sách, dù đang lọc gì.
            setName("");
            setCode("");
            set({ sua: "", xem: "", tab: "", ngay: "" });
          }}
        />
      )}
      {jobs.dialogs}
    </div>
  );
}

function CreateMenu({ onCoupon }: { onCoupon: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" className="h-10 max-md:h-11">
          <Plus /> Thêm mới <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem className="py-1.5" onSelect={onCoupon}>
          Thêm Coupon
        </DropdownMenuItem>
        <LockedItem text="Thêm Voucher" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MoreMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="lg" className="h-10 max-md:size-11">
          <span className="max-md:sr-only">Thao tác</span>
          <ChevronDown className="max-md:hidden" />
          <Ellipsis className="md:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <LockedItem text="Danh sách coupon" why="Xem mã của từng chương trình: bấm vào dòng" />
        <LockedItem text="Xuất dữ liệu" />
        <LockedItem text="Xóa các chương trình đã chọn" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Khối Cài đặt coupon của Nhanh: chưa làm, thu gọn sẵn. */
function CouponSettings() {
  return (
    <Collapsible className="shrink-0 rounded-xl border bg-card">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" className="group h-11 w-full justify-start gap-2 rounded-xl px-4 font-semibold">
          <Settings2 className="text-muted-foreground" /> Cài đặt coupon
          <span className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground">
            <Lock className="size-3" aria-hidden /> làm sau
          </span>
          <ChevronDown className="ml-auto text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-3 border-t p-4 sm:grid-cols-2 lg:grid-cols-4">
        <LockedField label="Thứ tự áp dụng coupon" text="So với chương trình khuyến mại" />
        <LockedField label="Tặng khi in, gửi: đơn từ" text="Giá trị tối thiểu" />
        <LockedField label="Tặng khi in, gửi: đơn đến" text="Giá trị tối đa" />
        <LockedField label="Số lượng coupon tặng" text="Số mã mỗi đơn" />
      </CollapsibleContent>
    </Collapsible>
  );
}

function LockedFilter({ text }: { text: string }): ReactNode {
  return (
    <Button variant="outline" disabled className="h-9 justify-between font-normal max-md:h-11">
      {text} <Lock aria-label="Đang khóa" className="size-3.5" />
    </Button>
  );
}

function SearchField({
  label,
  placeholder,
  className,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  className?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <InputGroup className={cn("h-9 max-md:h-11", className)}>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        aria-label={label}
        placeholder={placeholder}
        maxLength={120}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {value !== "" && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label={`Xóa ô ${label}`}
            onClick={() => {
              onChange("");
            }}
          >
            <X />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}
