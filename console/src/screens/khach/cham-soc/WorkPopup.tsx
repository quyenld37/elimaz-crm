// Làm một việc (việc 2): bên trái là khách, đơn, gợi ý, lần chăm sóc trước; bên phải liên hệ rồi ghi kết quả.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Eye, Headset, Lightbulb, MessageCircle, Phone as PhoneIcon, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../../app/errors";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  formatCount,
  formatDate,
  formatDateTime,
  useDialogLink,
  usePerms,
} from "../../../shared/khung";
import { isMasked } from "../../../shared/phone";
import { careKey, getCareTask, touchCareTask } from "./careApi";
import { ContactBadge, KindBadge, Phone, Reason } from "./careParts";
import { KIND_TEXT, TASK_OPENERS, dueText, reachOf } from "./careRules";
import type { CareCustomer, CareResult, CareTaskDetail } from "../../../api";
import { DeclineAsk, ResultFields, useResult, ResultForm } from "./ResultFields";
import { ResultFacts } from "./ResultPopup";

/** Nhịp báo "đang mở việc này" và đọc lại ai đang mở; máy chủ quên sau 75 giây. */
const BEAT_MS = 30_000;

export function WorkPopup({ taskId, onNext, onClose }: { taskId: string; onNext: () => void; onClose: () => void }) {
  const q = useQuery({
    queryKey: careKey("task", taskId),
    queryFn: () => getCareTask(taskId),
    refetchInterval: BEAT_MS,
  });
  const open = q.data?.status === "open";
  useEffect(() => {
    if (!open) return;
    const beat = () => {
      touchCareTask(taskId).catch(() => undefined);
    };
    beat();
    const timer = setInterval(beat, BEAT_MS);
    return () => {
      clearInterval(timer);
    };
  }, [taskId, open]);
  const [returning, setReturning] = useState<string | null>(null);
  // Vừa lưu xong: giữ khung cho tới khi sang việc kế, không nhảy sang "đã có người làm".
  const [saved, setSaved] = useState(false);
  const t = q.data;
  if (returning !== null) return <AskReturn orderId={returning} onLater={onNext} onClose={onClose} />;
  if (t === undefined) {
    return (
      <Popup icon={Headset} title="Làm việc" text="Chăm sóc một khách" onClose={onClose}>
        <PopupBody>
          {q.error instanceof ApiError && q.error.status === 404 ? (
            <EmptyBlock title="Không tìm thấy việc này" text="Việc đã đóng hoặc đường link sai." />
          ) : q.isError ? (
            <ErrorBlock error={q.error} what="việc này" onRetry={() => void q.refetch()} />
          ) : (
            <LoadingLines n={8} />
          )}
        </PopupBody>
        <PopupFooter cancel="Đóng" onCancel={onClose} />
      </Popup>
    );
  }
  if (t.status === "done" && !saved) return <DoneAlready t={t} onNext={onNext} onClose={onClose} />;
  return (
    <Work
      t={t}
      onClose={onClose}
      onSaved={(askReturn) => {
        setSaved(true);
        if (askReturn && t.order !== undefined) setReturning(t.order.id);
        else onNext();
      }}
    />
  );
}

function Work({
  t,
  onSaved,
  onClose,
}: {
  t: CareTaskDetail;
  onSaved: (askReturn: boolean) => void;
  onClose: () => void;
}) {
  const now = useNow();
  const reach = reachOf(t, now);
  const s = useResult({
    task: t,
    customerId: t.customer.id,
    method: reach.by === "message" ? "message" : "call",
    onSaved: (r) => {
      toast.success(`Đã lưu kết quả của ${t.customer.name}`);
      onSaved(r.askReturn);
    },
  });
  return (
    <Popup
      icon={Headset}
      title={KIND_TEXT[t.kind]}
      text={`${t.customer.name} · ${dueText(t, now)}`}
      size="lg"
      busy={s.busy}
      dirty={s.dirty}
      onClose={onClose}
    >
      <PopupBody className="gap-0 p-0">
        {t.viewers.length > 0 && (
          <p className="flex items-center gap-2 bg-st-amber-bg px-5 py-2 text-st-amber-fg">
            <Eye aria-hidden className="size-4 shrink-0" /> {t.viewers.join(", ")} cũng đang mở việc này
          </p>
        )}
        <div className="grid md:grid-cols-2 md:grid-rows-[auto_1fr]">
          <div className="flex min-w-0 flex-col gap-4 p-5 md:pb-0">
            <Who t={t} />
          </div>
          <div className="flex min-w-0 flex-col gap-4 border-t p-5 md:col-start-2 md:row-span-2 md:row-start-1 md:border-t-0 md:border-l">
            <Reachers
              t={t}
              reach={reach.text}
              onUse={(method) => {
                s.set({ method });
              }}
            />
            <ResultFields s={s} />
            {s.message !== null && <PopupError>{s.message}</PopupError>}
          </div>
          <div className="min-w-0 border-t p-5 md:border-t-0">
            <Recent items={t.recent} />
          </div>
        </div>
      </PopupBody>
      <PopupFooter cancel="Đóng" confirm="Lưu" busy={s.busy} onCancel={onClose} onConfirm={s.save} />
      <DeclineAsk s={s} name={t.customer.name} others={t.otherOpen} />
    </Popup>
  );
}

const Label = ({ children }: { children: ReactNode }) => (
  <h3 className="text-small font-semibold text-foreground-mid">{children}</h3>
);

function Who({ t }: { t: CareTaskDetail }) {
  const { can } = usePerms();
  const { deliveredCount: done, returnedCount: back } = t.stats;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {can("customer.detail") ? (
            <Link to={`/khach?khach=${t.customer.id}`} className="font-semibold hover:underline">
              {t.customer.name}
            </Link>
          ) : (
            <span className="font-semibold">{t.customer.name}</span>
          )}
          <span className="text-xs text-foreground-mid tabular-nums">{t.customer.code}</span>
        </div>
        <Phone c={t.customer} />
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          <span className="bg-st-green-dot" style={{ flexGrow: done }} />
          <span className="bg-st-red-dot" style={{ flexGrow: back }} />
        </div>
        <div className="flex gap-3 text-xs tabular-nums">
          <span className="text-st-green-fg">Đã nhận {formatCount(done)}</span>
          <span className="text-st-red-fg">Hoàn {formatCount(back)}</span>
        </div>
      </div>
      {t.order !== undefined && (
        <div className="flex flex-col gap-1">
          <Label>{t.order.returned ? "Đơn hoàn" : "Đơn đã giao"}</Label>
          <span>
            {t.order.item}
            {t.order.moreItems > 0 && ` và ${formatCount(t.order.moreItems)} món khác`}
          </span>
          <span className="text-xs text-foreground-mid tabular-nums">
            {t.order.code} · {formatDate(t.order.at)}
          </span>
        </div>
      )}
      {t.note !== undefined && (
        <div className="flex flex-col gap-1">
          <Label>Ghi chú của việc</Label>
          <p>{t.note}</p>
        </div>
      )}
      {t.hint !== "" && (
        <p className="flex gap-2 rounded-lg bg-primary-soft p-3">
          <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-strong" />
          <span>
            <span className="sr-only">Gợi ý nên nói: </span>
            {t.hint}
          </span>
        </p>
      )}
    </>
  );
}

/** Nút Gọi, Mở hội thoại; bấm nút nào thì hình thức theo nút đó. */
function Reachers({ t, reach, onUse }: { t: CareTaskDetail; reach: string; onUse: (m: "call" | "message") => void }) {
  const { phone } = t.customer;
  const callable = phone !== undefined && !isMasked(phone);
  const BOX = "h-10 flex-1 max-md:h-11";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        {callable ? (
          <Button asChild variant="outline" className={BOX}>
            <a
              href={`tel:${phone}`}
              onClick={() => {
                onUse("call");
              }}
            >
              <PhoneIcon /> Gọi
            </a>
          </Button>
        ) : (
          <Button variant="outline" className={BOX} disabled>
            <PhoneIcon /> Gọi
          </Button>
        )}
        {t.chat === undefined ? (
          <Button variant="outline" className={BOX} disabled>
            <MessageCircle /> Mở hội thoại
          </Button>
        ) : (
          <Button asChild variant="outline" className={BOX}>
            <Link
              to={`/inbox/${t.chat.id}`}
              target="_blank"
              onClick={() => {
                onUse("message");
              }}
            >
              <MessageCircle /> Mở hội thoại
            </Link>
          </Button>
        )}
      </div>
      <p className="text-xs text-foreground-mid tabular-nums">
        {reach}
        {t.chat === undefined && " · Khách chưa có hội thoại"}
      </p>
    </div>
  );
}

function Recent({ items }: { items: readonly CareResult[] }) {
  return (
    <div className="flex flex-col gap-2">
      <Label>Lần chăm sóc gần đây</Label>
      {items.length === 0 ? (
        <p className="text-foreground-mid">Chưa chăm sóc lần nào</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {items.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 py-2 first:pt-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <ContactBadge contact={r.contact} method={r.method} />
                <Reason r={r} />
              </div>
              {r.note !== undefined && <span className="line-clamp-2">{r.note}</span>}
              <span className="text-xs text-foreground-mid tabular-nums">
                {r.byName} · {formatDateTime(r.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Người khác vừa làm xong: hiện kết quả của họ, không ghi đè. */
function DoneAlready({ t, onNext, onClose }: { t: CareTaskDetail; onNext: () => void; onClose: () => void }) {
  const r = t.last;
  return (
    <Popup icon={Headset} tone="warning" title="Việc này đã xong" text={t.customer.name} onClose={onClose}>
      <PopupBody>
        <div>
          <KindBadge kind={t.kind} />
        </div>
        {r === undefined ? (
          <p>Máy đã đóng việc này vì không còn cần làm. Kết quả bạn chọn chưa được lưu.</p>
        ) : (
          <>
            <p>
              <b>{r.byName}</b> đã làm lúc <span className="tabular-nums">{formatDateTime(r.at)}</span>. Kết quả bạn
              chọn chưa được lưu.
            </p>
            <ResultFacts r={r} />
          </>
        )}
      </PopupBody>
      <PopupFooter cancel="Đóng" confirm="Việc kế tiếp" onCancel={onClose} onConfirm={onNext} />
    </Popup>
  );
}

function AskReturn({ orderId, onLater, onClose }: { orderId: string; onLater: () => void; onClose: () => void }) {
  const [, change] = useDialogLink(TASK_OPENERS);
  const { can } = usePerms();
  const allowed = can("order.read") && can("order.return");
  return (
    <Popup icon={Undo2} title="Tạo yêu cầu đổi trả?" text="Kết quả đã lưu" onClose={onClose}>
      <PopupBody>
        <p>
          {allowed
            ? "Mở đơn để tạo yêu cầu đổi trả cho khách ngay."
            : "Bạn chưa được tạo yêu cầu đổi trả. Báo người phụ trách đơn làm tiếp."}
        </p>
      </PopupBody>
      <PopupFooter
        cancel={allowed ? "Để sau" : "Việc kế tiếp"}
        {...(allowed ? { confirm: "Mở đơn" } : {})}
        onCancel={onLater}
        onConfirm={() => {
          change({ viec: "", don: orderId });
        }}
      />
    </Popup>
  );
}

/** Ghi chăm sóc từ hồ sơ khách, không thuộc việc nào. */
export function LogPopup({
  c,
  others,
  quiet,
  onClose,
}: {
  c: CareCustomer;
  others: number;
  quiet: boolean;
  onClose: () => void;
}) {
  const s = useResult({
    task: undefined,
    quiet,
    customerId: c.id,
    method: "call",
    onSaved: () => {
      toast.success("Đã ghi lần chăm sóc");
      onClose();
    },
  });
  return <ResultForm s={s} title="Ghi chăm sóc" name={c.name} others={others} onClose={onClose} />;
}
