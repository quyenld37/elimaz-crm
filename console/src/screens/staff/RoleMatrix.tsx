// Tab Phân quyền nhóm: bảng chức năng × nhóm, tích là lưu ngay. Máy tính: 14 cột, tiêu đề và cột Chức năng đứng yên.
// Điện thoại: chọn một nhóm, danh sách dọc. Mỗi module một cụm content-visibility để trình duyệt chỉ vẽ cụm đang thấy.
import { memo, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Lock, RotateCcw } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "cn";
import { ErrorBlock, Popup, PopupFooter, TickBox, patchParams } from "../../shared/khung";
import { canTick, clustersOf, shown } from "./matrixRules";
import { getPermissionMatrix, type FnRow, type RoleColumn } from "./pendingApi";
import { MATRIX_KEY, cellKey, type MatrixWrites } from "./useMatrixWrites";

/** Rộng cột Chức năng tối thiểu và cột nhóm (rem). */
const NAME_REM = 14;
const ROLE_REM = 4.25;

export function RoleMatrix({ writes }: { writes: MatrixWrites }) {
  const query = useQuery({ queryKey: MATRIX_KEY, queryFn: getPermissionMatrix });
  const phone = useIsMobile();
  const [sp, setSp] = useSearchParams();
  const [asking, setAsking] = useState(false);
  const data = query.data;
  const matrix = useMemo(() => data && shown(data, writes.pending), [data, writes.pending]);
  const clusters = useMemo(() => clustersOf(data?.rows ?? []), [data?.rows]);

  const columns = matrix?.roles.filter((r) => r.hasColumn) ?? [];
  const picked = columns.find((r) => r.key === sp.get("nhom")) ?? columns[0];
  const visible = phone ? (picked === undefined ? [] : [picked]) : columns;
  const template = phone
    ? "minmax(0,1fr) 3.5rem"
    : `minmax(${String(NAME_REM)}rem,1fr) repeat(${String(visible.length)},${String(ROLE_REM)}rem)`;

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
        <p className="mr-auto rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Hệ thống sẽ lưu phân quyền ngay khi bạn tích chọn các ô bên dưới
        </p>
        <Button
          variant="outline"
          size="lg"
          className="max-md:h-11 max-md:w-full"
          disabled={matrix === undefined || writes.resetting || writes.pending.length > 0}
          onClick={() => {
            setAsking(true);
          }}
        >
          <RotateCcw /> Khởi tạo phân quyền mặc định
        </Button>
      </div>
      {matrix === undefined ? (
        query.isError ? (
          <ErrorBlock error={query.error} what="bảng phân quyền" onRetry={() => void query.refetch()} />
        ) : (
          <div className="flex flex-col gap-3 border-t p-4" role="status" aria-label="Đang tải">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="h-7 w-full" />
            ))}
          </div>
        )
      ) : (
        <>
          {phone && picked !== undefined && (
            <div className="sticky top-0 z-20 border-y bg-card p-3">
              <Select
                value={picked.key}
                onValueChange={(v) => {
                  setSp((prev) => patchParams(prev, { nhom: v }), { replace: true });
                }}
              >
                <SelectTrigger aria-label="Nhóm quyền" className="w-full data-[size=default]:h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {columns.map((r) => (
                    <SelectItem key={r.key} value={r.key}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className={cn("min-h-0 flex-1", !phone && "overflow-auto border-t")}>
            <div
              role="table"
              aria-label="Phân quyền nhóm"
              style={phone ? undefined : { minWidth: `${String(NAME_REM + visible.length * ROLE_REM)}rem` }}
            >
              <div role="rowgroup" className={phone ? "sr-only" : "sticky top-0 z-20"}>
                <div role="row" className="grid border-b bg-muted" style={{ gridTemplateColumns: template }}>
                  <div
                    role="columnheader"
                    className="sticky left-0 flex items-end border-r bg-muted px-3 py-2 text-small font-semibold text-foreground-mid"
                  >
                    Chức năng
                  </div>
                  {visible.map((r) => (
                    <div
                      key={r.key}
                      role="columnheader"
                      className="flex items-end justify-center px-1 py-2 text-center text-small font-semibold text-foreground-mid"
                    >
                      {r.name}
                    </div>
                  ))}
                </div>
              </div>
              {clusters.map((rows) => (
                <div
                  key={rows[0]?.id}
                  role="rowgroup"
                  className="[content-visibility:auto]"
                  style={{ containIntrinsicSize: `auto ${String(rows.length * (phone ? 45 : 37))}px` }}
                >
                  {rows.map((row) => (
                    <Row
                      key={row.id}
                      row={row}
                      template={template}
                      roles={visible.map((r) => r.key).join()}
                      names={visible.map((r) => r.name).join()}
                      ticks={bits(visible, (r) => r.ticked.includes(row.id))}
                      flash={bits(visible, (r) => writes.flash.has(cellKey(r.key, row.id)))}
                      disabled={writes.resetting}
                      onTick={writes.tick}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {asking && (
        <Popup
          icon={RotateCcw}
          tone="warning"
          title="Khởi tạo phân quyền mặc định?"
          text="Đưa cả bảng về mặc định? Các ô đã chỉnh sẽ mất"
          busy={writes.resetting}
          onClose={() => {
            setAsking(false);
          }}
        >
          <PopupFooter
            confirm="Đồng ý"
            icon={RotateCcw}
            busy={writes.resetting}
            onCancel={() => {
              setAsking(false);
            }}
            onConfirm={() => {
              void writes.resetAll().then(() => {
                setAsking(false);
              });
            }}
          />
        </Popup>
      )}
    </>
  );
}

/** Một ký tự mỗi cột: chuỗi so được, nên tích một ô chỉ vẽ lại đúng dòng đó. */
const bits = (roles: readonly RoleColumn[], on: (r: RoleColumn) => boolean) =>
  roles.map((r) => (on(r) ? "1" : "0")).join("");

const INDENT = { 1: "pl-3", 2: "pl-6", 3: "pl-10" } as const;

const Row = memo(function Row({
  row,
  template,
  roles,
  names,
  ticks,
  flash,
  disabled,
  onTick,
}: {
  row: FnRow;
  template: string;
  roles: string;
  names: string;
  ticks: string;
  flash: string;
  disabled: boolean;
  onTick: (role: string, row: string, on: boolean) => void;
}) {
  const locked = row.state !== "ready";
  const roleNames = names.split(",");
  return (
    <div role="row" className="group grid min-h-9 border-b" style={{ gridTemplateColumns: template }}>
      <div
        role="rowheader"
        className={cn(
          "sticky left-0 z-10 flex min-w-0 items-center gap-1.5 border-r py-2 pr-2 break-words",
          INDENT[row.level],
          row.level === 1 ? "bg-muted font-semibold" : "bg-card group-hover:bg-muted",
          row.level === 2 && "font-semibold",
          locked && "text-muted-foreground",
        )}
      >
        <span className="min-w-0">{row.name}</span>
        {locked && row.level === 3 && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5 shrink-0" />}
      </div>
      {canTick(row) ? (
        roles.split(",").map((key, i) => (
          <div
            key={key}
            role="cell"
            className={cn(
              // Cột đầu đã có đường kẻ phải của cột Chức năng.
              "transition-colors duration-200",
              i > 0 && "border-l",
              flash[i] === "1" ? "bg-st-green-bg" : "group-hover:bg-muted",
            )}
          >
            <TickBox
              label={`${roleNames[i] ?? key}: ${row.name}`}
              checked={ticks[i] === "1"}
              disabled={disabled}
              // Tab tới ô nằm dưới tiêu đề hay cột đứng yên thì cuộn ra khỏi đó.
              className="scroll-mt-20 scroll-ml-60"
              onChange={(on) => {
                onTick(key, row.id, on);
              }}
            />
          </div>
        ))
      ) : (
        <div
          role="cell"
          aria-colspan={ticks.length}
          className={cn("col-start-2 -col-end-1", row.level === 1 && "bg-muted")}
        />
      )}
    </div>
  );
});
