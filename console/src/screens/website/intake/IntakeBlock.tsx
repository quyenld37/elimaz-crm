// Mục Nhận đơn (docs/plan/website.md, việc 5): tạm dừng và mở lại nhận đơn từ website. Công tắc luôn theo máy chủ: lưu lỗi
// thì đọc lại rồi nói rõ website đang ở trạng thái nào.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CirclePause, CirclePlay } from "lucide-react";
import { toast } from "sonner";
import { getWebIntake, setWebIntake, type SetWebIntakeRequest, type WebIntake } from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  formatDateTime,
  isConflict,
} from "../../../shared/khung";
import { websitesKey } from "../../../shared/websites";
import type { BlockProps } from "../WebsiteShell";
import type { Website } from "../../../api";

const REASON_MAX = 300;
const intakeKey = (siteId: string) => queryKey("order.web_intake", siteId);
const stateText = (w: WebIntake) => (w.paused ? "đang tạm dừng nhận đơn" : "đang nhận đơn");

export function IntakeBlock({ site }: BlockProps) {
  const intake = useQuery({
    queryKey: intakeKey(site.id),
    queryFn: () => unwrap(getWebIntake({ query: { websiteId: site.id } })),
  });
  const [asking, setAsking] = useState(false);
  if (intake.data === undefined)
    return intake.isError ? (
      <ErrorBlock error={intake.error} what="trạng thái nhận đơn" onRetry={() => void intake.refetch()} />
    ) : (
      <LoadingLines n={4} />
    );
  const w = intake.data;
  const Icon = w.paused ? CirclePause : CirclePlay;
  return (
    <Section title="Nhận đơn từ website" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <span
          className={cn(
            "grid size-12 shrink-0 place-items-center rounded-full",
            w.paused ? "bg-st-amber-bg text-st-amber-fg" : "bg-st-green-bg text-st-green-fg",
          )}
        >
          <Icon className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">{w.paused ? "Tạm dừng nhận đơn" : "Đang nhận đơn"}</p>
          {w.reason !== undefined && <p className="break-words">Lý do: {w.reason}</p>}
          <p className="text-small text-muted-foreground">
            {w.changedAt === undefined
              ? "Chưa ai đổi lần nào"
              : `${w.changedByName ?? "Nhân viên cũ"} đổi ${formatDateTime(w.changedAt)}`}
          </p>
        </div>
        <Switch
          aria-label="Nhận đơn từ website"
          className="mx-4 my-2 scale-150"
          checked={!w.paused}
          onCheckedChange={() => {
            setAsking(true);
          }}
        />
      </div>
      <p className="text-small text-foreground-mid">
        Đơn khách gửi trước lúc dừng mà còn trong hàng đợi thì vẫn vào CRM.
      </p>
      <LockedItems items={["Hẹn giờ tạm dừng"]} />
      {asking && (
        <AskPopup
          now={w}
          site={site}
          reload={async () => {
            const r = await intake.refetch();
            return r.isError ? undefined : r.data;
          }}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </Section>
  );
}

function AskPopup({
  now: latest,
  site,
  reload,
  onClose,
}: {
  now: WebIntake;
  site: Website;
  reload: () => Promise<WebIntake | undefined>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // Popup giữ trạng thái lúc mở: người khác đổi giữa chừng thì máy chủ báo lệch bản, không lật ngược ý người bấm.
  const [now] = useState(latest);
  const [reason, setReason] = useState("");
  const [blank, setBlank] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const save = useWriteAction((k, body: SetWebIntakeRequest) =>
    unwrap(setWebIntake({ query: { websiteId: site.id }, body, headers: { "Idempotency-Key": k } })),
  );
  const pausing = !now.paused;

  const submit = async () => {
    const r = await save.run({
      paused: pausing,
      ...(pausing ? { reason: reason.trim() } : {}),
      version: now.version,
    });
    if (r.ok) {
      qc.setQueryData(intakeKey(site.id), r.data);
      void qc.invalidateQueries({ queryKey: websitesKey });
      toast.success(r.data.paused ? "Đã tạm dừng nhận đơn từ website" : "Website đã nhận đơn lại");
      onClose();
      return;
    }
    const fresh = await reload();
    if (fresh === undefined) {
      setFail(`${errorMessage(r.error)}. Chưa đọc được website đang nhận đơn hay không, tải lại trang để xem.`);
    } else if (fresh.version !== now.version) {
      void qc.invalidateQueries({ queryKey: websitesKey });
      toast.info(`${fresh.changedByName ?? "Người khác"} vừa đổi: website ${stateText(fresh)}`, {
        description: "Thao tác của bạn chưa được lưu. Xem lại rồi bấm lại nếu cần.",
        duration: 10_000,
      });
      onClose();
    } else {
      const why = isConflict(r.error) ? "Chưa lưu được" : errorMessage(r.error);
      setFail(`${why}. Website vẫn ${stateText(fresh)}.`);
    }
  };

  return (
    <Popup
      icon={pausing ? CirclePause : CirclePlay}
      tone={pausing ? "danger" : "primary"}
      title={pausing ? "Tạm dừng nhận đơn?" : "Mở lại nhận đơn?"}
      text={
        pausing
          ? `Khách vào ${site.domain} sẽ thấy báo tạm ngưng nhận đơn, không đặt được hàng.`
          : `Khách vào ${site.domain} đặt hàng được ngay.`
      }
      busy={saving}
      onClose={onClose}
    >
      {(pausing || fail !== null) && (
        <PopupBody>
          {pausing && (
            <Field className="gap-1.5" data-invalid={blank}>
              <FieldLabel htmlFor="intake-reason">Lý do *</FieldLabel>
              <Textarea
                id="intake-reason"
                maxLength={REASON_MAX}
                placeholder="Ví dụ: kiểm kho đến hết ngày 28/12"
                disabled={saving}
                aria-invalid={blank}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setBlank(false);
                }}
              />
              {blank && <FieldError>Nhập lý do tạm dừng</FieldError>}
            </Field>
          )}
          {fail !== null && <PopupError>{fail}</PopupError>}
        </PopupBody>
      )}
      <PopupFooter
        confirm={pausing ? "Tạm dừng" : "Mở lại"}
        danger={pausing}
        busy={saving}
        onCancel={onClose}
        onConfirm={() => {
          if (pausing && reason.trim() === "") {
            setBlank(true);
            return;
          }
          setFail(null);
          setSaving(true);
          void submit().finally(() => {
            setSaving(false);
          });
        }}
      />
    </Popup>
  );
}
