// Tab Cài đặt: bật quà, mức giảm, các mốc ngày, và Tạo mã ngay.
import { useState } from "react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Play, Save } from "lucide-react";
import { toast } from "sonner";
import type { BirthdaySettings } from "../../api";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  INPUT,
  Labeled,
  ListPending,
  MoneyInput,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  isConflict,
} from "../../shared/khung";
import { reloadBirthday, runGifts, saveSettings, settingsQuery } from "./birthdayApi";
import { readSettings, runText, settingsDraft, type NumberField, type SettingsDraft } from "./birthdayRules";

const DAYS: readonly { key: NumberField; label: string; hint: string }[] = [
  { key: "daysBefore", label: "Tặng trước mấy ngày", hint: "0 là đúng ngày sinh nhật" },
  { key: "validDays", label: "Dùng được mấy ngày", hint: "Tính từ ngày tạo mã" },
  {
    key: "minLeadDays",
    label: "Khách phải để lại ngày sinh trước mấy ngày",
    hint: "Khách để lại muộn hơn thì năm sau mới có quà",
  },
];

export function SettingsTab({ settings }: { settings: UseQueryResult<BirthdaySettings> }) {
  if (settings.data === undefined) return <ListPending list={settings} what="cài đặt quà" />;
  return <Form saved={settings.data} />;
}

function Form({ saved }: { saved: BirthdaySettings }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [asking, setAsking] = useState(false);
  const save = useWriteAction(saveSettings);
  const run = useWriteAction(runGifts);
  const base = settingsDraft(saved);
  const d = draft ?? base;
  const { fields, errors } = readSettings(d);
  const dirty = JSON.stringify(d) !== JSON.stringify(base);
  const busy = save.pending || run.pending;
  const set = (patch: Partial<SettingsDraft>) => {
    setDraft({ ...d, ...patch });
  };

  const submit = async () => {
    if (fields === null) return;
    const r = await save.run({ ...fields, version: saved.version });
    if (r.ok) {
      qc.setQueryData(settingsQuery.queryKey, r.data);
      setDraft(null);
      toast.success("Đã lưu cài đặt quà");
    } else if (isConflict(r.error)) {
      setDraft(null);
      failToast("Chưa lưu được", "Người khác vừa đổi cài đặt. Đã tải bản mới, xem lại rồi sửa tiếp.");
    } else failToast("Chưa lưu được", r.error);
    reloadBirthday(qc);
  };
  const create = async () => {
    const r = await run.run(undefined);
    reloadBirthday(qc);
    if (!r.ok) return;
    setAsking(false);
    if (r.data.given === 0 && r.data.failed === 0) toast.info("Hôm nay không có khách nào tới ngày tặng");
    else
      toast.success(`Đã tạo ${String(r.data.given)} mã`, {
        ...(r.data.failed > 0
          ? { description: `${String(r.data.failed)} khách chưa tạo được, lượt sau tự làm lại.` }
          : {}),
      });
  };

  return (
    <div className="min-h-0 flex-1 md:overflow-auto">
      <div className="flex max-w-3xl flex-col gap-6 p-4 md:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="qua-bat" className="text-base font-semibold">
              Bật quà sinh nhật
            </Label>
            <p className="text-muted-foreground">
              Máy tạo mã mỗi giờ, từ 9h đến 21h. Tắt thì mã đã tạo vẫn dùng được tới hạn.
            </p>
          </div>
          <Switch
            id="qua-bat"
            checked={d.enabled}
            disabled={busy}
            onCheckedChange={(enabled) => {
              set({ enabled });
            }}
          />
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <Labeled id="qua-tien" label="Số tiền tặng" error={errors.amount} hint="Từ 10.000đ đến 1.000.000đ">
            <MoneyInput
              id="qua-tien"
              label="Số tiền tặng"
              placeholder="50.000"
              value={d.amount}
              disabled={busy}
              invalid={errors.amount !== undefined}
              onChange={(amount) => {
                set({ amount });
              }}
            />
          </Labeled>
          <Labeled
            id="qua-don"
            label="Đơn tối thiểu"
            error={errors.minOrder}
            hint="Để trống hoặc 0 là đơn nào cũng dùng được"
          >
            <MoneyInput
              id="qua-don"
              label="Đơn tối thiểu"
              placeholder="0"
              value={d.minOrder}
              disabled={busy}
              invalid={errors.minOrder !== undefined}
              onChange={(minOrder) => {
                set({ minOrder });
              }}
            />
          </Labeled>
          {DAYS.map((f) => (
            <Labeled key={f.key} id={`qua-${f.key}`} label={f.label} error={errors[f.key]} hint={f.hint}>
              <Input
                id={`qua-${f.key}`}
                className={INPUT}
                inputMode="numeric"
                maxLength={3}
                aria-invalid={errors[f.key] !== undefined}
                disabled={busy}
                value={d[f.key]}
                onChange={(e) => {
                  set({ [f.key]: e.target.value });
                }}
              />
            </Labeled>
          ))}
        </div>
        <p className="text-muted-foreground">
          Chỉ tặng khách đã có đơn giao thành công. Đổi cài đặt chỉ áp cho mã tạo từ lần sau.
        </p>
        <div className="flex gap-2 max-md:[&>*]:flex-1">
          <Button
            size="lg"
            className="h-10 max-md:h-11"
            disabled={busy || !dirty || fields === null}
            onClick={() => void submit()}
          >
            {save.pending ? <Spinner /> : <Save />} Lưu
          </Button>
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
              Bỏ thay đổi
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-4">
          <div>
            <div className="font-semibold">Lượt tạo mã gần nhất</div>
            <div className="text-muted-foreground tabular-nums">{runText(saved.lastRun)}</div>
          </div>
          <Button
            variant="outline"
            className="h-9 max-md:h-11 max-md:w-full"
            // Còn chữ chưa lưu thì máy vẫn tạo theo cài đặt cũ: bắt lưu trước cho khỏi nhầm.
            disabled={busy || dirty || !saved.enabled}
            onClick={() => {
              run.reset();
              setAsking(true);
            }}
          >
            <Play /> Tạo mã ngay
          </Button>
        </div>
      </div>
      {asking && (
        <Popup
          icon={Play}
          title="Tạo mã ngay?"
          text="Khách tới ngày tặng mà chưa có mã sẽ nhận mã mới."
          busy={run.pending}
          onClose={() => {
            setAsking(false);
          }}
        >
          <PopupBody>
            <p>Mỗi khách một mã mỗi năm, bấm nhiều lần cũng không tặng đôi.</p>
            {run.message !== null && <PopupError>{run.message}</PopupError>}
          </PopupBody>
          <PopupFooter
            confirm="Tạo mã"
            icon={Play}
            busy={run.pending}
            onCancel={() => {
              setAsking(false);
            }}
            onConfirm={() => void create()}
          />
        </Popup>
      )}
    </div>
  );
}
