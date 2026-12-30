// Màn Cấp độ khách hàng (docs/plan/tich-diem.md, việc 2): 5 hạng cố định, sửa tên, mức tiền, hệ số tích.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  INPUT,
  Labeled,
  ListPending,
  LockedItems,
  Money,
  MoneyInput,
  PageHeader,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  failToast,
  formatCount,
  isConflict,
  usePerms,
} from "../../shared/khung";
import {
  PERM_LOYALTY,
  levelsQuery,
  multiplierText,
  recalcLevels,
  reloadLoyalty,
  updateLevel,
  type CustomerLevel,
} from "../../shared/loyalty";
import { NAME_MAX, byRank, levelDraft, maxSpentOf, readLevel, type LevelDraft } from "./levelRules";

const HOW = "Tổng tiền 12 tháng";
const LOCKED = ["Thêm cấp độ", "Đổi cách tính", "Hạn mức điểm tối thiểu", "Người tạo"];

export function LevelsPage() {
  const qc = useQueryClient();
  const canEdit = usePerms().can(PERM_LOYALTY);
  // Đang tính lại thì hỏi lại mỗi 2 giây tới khi xong, để cột Số khách đổi theo.
  const levels = useQuery({
    ...levelsQuery,
    refetchInterval: (q) => (q.state.data?.recalcRunning === true ? 2000 : false),
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [stale, setStale] = useState(false);
  const recalc = useWriteAction(recalcLevels);
  const rows = byRank(levels.data?.items ?? []);
  const running = levels.data?.recalcRunning === true || recalc.pending;
  const open = canEdit
    ? (id: string) => {
        setEditing(id);
      }
    : undefined;

  const run = async () => {
    const r = await recalc.run(undefined);
    if (!r.ok) return;
    setAsking(false);
    setStale(false);
    reloadLoyalty(qc);
    if (r.data.changed === null) toast.info("Đang tính lại cấp độ, lượt trước chưa xong");
    else toast.success(`Đã cập nhật cấp độ: ${formatCount(r.data.changed)} khách đổi hạng`);
  };

  return (
    <div className="flex max-w-5xl flex-col gap-4 p-4 md:gap-5 md:px-6 md:pt-5">
      <PageHeader
        title="Cấp độ khách hàng"
        sub="Hạng tính theo tổng tiền khách đã mua trong 12 tháng gần nhất"
        actions={
          canEdit && (
            <Button
              variant="outline"
              className="h-9 max-md:h-11 max-md:w-full"
              disabled={running || levels.data === undefined}
              onClick={() => {
                recalc.reset();
                setAsking(true);
              }}
            >
              {running ? <Spinner /> : <RefreshCw />} {running ? "Đang tính" : "Cập nhật lại cấp độ khách hàng"}
            </Button>
          )
        }
      />
      {stale && (
        <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Hạng của khách sẽ được tính lại trong đêm nay, hoặc bấm Cập nhật lại cấp độ khách hàng.
        </p>
      )}
      {levels.data === undefined ? (
        <ListPending list={levels} what="cấp độ khách hàng" />
      ) : (
        <>
          <Card className="gap-0 overflow-hidden py-0 max-md:hidden">
            <Table>
              <TableHeader className="bg-muted">
                <TableRow className="hover:bg-muted">
                  {["Tên cấp độ", "Cách tính"].map((h) => (
                    <TableHead key={h} className="text-small font-semibold text-foreground-mid">
                      {h}
                    </TableHead>
                  ))}
                  {["Nhỏ nhất", "Lớn nhất", "Hệ số tích", "Số khách"].map((h) => (
                    <TableHead key={h} className="text-right text-small font-semibold text-foreground-mid">
                      {h}
                    </TableHead>
                  ))}
                  <TableHead className="text-small font-semibold text-foreground-mid">Trạng thái</TableHead>
                  {canEdit && <TableHead className="w-12" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((l) => {
                  const max = maxSpentOf(rows, l);
                  return (
                    <TableRow
                      key={l.id}
                      className={open === undefined ? "hover:bg-transparent" : "cursor-pointer"}
                      onClick={() => open?.(l.id)}
                    >
                      <TableCell className="py-3 font-semibold">{l.name}</TableCell>
                      <TableCell className="text-foreground-mid">{HOW}</TableCell>
                      <TableCell className="text-right">
                        <Money value={l.minSpent} />
                      </TableCell>
                      <TableCell className="text-right">{max === null ? "" : <Money value={max} />}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {multiplierText(l.multiplierPct)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCount(l.customers)}</TableCell>
                      <TableCell>
                        <StatusBadge hue="green">Bật</StatusBadge>
                      </TableCell>
                      {canEdit && (
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Sửa cấp độ ${l.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              open?.(l.id);
                            }}
                          >
                            <Pencil />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
          <ul className="flex flex-col gap-3 md:hidden">
            {rows.map((l) => {
              const max = maxSpentOf(rows, l);
              return (
                <li key={l.id}>
                  <Card className="gap-2 p-3" onClick={() => open?.(l.id)}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-base font-semibold">{l.name}</span>
                      <span className="font-semibold tabular-nums">Tích {multiplierText(l.multiplierPct)}</span>
                    </div>
                    <p className="text-foreground-mid tabular-nums">
                      {max === null ? (
                        <>
                          Từ <Money value={l.minSpent} />
                        </>
                      ) : (
                        <>
                          <Money value={l.minSpent} /> đến <Money value={max} />
                        </>
                      )}
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {HOW} · {formatCount(l.customers)} khách
                      </span>
                      {canEdit && (
                        <Button variant="outline" className="h-11" aria-label={`Sửa cấp độ ${l.name}`}>
                          <Pencil /> Sửa
                        </Button>
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <LockedItems items={LOCKED} />
      {editing !== null && levels.data !== undefined && (
        <EditLevel
          level={rows.find((l) => l.id === editing)}
          levels={rows}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={(spentChanged) => {
            setEditing(null);
            if (spentChanged) setStale(true);
          }}
        />
      )}
      {asking && (
        <Popup
          icon={RefreshCw}
          title="Cập nhật lại cấp độ khách hàng?"
          text="Máy tính lại hạng của mọi khách theo mức tiền đang đặt."
          busy={recalc.pending}
          onClose={() => {
            setAsking(false);
          }}
        >
          <PopupBody>
            <p>Khách có thể lên hoặc tụt hạng. Điểm đã cộng không đổi.</p>
            {recalc.message !== null && <PopupError>{recalc.message}</PopupError>}
          </PopupBody>
          <PopupFooter
            confirm="Cập nhật lại"
            icon={RefreshCw}
            busy={recalc.pending}
            onCancel={() => {
              setAsking(false);
            }}
            onConfirm={() => void run()}
          />
        </Popup>
      )}
    </div>
  );
}

function EditLevel(props: {
  level: CustomerLevel | undefined;
  levels: readonly CustomerLevel[];
  onClose: () => void;
  onSaved: (spentChanged: boolean) => void;
}) {
  const { level } = props;
  if (level === undefined) return null;
  return <EditForm {...props} level={level} />;
}

function EditForm({
  level,
  levels,
  onClose,
  onSaved,
}: {
  level: CustomerLevel;
  levels: readonly CustomerLevel[];
  onClose: () => void;
  onSaved: (spentChanged: boolean) => void;
}) {
  const qc = useQueryClient();
  // Bản lúc mở popup: dữ liệu tự tải lại giữa chừng không đổi chữ đang gõ, lệch version thì máy chủ báo.
  const [base] = useState(level);
  const [d, setD] = useState<LevelDraft>(() => levelDraft(level));
  const [conflict, setConflict] = useState(false);
  const save = useWriteAction(updateLevel);
  const { patch, errors } = readLevel(d, base, levels);
  const changed = patch !== null && Object.keys(patch).length > 0;
  const max = maxSpentOf(levels, base);
  const lowest = base.position === 1;
  const serverError =
    save.error instanceof ApiError && save.error.code === "level_order"
      ? "Mức tiền phải tăng dần theo hạng. Người khác có thể vừa đổi hạng bên cạnh, tải lại rồi sửa."
      : save.message;

  const submit = async () => {
    if (patch === null || !changed) return;
    const r = await save.run({ id: base.id, version: base.version, ...patch });
    if (r.ok) {
      reloadLoyalty(qc);
      toast.success(`Đã lưu cấp độ ${r.data.name}`);
      onSaved(patch.minSpent !== undefined);
    } else if (isConflict(r.error)) {
      reloadLoyalty(qc);
      setConflict(true);
    } else if (!(r.error instanceof ApiError)) failToast("Chưa lưu được cấp độ", r.error);
  };

  return (
    <Popup
      icon={Pencil}
      title={`Sửa cấp độ ${base.name}`}
      text={max === null ? "Hạng cao nhất, không có mức lớn nhất." : "Mức lớn nhất tự tính theo hạng trên."}
      busy={save.pending}
      dirty={changed}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void submit()}>
        <Labeled id="hang-ten" label="Tên cấp độ" error={errors.name}>
          <Input
            id="hang-ten"
            className={INPUT}
            placeholder="VD: Vàng"
            maxLength={NAME_MAX}
            disabled={save.pending || conflict}
            aria-invalid={errors.name !== undefined}
            value={d.name}
            onChange={(e) => {
              setD({ ...d, name: e.target.value });
            }}
          />
        </Labeled>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Labeled
            id="hang-muc"
            label="Nhỏ nhất"
            error={errors.minSpent}
            hint={lowest ? "Hạng thấp nhất luôn bắt đầu từ 0" : HOW}
          >
            <MoneyInput
              id="hang-muc"
              label="Nhỏ nhất"
              placeholder="2.000.000"
              value={lowest ? "0" : d.minSpent}
              disabled={save.pending || conflict || lowest}
              invalid={errors.minSpent !== undefined}
              onChange={(minSpent) => {
                setD({ ...d, minSpent });
              }}
            />
          </Labeled>
          <Labeled id="hang-he-so" label="Hệ số tích" error={errors.multiplier} hint="Từ 1 đến 10, VD: 1,5">
            <Input
              id="hang-he-so"
              className={`${INPUT} text-right tabular-nums`}
              inputMode="decimal"
              placeholder="1,5"
              maxLength={5}
              disabled={save.pending || conflict}
              aria-invalid={errors.multiplier !== undefined}
              value={d.multiplier}
              onChange={(e) => {
                setD({ ...d, multiplier: e.target.value });
              }}
            />
          </Labeled>
        </div>
        {conflict ? (
          <PopupError>Người khác vừa sửa cấp độ này. Đóng lại rồi mở ra để sửa trên bản mới.</PopupError>
        ) : (
          serverError !== null && <PopupError>{serverError}</PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        busy={save.pending}
        disabled={!changed || conflict}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
