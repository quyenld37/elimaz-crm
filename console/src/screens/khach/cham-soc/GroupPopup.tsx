// Thêm, sửa một nhóm khách: tên, điều kiện (khách phải đủ hết), mức giảm mặc định; xem trước số khách; xóa nhóm.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Plus, Trash2, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import { FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label, StarText } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  INPUT,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TextField,
  formatCount,
  moneyInput,
  useDebounced,
} from "../../../shared/khung";
import type { CareDiscount, CareGroup } from "../../../api";
import { careKey, deleteCareGroup, previewCareGroup, saveCareGroup } from "./careApi";
import { RULE_TEXT } from "./careRules";
import { DiscountField } from "./DiscountField";
import {
  FIELDS,
  FIELD_TEXT,
  MAX_CONDITIONS,
  OP_TEXT,
  conditionInput,
  conditionValue,
  conflicting,
  discountError,
  type DraftCondition,
} from "./groupRules";
import { useCareReload } from "./useCare";

const SELECT = "w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11";

export function GroupPopup({ g, onClose }: { g?: CareGroup; onClose: () => void }) {
  const reload = useCareReload();
  const next = useRef(100);
  const [name, setName] = useState(g?.name ?? "");
  const [enabled, setEnabled] = useState(g?.enabled ?? true);
  const [rows, setRows] = useState<DraftCondition[]>(
    () =>
      g?.conditions.map((c, i) => ({ key: i, field: c.field, op: c.op, text: conditionInput(c) })) ?? [
        { key: 0, field: "delivered_count", op: "gte", text: "" },
      ],
  );
  const [discount, setDiscount] = useState<{ kind: CareDiscount["kind"]; value: string }>({
    kind: g?.discount.kind ?? "percent",
    value:
      g === undefined ? "" : g.discount.kind === "amount" ? moneyInput(g.discount.value) : String(g.discount.value),
  });
  const [tried, setTried] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const save = useWriteAction(saveCareGroup);
  const remove = useWriteAction(deleteCareGroup);

  const conditions = rows.flatMap((r) => {
    const value = conditionValue(r);
    return value === undefined ? [] : [{ field: r.field, op: r.op, value }];
  });
  const complete = conditions.length === rows.length;
  const clash = conflicting(conditions);
  const taken = save.error instanceof ApiError && save.error.code === "already_exists";
  const nameError = tried && name.trim() === "" ? "Nhập tên nhóm" : taken ? "Đã có nhóm tên này" : undefined;
  const offer = discountError(discount.kind, discount.value);
  const asked = useDebounced(complete && !clash ? JSON.stringify(conditions) : "");
  const preview = useQuery({
    queryKey: careKey("group-preview", asked, g?.id),
    enabled: asked !== "",
    placeholderData: keepPreviousData,
    queryFn: () => previewCareGroup(conditions, g?.id),
  });
  const set = (key: number, patch: Partial<DraftCondition>) => {
    setDirty(true);
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const submit = async () => {
    setTried(true);
    if (name.trim() === "" || !complete || clash || offer !== undefined) return;
    const r = await save.run({
      ...(g === undefined ? {} : { edit: { id: g.id, version: g.version } }),
      name: name.trim(),
      enabled,
      conditions,
      discount: { kind: discount.kind, value: Number(discount.value.replaceAll(".", "")) },
    });
    if (!r.ok) return;
    toast.success(
      enabled
        ? `Đã lưu nhóm ${r.data.name}, ${formatCount(r.data.customerCount)} khách`
        : `Đã lưu nhóm ${r.data.name}, đang tắt`,
    );
    void reload();
    onClose();
  };
  const busy = save.pending || remove.pending;

  if (asking && g !== undefined)
    return (
      <Popup
        icon={Trash2}
        tone="danger"
        title={`Xóa nhóm ${g.name}?`}
        text={g.enabled ? `${formatCount(g.customerCount)} khách sẽ rời nhóm` : "Nhóm đang tắt"}
        busy={busy}
        onClose={onClose}
      >
        <PopupBody>
          <p>Hồ sơ, đơn và mã đã tặng của khách vẫn còn nguyên. Xóa rồi thì không lấy lại được nhóm.</p>
          {remove.message !== null && <PopupError>{remove.message}</PopupError>}
        </PopupBody>
        <PopupFooter
          cancel="Quay lại"
          confirm="Xóa nhóm"
          danger
          focusCancel
          busy={busy}
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={() =>
            void remove.run({ id: g.id }).then((r) => {
              if (!r.ok) return;
              toast.success(`Đã xóa nhóm ${g.name}`);
              void reload();
              onClose();
            })
          }
        />
      </Popup>
    );

  return (
    <Popup
      icon={UsersRound}
      title={g === undefined ? "Thêm nhóm khách" : `Sửa nhóm ${g.name}`}
      text="Khách đủ mọi điều kiện thì vào nhóm"
      size="md"
      busy={busy}
      dirty={dirty}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void submit()}>
        <TextField
          id="cs-nhom-ten"
          label="Tên nhóm *"
          placeholder="VD: VIP"
          maxLength={50}
          disabled={busy}
          value={name}
          error={nameError}
          onChange={(e) => {
            setDirty(true);
            save.reset();
            setName(e.target.value);
          }}
        />
        <div role="group" aria-label="Điều kiện" className="flex flex-col gap-2">
          <FieldLabel asChild>
            <span>
              <StarText>Điều kiện *</StarText>
            </span>
          </FieldLabel>
          {rows.map((r, i) => {
            const bad = tried && conditionValue(r) === undefined;
            const field = FIELD_TEXT[r.field];
            const money = r.field === "total_spent";
            return (
              <div key={r.key} className="flex flex-col gap-1">
                <div className="grid grid-cols-[1fr_7rem_2.25rem] items-center gap-2 sm:grid-cols-[1fr_7rem_11rem_2.25rem]">
                  <Select
                    value={r.field}
                    disabled={busy}
                    onValueChange={(v) => {
                      const f = FIELDS.find((x) => x === v);
                      if (f !== undefined) set(r.key, { field: f, text: "" });
                    }}
                  >
                    <SelectTrigger aria-label={`Điều kiện ${String(i + 1)}`} className={SELECT}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FIELDS.map((f) => (
                        <SelectItem key={f} value={f}>
                          {FIELD_TEXT[f].text}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={r.op}
                    disabled={busy}
                    onValueChange={(v) => {
                      set(r.key, { op: v === "lte" ? "lte" : "gte" });
                    }}
                  >
                    <SelectTrigger aria-label={`So sánh ${String(i + 1)}`} className={SELECT}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gte">{OP_TEXT.gte}</SelectItem>
                      <SelectItem value="lte">{OP_TEXT.lte}</SelectItem>
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-2 max-sm:order-last max-sm:col-span-3">
                    <Input
                      aria-label={`${field.text}, ${field.unit}`}
                      inputMode="numeric"
                      maxLength={money ? 15 : 6}
                      placeholder={money ? "VD: 5.000.000" : "VD: 2"}
                      className={`${INPUT} text-right tabular-nums`}
                      aria-invalid={bad}
                      disabled={busy}
                      value={r.text}
                      onChange={(e) => {
                        const d = e.target.value.replace(/\D/gu, "");
                        set(r.key, { text: money && d !== "" ? moneyInput(Number(d)) : d });
                      }}
                    />
                    <span className="w-9 shrink-0 text-foreground-mid">{field.unit}</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Bỏ điều kiện ${String(i + 1)}`}
                    disabled={busy || rows.length === 1}
                    onClick={() => {
                      setDirty(true);
                      setRows((prev) => prev.filter((x) => x.key !== r.key));
                    }}
                  >
                    <X />
                  </Button>
                </div>
                {bad && <FieldError>{r.field === "return_rate_bp" ? "Nhập từ 0 đến 100" : "Nhập một số"}</FieldError>}
              </div>
            );
          })}
          {clash && <FieldError>Hai điều kiện ngược nhau, không khách nào đủ</FieldError>}
          <Button
            variant="outline"
            size="sm"
            className="self-start max-md:h-11"
            disabled={busy || rows.length >= MAX_CONDITIONS}
            onClick={() => {
              setDirty(true);
              next.current += 1;
              setRows((prev) => [...prev, { key: next.current, field: "total_spent", op: "gte", text: "" }]);
            }}
          >
            <Plus /> Thêm điều kiện
          </Button>
        </div>
        {g?.noGift !== true && (
          <DiscountField
            id="cs-nhom-giam"
            label="Mức giảm khi tặng mã *"
            kind={discount.kind}
            value={discount.value}
            error={tried ? offer : undefined}
            busy={busy}
            onChange={(kind, value) => {
              setDirty(true);
              setDiscount({ kind, value });
            }}
          />
        )}
        <Label className="justify-between gap-4 rounded-lg border px-3 py-2.5 max-md:min-h-11">
          Bật nhóm
          <Switch
            checked={enabled}
            disabled={busy}
            onCheckedChange={(v) => {
              setDirty(true);
              setEnabled(v);
            }}
          />
        </Label>
        {asked !== "" && (
          <div aria-live="polite" className="rounded-lg bg-muted px-3 py-2 text-foreground-mid tabular-nums">
            {preview.data !== undefined ? (
              <>
                Có{" "}
                <strong className="font-semibold text-foreground">
                  {formatCount(preview.data.customerCount)} khách
                </strong>{" "}
                đủ điều kiện
                {g?.enabled === true && ` (đang có ${formatCount(g.customerCount)})`}
              </>
            ) : preview.isError ? (
              "Chưa đếm được số khách. Vẫn lưu được."
            ) : (
              "Đang đếm số khách…"
            )}
          </div>
        )}
        {g !== undefined &&
          (g.usedBy === undefined ? (
            <Button
              variant="ghost"
              className="self-start text-destructive max-md:h-11"
              disabled={busy}
              onClick={() => {
                setAsking(true);
              }}
            >
              <Trash2 /> Xóa nhóm
            </Button>
          ) : (
            <p className="text-small text-foreground-mid">
              Chưa xóa được: nhóm đang dùng cho kịch bản {RULE_TEXT[g.usedBy].name}. Tắt kịch bản đó trước.
            </p>
          ))}
        {save.message !== null && !taken && <PopupError>{save.message}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={busy} onCancel={onClose} onConfirm={() => void submit()} />
    </Popup>
  );
}
