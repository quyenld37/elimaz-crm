// Khối "Phí ship báo khách": bảng mức phí, thêm, sửa, copy, xóa.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteFeeRule, listFeeRules, type FeeRule } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  ColumnHead,
  ColumnMenu,
  ColumnTable,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  formatDate,
  useColumns,
  type ColumnSpec,
} from "../../shared/khung";
import { describeRule, ruleError } from "./feeRules";
import { FeeRuleForm } from "./FeeRuleForm";

const MAX_RULES = 100;
type Col = "name" | "condition" | "fee" | "priority" | "active" | "menu";
const COLUMNS: readonly ColumnSpec<Col>[] = [
  { id: "name", label: "Tên", width: 300, locked: true },
  { id: "condition", label: "Điều kiện", width: 200, flex: true, locked: true },
  { id: "fee", label: "Phí", width: 100 },
  { id: "priority", label: "Độ ưu tiên", width: 100 },
  { id: "active", label: "Trạng thái", width: 110 },
  { id: "menu", label: "Thao tác", width: 56, locked: true, pin: "end" },
];
const RIGHT: readonly Col[] = ["fee", "priority"];

const period = (r: FeeRule) =>
  r.endsOn === null ? `Từ ${formatDate(r.startsOn)}` : `${formatDate(r.startsOn)} đến ${formatDate(r.endsOn)}`;

function Active({ rule }: { rule: FeeRule }) {
  return <StatusBadge hue={rule.active ? "green" : "gray"}>{rule.active ? "Đang bật" : "Đang tắt"}</StatusBadge>;
}

export function FeeRules() {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: queryKey("fulfillment.fee-rules"), queryFn: () => unwrap(listFeeRules()) });
  const columns = useColumns("crm.cai-dat.phi-ship", COLUMNS);
  /** Form đang mở: thêm mới, sửa, hay copy một dòng. */
  const [form, setForm] = useState<{ rule?: FeeRule; copy?: boolean } | null>(null);
  const [removing, setRemoving] = useState<FeeRule | null>(null);
  const reload = () => {
    void qc.invalidateQueries({ queryKey: queryKey("fulfillment.fee-rules") });
  };
  const list = [...(rules.data?.items ?? [])].sort((a, b) => a.priority - b.priority);
  const full = list.length >= MAX_RULES;

  const menu = (r: FeeRule) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={`Thao tác với ${r.name}`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem
          onSelect={() => {
            setForm({ rule: r });
          }}
        >
          <Pencil /> Sửa
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={full}
          onSelect={() => {
            setForm({ rule: r, copy: true });
          }}
        >
          <Copy /> Copy
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            setRemoving(r);
          }}
        >
          <Trash2 /> Xóa
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const cell = (r: FeeRule, id: Col) => {
    switch (id) {
      case "name":
        return (
          <>
            <div className="line-clamp-2 font-semibold break-words">{r.name}</div>
            <div className="text-xs text-foreground-mid tabular-nums">{period(r)}</div>
          </>
        );
      case "condition":
        return describeRule(r);
      case "fee":
        return r.fee === 0 ? "Miễn phí" : <Money value={r.fee} />;
      case "priority":
        return <span className="tabular-nums">{r.priority}</span>;
      case "active":
        return <Active rule={r} />;
      case "menu":
        return menu(r);
    }
  };

  return (
    <Section
      title="Phí ship báo khách"
      className="flex flex-col gap-3"
      aside={
        <Button
          size="sm"
          className="max-md:h-11"
          disabled={rules.data === undefined || full}
          onClick={() => {
            setForm({});
          }}
        >
          <Plus /> Thêm mức phí
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto min-w-0 text-small text-foreground-mid">
          Áp cho đơn tạo sau khi lưu. Đơn khớp nhiều mức thì lấy một mức, 1 là ưu tiên cao nhất.
          {full && ` Đã đủ ${String(MAX_RULES)} mức.`}
        </p>
        {list.length > 0 && (
          <div className="max-md:hidden">
            <ColumnMenu c={columns} />
          </div>
        )}
      </div>
      {rules.data === undefined && rules.isError ? (
        <ErrorBlock error={rules.error} what="bảng phí ship" onRetry={() => void rules.refetch()} />
      ) : rules.isPending ? (
        <LoadingLines />
      ) : list.length === 0 ? (
        <EmptyBlock title="Chưa có mức phí nào" text="Đơn mới đang lấy phí ship 30.000đ." />
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border max-md:hidden">
            <ColumnTable
              measure={columns.measure}
              width={columns.total}
              head={columns.shown.map((c) => (
                <ColumnHead key={c.id} col={c} align={cn("px-3", RIGHT.includes(c.id) && "text-right")}>
                  {c.id === "menu" ? <span className="sr-only">{c.label}</span> : c.label}
                </ColumnHead>
              ))}
            >
              <TableBody>
                {list.map((r) => (
                  <TableRow key={r.id} className="bg-background">
                    {columns.shown.map((c) => (
                      <TableCell
                        key={c.id}
                        style={c.style}
                        className={cn(
                          "border-b px-3 py-2 align-middle whitespace-normal",
                          RIGHT.includes(c.id) && "text-right",
                          c.className,
                        )}
                      >
                        {cell(r, c.id)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </ColumnTable>
          </div>
          <ul className="divide-y rounded-lg border md:hidden">
            {list.map((r) => (
              <li key={r.id} className="flex items-start gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <div>{cell(r, "name")}</div>
                  <div className="text-small break-words text-foreground-mid">{describeRule(r)}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-small">
                    <span className="text-sm font-semibold">{cell(r, "fee")}</span>
                    <span>Ưu tiên {r.priority}</span>
                    <Active rule={r} />
                  </div>
                </div>
                {menu(r)}
              </li>
            ))}
          </ul>
        </>
      )}
      {form !== null && (
        <FeeRuleForm
          {...form}
          onClose={() => {
            setForm(null);
          }}
          onChanged={reload}
        />
      )}
      {removing !== null && (
        <RemoveRule
          rule={removing}
          onClose={() => {
            setRemoving(null);
          }}
          onChanged={reload}
        />
      )}
    </Section>
  );
}

function RemoveRule({ rule, onClose, onChanged }: { rule: FeeRule; onClose: () => void; onChanged: () => void }) {
  const remove = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(
      deleteFeeRule({ path: { feeRuleId: b.id }, query: { version: b.version }, headers: { "Idempotency-Key": key } }),
    ),
  );
  const submit = async () => {
    const r = await remove.run({ id: rule.id, version: rule.version });
    onChanged();
    if (!r.ok) return;
    toast.success(`Đã xóa mức phí ${rule.name}`);
    onClose();
  };
  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title="Xóa mức phí"
      text="Đơn đã lên giữ nguyên phí."
      busy={remove.pending}
      onClose={onClose}
    >
      <PopupBody>
        <p className="break-words">
          Xóa <b className="font-semibold">{rule.name}</b>: {describeRule(rule)}?
        </p>
        {remove.error !== null && <PopupError>{ruleError(remove.error)}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Xóa mức phí"
        danger
        busy={remove.pending}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
