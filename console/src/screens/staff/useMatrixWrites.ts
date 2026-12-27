// Lệnh ghi của bảng Phân quyền nhóm. Đặt ở StaffPage để đổi tab thì các ô đang chờ vẫn gửi. Gửi lần lượt từng ô: các ô
// cùng nhóm dùng chung version, và useWriteAction chỉ chạy một lệnh một lúc.
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  getPermissionMatrix,
  resetPermissionMatrix,
  setRoleFunction,
  type PermissionMatrix,
  type PermissionMatrixRole,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { failToast, isConflict } from "../../shared/khung";
import { conflictColumn, rollback, withColumn, type QueuedTick, type Tick } from "./matrixRules";

export const MATRIX_KEY = queryKey("identity.matrix");
/** Người đang tích có thể vừa đổi quyền của chính nhóm mình: đọc lại để menu, tab theo ngay. */
const ME = queryKey("identity.me");
const FLASH_MS = 700;

export const cellKey = (role: string, row: string) => `${role}|${row}`;

export function useMatrixWrites() {
  const qc = useQueryClient();
  const write = useWriteAction((key, b: Tick & { version: number }) =>
    unwrap(
      setRoleFunction({
        path: { key: b.role, rowId: b.row },
        body: { on: b.on, version: b.version },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  // `tick` phải giữ nguyên qua các lần vẽ để dòng không tích không vẽ lại.
  const writeRef = useRef(write);
  useEffect(() => {
    writeRef.current = write;
  });
  const reset = useWriteAction((key) => unwrap(resetPermissionMatrix({ headers: { "Idempotency-Key": key } })));
  const [pending, setPending] = useState<readonly QueuedTick[]>([]);
  const [flash, setFlash] = useState<ReadonlySet<string>>(new Set());
  const queue = useRef<QueuedTick[]>([]);
  const sending = useRef(false);
  const seq = useRef(0);

  const put = useCallback(
    async (column: PermissionMatrixRole) => {
      // Lượt tải đang dở mang bản cũ hơn: bỏ, kẻo đè version vừa lưu.
      await qc.cancelQueries({ queryKey: MATRIX_KEY });
      qc.setQueryData<PermissionMatrix>(MATRIX_KEY, (m) => m && withColumn(m, column));
    },
    [qc],
  );

  const save = useCallback(
    async (t: QueuedTick) => {
      const matrix = qc.getQueryData<PermissionMatrix>(MATRIX_KEY);
      const column = matrix?.roles.find((r) => r.key === t.role);
      if (matrix === undefined || column === undefined) return;
      const result = await writeRef.current.run({ role: t.role, row: t.row, on: t.on, version: column.version });
      if (result.ok) {
        await put(result.data);
        const cell = cellKey(t.role, t.row);
        setFlash((s) => new Set(s).add(cell));
        setTimeout(() => {
          setFlash((s) => new Set([...s].filter((c) => c !== cell)));
        }, FLASH_MS);
        return;
      }
      // 409 kèm sẵn bản mới của cột. Mất mạng (chưa rõ đã lưu chưa) hay lỗi khác: đọc lại rồi lấy cột này, các cột
      // khác giữ nguyên.
      const fresh =
        conflictColumn(result.error) ??
        (await unwrap(getPermissionMatrix()).then(
          (m) => m.roles.find((r) => r.key === t.role),
          () => undefined,
        ));
      if (fresh !== undefined) await put(fresh);
      if (isConflict(result.error)) {
        toast.warning("Bảng vừa được người khác sửa", { description: `Cột ${column.name} đã cập nhật bản mới.` });
      } else {
        const name = matrix.rows.find((r) => r.id === t.row)?.name ?? t.row;
        failToast(`Chưa lưu được: ${column.name}, ${name}`, result.error);
      }
    },
    [qc, put],
  );

  const tick = useCallback(
    (role: string, row: string, on: boolean) => {
      seq.current += 1;
      const next = { seq: seq.current, role, row, on };
      queue.current.push(next);
      setPending((p) => [...p, next]);
      if (sending.current) return;
      sending.current = true;
      void (async () => {
        for (let t = queue.current.shift(); t !== undefined; t = queue.current.shift()) {
          const done = t.seq;
          await save(t);
          // Xếp sau lượt báo dữ liệu mới của react-query, kẻo ô chớp về trạng thái cũ.
          notifyManager.schedule(() => {
            setPending((p) => rollback(p, done));
          });
        }
        sending.current = false;
        void qc.invalidateQueries({ queryKey: ME });
      })();
    },
    [qc, save],
  );

  const resetAll = async () => {
    const result = await reset.run(null);
    if (!result.ok) {
      failToast("Chưa khởi tạo được phân quyền mặc định", result.error);
      return;
    }
    await qc.cancelQueries({ queryKey: MATRIX_KEY });
    qc.setQueryData(MATRIX_KEY, result.data);
    void qc.invalidateQueries({ queryKey: ME });
    toast.success("Đã khởi tạo phân quyền mặc định");
  };

  return { pending, flash, tick, resetAll, resetting: reset.pending };
}
export type MatrixWrites = ReturnType<typeof useMatrixWrites>;
