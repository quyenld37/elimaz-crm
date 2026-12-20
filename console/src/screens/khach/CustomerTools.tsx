// Menu "Công cụ" của danh sách khách (Task 724, V1 mục 9): Ngưỡng nhóm, Nhãn khách và quy tắc tự gắn, Nhập từ Excel,
// Xuất danh sách. Chức năng lấy nguyên từ màn cũ (41cddb47: SegmentSettingsDialog, TagRuleEditor, ImportDialog,
// ExportCustomersDialog), vẽ lại bằng hộp của khung và shadcn. Mỗi mục chỉ hiện khi có quyền của API đó (máy chủ vẫn
// kiểm). Phần gửi lên API giữ như cũ: một khóa Idempotency cho một lần bấm, sửa theo version, 409 thì tải lại.
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Download, MoreHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  completeUpload,
  createCustomerExport,
  createCustomerTag,
  createUpload,
  getCustomerImport,
  getCustomerImportTemplate,
  getCustomerTagRule,
  putCustomerTagRule,
  startCustomerImport,
  updateCustomerSegmentSettings,
  updateCustomerTag,
  type CreateCustomerTagRequest,
  type CreateUploadRequest,
  type CustomerImport,
  type CustomerSegmentSettings,
  type CustomerTag,
  type CustomerTagRule,
  type PutCustomerTagRuleRequest,
  type StartCustomerImportRequest,
  type UpdateCustomerTagRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorLine, FormDialog, Num, OneLine, StatusBadge, formatCount } from "../../shared/khung";
import { MAX_BYTES, POLL_MS, XLSX_TYPE, fileNameFrom, rowText } from "../imports/importRules";
import { xhrPut } from "../products/useUpload";
import {
  CUSTOMER_TOPIC,
  headers,
  reloadCustomers,
  useCustomerCounts,
  usePerms,
  useSegmentSettings,
  useTags,
} from "./customerData";
import {
  importErrorText,
  OP_TEXT,
  TAG_COLORS,
  TAG_FIELDS,
  tagTone,
  toDisplayValue,
  toServerValue,
  valueHint,
  type TagField,
  type TagOp,
} from "./customerRules";

type Tool = "segment" | "tags" | "import" | "export";

/** Nút ⋯ "Công cụ" ở đầu màn; không có quyền nào trong bốn thì không hiện. */
export function CustomerTools() {
  const { can } = usePerms();
  const [open, setOpen] = useState<Tool | null>(null);
  const items: { tool: Tool; label: string; show: boolean }[] = [
    { tool: "segment", label: "Ngưỡng nhóm khách", show: can("order.settings.manage") },
    { tool: "tags", label: "Nhãn khách và quy tắc", show: can("customer.tags.manage") },
    { tool: "import", label: "Nhập khách từ Excel", show: can("customer.import") },
    { tool: "export", label: "Xuất danh sách khách", show: can("customer.export") },
  ];
  const shown = items.filter((i) => i.show);
  if (shown.length === 0) return null;
  const close = () => {
    setOpen(null);
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <MoreHorizontal />
            Công cụ
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {shown.map((i) => (
            <DropdownMenuItem
              key={i.tool}
              onSelect={() => {
                setOpen(i.tool);
              }}
            >
              {i.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {open === "segment" && <SegmentDialog onClose={close} />}
      {open === "tags" && <TagsDialog onClose={close} />}
      {open === "import" && <ImportDialog onClose={close} />}
      {open === "export" && <ExportDialog onClose={close} />}
    </>
  );
}

/** Ô chữ → số nguyên không âm; ô trống hay có ký tự lạ → null. */
function intOf(text: string): number | null {
  const t = text.replace(/[.\s]/gu, "");
  return /^\d{1,16}$/u.test(t) ? Number(t) : null;
}

export const SEGMENT_LIMITS = {
  frequent: { min: 1, max: 1000 },
  bigSpend: { min: 1, max: 1_000_000_000_000 },
  lapsed: { min: 1, max: 3650 },
} as const;
type SegKey = keyof typeof SEGMENT_LIMITS;

function NumField(p: {
  id: string;
  label: string;
  unit: string;
  value: string;
  limit: { min: number; max: number };
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  const n = intOf(p.value);
  const bad = p.value !== "" && (n === null || n < p.limit.min || n > p.limit.max);
  return (
    <Field data-invalid={bad || undefined}>
      <FieldLabel htmlFor={p.id}>{p.label}</FieldLabel>
      <Input
        id={p.id}
        inputMode="numeric"
        className="tabular-nums"
        value={p.value}
        disabled={p.disabled}
        aria-invalid={bad || undefined}
        onChange={(e) => {
          p.onChange(e.target.value);
        }}
      />
      <FieldDescription>
        {p.unit}, từ {formatCount(p.limit.min)} tới {formatCount(p.limit.max)}
      </FieldDescription>
    </Field>
  );
}

/** Ngưỡng của ba nhóm Mua thường xuyên, Mua nhiều, Lâu không mua (Task 573); sửa theo version. */
function SegmentDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const current = useSegmentSettings(true);
  const save = useWriteAction((key, body: CustomerSegmentSettings) =>
    unwrap(updateCustomerSegmentSettings({ body, headers: headers(key) })),
  );
  const [draft, setDraft] = useState<Record<SegKey, string> | null>(null);
  const saved = current.data;
  const form: Record<SegKey, string> = draft ?? {
    frequent: saved === undefined ? "" : String(saved.frequentMinDelivered),
    bigSpend: saved === undefined ? "" : String(saved.bigSpendMin),
    lapsed: saved === undefined ? "" : String(saved.lapsedDays),
  };
  const ok = (k: SegKey) => {
    const n = intOf(form[k]);
    return n !== null && n >= SEGMENT_LIMITS[k].min && n <= SEGMENT_LIMITS[k].max;
  };
  const [tried, setTried] = useState(false);
  const submit = async () => {
    setTried(true);
    if (saved === undefined || !ok("frequent") || !ok("bigSpend") || !ok("lapsed")) return;
    const r = await save.run({
      frequentMinDelivered: intOf(form.frequent) ?? 0,
      bigSpendMin: intOf(form.bigSpend) ?? 0,
      lapsedDays: intOf(form.lapsed) ?? 0,
      version: saved.version,
    });
    if (!r.ok) {
      // Người khác vừa sửa: lấy version mới, giữ số đang gõ; bấm Lưu lại là gửi theo bản mới.
      if (r.error instanceof ApiError && r.error.code === "version_conflict") void current.refetch();
      return;
    }
    reloadCustomers(qc);
    onClose();
  };
  const field = (k: SegKey, label: string, unit: string) => (
    <NumField
      id={`nguong-${k}`}
      label={label}
      unit={unit}
      value={form[k]}
      limit={SEGMENT_LIMITS[k]}
      disabled={saved === undefined}
      onChange={(v) => {
        setDraft({ ...form, [k]: v });
      }}
    />
  );
  const error =
    save.message ??
    (current.isError
      ? "Không tải được ngưỡng hiện tại, đóng hộp rồi mở lại."
      : tried && !(ok("frequent") && ok("bigSpend") && ok("lapsed"))
        ? "Nhập ngưỡng trong khoảng cho phép."
        : undefined);
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="Ngưỡng nhóm khách"
      description="Mỗi khách thuộc đúng một nhóm: chưa mua → Tiềm năng; lâu không mua; rồi tới mua nhiều, mua thường xuyên; còn lại là Phổ thông."
      submitLabel="Lưu ngưỡng"
      busy={save.pending || saved === undefined}
      dirty={draft !== null}
      error={error}
      onSubmit={() => void submit()}
    >
      {field("frequent", "Mua thường xuyên: từ số đơn giao thành công", "Đơn")}
      {field("bigSpend", "Mua nhiều: từ số tiền đã chi", "Đồng")}
      {field("lapsed", "Lâu không mua: quá số ngày kể từ đơn gần nhất", "Ngày")}
    </FormDialog>
  );
}

const MAX_CONDITIONS = 10;
const MAX_TAG_NAME = 50;
const ruleKey = (tagId: string) => queryKey(CUSTOMER_TOPIC, "tag-rule", tagId);

/** Quy tắc của nhãn; null khi nhãn chưa có quy tắc (máy chủ trả 404). */
async function readRule(tagId: string): Promise<CustomerTagRule | null> {
  try {
    return await unwrap(getCustomerTagRule({ path: { tagId } }));
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

const isField = (v: string): v is TagField => TAG_FIELDS.some((f) => f.field === v);
const isOp = (v: string): v is TagOp => v === "gte" || v === "lte";

type Editing = { kind: "tag"; tag: CustomerTag | null } | { kind: "rule"; tag: CustomerTag } | null;

/** Hộp nhãn khách: danh sách nhãn (số khách, gắn tay hay theo quy tắc); đổi tên, màu hay quy tắc thì thay nội dung hộp,
 * có "‹ Nhãn" quay lại. Xóa nhãn: máy chủ chưa có. */
function TagsDialog({ onClose }: { onClose: () => void }) {
  const tags = useTags();
  const counts = useCustomerCounts();
  const items = tags.data?.items ?? [];
  const rules = useQueries({
    queries: items.map((t) => ({ queryKey: ruleKey(t.id), queryFn: () => readRule(t.id) })),
  });
  const [editing, setEditing] = useState<Editing>(null);
  const [dirty, setDirty] = useState(false);
  const back = () => {
    setEditing(null);
    setDirty(false);
  };
  const ruleOf = (id: string) => rules[items.findIndex((t) => t.id === id)];
  const countOf = (id: string) => counts.data?.tags.find((x) => x.tagId === id)?.count;
  const title =
    editing === null
      ? "Nhãn khách"
      : editing.kind === "rule"
        ? `Quy tắc: ${editing.tag.name}`
        : editing.tag === null
          ? "Tạo nhãn"
          : `Đổi tên, màu: ${editing.tag.name}`;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        // Đang sửa dở: Esc, bấm ra ngoài chỉ quay về danh sách nhãn, không mất chữ đang gõ trong im lặng.
        if (!o && editing !== null && dirty) return;
        if (!o) onClose();
      }}
    >
      <DialogContent className="gap-0 p-0 sm:max-w-xl">
        <DialogHeader className="border-b px-4 py-3 pr-12">
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>
            {editing?.kind === "rule"
              ? "Khách đạt mọi điều kiện thì tự gắn; không còn đạt thì tự gỡ. Tính lại khi đơn của khách đổi và mỗi đêm."
              : "Nhãn có quy tắc vẫn gắn tay được; quy tắc không gỡ nhãn gắn tay."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-128 min-w-0 flex-col gap-3 overflow-y-auto p-4">
          {editing !== null && (
            <div>
              <Button variant="ghost" size="sm" onClick={back}>
                <ChevronLeft />
                Nhãn
              </Button>
            </div>
          )}
          {editing === null && (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">
                  <Num value={items.length} /> nhãn
                </span>
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditing({ kind: "tag", tag: null });
                  }}
                >
                  Tạo nhãn
                </Button>
              </div>
              {tags.isError && (
                <Alert variant="destructive" role="alert">
                  <AlertTitle>Chưa đọc được danh sách nhãn.</AlertTitle>
                  <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
                </Alert>
              )}
              {tags.isSuccess && items.length === 0 && (
                <p className="text-sm text-muted-foreground">Chưa có nhãn nào.</p>
              )}
              <ul className="divide-y rounded-lg border">
                {items.map((t) => {
                  const r = ruleOf(t.id);
                  const rule = r?.data;
                  const n = countOf(t.id);
                  return (
                    <li key={t.id} className="flex min-w-0 items-center gap-2 px-3 py-2">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <StatusBadge hue={tagTone(t.color)} className="max-w-full self-start">
                          <OneLine text={t.name} />
                        </StatusBadge>
                        <span className="text-xs text-muted-foreground">
                          {r?.isError === true
                            ? "Chưa đọc được quy tắc"
                            : rule === undefined
                              ? "Đang đọc quy tắc"
                              : rule === null
                                ? "Gắn tay"
                                : rule.enabled
                                  ? "Theo quy tắc"
                                  : "Quy tắc đang tắt"}
                          {n !== undefined && ` · ${formatCount(n)} khách`}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditing({ kind: "tag", tag: t });
                        }}
                      >
                        Đổi tên
                      </Button>
                      <Button
                        variant={rule === null || rule === undefined ? "ghost" : "outline"}
                        size="sm"
                        disabled={rule === undefined}
                        onClick={() => {
                          setEditing({ kind: "rule", tag: t });
                        }}
                      >
                        Quy tắc
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {editing?.kind === "tag" && (
            <TagForm key={editing.tag?.id ?? "new"} tag={editing.tag} onDone={back} onDirty={setDirty} />
          )}
          {editing?.kind === "rule" && (
            <RuleForm
              key={editing.tag.id}
              tag={editing.tag}
              rule={ruleOf(editing.tag.id)?.data ?? null}
              onDone={back}
              onDirty={setDirty}
            />
          )}
        </div>
        {editing === null && (
          <DialogFooter className="m-0 rounded-b-xl px-4 py-3">
            <Button onClick={onClose}>Xong</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Actions({
  busy,
  label,
  onCancel,
  onSave,
}: {
  busy: boolean;
  label: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Button variant="outline" disabled={busy} onClick={onCancel}>
        Hủy
      </Button>
      <Button disabled={busy} onClick={onSave}>
        {label}
      </Button>
    </div>
  );
}

function TagForm(p: { tag: CustomerTag | null; onDone: () => void; onDirty: (d: boolean) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(p.tag?.name ?? "");
  const [color, setColor] = useState(p.tag?.color ?? "gray");
  const [tried, setTried] = useState(false);
  const create = useWriteAction((key, body: CreateCustomerTagRequest) =>
    unwrap(createCustomerTag({ body, headers: headers(key) })),
  );
  const update = useWriteAction((key, b: { tagId: string; body: UpdateCustomerTagRequest }) =>
    unwrap(updateCustomerTag({ path: { tagId: b.tagId }, body: b.body, headers: headers(key) })),
  );
  const message = create.message ?? update.message;
  const n = name.trim();
  const save = async () => {
    setTried(true);
    if (n === "") return;
    const r =
      p.tag === null
        ? await create.run({ name: n, color })
        : await update.run({ tagId: p.tag.id, body: { version: p.tag.version, name: n, color } });
    if (!r.ok) return;
    reloadCustomers(qc);
    p.onDone();
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <Field data-invalid={(tried && n === "") || undefined}>
          <FieldLabel htmlFor="nhan-ten">Tên nhãn</FieldLabel>
          <Input
            id="nhan-ten"
            maxLength={MAX_TAG_NAME}
            value={name}
            aria-invalid={(tried && n === "") || undefined}
            onChange={(e) => {
              setName(e.target.value);
              p.onDirty(true);
            }}
          />
          {tried && n === "" && <FieldError>Nhập tên nhãn.</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor="nhan-mau">Màu</FieldLabel>
          <Select
            value={color}
            onValueChange={(v) => {
              setColor(v);
              p.onDirty(true);
            }}
          >
            <SelectTrigger id="nhan-mau" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TAG_COLORS.map((c) => (
                <SelectItem key={c.key} value={c.key}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        Xem trước:
        <StatusBadge hue={tagTone(color)} className="max-w-full min-w-0">
          <OneLine text={n === "" ? "Nhãn" : n} />
        </StatusBadge>
      </div>
      {message !== null && <ErrorLine text={message} />}
      <Actions
        busy={create.pending || update.pending}
        label="Lưu nhãn"
        onCancel={p.onDone}
        onSave={() => void save()}
      />
    </div>
  );
}

interface Cond {
  key: number;
  field: TagField;
  op: TagOp;
  value: string;
}

/** Sửa quy tắc tự gắn của một nhãn: tối đa 10 điều kiện nối bằng VÀ, bật/tắt; tỷ lệ hoàn nhập %, gửi phần vạn. */
function RuleForm(p: {
  tag: CustomerTag;
  rule: CustomerTagRule | null;
  onDone: () => void;
  onDirty: (d: boolean) => void;
}) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(p.rule?.enabled ?? true);
  const nextKey = useRef(p.rule?.conditions.length ?? 1);
  const [rows, setRows] = useState<Cond[]>(() =>
    p.rule === null
      ? [{ key: 0, field: "order_count", op: "gte", value: "" }]
      : p.rule.conditions.map((c, i) => ({
          key: i,
          field: c.field,
          op: c.op,
          value: toDisplayValue(c.field, c.value),
        })),
  );
  const [invalid, setInvalid] = useState<string | null>(null);
  const put = useWriteAction((key, b: { tagId: string; body: PutCustomerTagRuleRequest }) =>
    unwrap(putCustomerTagRule({ path: { tagId: b.tagId }, body: b.body, headers: headers(key) })),
  );
  const edit = (fn: (rs: Cond[]) => Cond[]) => {
    setRows(fn);
    setInvalid(null);
    p.onDirty(true);
  };
  const save = async () => {
    const conditions = [];
    for (const [i, r] of rows.entries()) {
      const value = toServerValue(r.field, r.value);
      if (value === null) {
        setInvalid(`Điều kiện ${String(i + 1)}: ${valueHint(r.field)}`);
        return;
      }
      conditions.push({ field: r.field, op: r.op, value });
    }
    if (conditions.length === 0) {
      setInvalid("Thêm ít nhất một điều kiện");
      return;
    }
    const res = await put.run({
      tagId: p.tag.id,
      body: { ...(p.rule === null ? {} : { version: p.rule.version }), enabled, conditions },
    });
    if (!res.ok) return;
    qc.setQueryData(ruleKey(p.tag.id), res.data);
    reloadCustomers(qc);
    p.onDone();
  };
  const conflict = put.error instanceof ApiError && put.error.code === "version_conflict";
  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal">
        <Switch
          id="quy-tac-bat"
          checked={enabled}
          onCheckedChange={(v) => {
            setEnabled(v);
            p.onDirty(true);
          }}
        />
        <FieldLabel htmlFor="quy-tac-bat">Đang bật</FieldLabel>
      </Field>
      <FieldSet className="gap-2">
        <FieldLegend variant="label">Điều kiện (khách đạt mọi điều kiện)</FieldLegend>
        {rows.map((r, i) => {
          const n = String(i + 1);
          return (
            <div key={r.key} className="grid grid-cols-[1fr_5.5rem_7rem_auto] items-center gap-2">
              <Select
                value={r.field}
                onValueChange={(v) => {
                  if (isField(v)) edit((rs) => rs.map((x) => (x.key === r.key ? { ...x, field: v } : x)));
                }}
              >
                <SelectTrigger aria-label={`Chỉ số ${n}`} className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TAG_FIELDS.map((f) => (
                    <SelectItem key={f.field} value={f.field}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={r.op}
                onValueChange={(v) => {
                  if (isOp(v)) edit((rs) => rs.map((x) => (x.key === r.key ? { ...x, op: v } : x)));
                }}
              >
                <SelectTrigger aria-label={`Phép so ${n}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gte">{OP_TEXT.gte}</SelectItem>
                  <SelectItem value="lte">{OP_TEXT.lte}</SelectItem>
                </SelectContent>
              </Select>
              <Input
                aria-label={`Giá trị ${n}`}
                inputMode="decimal"
                className="tabular-nums"
                value={r.value}
                onChange={(e) => {
                  const v = e.target.value;
                  edit((rs) => rs.map((x) => (x.key === r.key ? { ...x, value: v } : x)));
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Bỏ điều kiện ${n}`}
                onClick={() => {
                  edit((rs) => rs.filter((x) => x.key !== r.key));
                }}
              >
                <X />
              </Button>
            </div>
          );
        })}
        <div>
          <Button
            variant="ghost"
            size="sm"
            disabled={rows.length >= MAX_CONDITIONS}
            onClick={() => {
              const key = nextKey.current++;
              edit((rs) => [...rs, { key, field: "order_count", op: "gte", value: "" }]);
            }}
          >
            Thêm điều kiện (VÀ)
          </Button>
        </div>
      </FieldSet>
      {invalid !== null && <ErrorLine text={invalid} />}
      {put.message !== null && (
        <ErrorLine
          text={conflict ? "Quy tắc vừa được người khác sửa, tải lại." : put.message}
          action={
            conflict ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void qc.invalidateQueries({ queryKey: ruleKey(p.tag.id) });
                  p.onDone();
                }}
              >
                Tải lại
              </Button>
            ) : undefined
          }
        />
      )}
      <Actions busy={put.pending} label="Lưu quy tắc" onCancel={p.onDone} onSave={() => void save()} />
    </div>
  );
}

const IMPORT_PURPOSE = "customer_import";
const TEXT_UPLOAD_INCOMPLETE = "Tải lên chưa trọn. Chọn lại tệp để tải lên lần nữa.";
const importRunning = (imp: CustomerImport | undefined) => imp?.status === "pending" || imp?.status === "running";

type Put = (url: string, h: Readonly<Record<string, string>>, file: File, signal: AbortSignal) => Promise<void>;

/** Nhập khách từ Excel: tải mẫu → chọn .xlsx (createUpload customer_import → PUT → completeUpload →
 * startCustomerImport) → kết quả (hỏi lại tới khi xong). Kết quả chỉ có số đếm và lỗi theo dòng, cột, mã lỗi. */
export function ImportDialog({
  onClose,
  put = xhrPut,
  pollMs = POLL_MS,
}: {
  onClose: () => void;
  put?: Put;
  pollMs?: number;
}) {
  const qc = useQueryClient();
  const abort = useAbortOnUnmount();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [started, setStarted] = useState<{ id: string; name: string } | null>(null);
  const begin = useWriteAction((key, body: StartCustomerImportRequest) =>
    unwrap(startCustomerImport({ headers: headers(key), body })),
  );
  const reserve = useWriteAction((key, body: CreateUploadRequest) =>
    unwrap(createUpload({ headers: headers(key), body })),
  );
  const seal = useWriteAction((key, b: { fileId: string }) =>
    unwrap(completeUpload({ headers: headers(key), path: { id: b.fileId } })),
  );
  const imp = useQuery({
    queryKey: queryKey("customer.import", started?.id),
    enabled: started !== null,
    queryFn: () => unwrap(getCustomerImport({ path: { importId: started?.id ?? "" } })),
    refetchInterval: (q) => (q.state.data === undefined || importRunning(q.state.data) ? pollMs : false),
  });
  const done = imp.data?.status === "done";
  useEffect(() => {
    if (done) reloadCustomers(qc);
  }, [done, qc]);

  const download = async () => {
    setProblem(null);
    try {
      const p = getCustomerImportTemplate();
      const blob = await unwrap(p);
      const cd = (await p).response?.headers.get("content-disposition") ?? null;
      const a = Object.assign(document.createElement("a"), {
        href: URL.createObjectURL(blob),
        download: fileNameFrom(cd),
      });
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
      }, 0);
    } catch (e) {
      setProblem(errorMessage(e));
    }
  };
  const send = async (file: File): Promise<string | null> => {
    const c = await reserve.run({
      purpose: IMPORT_PURPOSE,
      fileName: file.name,
      contentType: XLSX_TYPE,
      sizeBytes: file.size,
    });
    if (!c.ok) return errorMessage(c.error);
    try {
      await put(c.data.putUrl, c.data.headers, file, abort.current.signal);
    } catch {
      return TEXT_UPLOAD_INCOMPLETE;
    }
    const d = await seal.run({ fileId: c.data.fileId });
    if (!d.ok) return errorMessage(d.error);
    const s = await begin.run({ fileId: c.data.fileId });
    if (!s.ok) return errorMessage(s.error);
    setStarted({ id: s.data.importId, name: file.name });
    return null;
  };
  const pick = async (file: File | undefined) => {
    if (file === undefined || busy !== null) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setProblem("Chỉ nhận tệp .xlsx. Lưu lại bằng Excel dạng .xlsx từ tệp mẫu.");
      return;
    }
    if (file.size === 0) {
      setProblem("Tệp trống. Chọn tệp đã điền dữ liệu.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setProblem("Tệp quá 5 MB. Chia tệp thành nhiều phần.");
      return;
    }
    setProblem(null);
    setBusy(file.name);
    try {
      setProblem(await send(file));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && busy === null) onClose();
      }}
    >
      <DialogContent className="gap-0 p-0 sm:max-w-xl">
        <DialogHeader className="border-b px-4 py-3 pr-12">
          <DialogTitle className="wrap-anywhere">
            {started === null ? "Nhập khách từ Excel" : `Kết quả nhập · ${started.name}`}
          </DialogTitle>
          <DialogDescription>
            SĐT đã có trong CRM thì bỏ qua dòng đó, không ghi đè hồ sơ cũ. Nhập lại cùng tệp không tạo trùng.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-128 min-w-0 flex-col gap-3 overflow-y-auto p-4">
          {started === null ? (
            <>
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
                <li>
                  Tải tệp mẫu, điền khách. Cột: Họ tên*, SĐT*, Ngày sinh, Tỉnh/thành, Xã/phường, Số nhà đường, Nhãn, Ghi
                  chú. Tối đa 20.000 dòng, 5 MB.
                </li>
                <li>Cột SĐT để định dạng Văn bản (Text) trước khi dán số, để Excel không bỏ mất số 0 đầu.</li>
                <li>Chọn tệp .xlsx đã điền.</li>
              </ol>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void download()}>
                  <Download />
                  Tải tệp mẫu (.xlsx)
                </Button>
                <Button
                  disabled={busy !== null}
                  onClick={() => {
                    fileRef.current?.click();
                  }}
                >
                  {busy === null ? "Chọn tệp .xlsx" : "Đang tải lên…"}
                </Button>
                <Input
                  ref={fileRef}
                  type="file"
                  aria-label="Chọn tệp .xlsx"
                  accept={`.xlsx,${XLSX_TYPE}`}
                  className="hidden"
                  onChange={(e) => {
                    void pick(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
              {busy !== null && <OneLine text={`Đang tải lên ${busy}`} className="text-sm text-muted-foreground" />}
              {problem !== null && <ErrorLine text={problem} />}
            </>
          ) : imp.data !== undefined ? (
            <ImportResult imp={imp.data} />
          ) : imp.isError ? (
            <ErrorLine text={errorMessage(imp.error)} />
          ) : (
            <p className="text-sm text-muted-foreground">Đang nhập…</p>
          )}
        </div>
        <DialogFooter className="m-0 rounded-b-xl px-4 py-3">
          <Button variant={started === null ? "outline" : "default"} disabled={busy !== null} onClick={onClose}>
            {started === null ? "Đóng" : "Xong"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportResult({ imp }: { imp: CustomerImport }) {
  if (imp.status === "failed") {
    const code = imp.errors.find((e) => e.row === 0)?.code ?? "import_failed";
    return <ErrorLine text={`Chưa nhập được. ${importErrorText(code)}.`} />;
  }
  if (importRunning(imp))
    return <p className="text-sm text-muted-foreground">Đang nhập… Có thể đóng hộp này, việc nhập vẫn chạy.</p>;
  const rowErrors = imp.errors.filter((e) => e.row > 0);
  const more = (imp.errorRows ?? 0) - rowErrors.length;
  const stat = (label: string, v: number | undefined, bad = false) => (
    <div className="rounded-lg border px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <Num value={v ?? 0} className={bad ? "text-lg font-semibold text-destructive" : "text-lg font-semibold"} />
    </div>
  );
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stat("Đã thêm", imp.okRows)}
        {stat("Bỏ qua (SĐT đã có)", imp.skippedRows)}
        {stat("Lỗi", imp.errorRows, (imp.errorRows ?? 0) > 0)}
        {stat("Tổng dòng", imp.totalRows)}
      </div>
      {(rowErrors.length > 0 || more > 0) && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20 text-right">Dòng</TableHead>
              <TableHead className="w-24">Cột</TableHead>
              <TableHead>Lỗi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rowErrors.map((e) => (
              <TableRow key={`${String(e.row)}-${e.column ?? ""}-${e.code}`}>
                <TableCell className="text-right tabular-nums">{rowText(e.row)}</TableCell>
                <TableCell>
                  <OneLine text={e.column ?? "—"} />
                </TableCell>
                <TableCell className="whitespace-normal">{importErrorText(e.code)}</TableCell>
              </TableRow>
            ))}
            {more > 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  Còn {formatCount(more)} lỗi khác
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export const TEXT_BAD_RANGE = "Ngày bắt đầu sau ngày kết thúc.";
const MAX_MIN_ORDERS = 100_000;
type DateKey = "createdFrom" | "createdTo" | "lastOrderFrom" | "lastOrderTo";
interface ExportForm {
  tagIds: string[];
  lifecycle: string;
  createdFrom: string;
  createdTo: string;
  lastOrderFrom: string;
  lastOrderTo: string;
  minOrders: string;
}
const EMPTY_EXPORT: ExportForm = {
  tagIds: [],
  lifecycle: "",
  createdFrom: "",
  createdTo: "",
  lastOrderFrom: "",
  lastOrderTo: "",
  minOrders: "",
};
const ALL_LIFECYCLES = "moi-loai";
const badRange = (a: string, b: string) => a !== "" && b !== "" && a > b;

/** Tham số gửi lên: chỉ trường có giá trị (không có thì máy chủ hiểu là không lọc). Không có ô chữ tự do. */
export function exportParams(f: ExportForm): Record<string, unknown> {
  const n = intOf(f.minOrders);
  return {
    ...(f.createdFrom === "" ? {} : { createdFrom: f.createdFrom }),
    ...(f.createdTo === "" ? {} : { createdTo: f.createdTo }),
    ...(f.lastOrderFrom === "" ? {} : { lastOrderFrom: f.lastOrderFrom }),
    ...(f.lastOrderTo === "" ? {} : { lastOrderTo: f.lastOrderTo }),
    ...(f.lifecycle === "" ? {} : { lifecycle: f.lifecycle }),
    ...(f.tagIds.length === 0 ? {} : { tagIds: f.tagIds }),
    ...(n !== null && n >= 1 ? { minOrders: n } : {}),
  };
}

/** Xuất danh sách khách (customer.export, chỉ gán toàn shop; máy chủ kiểm): chọn bộ lọc → tạo tệp nền. */
function ExportDialog({ onClose }: { onClose: () => void }) {
  const tags = useTags();
  const [form, setForm] = useState<ExportForm>(EMPTY_EXPORT);
  const [done, setDone] = useState(false);
  const [badDates, setBadDates] = useState<ReadonlySet<DateKey>>(new Set());
  const write = useWriteAction((key: string, params: Record<string, unknown>) =>
    unwrap(createCustomerExport({ body: { params }, headers: headers(key) })),
  );
  const set = (patch: Partial<ExportForm>) => {
    setForm({ ...form, ...patch });
  };
  const rangeBad = badRange(form.createdFrom, form.createdTo) || badRange(form.lastOrderFrom, form.lastOrderTo);
  const n = intOf(form.minOrders);
  const ordersBad = form.minOrders !== "" && !(n !== null && n >= 1 && n <= MAX_MIN_ORDERS);
  // Ô ngày gõ dở: khóa Xuất, không thì tệp có tên, SĐT khách xuất rộng hơn ngày đang hiện.
  const blocked = rangeBad || ordersBad || badDates.size > 0;
  const date = (label: string, key: DateKey) => (
    <Field>
      <FieldLabel htmlFor={`xuat-${key}`}>{label}</FieldLabel>
      <Input
        id={`xuat-${key}`}
        type="date"
        value={form[key]}
        onChange={(e) => {
          const bad = e.target.validity.badInput;
          setBadDates((prev) => {
            const next = new Set(prev);
            if (bad) next.add(key);
            else next.delete(key);
            return next;
          });
          set({ [key]: e.target.value });
        }}
      />
    </Field>
  );
  if (done)
    return (
      <Dialog
        open
        onOpenChange={(o) => {
          if (!o) onClose();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Đang tạo tệp</DialogTitle>
            <DialogDescription>Tệp xong sẽ có ở Báo cáo › Tệp xuất, tải được trong 24 giờ.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={onClose}>Xong</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  const error =
    write.message ??
    (rangeBad
      ? TEXT_BAD_RANGE
      : ordersBad
        ? "Số đơn tối thiểu là số nguyên từ 1."
        : badDates.size > 0
          ? "Ngày chưa đúng."
          : undefined);
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="Xuất danh sách khách"
      description="Tệp có tên và SĐT khách, không có địa chỉ. Hết hạn tải sau 24 giờ; mỗi lần xuất và tải ghi vào Nhật ký thao tác."
      submitLabel="Xuất"
      busy={write.pending}
      error={error}
      onSubmit={() => {
        if (blocked) return;
        void write.run(exportParams(form)).then((r) => {
          if (r.ok) setDone(true);
        });
      }}
    >
      {(tags.data?.items.length ?? 0) > 0 && (
        <FieldSet className="gap-2">
          <FieldLegend variant="label">Nhãn (chọn nhiều)</FieldLegend>
          <div className="grid max-h-40 gap-2 overflow-y-auto sm:grid-cols-2">
            {tags.data?.items.map((t) => (
              <Field key={t.id} orientation="horizontal" className="min-w-0">
                <Checkbox
                  id={`xuat-nhan-${t.id}`}
                  checked={form.tagIds.includes(t.id)}
                  onCheckedChange={(c) => {
                    set({ tagIds: c === true ? [...form.tagIds, t.id] : form.tagIds.filter((x) => x !== t.id) });
                  }}
                />
                <FieldLabel htmlFor={`xuat-nhan-${t.id}`} className="min-w-0 font-normal">
                  <OneLine text={t.name} />
                </FieldLabel>
              </Field>
            ))}
          </div>
        </FieldSet>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="xuat-loai">Loại khách</FieldLabel>
          <Select
            value={form.lifecycle === "" ? ALL_LIFECYCLES : form.lifecycle}
            onValueChange={(v) => {
              set({ lifecycle: v === ALL_LIFECYCLES ? "" : v });
            }}
          >
            <SelectTrigger id="xuat-loai" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_LIFECYCLES}>Mọi loại</SelectItem>
              <SelectItem value="customer">Đã mua</SelectItem>
              <SelectItem value="lead">Tiềm năng</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field data-invalid={ordersBad || undefined}>
          <FieldLabel htmlFor="xuat-so-don">Số đơn tối thiểu</FieldLabel>
          <Input
            id="xuat-so-don"
            inputMode="numeric"
            className="tabular-nums"
            value={form.minOrders}
            aria-invalid={ordersBad || undefined}
            onChange={(e) => {
              set({ minOrders: e.target.value });
            }}
          />
        </Field>
        {date("Tạo từ ngày", "createdFrom")}
        {date("Tạo đến ngày", "createdTo")}
        {date("Mua lần cuối từ ngày", "lastOrderFrom")}
        {date("Mua lần cuối đến ngày", "lastOrderTo")}
      </div>
    </FormDialog>
  );
}
