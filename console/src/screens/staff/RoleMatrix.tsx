// Tab Phân quyền nhóm: bảng chức năng × nhóm, tích là lưu ngay. Máy tính: 14 cột, tiêu đề và cột Chức năng đứng yên.
// Điện thoại: chọn một nhóm, danh sách dọc. Khung bảng 3 cấp ở FunctionTable.
import { memo, useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { RotateCcw, ShieldAlert } from "lucide-react";
import { getPermissionMatrix, listStaffBasic, type PermissionMatrixRole, type PermissionMatrixRow } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";
import { ErrorBlock, LoadingLines, Popup, PopupFooter, TickBox, patchParams, usePerms } from "../../shared/khung";
import { ColumnTitle, FunctionRow, FunctionTable } from "./FunctionTable";
import { GRANT_ROW, canTick, clustersOf, locksOut, shown } from "./matrixRules";
import { MATRIX_KEY, cellKey, type MatrixWrites } from "./useMatrixWrites";

/** Rộng cột Chức năng tối thiểu và cột nhóm (rem). */
const NAME_REM = 14;
const ROLE_REM = 4.25;

export function RoleMatrix({ writes }: { writes: MatrixWrites }) {
  const query = useQuery({ queryKey: MATRIX_KEY, queryFn: () => unwrap(getPermissionMatrix()) });
  const phone = useIsMobile();
  const [sp, setSp] = useSearchParams();
  const [asking, setAsking] = useState(false);
  const data = query.data;
  const { roleKey: fromMe, userId } = usePerms();
  // getMe của máy chủ chưa có roleKey (PQ-8): tìm nhóm của mình trong danh sách nhân viên rút gọn.
  const mine = useQuery({
    queryKey: queryKey("identity.staff", "basic"),
    queryFn: () => unwrap(listStaffBasic()),
    enabled: fromMe === undefined && userId !== "",
  });
  const roleKey = fromMe ?? mine.data?.find((s) => s.id === userId)?.roleKey ?? undefined;
  /** Nhóm của chính người xem đang chờ xác nhận bỏ quyền phân quyền. */
  const [leaving, setLeaving] = useState<string | null>(null);
  const { tick } = writes;
  // Giữ nguyên qua các lần vẽ, để dòng không tích không vẽ lại.
  const onTick = useCallback(
    (role: string, row: string, on: boolean) => {
      if (locksOut({ role, row, on }, roleKey)) setLeaving(role);
      else tick(role, row, on);
    },
    [roleKey, tick],
  );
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
          <div className="border-t p-4">
            <LoadingLines n={10} />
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
          <FunctionTable
            label="Phân quyền nhóm"
            template={template}
            minWidth={`${String(NAME_REM + visible.length * ROLE_REM)}rem`}
            phone={phone}
            columns={visible.map((r) => (
              <ColumnTitle key={r.key}>{r.name}</ColumnTitle>
            ))}
            columnsHidden={phone}
            clusters={clusters}
            renderRow={(row) => (
              <Row
                key={row.id}
                row={row}
                template={template}
                roles={visible.map((r) => r.key).join()}
                names={visible.map((r) => r.name).join()}
                ticks={bits(visible, (r) => r.ticked.includes(row.id))}
                flash={bits(visible, (r) => writes.flash.has(cellKey(r.key, row.id)))}
                disabled={writes.resetting}
                onTick={onTick}
              />
            )}
          />
        </>
      )}
      {leaving !== null && (
        <Popup
          icon={ShieldAlert}
          tone="warning"
          title="Bỏ quyền phân quyền của nhóm mình?"
          text={`Bạn và người cùng nhóm ${data?.roles.find((r) => r.key === leaving)?.name ?? leaving} sẽ không vào được phần phân quyền nữa.`}
          onClose={() => {
            setLeaving(null);
          }}
        >
          <PopupFooter
            confirm="Bỏ quyền"
            icon={ShieldAlert}
            onCancel={() => {
              setLeaving(null);
            }}
            onConfirm={() => {
              tick(leaving, GRANT_ROW, false);
              setLeaving(null);
            }}
          />
        </Popup>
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
const bits = (roles: readonly PermissionMatrixRole[], on: (r: PermissionMatrixRole) => boolean) =>
  roles.map((r) => (on(r) ? "1" : "0")).join("");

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
  row: PermissionMatrixRow;
  template: string;
  roles: string;
  names: string;
  ticks: string;
  flash: string;
  disabled: boolean;
  onTick: (role: string, row: string, on: boolean) => void;
}) {
  const roleNames = names.split(",");
  return (
    <FunctionRow row={row} template={template}>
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
              // Tab tới ô nằm dưới tiêu đề, cột đứng yên hay thanh dưới của điện thoại thì cuộn ra khỏi đó.
              className="scroll-mt-20 scroll-ml-60 max-md:scroll-mb-24"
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
    </FunctionRow>
  );
});
