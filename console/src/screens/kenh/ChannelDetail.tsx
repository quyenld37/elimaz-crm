// Popup chi tiết một trang chat và hai hộp hỏi lại (Bật gửi thật, Ngắt kết nối). Chỉ vẽ; lệnh gửi ở ChannelList.
import { useState } from "react";
import { MessageSquare, Power, RefreshCw, Send, Unplug } from "lucide-react";
import type { ChannelAccount } from "../../api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Popup, PopupBody, PopupFooter, StatusBadge, formatDateTime } from "../../shared/khung";
import { PLATFORM_LABEL, platformOf } from "../../shared/platform";
import { modeChip, problemOf, statusChip, type ChannelActions } from "./channelRules";

/** `unsure`: lệnh vừa gửi chưa rõ kết quả và chưa tải lại được: không vẽ như đã đổi hay chưa đổi. */
export function Chip({ chip, unsure }: { chip: ReturnType<typeof modeChip>; unsure: boolean }) {
  return unsure ? (
    <StatusBadge hue="amber">Chưa rõ</StatusBadge>
  ) : (
    <StatusBadge hue={chip.hue}>{chip.label}</StatusBadge>
  );
}

export const checkedText = (page: ChannelAccount) =>
  page.tokenCheckedAt === undefined ? "Chưa kiểm" : formatDateTime(page.tokenCheckedAt);

const FACT = "flex items-center justify-between gap-4 py-2";
const BUTTON = "h-10 px-4 max-md:h-11";

export function ChannelDetail({
  page,
  actions,
  unsure,
  busy,
  checking,
  check,
  onReload,
  onCheck,
  onDisable,
  onAsk,
  onClose,
}: {
  page: ChannelAccount;
  actions: ChannelActions;
  unsure: { mode: boolean; status: boolean };
  /** Đang ghi: khóa mọi thao tác. */
  busy: boolean;
  checking: boolean;
  check: { late: boolean; result: { ok: boolean; text: string } | null } | undefined;
  onReload: () => void;
  onCheck: () => void;
  onDisable: () => void;
  onAsk: (what: "enable" | "disconnect") => void;
  onClose: () => void;
}) {
  const problem = unsure.status ? null : problemOf(page);
  const waiting = checking || (check !== undefined && !check.late && check.result === null);
  return (
    <Popup icon={MessageSquare} title={page.name} text={PLATFORM_LABEL[platformOf(page)]} onClose={onClose}>
      <PopupBody className="gap-4">
        <dl className="divide-y">
          <div className={FACT}>
            <dt className="text-foreground-mid">Trạng thái</dt>
            <dd>
              <Chip chip={statusChip(page.status)} unsure={unsure.status} />
            </dd>
          </div>
          <div className={FACT}>
            <dt className="text-foreground-mid">Chế độ gửi</dt>
            <dd>
              <Chip chip={modeChip(page.sendMode)} unsure={unsure.mode} />
            </dd>
          </div>
          <div className={FACT}>
            <dt className="text-foreground-mid">Kiểm lần cuối</dt>
            <dd className="tabular-nums">{checkedText(page)}</dd>
          </div>
        </dl>
        {(unsure.mode || unsure.status) && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg"
          >
            <p>Chưa rõ máy chủ đã làm chưa. Tải lại để xem trạng thái thật.</p>
            <Button variant="outline" size="sm" className="max-md:h-11" onClick={onReload}>
              Tải lại
            </Button>
          </div>
        )}
        {problem !== null && (
          <div className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
            <p className="font-semibold">{problem.text}</p>
            <p>{problem.fix}</p>
          </div>
        )}
        {(waiting || check !== undefined) && (
          <p
            role="status"
            className={
              check?.result == null
                ? "flex items-center gap-2 text-foreground-mid"
                : check.result.ok
                  ? "rounded-lg bg-st-green-bg px-3 py-2 text-st-green-fg"
                  : "rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg"
            }
          >
            {check?.result?.text ??
              (waiting ? (
                <>
                  <Spinner /> Đang kiểm tra kết nối…
                </>
              ) : (
                "Chưa có kết quả. Xem lại mục Kiểm lần cuối sau ít phút."
              ))}
          </p>
        )}
        <div className="flex flex-wrap gap-2 max-md:flex-col">
          {actions.enable && !unsure.mode && !unsure.status && (
            <Button
              className={BUTTON}
              disabled={busy}
              onClick={() => {
                onAsk("enable");
              }}
            >
              <Send /> Bật gửi thật
            </Button>
          )}
          {actions.disable && !unsure.mode && (
            <Button variant="outline" className={BUTTON} disabled={busy} onClick={onDisable}>
              <Power /> Tắt gửi thật
            </Button>
          )}
          {actions.check && (
            <Button variant="outline" className={BUTTON} disabled={busy || waiting} onClick={onCheck}>
              <RefreshCw /> Kiểm tra kết nối
            </Button>
          )}
          {actions.disconnect && !unsure.status && (
            <Button
              variant="ghost"
              className={`${BUTTON} text-destructive hover:text-destructive md:ml-auto`}
              disabled={busy}
              onClick={() => {
                onAsk("disconnect");
              }}
            >
              <Unplug /> Ngắt kết nối
            </Button>
          )}
        </div>
      </PopupBody>
      <PopupFooter cancel="Đóng" onCancel={onClose} />
    </Popup>
  );
}

interface ConfirmProps {
  page: ChannelAccount;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function EnableConfirm({ page, busy, onConfirm, onClose }: ConfirmProps) {
  const [off, setOff] = useState(false);
  return (
    <Popup icon={Send} tone="warning" title="Bật gửi thật?" text={page.name} busy={busy} onClose={onClose}>
      <PopupBody className="gap-3">
        <p className="font-semibold break-words">Khách sẽ nhận tin từ CRM qua trang {page.name}.</p>
        <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Tắt trả lời tự động bên Pancake trước. Nếu không, khách sẽ nhận hai tin.
        </p>
        <Label htmlFor="da-tat-pancake" className="flex min-h-11 cursor-pointer items-center gap-2.5 font-normal">
          <Checkbox
            id="da-tat-pancake"
            checked={off}
            disabled={busy}
            onCheckedChange={(v) => {
              setOff(v === true);
            }}
          />
          Đã tắt trả lời tự động bên Pancake
        </Label>
      </PopupBody>
      <PopupFooter
        focusCancel
        confirm="Bật gửi thật"
        icon={Send}
        busy={busy}
        disabled={!off}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </Popup>
  );
}

export function DisconnectConfirm({ page, busy, onConfirm, onClose }: ConfirmProps) {
  return (
    <Popup icon={Unplug} tone="danger" title="Ngắt kết nối?" text={page.name} busy={busy} onClose={onClose}>
      <PopupBody className="gap-3">
        <p className="break-words">CRM thôi nhận và gửi tin của trang {page.name}. Tin cũ vẫn giữ.</p>
        <p>Muốn nối lại phải nhờ người quản lý máy chủ.</p>
      </PopupBody>
      <PopupFooter
        focusCancel
        confirm="Ngắt kết nối"
        icon={Unplug}
        danger
        busy={busy}
        onCancel={onClose}
        onConfirm={onConfirm}
      />
    </Popup>
  );
}
