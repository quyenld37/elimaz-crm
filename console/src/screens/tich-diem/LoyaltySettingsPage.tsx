// Màn Cài đặt tích điểm (docs/plan/tich-diem.md, việc 1): một khối, không có danh sách chương trình.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Power, PowerOff, Save } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  INPUT,
  Labeled,
  ListPending,
  LockedBlock,
  PageHeader,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  failToast,
  isConflict,
  moneyInput,
} from "../../shared/khung";
import { loyaltySettingsQuery, putLoyaltySettings, type LoyaltySettings } from "../../shared/loyalty";
import { LEVELS_PATH } from "./paths";
import { exampleText, readSettings, settingsDraft, type NumberField, type SettingsDraft } from "./loyaltyRules";

const LOCKED = [
  "Chương trình theo danh mục, theo sản phẩm",
  "Điểm nhân đôi theo đợt",
  "Điểm hết hạn",
  "Tự động tiêu khi đủ điểm",
];

const NUMBERS: readonly {
  key: NumberField;
  label: string;
  before?: string;
  after: string;
  placeholder: string;
  max: number;
}[] = [
  { key: "earnUnit", label: "Tỷ lệ tích điểm", after: "đ = 1 điểm", placeholder: "10.000", max: 10 },
  { key: "redeemValue", label: "Tỷ lệ tiêu điểm", before: "1 điểm =", after: "đ", placeholder: "100", max: 7 },
  { key: "minRedeem", label: "Tiêu tối thiểu", after: "điểm mỗi lần", placeholder: "100", max: 9 },
  { key: "maxRedeemPct", label: "Tiêu tối đa", after: "% tiền hàng của đơn", placeholder: "20", max: 3 },
];

const SWITCHES = [
  { key: "skipDiscounted", text: "Không tích điểm cho đơn có chiết khấu, mã giảm giá hoặc giá chiến dịch" },
  { key: "skipRedeemed", text: "Không tích điểm cho đơn có tiêu điểm" },
] as const;

export function LoyaltySettingsPage() {
  const settings = useQuery(loyaltySettingsQuery);
  return (
    <div className="flex max-w-3xl flex-col gap-4 p-4 md:gap-6 md:px-6 md:pt-5">
      <PageHeader title="Tích điểm" sub="Khách mua thì được điểm, lần sau dùng điểm để giảm tiền" />
      {settings.data === undefined ? (
        <ListPending list={settings} what="cài đặt tích điểm" />
      ) : (
        <Form saved={settings.data} />
      )}
      <LockedBlock title="Chương trình khác" items={LOCKED} />
    </div>
  );
}

function Form({ saved }: { saved: LoyaltySettings }) {
  const qc = useQueryClient();
  // Lưu các ô và Bật/Tắt là hai lần ghi riêng: công tắc lưu ngay, không chờ nút Lưu.
  const save = useWriteAction(putLoyaltySettings);
  const flip = useWriteAction(putLoyaltySettings);
  const busy = save.pending || flip.pending;
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const base = settingsDraft(saved);
  const d = draft ?? base;
  const dirty = JSON.stringify(d) !== JSON.stringify(base);
  const { fields, errors } = readSettings(d);
  const set = (patch: Partial<SettingsDraft>) => {
    setDraft({ ...d, ...patch });
  };
  const reload = () => qc.invalidateQueries({ queryKey: loyaltySettingsQuery.queryKey });

  const submit = async () => {
    if (fields === null) return;
    // Công tắc Bật/Tắt lưu riêng (có hỏi lại): nút Lưu giữ nguyên trạng thái đang lưu.
    const r = await save.run({ ...fields, enabled: saved.enabled, version: saved.version });
    if (r.ok) {
      qc.setQueryData(loyaltySettingsQuery.queryKey, r.data);
      setDraft(null);
      toast.success("Đã lưu cài đặt tích điểm");
    } else if (isConflict(r.error)) {
      await reload();
      setDraft(null);
      failToast("Chưa lưu được", "Người khác vừa đổi cài đặt. Đã tải bản mới, xem lại rồi sửa tiếp.");
    } else failToast("Chưa lưu được cài đặt tích điểm", r.error);
  };

  const toggle = async () => {
    const { version, ...now } = saved;
    const r = await flip.run({ ...now, enabled: !saved.enabled, version });
    if (r.ok) {
      qc.setQueryData(loyaltySettingsQuery.queryKey, r.data);
      setAsking(false);
      toast.success(r.data.enabled ? "Đã bật tích điểm" : "Đã tắt tích điểm");
    } else if (isConflict(r.error)) await reload();
  };

  return (
    <Section
      title="Cài đặt tích điểm"
      aside={
        <div className="flex items-center gap-2.5">
          <StatusBadge hue={saved.enabled ? "green" : "gray"}>{saved.enabled ? "Đang bật" : "Đang tắt"}</StatusBadge>
          <Switch
            aria-label="Bật tích điểm"
            checked={saved.enabled}
            disabled={busy}
            onCheckedChange={() => {
              flip.reset();
              setAsking(true);
            }}
          />
        </div>
      }
      className="flex flex-col gap-5"
    >
      <div className="grid items-start gap-4 md:grid-cols-2">
        {NUMBERS.map((f) => (
          <Labeled key={f.key} id={`diem-${f.key}`} label={f.label} error={errors[f.key]}>
            <InputGroup className={INPUT}>
              {f.before !== undefined && <InputGroupAddon>{f.before}</InputGroupAddon>}
              <InputGroupInput
                id={`diem-${f.key}`}
                inputMode="numeric"
                placeholder={f.placeholder}
                maxLength={f.max}
                className="text-right tabular-nums"
                disabled={busy}
                aria-invalid={errors[f.key] !== undefined}
                value={d[f.key]}
                onChange={(e) => {
                  set({ [f.key]: e.target.value });
                }}
                onBlur={() => {
                  if (/^\d+$/u.test(d[f.key])) set({ [f.key]: moneyInput(Number(d[f.key])) });
                }}
              />
              <InputGroupAddon align="inline-end">{f.after}</InputGroupAddon>
            </InputGroup>
          </Labeled>
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {SWITCHES.map((s) => (
          <div key={s.key} className="flex items-center justify-between gap-4">
            <Label htmlFor={`diem-${s.key}`} className="font-normal">
              {s.text}
            </Label>
            <Switch
              id={`diem-${s.key}`}
              checked={d[s.key]}
              disabled={busy}
              onCheckedChange={(on) => {
                set({ [s.key]: on });
              }}
            />
          </div>
        ))}
      </div>
      {fields !== null && <p className="rounded-lg bg-muted px-3 py-2 tabular-nums">{exampleText(fields)}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-small text-muted-foreground">Đổi tỷ lệ không tính lại điểm đã cộng.</p>
        <div className="flex gap-2 max-md:w-full max-md:[&>*]:flex-1">
          {dirty && (
            <Button
              variant="outline"
              size="lg"
              className="h-10 max-md:h-11"
              disabled={busy}
              onClick={() => {
                setDraft(null);
              }}
            >
              Hủy
            </Button>
          )}
          <Button
            disabled={fields === null || !dirty || busy}
            onClick={() => void submit()}
            className="h-10 max-md:h-11"
            size="lg"
          >
            {save.pending ? <Spinner /> : <Save />}
            Lưu
          </Button>
        </div>
      </div>
      <Link
        to={LEVELS_PATH}
        className="flex items-center gap-1.5 self-start font-medium text-primary-strong hover:underline"
      >
        Hệ số theo hạng đặt ở Khách hàng → Cấp độ <ArrowRight className="size-4" aria-hidden />
      </Link>
      {asking && (
        <Popup
          icon={saved.enabled ? PowerOff : Power}
          tone={saved.enabled ? "warning" : "primary"}
          title={saved.enabled ? "Tắt tích điểm?" : "Bật tích điểm?"}
          text={
            saved.enabled
              ? "Ngừng cộng và ngừng tiêu điểm. Điểm khách đang có vẫn giữ."
              : "Từ giờ đơn giao thành công sẽ được cộng điểm."
          }
          busy={flip.pending}
          onClose={() => {
            setAsking(false);
          }}
        >
          <PopupBody>
            {saved.enabled ? (
              <p>Đơn đã được cộng điểm mà sau đó trả hàng hay hoàn thì vẫn bị trừ lại điểm.</p>
            ) : (
              <p>Nhân viên lên đơn sẽ thấy ô Tiêu điểm khi khách có đủ điểm.</p>
            )}
            {dirty && <p className="text-muted-foreground">Các ô đang sửa chưa lưu vẫn giữ nguyên, chưa áp dụng.</p>}
            {flip.message !== null && <PopupError>{flip.message}</PopupError>}
          </PopupBody>
          <PopupFooter
            confirm={saved.enabled ? "Tắt" : "Bật"}
            icon={saved.enabled ? PowerOff : Power}
            busy={flip.pending}
            onCancel={() => {
              setAsking(false);
            }}
            onConfirm={() => void toggle()}
          />
        </Popup>
      )}
    </Section>
  );
}
