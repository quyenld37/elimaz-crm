// Hộp xem một chiến dịch: điều kiện, xem trước giá, ghi lý do rồi Bật. Đang bật thì có nút Tạm dừng.
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CirclePause, CirclePlay, Copy, Eye, Percent, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { WebCampaign, WebCampaignPreview } from "../../api";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { copyCode } from "../../shared/copyCode";
import { Button } from "@/components/ui/button";
import {
  ErrorBlock,
  Fact,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  formatCount,
  formatDateTime,
  isConflict,
} from "../../shared/khung";
import { CampaignBadge } from "./CampaignTable";
import { ReasonField } from "./ReasonField";
import { TEXT_CONFLICT, previewCampaign, reloadCampaigns, setCampaignState, useCampaign } from "./campaignApi";
import { PLACE_TEXT, enableBlock, rowActions, savedTargets } from "./campaignRules";
import type { CampaignJobs } from "./useCampaignJobs";

interface Props {
  id: string;
  canManage: boolean;
  jobs: CampaignJobs;
  onEdit: () => void;
  onClose: () => void;
}

export function CampaignPreview(p: Props) {
  const q = useCampaign(p.id);
  if (q.data !== undefined && q.isFetchedAfterMount) return <Loaded c={q.data} {...p} />;
  return (
    <Popup icon={Percent} title="Chiến dịch giảm giá" text="Điều kiện và giá sau giảm" size="md" onClose={p.onClose}>
      <PopupBody>
        {q.isError ? (
          <ErrorBlock error={q.error} what="chiến dịch" onRetry={() => void q.refetch()} />
        ) : (
          <LoadingLines n={6} />
        )}
      </PopupBody>
    </Popup>
  );
}

function Loaded({ c, canManage, jobs, onEdit, onClose }: Props & { c: WebCampaign }) {
  const qc = useQueryClient();
  const [seen, setSeen] = useState<WebCampaignPreview | null>(null);
  const [reason, setReason] = useState("");
  const [now] = useState(Date.now);
  const look = useWriteAction(previewCampaign);
  const enable = useWriteAction(setCampaignState);
  const busy = look.pending || enable.pending || jobs.pending;
  const off = c.state !== "enabled";
  const current = seen?.revision === c.revision ? seen : null;
  const block = enableBlock(c, seen, now);
  const error = enable.error ?? look.error;

  const preview = async () => {
    enable.reset();
    const r = await look.run({ id: c.id, revision: c.revision });
    if (r.ok) setSeen(r.data);
    else {
      if (isConflict(r.error)) reloadCampaigns(qc);
      failToast("Chưa xem trước được", isConflict(r.error) ? TEXT_CONFLICT : r.error);
    }
  };
  const turnOn = async () => {
    if (current === null || block !== null || reason.trim() === "") return;
    const { revision, modelCount, variantCount } = current;
    const r = await enable.run({
      id: c.id,
      revision,
      state: "enabled",
      reason: reason.trim(),
      preview: { revision, modelCount, variantCount },
    });
    reloadCampaigns(qc);
    if (!r.ok) {
      // Sản phẩm đổi sau khi xem: số cũ không còn đúng, phải xem lại.
      if (r.error instanceof ApiError && r.error.code === "preview_required") setSeen(null);
      failToast(`Chưa bật được ${c.name}`, isConflict(r.error) ? TEXT_CONFLICT : r.error);
      return;
    }
    toast.success(`Đã bật ${c.name}`, {
      description:
        r.data.status === "scheduled" ? `Giá đổi lúc ${formatDateTime(c.startsAt)}.` : "Giá đã đổi từ lúc này.",
    });
    onClose();
  };

  return (
    <Popup
      icon={Percent}
      title={c.name}
      text={`Giảm ${String(c.percent)}%, ${formatDateTime(c.startsAt)} đến ${formatDateTime(c.endsAt)}`}
      size="md"
      busy={busy}
      dirty={reason !== ""}
      onClose={onClose}
    >
      <PopupBody>
        <Facts c={c} />
        {off && canManage && (
          <section className="flex flex-col gap-3" aria-live="polite">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold">Xem trước giá</h3>
              <Button
                variant="outline"
                className="h-9 max-md:h-11"
                disabled={busy}
                onClick={() => {
                  onEdit();
                }}
              >
                Sửa chiến dịch
              </Button>
            </div>
            {current === null ? (
              <p className="rounded-lg bg-muted px-3 py-2.5 text-foreground-mid">
                Giá chưa đổi. Xem trước để biết sản phẩm nào đổi giá, rồi mới bật được.
              </p>
            ) : (
              <Counts p={current} />
            )}
            {current !== null && block === null && (
              <ReasonField placeholder="VD: Sale cuối tuần" disabled={busy} value={reason} onChange={setReason} />
            )}
            {block !== null && (current !== null || Date.parse(c.endsAt) <= now) && <Warn>{block}</Warn>}
            {current !== null && <Samples p={current} />}
          </section>
        )}
        {error !== null && (
          <PopupError>{isConflict(error) ? TEXT_CONFLICT : (enable.message ?? look.message)}</PopupError>
        )}
      </PopupBody>
      {!canManage ? (
        <PopupFooter cancel="Đóng" onCancel={onClose} />
      ) : !off ? (
        <PopupFooter
          cancel="Đóng"
          confirm="Tạm dừng"
          icon={CirclePause}
          busy={busy}
          onCancel={onClose}
          onConfirm={() => {
            jobs.run("pause", c);
          }}
        />
      ) : current === null || block !== null ? (
        <PopupFooter
          cancel="Đóng"
          confirm="Xem trước"
          icon={Eye}
          busy={busy}
          onCancel={onClose}
          onConfirm={() => void preview()}
        />
      ) : (
        <PopupFooter
          cancel="Đóng"
          confirm="Bật chiến dịch"
          icon={CirclePlay}
          busy={busy}
          disabled={reason.trim() === ""}
          onCancel={onClose}
          onConfirm={() => void turnOn()}
        />
      )}
    </Popup>
  );
}

function Warn({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Fact label={label} className="min-w-0" labelClassName="text-xs text-foreground-mid" valueClassName="mt-0.5">
      {children}
    </Fact>
  );
}

function Facts({ c }: { c: WebCampaign }) {
  const targets = savedTargets(c);
  const banners = c.bannerPositions ?? [];
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
        <Row label="Trạng thái">
          <CampaignBadge c={c} />
        </Row>
        <Row label="Nơi áp">{PLACE_TEXT[c.appliesTo]}</Row>
        <Row label="Dùng thêm mã giảm giá">{c.allowCoupon ? "Được" : "Không"}</Row>
        <Row label="Hiện là Siêu ưu đãi">{c.clearance ? "Có" : "Không"}</Row>
        <Row label="Doanh thu đơn đã giao">{c.revenue === undefined ? "-" : <Money value={c.revenue} />}</Row>
        {banners.length > 0 && <Row label="Banner trang chủ">Đang dùng ở banner số {banners.join(", ")}</Row>}
      </dl>
      <div>
        <div className="text-xs text-foreground-mid">Áp cho</div>
        {c.scope === "all" ? (
          "Mọi sản phẩm"
        ) : (
          <ul className="max-h-40 overflow-y-auto">
            {targets.map((t) => (
              <li key={t.id}>
                {t.name}
                {t.modelCount !== undefined && (
                  <span className="text-foreground-mid"> · {formatCount(t.modelCount)} sản phẩm</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {rowActions(c.status).includes("copy") && (
        <Button
          variant="outline"
          className="h-9 self-start max-md:h-11"
          onClick={() => {
            copyCode(c.url, "Đã sao chép link ưu đãi");
          }}
        >
          <Copy /> Sao chép link ưu đãi
        </Button>
      )}
    </div>
  );
}

function Counts({ p }: { p: WebCampaignPreview }) {
  return (
    <>
      <p>
        <b className="font-semibold tabular-nums">{formatCount(p.modelCount)} sản phẩm</b>,{" "}
        <span className="tabular-nums">{formatCount(p.variantCount)}</span> màu và size sẽ đổi giá.
      </p>
      {p.overlapCount > 0 && (
        <Warn>
          {`${formatCount(p.overlapCount)} sản phẩm đang ở chiến dịch khác trùng giờ. Khách được giá thấp nhất, không cộng dồn.`}
        </Warn>
      )}
    </>
  );
}

function Samples({ p }: { p: WebCampaignPreview }) {
  return (
    <>
      {p.samples.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {p.samples.map((s) => (
            <li key={s.variantId} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="line-clamp-2">{s.productName}</span>
                <span className="block text-xs text-foreground-mid">{s.sku}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-xs text-foreground-mid line-through">
                  <Money value={s.listPrice} />
                </span>
                <span className="font-semibold">
                  <Money value={s.salePrice} />
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {p.samples.length > 0 && p.samples.length < p.variantCount && (
        <p className="text-xs text-foreground-mid">Hiện {p.samples.length} ví dụ.</p>
      )}
    </>
  );
}
