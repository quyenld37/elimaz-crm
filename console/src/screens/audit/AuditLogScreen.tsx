// Màn Nhật ký thao tác (docs/plan/cai-dat.md, việc 10): ai làm gì, lúc nào, với mục nào. Chỉ xem. Máy chủ trả 50 dòng
// mỗi trang, chỉ tên trường đổi, không có giá trị cũ, mới. Bộ lọc nằm trên đường link.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { useIsMobile } from "@/hooks/use-mobile";
import { countAuditLogs, listAuditActors, listAuditLogs, type AuditLog } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import {
  EmptyBlock,
  ListBody,
  PageHeader,
  Pager,
  PeriodPicker,
  formatDateTime,
  pageNav,
  pageRange,
  parsePeriod,
  useCursors,
  useLinkParams,
  usePerms,
  vnToday,
  writePeriod,
} from "../../shared/khung";
import {
  ACTION_OPTIONS,
  ENTITY_OPTIONS,
  actionText,
  actorOptionText,
  actorText,
  dayRange,
  entityLink,
  entityOptionText,
  entityText,
  fieldsText,
  isUuid,
} from "./auditRules";
import { PickFilter } from "./PickFilter";

const TOPIC = "identity.audit_logs";
const PAGE_SIZE = "50";
const NO_FILTER = { ky: "", tu: "", den: "", nguoi: "", viec: "", muc: "" };

const ACTIONS = ACTION_OPTIONS.map((id) => ({ id, name: actionText(id) }));
const ENTITIES = ENTITY_OPTIONS.map((id) => ({ id, name: entityOptionText(id) }));

function Who({ r }: { r: AuditLog }) {
  const who = actorText(r);
  return (
    <>
      <div className="font-medium">{who.name}</div>
      {who.kind !== who.name && who.kind !== "Nhân viên" && (
        <div className="text-xs text-muted-foreground">{who.kind}</div>
      )}
    </>
  );
}

function Entity({ r }: { r: AuditLog }) {
  const { can } = usePerms();
  const { label, id } = entityText(r);
  const link = entityLink(r);
  const name = id === undefined || isUuid(id) ? undefined : id;
  return (
    <>
      <div>{label}</div>
      {name !== undefined && <div className="text-small break-words text-muted-foreground">{name}</div>}
      {link !== null && can(link.permission) && (
        <Link to={link.to} className="text-small text-primary hover:underline">
          Mở xem
        </Link>
      )}
    </>
  );
}

function Rows({ rows, phone }: { rows: readonly AuditLog[]; phone: boolean }) {
  if (phone) {
    return (
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-1.5 p-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="font-semibold">{actionText(r.action)}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDateTime(r.createdAt)}</span>
            </div>
            <Who r={r} />
            <div>
              <Entity r={r} />
            </div>
            {fieldsText(r.changedFields) !== "—" && (
              <div className="text-small text-foreground-mid">Đổi: {fieldsText(r.changedFields)}</div>
            )}
          </li>
        ))}
      </ul>
    );
  }
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-2.5 align-top whitespace-normal";
  return (
    <Table className="table-fixed">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(head, "w-40 pl-4")}>Thời gian</TableHead>
          <TableHead className={cn(head, "w-48")}>Người làm</TableHead>
          <TableHead className={cn(head, "w-64")}>Thao tác</TableHead>
          <TableHead className={cn(head, "w-56")}>Mục</TableHead>
          <TableHead className={cn(head, "pr-4")}>Trường đổi</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className={cn(cell, "pl-4 tabular-nums")}>{formatDateTime(r.createdAt)}</TableCell>
            <TableCell className={cell}>
              <Who r={r} />
            </TableCell>
            <TableCell className={cn(cell, "font-medium")}>{actionText(r.action)}</TableCell>
            <TableCell className={cell}>
              <Entity r={r} />
            </TableCell>
            <TableCell className={cn(cell, "pr-4 break-words text-foreground-mid")}>
              {fieldsText(r.changedFields)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function AuditLogScreen() {
  const [sp, change] = useLinkParams();
  const phone = useIsMobile();
  const today = vnToday(new Date(useNow()));
  const period = parsePeriod(sp, today);
  const range = dayRange(period.from, period.to);
  const [actorId, action, entityType] = [sp.get("nguoi") ?? "", sp.get("viec") ?? "", sp.get("muc") ?? ""];
  const filter = {
    ...("error" in range ? {} : range),
    ...(actorId === "" ? {} : { actorId }),
    ...(action === "" ? {} : { action }),
    ...(entityType === "" ? {} : { entityType }),
  };
  const pages = useCursors(filter);
  const query = { ...filter, ...pages.page };
  const list = useQuery({
    queryKey: queryKey(TOPIC, "list", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listAuditLogs({ query })),
  });
  const count = useQuery({
    queryKey: queryKey(TOPIC, "count", filter),
    queryFn: () => unwrap(countAuditLogs({ query: filter })),
  });
  const actors = useQuery({
    queryKey: queryKey(TOPIC, "actors"),
    queryFn: () => unwrap(listAuditActors()),
  });
  const rows = list.data?.items ?? [];
  const filtered = Object.keys(NO_FILTER).some((k) => sp.has(k));
  const clear = () => {
    change(NO_FILTER);
  };
  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Nhật ký thao tác" />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
          <PeriodPicker
            period={period}
            today={today}
            onPick={(p) => {
              const next = new URLSearchParams();
              writePeriod(next, p);
              change({ ky: "", tu: "", den: "", ...Object.fromEntries(next) });
            }}
            onClear={() => {
              change({ ky: "", tu: "", den: "" });
            }}
          />
          <PickFilter
            label="Mọi người"
            value={actorId}
            options={(actors.data?.items ?? []).map((a) => ({ id: a.id, name: actorOptionText(a) }))}
            onChange={(v) => {
              change({ nguoi: v });
            }}
          />
          <PickFilter
            label="Mọi thao tác"
            value={action}
            options={ACTIONS}
            onChange={(v) => {
              change({ viec: v });
            }}
          />
          <PickFilter
            label="Mọi loại mục"
            value={entityType}
            options={ENTITIES}
            onChange={(v) => {
              change({ muc: v });
            }}
          />
          {filtered && (
            <Button variant="ghost" size="lg" onClick={clear}>
              Xóa lọc
            </Button>
          )}
        </div>
        <ListBody
          list={list}
          what="nhật ký thao tác"
          at={`${pages.key} ${pages.cursor ?? ""}`}
          empty={
            rows.length > 0 ? null : (
              <EmptyBlock title="Không có thao tác nào khớp" text="Đổi khoảng ngày hoặc bỏ bớt bộ lọc." />
            )
          }
        >
          <Rows rows={rows} phone={phone} />
        </ListBody>
        {rows.length > 0 && (
          <Pager
            {...pageRange(pages.cursors.length, PAGE_SIZE, rows.length)}
            total={count.data?.total}
            size={PAGE_SIZE}
            {...pageNav(pages.cursors, list.isPlaceholderData ? undefined : list.data?.nextCursor, pages.goTo)}
          />
        )}
      </Card>
    </div>
  );
}
