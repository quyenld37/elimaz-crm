// Máy tự nhắn hỏi thăm (việc 10): công tắc, số liệu 7 ngày, popup cài đặt. Đang chạy dữ liệu giả (autoSendDemo.ts).
import { useState } from "react";
import { MessageCircle, Send, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Popup, PopupBody, PopupFooter, TextField, formatCount } from "../../../shared/khung";
import { demoState, demoWait, type AutoSendState } from "./autoSendDemo";

const MAX_DAILY = 500;
const digits = (v: string) => v.replace(/\D/gu, "");

export function AutoSend({ manage }: { manage: boolean }) {
  const [s, setS] = useState(demoState);
  const [open, setOpen] = useState<"settings" | "confirm" | null>(null);
  const close = () => {
    setOpen(null);
  };
  return (
    <section aria-label="Máy tự nhắn hỏi thăm" className="flex items-start gap-4 border-b p-4">
      <Switch
        className="mt-0.5"
        aria-label="Bật Máy tự nhắn hỏi thăm"
        checked={s.enabled}
        disabled={!manage || !s.connected}
        onCheckedChange={(on) => {
          if (on) {
            setOpen("confirm");
            return;
          }
          setS({ ...s, enabled: false });
          toast.success("Đã tắt, tin đang chờ không gửi nữa");
        }}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="font-semibold">Máy tự nhắn hỏi thăm</h2>
        <span>Nhắn Zalo cho khách 3 ngày sau khi giao, từ 9h tới 18h</span>
        {s.connected ? (
          <Week week={s.week} />
        ) : (
          <span className="text-small text-st-orange-fg">
            Chưa nối Zalo OA nên chưa bật được. Nhân viên vẫn làm ở tab Việc hôm nay.
          </span>
        )}
      </div>
      {manage && (
        <Button
          variant="outline"
          className="shrink-0 max-md:h-11"
          aria-label="Cài đặt Máy tự nhắn hỏi thăm"
          onClick={() => {
            setOpen("settings");
          }}
        >
          <Settings2 /> Cài đặt
        </Button>
      )}
      {open === "settings" && <SettingsPopup s={s} onSave={setS} onClose={close} />}
      {open === "confirm" && (
        <ConfirmPopup
          dailyMax={s.dailyMax}
          onClose={close}
          onOn={() => {
            setS({ ...s, enabled: true });
            toast.success("Đã bật Máy tự nhắn hỏi thăm");
            close();
          }}
        />
      )}
    </section>
  );
}

function Week({ week }: { week: AutoSendState["week"] }) {
  const failed = week.failed.reduce((n, f) => n + f.count, 0);
  if (week.sent + failed === 0)
    return <span className="text-small text-foreground-mid">7 ngày qua chưa gửi tin nào</span>;
  return (
    <>
      <span className="text-small text-foreground-mid tabular-nums">
        7 ngày qua: gửi được {formatCount(week.sent)} tin, {formatCount(week.replied)} khách trả lời
      </span>
      {failed > 0 && (
        <span className="text-small text-foreground-mid tabular-nums">
          Không gửi được {formatCount(failed)}, để nhân viên làm:{" "}
          {week.failed.map((f) => `${f.reason} ${formatCount(f.count)}`).join(", ")}
        </span>
      )}
    </>
  );
}

function SettingsPopup({
  s,
  onSave,
  onClose,
}: {
  s: AutoSendState;
  onSave: (s: AutoSendState) => void;
  onClose: () => void;
}) {
  const [max, setMax] = useState(String(s.dailyMax));
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const n = Number(max);
  const error = n >= 1 && n <= MAX_DAILY ? undefined : `Nhập từ 1 đến ${String(MAX_DAILY)} tin`;
  const save = async () => {
    if (error !== undefined) return;
    setBusy("save");
    await demoWait();
    onSave({ ...s, dailyMax: n });
    toast.success("Đã lưu Máy tự nhắn hỏi thăm");
    onClose();
  };
  const test = async () => {
    setBusy("test");
    await demoWait();
    setBusy(null);
    toast.success("Đã gửi thử (dữ liệu giả, không có tin thật)");
  };
  return (
    <Popup
      icon={MessageCircle}
      title="Máy tự nhắn hỏi thăm"
      text="Zalo, 3 ngày sau khi giao, từ 9h tới 18h"
      busy={busy !== null}
      dirty={max !== String(s.dailyMax)}
      onClose={onClose}
    >
      <PopupBody>
        <Field className="gap-1.5">
          <FieldLabel>Tin khách nhận</FieldLabel>
          <p className="rounded-lg bg-muted px-3 py-2.5">
            Chào Nguyễn Thị Lan, ELIMAZ cảm ơn bạn đã nhận đơn DH96270032. Bạn mặc có vừa không? Nếu chật, rộng hay có
            lỗi, bạn nhắn lại đây, shop hỗ trợ đổi.
          </p>
        </Field>
        <TextField
          id="cs-tran"
          label="Gửi tối đa mỗi ngày"
          inputMode="numeric"
          maxLength={3}
          placeholder="VD: 50"
          disabled={busy !== null}
          value={max}
          error={error}
          onChange={(e) => {
            setMax(digits(e.target.value));
          }}
        />
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <TextField
              id="cs-thu"
              label="Gửi thử tới số của shop"
              inputMode="tel"
              maxLength={11}
              placeholder="VD: 0987112233"
              disabled={busy !== null || !s.connected}
              value={phone}
              onChange={(e) => {
                setPhone(digits(e.target.value));
              }}
            />
          </div>
          <Button
            variant="outline"
            className="h-10 max-md:h-11"
            disabled={busy !== null || !s.connected || !/^0\d{9}$/u.test(phone)}
            onClick={() => void test()}
          >
            <Send /> Gửi thử
          </Button>
        </div>
        <p className="text-small text-foreground-mid">
          Mỗi khách tối đa 1 tin trong 30 ngày. Máy không nhắn khách đang đổi trả, chưa hài lòng hoặc không muốn liên
          hệ.
        </p>
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        busy={busy === "save"}
        disabled={error !== undefined || busy === "test"}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}

function ConfirmPopup({ dailyMax, onOn, onClose }: { dailyMax: number; onOn: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const turnOn = async () => {
    setBusy(true);
    await demoWait();
    onOn();
  };
  return (
    <Popup
      icon={Send}
      tone="warning"
      title="Bật máy tự nhắn?"
      text="Khách sẽ nhận tin Zalo thật"
      busy={busy}
      onClose={onClose}
    >
      <PopupBody>
        <p>
          Chỉ nhắn đơn giao sau lúc bật. Ngày đầu gửi nhiều nhất {formatCount(Math.min(10, dailyMax))} khách, từ ngày
          sau nhiều nhất {formatCount(dailyMax)} khách mỗi ngày.
        </p>
        <p className="text-foreground-mid">Zalo tính phí khoảng 300đ mỗi tin gửi được. Tắt lại được bất cứ lúc nào.</p>
      </PopupBody>
      <PopupFooter confirm="Bật" busy={busy} focusCancel onCancel={onClose} onConfirm={() => void turnOn()} />
    </Popup>
  );
}
