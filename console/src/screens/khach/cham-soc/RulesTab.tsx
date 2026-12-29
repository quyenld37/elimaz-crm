// Kịch bản (việc 3): máy tự sinh việc theo đơn. Đổi công tắc hay số ngày đều xem trước số việc mỗi tuần rồi mới Lưu.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pencil, Workflow } from "lucide-react";
import { toast } from "sonner";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  ListPending,
  LockedItems,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TextField,
  failToast,
  formatCount,
  useDebounced,
} from "../../../shared/khung";
import { careKey, listCareRules, previewCareRule, setCareWeeklyMax, updateCareRule } from "./careApi";
import { AutoSend } from "./AutoSend";
import { AUTO_DEMO } from "./autoSendDemo";
import { RULE_TEXT, daysError } from "./careRules";
import type { CareRule } from "../../../api";
import { useCareReload } from "./useCare";

const LIMITS = ["1", "2", "3", "4", "5"];

export function RulesTab({ manage }: { manage: boolean }) {
  const reload = useCareReload();
  const q = useQuery({ queryKey: careKey("rules"), queryFn: listCareRules });
  const [edit, setEdit] = useState<{ rule: CareRule; enabled: boolean } | null>(null);
  const limit = useWriteAction(setCareWeeklyMax);
  if (q.data === undefined) return <ListPending list={q} what="kịch bản" />;
  const setLimit = async (v: string) => {
    const r = await limit.run({ weeklyMax: Number(v) });
    if (!r.ok) {
      failToast("Chưa đổi được số lần liên hệ", r.error);
      return;
    }
    toast.success(`Mỗi khách tối đa ${v} lần mỗi tuần`);
    void reload();
  };
  return (
    <div className="min-h-0 flex-1 md:overflow-y-auto">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b p-4">
        <div className="mr-auto min-w-0">
          <h2 className="font-semibold">Liên hệ tối đa mỗi khách mỗi tuần</h2>
          <p className="text-small text-foreground-mid">
            Đủ số lần thì việc mời mua lùi sang tuần sau. Khách không hài lòng và đơn hoàn không bị lùi.
          </p>
        </div>
        {manage ? (
          <Select value={String(q.data.weeklyMax)} disabled={limit.pending} onValueChange={(v) => void setLimit(v)}>
            <SelectTrigger
              aria-label="Số lần liên hệ tối đa mỗi tuần"
              className="w-28 data-[size=default]:h-9 max-md:data-[size=default]:h-11"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LIMITS.map((n) => (
                <SelectItem key={n} value={n}>
                  {n} lần
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="font-semibold tabular-nums">{q.data.weeklyMax} lần</span>
        )}
      </div>
      {AUTO_DEMO && <AutoSend manage={manage} />}
      <ul className="divide-y">
        {q.data.items.map((r) => (
          <RuleRow
            key={r.key}
            r={r}
            manage={manage}
            onEdit={(enabled) => {
              setEdit({ rule: r, enabled });
            }}
          />
        ))}
      </ul>
      <div className="border-t p-4">
        <LockedItems items={["Tạo kịch bản mới", "Kịch bản nhiều bước", ...(AUTO_DEMO ? [] : ["Máy tự nhắn"])]} />
      </div>
      {edit !== null && (
        <RulePopup
          rule={edit.rule}
          enabled={edit.enabled}
          onClose={() => {
            setEdit(null);
          }}
        />
      )}
    </div>
  );
}

function RuleRow({ r, manage, onEdit }: { r: CareRule; manage: boolean; onEdit: (enabled: boolean) => void }) {
  const text = RULE_TEXT[r.key];
  return (
    <li className="flex items-start gap-4 p-4">
      <Switch
        className="mt-0.5"
        aria-label={text.always === true ? `${text.name}, luôn bật` : `Bật ${text.name}`}
        checked={r.enabled}
        disabled={!manage || text.always === true}
        onCheckedChange={onEdit}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-semibold">{text.name}</span>
          <span className="text-small text-foreground-mid tabular-nums">
            {r.openCount === 0 ? "Không có việc mở" : `${formatCount(r.openCount)} việc đang mở`}
          </span>
        </div>
        <span className="tabular-nums">
          {text.days === undefined ? text.when : text.days.say(formatCount(r.days))}
          {text.always === true && " · Luôn bật"}
        </span>
        {text.closes !== "" && (
          <span className="text-small text-foreground-mid">Tự đóng khi: {text.closes.toLowerCase()}</span>
        )}
        {r.groupOff === true && (
          <span className="text-small text-st-orange-fg">
            Nhóm VIP đang tắt hoặc đã xóa: bật nhóm ở tab Nhóm khách thì kịch bản mới chạy.
          </span>
        )}
        {r.hint !== "" && <span className="text-small text-foreground-mid">Gợi ý: {r.hint}</span>}
      </div>
      {manage && (
        <Button
          variant="outline"
          className="shrink-0 max-md:h-11"
          aria-label={`Sửa ${text.name}`}
          onClick={() => {
            onEdit(r.enabled);
          }}
        >
          <Pencil /> Sửa
        </Button>
      )}
    </li>
  );
}

function RulePopup({ rule, enabled: start, onClose }: { rule: CareRule; enabled: boolean; onClose: () => void }) {
  const reload = useCareReload();
  const text = RULE_TEXT[rule.key];
  const [enabled, setEnabled] = useState(start);
  const [days, setDays] = useState(String(rule.days));
  const [hint, setHint] = useState(rule.hint);
  const [closeOpen, setCloseOpen] = useState(false);
  const save = useWriteAction(updateCareRule);
  const error = text.days === undefined ? undefined : daysError(days);
  const asked = useDebounced(error === undefined ? Number(days) : 0);
  const preview = useQuery({
    queryKey: careKey("preview", rule.key, asked),
    enabled: enabled && asked > 0,
    queryFn: () => previewCareRule(rule.key, asked),
  });
  const stopping = rule.enabled && !enabled && rule.openCount > 0;
  const submit = async () => {
    if (error !== undefined) return;
    const r = await save.run({
      rule: rule.key,
      enabled,
      days: text.days === undefined ? rule.days : Number(days),
      hint: hint.trim(),
      closeOpen: stopping && closeOpen,
    });
    if (!r.ok) return;
    toast.success(enabled === rule.enabled ? `Đã lưu ${text.name}` : `${enabled ? "Đã bật" : "Đã tắt"} ${text.name}`);
    void reload();
    onClose();
  };
  return (
    <Popup
      icon={Workflow}
      title={text.name}
      text={text.when}
      busy={save.pending}
      dirty={enabled !== rule.enabled || days !== String(rule.days) || hint !== rule.hint}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void submit()}>
        {text.always !== true && (
          <Label className="justify-between gap-4 rounded-lg border px-3 py-2.5 max-md:min-h-11">
            Tự sinh việc
            <Switch checked={enabled} disabled={save.pending} onCheckedChange={setEnabled} />
          </Label>
        )}
        {text.days !== undefined && (
          <TextField
            id="cs-ngay"
            label={text.days.label}
            inputMode="numeric"
            maxLength={3}
            placeholder="VD: 3"
            disabled={save.pending}
            value={days}
            error={error}
            onChange={(e) => {
              setDays(e.target.value.replace(/\D/gu, ""));
            }}
          />
        )}
        <Field className="gap-1.5">
          <FieldLabel htmlFor="cs-goi-y">Gợi ý nên nói</FieldLabel>
          <Textarea
            id="cs-goi-y"
            maxLength={500}
            placeholder="VD: Hỏi áo mặc có vừa không"
            disabled={save.pending}
            value={hint}
            onChange={(e) => {
              setHint(e.target.value);
            }}
          />
          <FieldDescription>Hiện cho nhân viên lúc làm việc, không gửi cho khách.</FieldDescription>
        </Field>
        {stopping && (
          <Field className="gap-2">
            <FieldLabel>Còn {formatCount(rule.openCount)} việc đang mở</FieldLabel>
            <RadioGroup
              aria-label="Các việc đang mở"
              className="grid gap-2 sm:grid-cols-2"
              disabled={save.pending}
              value={closeOpen ? "close" : "keep"}
              onValueChange={(v) => {
                setCloseOpen(v === "close");
              }}
            >
              {[
                { v: "keep", text: "Giữ lại để làm nốt" },
                { v: "close", text: "Đóng hết" },
              ].map((o) => (
                <Label
                  key={o.v}
                  className="gap-2.5 rounded-lg border px-3 py-2.5 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary-soft"
                >
                  <RadioGroupItem value={o.v} />
                  {o.text}
                </Label>
              ))}
            </RadioGroup>
          </Field>
        )}
        {enabled && error === undefined && (
          <div aria-live="polite" className="rounded-lg bg-muted px-3 py-2 text-small text-foreground-mid">
            {preview.data !== undefined ? (
              `Khoảng ${formatCount(preview.data.perWeek)} việc mỗi tuần, theo 30 ngày qua. Chỉ tính đơn giao sau lúc bật.`
            ) : preview.isError ? (
              <FieldError>Chưa tính được số việc mỗi tuần. Vẫn lưu được.</FieldError>
            ) : (
              "Đang tính số việc mỗi tuần…"
            )}
          </div>
        )}
        {save.message !== null && <PopupError>{save.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        busy={save.pending}
        disabled={error !== undefined}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
