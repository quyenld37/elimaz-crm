// Hộp "Nhãn khách" (kế hoạch M2 Task M2-29; mockup docs/mockups/m2/khach-danh-sach.html trạng thái E; HV35): tạo nhãn,
// đổi tên và màu (version), quy tắc tự gắn theo chỉ số khách (điều kiện nối bằng VÀ, bật/tắt). Quy tắc tự gắn và tự gỡ,
// không đụng nhãn gắn tay (máy chủ làm, Task M2-25). Tỷ lệ hoàn nhập theo %, gửi phần vạn. Cần customer.tags.manage.
import { ChevronLeftIcon, XIcon } from "lucide-react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  createCustomerTag,
  getCustomerTagRule,
  putCustomerTagRule,
  updateCustomerTag,
  type CreateCustomerTagRequest,
  type CustomerTag,
  type CustomerTagRule,
  type PutCustomerTagRuleRequest,
  type UpdateCustomerTagRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { ActionBar, Button, Checkbox, Dialog, IconButton, Notice, Select, StatusChip, TextField } from "../../ui";
import { CUSTOMER_TOPIC, headers, reloadCustomers, useCustomerCounts, useTags } from "./customerData";
import {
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

interface Row {
  key: number;
  field: TagField;
  op: TagOp;
  value: string;
}

const isField = (v: string): v is TagField => TAG_FIELDS.some((f) => f.field === v);
const isOp = (v: string): v is TagOp => v === "gte" || v === "lte";

function TagForm({ tag, onDone }: { tag: CustomerTag | null; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(tag?.name ?? "");
  const [color, setColor] = useState(tag?.color ?? "gray");
  const create = useWriteAction((key, body: CreateCustomerTagRequest) =>
    unwrap(createCustomerTag({ body, headers: headers(key) })),
  );
  const update = useWriteAction((key, b: { tagId: string; body: UpdateCustomerTagRequest }) =>
    unwrap(updateCustomerTag({ path: { tagId: b.tagId }, body: b.body, headers: headers(key) })),
  );
  const message = create.message ?? update.message;
  const save = async () => {
    const n = name.trim();
    if (n === "") return;
    const r =
      tag === null
        ? await create.run({ name: n, color })
        : await update.run({ tagId: tag.id, body: { version: tag.version, name: n, color } });
    if (!r.ok) return;
    reloadCustomers(qc);
    onDone();
  };
  return (
    <div className="stack-sm">
      <div className="k-frow">
        <div className="k-f-grow">
          <TextField label="Tên nhãn" maxLength={MAX_TAG_NAME} value={name} onChange={setName} />
        </div>
        <div className="k-f-md">
          <Select
            label="Màu"
            value={color}
            options={TAG_COLORS.map((c) => ({ value: c.key, label: c.name }))}
            onChange={setColor}
          />
        </div>
        <span className="k-f-at">
          <StatusChip tone={tagTone(color)}>{name.trim() === "" ? "Nhãn" : name.trim()}</StatusChip>
        </span>
      </div>
      {message !== null && <Notice tone="err">{message}</Notice>}
      <ActionBar>
        <Button variant="secondary" onClick={onDone}>
          Hủy
        </Button>
        <Button
          variant="primary"
          disabled={name.trim() === "" || create.pending || update.pending}
          onClick={() => {
            void save();
          }}
        >
          Lưu nhãn
        </Button>
      </ActionBar>
    </div>
  );
}

export interface TagRuleEditorProps {
  tag: CustomerTag;
  /** Quy tắc hiện có; null khi nhãn chưa có quy tắc. */
  rule: CustomerTagRule | null;
  onDone: () => void;
}

/** Sửa quy tắc của một nhãn (mockup trạng thái E, thẻ "Quy tắc: …"). */
export function TagRuleEditor({ tag, rule, onDone }: TagRuleEditorProps) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [next, setNext] = useState(rule?.conditions.length ?? 1);
  const [rows, setRows] = useState<Row[]>(() =>
    rule === null
      ? [{ key: 0, field: "order_count", op: "gte", value: "" }]
      : rule.conditions.map((c, i) => ({ key: i, field: c.field, op: c.op, value: toDisplayValue(c.field, c.value) })),
  );
  const [invalid, setInvalid] = useState<string | null>(null);
  const put = useWriteAction((key, b: { tagId: string; body: PutCustomerTagRuleRequest }) =>
    unwrap(putCustomerTagRule({ path: { tagId: b.tagId }, body: b.body, headers: headers(key) })),
  );
  const set = (key: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setInvalid(null);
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
      tagId: tag.id,
      body: { ...(rule === null ? {} : { version: rule.version }), enabled, conditions },
    });
    if (!res.ok) return;
    qc.setQueryData(ruleKey(tag.id), res.data);
    reloadCustomers(qc);
    onDone();
  };
  const conflict = put.error instanceof ApiError && put.error.code === "version_conflict";

  return (
    <div className="stack-sm">
      <div className="row-between">
        <Checkbox label="Đang bật" checked={enabled} onChange={setEnabled} />
      </div>
      <p className="small muted">
        Khách đạt <b>mọi</b> điều kiện thì tự gắn; không còn đạt thì tự gỡ. Tính lại khi đơn của khách đổi và mỗi đêm.
      </p>
      <div className="stack-sm">
        {rows.map((r, i) => {
          const n = String(i + 1);
          return (
            <div className="k-frow" key={r.key}>
              <div className="k-f-grow">
                <Select
                  label={`Chỉ số ${n}`}
                  value={r.field}
                  options={TAG_FIELDS.map((f) => ({ value: f.field, label: f.label }))}
                  onChange={(v) => {
                    if (isField(v)) set(r.key, { field: v });
                  }}
                />
              </div>
              <div className="k-f-xs">
                <Select
                  label={`Phép so ${n}`}
                  value={r.op}
                  options={[
                    { value: "gte", label: OP_TEXT.gte },
                    { value: "lte", label: OP_TEXT.lte },
                  ]}
                  onChange={(v) => {
                    if (isOp(v)) set(r.key, { op: v });
                  }}
                />
              </div>
              <div className="k-f-sm">
                <TextField
                  label={`Giá trị ${n}`}
                  value={r.value}
                  onChange={(v) => {
                    set(r.key, { value: v });
                  }}
                />
              </div>
              <IconButton
                label={`Bỏ điều kiện ${n}`}
                icon={<XIcon />}
                onClick={() => {
                  setRows((rs) => rs.filter((x) => x.key !== r.key));
                }}
              />
            </div>
          );
        })}
        <div>
          <Button
            variant="text"
            disabled={rows.length >= MAX_CONDITIONS}
            onClick={() => {
              setRows((rs) => [...rs, { key: next, field: "order_count", op: "gte", value: "" }]);
              setNext(next + 1);
            }}
          >
            + Thêm điều kiện (VÀ)
          </Button>
        </div>
      </div>
      {invalid !== null && <p className="field-err">{invalid}</p>}
      {put.message !== null && (
        <Notice
          tone="err"
          action={
            conflict
              ? {
                  label: "Tải lại",
                  onClick: () => {
                    void qc.invalidateQueries({ queryKey: ruleKey(tag.id) });
                    onDone();
                  },
                }
              : undefined
          }
        >
          {conflict ? "Quy tắc vừa được người khác sửa, tải lại." : put.message}
        </Notice>
      )}
      <ActionBar>
        <Button variant="secondary" onClick={onDone}>
          Hủy
        </Button>
        <Button
          variant="primary"
          disabled={put.pending}
          onClick={() => {
            void save();
          }}
        >
          Lưu quy tắc
        </Button>
      </ActionBar>
    </div>
  );
}

type Editing = { kind: "tag"; tag: CustomerTag | null } | { kind: "rule"; tag: CustomerTag } | null;

/** Hộp quản lý nhãn khách mở từ menu "Công cụ" của danh sách khách. Đổi tên, màu hay quy tắc thì thay nội dung hộp
 * (K11), có "‹ Nhãn" quay lại danh sách. Xóa nhãn: máy chủ chưa có. */
export function TagsDialog({ onClose }: { onClose: () => void }) {
  const tags = useTags();
  const counts = useCustomerCounts();
  const items = tags.data?.items ?? [];
  const rules = useQueries({
    queries: items.map((t) => ({ queryKey: ruleKey(t.id), queryFn: () => readRule(t.id) })),
  });
  const [editing, setEditing] = useState<Editing>(null);
  const done = () => {
    setEditing(null);
  };
  const ruleOf = (i: number) => rules[i]?.data;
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
      title={title}
      onClose={onClose}
      footer={
        editing === null ? (
          <Button variant="primary" onClick={onClose}>
            Xong
          </Button>
        ) : undefined
      }
    >
      <div className="stack">
        {editing !== null && (
          <div>
            <Button variant="text" size="sm" onClick={done}>
              <ChevronLeftIcon aria-hidden="true" className="inline size-4 align-[-3px]" /> Nhãn
            </Button>
          </div>
        )}
        {editing === null && (
          <>
            <div className="row-between">
              <p className="small muted">{`${String(items.length)} nhãn`}</p>
              <Button
                variant="secondary"
                onClick={() => {
                  setEditing({ kind: "tag", tag: null });
                }}
              >
                + Tạo nhãn
              </Button>
            </div>
            {tags.isError && <Notice tone="err">{`Chưa đọc được danh sách nhãn. ${errorMessage(tags.error)}`}</Notice>}
            {items.length > 0 && (
              <div className="olist">
                {items.map((t, i) => {
                  const rule = ruleOf(i);
                  const n = countOf(t.id);
                  return (
                    <div className="oitem" key={t.id}>
                      <span className="grow">
                        <StatusChip tone={tagTone(t.color)}>{t.name}</StatusChip>{" "}
                        {rules[i]?.isError === true && <span className="small err-text">chưa đọc được quy tắc</span>}
                        {rule !== undefined && (
                          <span className="small muted">
                            {rule === null ? "gắn tay" : rule.enabled ? "theo quy tắc" : "quy tắc đang tắt"}
                          </span>
                        )}
                        {n !== undefined && <span className="small muted">{` · ${String(n)} khách`}</span>}
                      </span>
                      <Button
                        variant="text"
                        onClick={() => {
                          setEditing({ kind: "tag", tag: t });
                        }}
                      >
                        Đổi tên
                      </Button>
                      {rule !== undefined && (
                        <Button
                          variant={rule === null ? "text" : "secondary"}
                          onClick={() => {
                            setEditing({ kind: "rule", tag: t });
                          }}
                        >
                          Quy tắc
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <p className="hint">
              Nhãn có quy tắc vẫn gắn tay được; dòng gắn tay và dòng do quy tắc gắn tách nhau, quy tắc không gỡ nhãn gắn
              tay.
            </p>
          </>
        )}
        {editing?.kind === "tag" && <TagForm key={editing.tag?.id ?? "new"} tag={editing.tag} onDone={done} />}
        {editing?.kind === "rule" && (
          <TagRuleEditor
            key={editing.tag.id}
            tag={editing.tag}
            rule={ruleOf(items.findIndex((t) => t.id === editing.tag.id)) ?? null}
            onDone={done}
          />
        )}
      </div>
    </Dialog>
  );
}
