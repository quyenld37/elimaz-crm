// Nguồn đơn (Task 726 làm lại trên khung; chức năng từ màn cũ 41cddb47): thêm, đổi tên tại chỗ, đưa lên/xuống bằng nút,
// tắt, bật lại. Thứ tự là thứ tự trong ô chọn khi lên đơn. Nguồn hệ thống (có key, ví dụ website) không có nút Tắt;
// nguồn đã tắt đứng cuối, chỉ có Bật lại. Đổi vị trí: mỗi nguồn đổi chỗ là một PATCH riêng có version (API không có
// lệnh sắp xếp cả danh sách); lỗi giữa chừng thì dừng, báo và đọc lại danh sách. Đang ghi thì khóa mọi nút.
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import {
  createTrafficSource,
  updateTrafficSource,
  type CreateTrafficSourceRequest,
  type TrafficSource,
  type UpdateTrafficSourceRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { OneLine, Section, StatusBadge } from "../../shared/khung";
import { ORDER_TOPIC, useSources } from "../don/orderData";

const MAX_NAME = 80;

interface Patch {
  id: string;
  body: UpdateTrafficSourceRequest;
}

/** Vị trí mới cho các nguồn đang bật theo thứ tự order: chỉ nguồn có vị trí khác chỉ số của nó. */
export function positionPatches(order: readonly TrafficSource[]): Patch[] {
  return order.flatMap((s, i) => (s.position === i ? [] : [{ id: s.id, body: { version: s.version, position: i } }]));
}

const isTaken = (e: unknown) => e instanceof ApiError && e.code === "already_exists";
const isConflict = (e: unknown) => e instanceof ApiError && e.code === "version_conflict";
const takenText = (name: string) => `Đã có nguồn tên "${name}".`;

export function TrafficSources() {
  const qc = useQueryClient();
  const { items } = useSources();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const create = useWriteAction((key, body: CreateTrafficSourceRequest) =>
    unwrap(createTrafficSource({ body, headers: { "Idempotency-Key": key } })),
  );
  const update = useWriteAction((key, p: Patch) =>
    unwrap(updateTrafficSource({ path: { sourceId: p.id }, body: p.body, headers: { "Idempotency-Key": key } })),
  );
  const reload = () => {
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "traffic-sources") });
  };
  const active = items.filter((s) => s.active);
  const off = items.filter((s) => !s.active);
  const pending = busy || create.pending || update.pending;

  /** Chạy lần lượt các PATCH; dừng ở lỗi đầu tiên. Luôn đọc lại danh sách. */
  const runPatches = async (patches: Patch[]): Promise<boolean> => {
    setBusy(true);
    try {
      for (const p of patches) {
        const r = await update.run(p);
        if (!r.ok) return false;
      }
      return true;
    } finally {
      setBusy(false);
      reload();
    }
  };

  const move = (i: number, by: -1 | 1) => {
    const order = [...active];
    const a = order[i];
    const b = order[i + by];
    if (a === undefined || b === undefined) return;
    order[i] = b;
    order[i + by] = a;
    void runPatches(positionPatches(order));
  };

  const add = async () => {
    const name = newName.trim();
    if (name === "") {
      setNameError("Điền tên nguồn");
      return;
    }
    setNameError(null);
    const r = await create.run({ name });
    if (!r.ok) {
      if (isTaken(r.error)) setNameError(takenText(name));
      return;
    }
    setNewName("");
    reload();
  };

  const rename = async () => {
    if (editing === null) return;
    const s = items.find((x) => x.id === editing.id);
    const name = editing.name.trim();
    if (s === undefined) return;
    if (name === "") {
      setNameError("Điền tên nguồn");
      return;
    }
    setNameError(null);
    setBusy(true);
    const r = await update.run({ id: s.id, body: { version: s.version, name } });
    setBusy(false);
    if (!r.ok) {
      if (isTaken(r.error)) setNameError(takenText(name));
      return;
    }
    setEditing(null);
    reload();
  };

  const err = create.error ?? update.error;
  const message = create.error !== null ? create.message : update.message;
  const row = "flex min-w-0 flex-wrap items-center gap-2 border-b py-2.5 last:border-b-0";

  return (
    <Section
      title="Nguồn đơn"
      aside={<span className="text-xs text-muted-foreground">Thứ tự trong ô chọn khi lên đơn</span>}
    >
      <ul aria-label="Nguồn đơn" className="flex flex-col">
        {active.map((s, i) =>
          editing?.id === s.id ? (
            <li className={row} key={s.id}>
              <Input
                className="min-w-40 flex-1"
                aria-label="Tên nguồn"
                maxLength={MAX_NAME}
                value={editing.name}
                autoFocus
                onChange={(e) => {
                  setEditing({ id: s.id, name: e.target.value });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void rename();
                }}
              />
              <Button size="sm" disabled={pending} onClick={() => void rename()}>
                Lưu
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(null);
                  setNameError(null);
                }}
              >
                Hủy
              </Button>
            </li>
          ) : (
            <li className={row} key={s.id}>
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <OneLine text={s.name} className="font-medium" />
                {s.key !== undefined && <StatusBadge hue="gray">Nguồn hệ thống</StatusBadge>}
              </span>
              <span className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Đưa ${s.name} lên`}
                  disabled={pending || i === 0}
                  onClick={() => {
                    move(i, -1);
                  }}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Đưa ${s.name} xuống`}
                  disabled={pending || i === active.length - 1}
                  onClick={() => {
                    move(i, 1);
                  }}
                >
                  <ArrowDown />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    setEditing({ id: s.id, name: s.name });
                    setNameError(null);
                  }}
                >
                  Đổi tên
                </Button>
                {s.key === undefined && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => void runPatches([{ id: s.id, body: { version: s.version, active: false } }])}
                  >
                    Tắt
                  </Button>
                )}
              </span>
            </li>
          ),
        )}
        {off.map((s) => (
          <li className={cn(row, "text-muted-foreground")} key={s.id}>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <OneLine text={s.name} className="font-medium" />
                <StatusBadge hue="gray">Đã tắt</StatusBadge>
              </span>
              <span className="text-xs">Đơn cũ giữ nguồn này; không chọn được cho đơn mới</span>
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => void runPatches([{ id: s.id, body: { version: s.version, active: true } }])}
            >
              Bật lại
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Input
          className="min-w-40 flex-1"
          placeholder="Tên nguồn mới, ví dụ TikTok"
          aria-label="Tên nguồn mới"
          maxLength={MAX_NAME}
          value={newName}
          onChange={(e) => {
            setNewName(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
        />
        <Button variant="outline" disabled={pending} onClick={() => void add()}>
          Thêm nguồn
        </Button>
      </div>
      {nameError !== null && <FieldError className="mt-1">{nameError}</FieldError>}
      {err !== null && !isTaken(err) && (
        <Alert variant="destructive" className="mt-3">
          <AlertTitle>{isConflict(err) ? "Nguồn đơn vừa được người khác sửa, tải lại" : "Chưa lưu được"}</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            {message}
            {isConflict(err) && (
              <Button size="sm" variant="outline" onClick={reload}>
                Tải lại
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
    </Section>
  );
}
