// Việc hôm nay (việc 1): ba nhóm Quá hạn, Hôm nay, 7 ngày tới. Máy tính một bảng, điện thoại mỗi việc một thẻ.
import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";
import { CircleCheckBig, Gift, Lock, MessageCircle, Phone as PhoneIcon, PhoneOff, RefreshCw } from "lucide-react";
import { useNow } from "../../../app/useNow";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  FilterSelect,
  ListPager,
  LockedMenu,
  SearchBox,
  TableLoading,
  formatCount,
  formatDate,
  useDebounced,
  useDialogLink,
  usePerms,
  keptState,
  useKeptScroll,
} from "../../../shared/khung";
import { searchable } from "../tabRules";
import { careKey, listCareStaff, listCareTasks } from "./careApi";
import { useCareList } from "./useCare";
import { KindBadge, Phone } from "./careParts";
import {
  contactText,
  GROUPS,
  GROUP_TEXT,
  KINDS,
  KIND_TEXT,
  TASK_OPENERS,
  dueText,
  groupOf,
  reachOf,
} from "./careRules";
import type { CareTask } from "../../../api";
import { WorkPopup } from "./WorkPopup";

const REACH_ICON = { message: MessageCircle, call: PhoneIcon, visit: PhoneIcon, none: PhoneOff } as const;

const useKeptText = keptState("");
const useKeptSize = keptState("50");

export function TaskList() {
  const [sp, change] = useDialogLink(TASK_OPENERS);
  const phone = useIsMobile();
  const now = useNow();
  const work = usePerms().can("customer.care.work");
  // Tên, SĐT đang tìm không nằm trên đường link.
  const [text, setText] = useKeptText();
  const typed = useDebounced(text.trim());
  const q = searchable(typed) ? typed : "";
  const [size, setSize] = useKeptSize();
  const kind = KINDS.find((k) => k === sp.get("loai"));
  const by = sp.get("nguoi") ?? "";
  const filter = {
    ...(kind === undefined ? {} : { kind }),
    ...(by === "" ? {} : { by }),
    ...(q === "" ? {} : { q }),
    limit: Number(size),
  };
  const { pages, list } = useCareList("tasks", filter, listCareTasks);
  const scroller = useKeptScroll(pages.key + (pages.cursor ?? ""), list.data !== undefined);
  const staff = useQuery({ queryKey: careKey("staff"), queryFn: listCareStaff });
  const rows = list.data?.items ?? [];
  const groups = GROUPS.map((g) => ({
    g,
    n: list.data?.counts[g] ?? 0,
    rows: rows.filter((t) => groupOf(t, now) === g),
  })).filter((x) => x.rows.length > 0);
  const filtered = kind !== undefined || by !== "" || q !== "";
  const openId = sp.get("viec") ?? "";
  const open = (id: string) => {
    change({ viec: id });
  };
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
        <SearchBox
          label="Khách hàng"
          placeholder="Khách hàng: tên, SĐT"
          maxLength={100}
          value={text}
          onChange={setText}
          className="w-full md:w-72"
        />
        <div className="contents max-md:grid max-md:w-full max-md:grid-cols-2 max-md:gap-2">
          <FilterSelect
            label="Loại việc"
            value={kind ?? ""}
            options={KINDS.map((id) => ({ id, label: KIND_TEXT[id] }))}
            onChange={(v) => {
              change({ loai: v });
            }}
          />
          <FilterSelect
            label="Người làm gần nhất"
            value={by}
            options={(staff.data?.items ?? []).map((s) => ({ id: s.id, label: s.name }))}
            onChange={(v) => {
              change({ nguoi: v });
            }}
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <LockedMenu label="Thao tác" size="lg" items={["Giao việc cho người khác", "Làm hàng loạt", "Xuất Excel"]} />
        </div>
      </div>
      {list.isError && list.data !== undefined && (
        <div role="alert" className="flex shrink-0 items-center gap-3 bg-st-amber-bg px-4 py-2 text-st-amber-fg">
          <span className="mr-auto">Chưa tải được bản mới, đang hiện danh sách cũ.</span>
          <Button variant="outline" size="sm" className="max-md:h-9" onClick={() => void list.refetch()}>
            <RefreshCw /> Tải lại
          </Button>
        </div>
      )}
      <div
        ref={scroller}
        className={cn(
          "min-h-0 flex-1 transition-opacity md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible",
          list.isPlaceholderData && "pointer-events-none opacity-50",
        )}
      >
        {list.data === undefined && list.isError ? (
          <ErrorBlock error={list.error} what="danh sách việc" onRetry={() => void list.refetch()} />
        ) : list.data === undefined ? (
          <TableLoading />
        ) : rows.length === 0 ? (
          filtered ? (
            <EmptyBlock
              title="Không có việc nào khớp"
              text="Bỏ bớt bộ lọc, hoặc tìm bằng đuôi SĐT."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setText("");
                    change({ loai: "", nguoi: "" });
                  }}
                >
                  Xóa lọc
                </Button>
              }
            />
          ) : (
            <EmptyBlock icon={CircleCheckBig} title="Hôm nay không còn việc nào" />
          )
        ) : phone ? (
          groups.map(({ g, n, rows: of }) => (
            <section key={g} aria-label={GROUP_TEXT[g]}>
              <GroupHead name={GROUP_TEXT[g]} n={n} late={g === "overdue"} />
              <ul className="divide-y divide-input">
                {of.map((t) => (
                  <PhoneRow key={t.id} t={t} now={now} {...(work ? { onOpen: open } : {})} />
                ))}
              </ul>
            </section>
          ))
        ) : (
          <Table className="min-w-[1056px] table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-muted">
              <TableRow>
                <TableHead className="w-[210px] pl-4">Khách hàng</TableHead>
                <TableHead className="w-[196px]">Việc gì</TableHead>
                <TableHead>Vì sao</TableHead>
                <TableHead className="w-[136px]">Hạn</TableHead>
                <TableHead className="w-[228px]">Liên hệ bằng</TableHead>
                <TableHead className="w-[88px]">
                  <span className="sr-only">Làm</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map(({ g, n, rows: of }) => (
                <Fragment key={g}>
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="p-0">
                      <GroupHead name={GROUP_TEXT[g]} n={n} late={g === "overdue"} />
                    </TableCell>
                  </TableRow>
                  {of.map((t) => (
                    <DesktopRow key={t.id} t={t} now={now} {...(work ? { onOpen: open } : {})} />
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t px-4 py-2 text-small text-muted-foreground">
        <Gift aria-hidden className="size-4" /> Quà sinh nhật cần nhắn
        <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />
      </div>
      <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      {work && openId !== "" && (
        <WorkPopup
          key={openId}
          taskId={openId}
          onNext={() => {
            const i = rows.findIndex((t) => t.id === openId);
            open(rows[i + 1]?.id ?? "");
          }}
          onClose={() => {
            open("");
          }}
        />
      )}
    </>
  );
}

function GroupHead({ name, n, late }: { name: string; n: number; late: boolean }) {
  return (
    <h2 className={cn("bg-page px-4 py-2 text-small font-semibold", late ? "text-st-red-fg" : "text-foreground-mid")}>
      {name} <span className="tabular-nums">({formatCount(n)})</span>
    </h2>
  );
}

/** Vì sao có việc: đơn, món, ngày giao; lần gọi trước; ghi chú. */
function Why({ t }: { t: CareTask }) {
  const o = t.order;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {o !== undefined && (
        <>
          <span className="line-clamp-2">
            {o.item}
            {o.moreItems > 0 && <span className="text-foreground-mid"> và {formatCount(o.moreItems)} món khác</span>}
          </span>
          <span className="text-xs text-foreground-mid tabular-nums">
            {o.code} · {o.returned ? "Hoàn" : "Giao"} {formatDate(o.at)}
          </span>
        </>
      )}
      {t.note !== undefined && <span className="line-clamp-2 text-small">“{t.note}”</span>}
      {t.last !== undefined && t.last.contact !== "reached" && (
        <span className="text-xs text-st-amber-fg">
          {t.last.byName}: {contactText(t.last.contact, t.last.method).toLowerCase()}
          {t.missed > 0 && ` (${String(t.missed)} lần)`}
        </span>
      )}
    </div>
  );
}

const Due = ({ t, now }: { t: CareTask; now: number }) => (
  <span className={cn("tabular-nums", groupOf(t, now) === "overdue" && "font-semibold text-st-red-fg")}>
    {dueText(t, now)}
  </span>
);

function Reach({ t, now }: { t: CareTask; now: number }) {
  const r = reachOf(t, now);
  const Icon = REACH_ICON[r.by];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 tabular-nums",
        r.by === "message" ? "text-st-green-fg" : r.by === "none" ? "text-foreground-mid" : undefined,
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" /> <span className="whitespace-nowrap">{r.text}</span>
    </span>
  );
}

interface RowProps {
  t: CareTask;
  now: number;
  /** Không có: chỉ được xem. */
  onOpen?: (id: string) => void;
}

const WorkButton = ({ t, onOpen, className }: { t: CareTask; onOpen: (id: string) => void; className?: string }) => (
  <Button
    variant="secondary"
    className={className}
    aria-label={`Làm việc của ${t.customer.name}`}
    onClick={() => {
      onOpen(t.id);
    }}
  >
    Làm
  </Button>
);

function DesktopRow({ t, now, onOpen }: RowProps) {
  return (
    <TableRow className="[&>td]:py-3 [&>td]:align-top [&>td]:whitespace-normal">
      <TableCell className="pl-4">
        <div className="line-clamp-2 font-semibold">{t.customer.name}</div>
        <Phone c={t.customer} />
      </TableCell>
      <TableCell>
        <KindBadge kind={t.kind} />
      </TableCell>
      <TableCell>
        <Why t={t} />
      </TableCell>
      <TableCell>
        <Due t={t} now={now} />
      </TableCell>
      <TableCell>
        <Reach t={t} now={now} />
      </TableCell>
      <TableCell className="pr-4 text-right">{onOpen !== undefined && <WorkButton t={t} onOpen={onOpen} />}</TableCell>
    </TableRow>
  );
}

function PhoneRow({ t, now, onOpen }: RowProps) {
  return (
    <li className="flex flex-col gap-2 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="line-clamp-2 font-semibold">{t.customer.name}</div>
          <Phone c={t.customer} />
        </div>
        <Due t={t} now={now} />
      </div>
      <KindBadge kind={t.kind} />
      <Why t={t} />
      <div className="flex items-center justify-between gap-3">
        <Reach t={t} now={now} />
        {onOpen !== undefined && <WorkButton t={t} onOpen={onOpen} className="h-11 min-w-24" />}
      </div>
    </li>
  );
}
