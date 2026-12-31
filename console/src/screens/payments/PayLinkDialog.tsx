// Popup link thanh toán của một đơn (plan việc 3): mở là có link. Đang có link còn hạn thì hiện lại đúng link đó, không
// thì tạo mới. Tiền về, hết hạn, bị hủy ở chỗ khác đều tự đổi ngay trên popup.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, Copy, Download, Link2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cancelOrderPaymentLink, type Order, type PaymentAttempt } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { copyCode } from "../../shared/copyCode";
import {
  ErrorBlock,
  INPUT,
  LoadingLines,
  LockedItems,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  failToast,
  formatDateTime,
  formatMoney,
} from "../../shared/khung";
import { qrPng } from "../../shared/qr";
import { saveFile } from "../../shared/saveFile";
import { ORDER_TOPIC, orderKey } from "../don/orderData";
import { OrderBrief } from "../don/OrderBrief";
import { createLink, useOrderAttempt } from "./attemptData";
import { countdown, isJustReceived, isLiveLink } from "./attemptRules";
import { Line } from "./PayLine";
import { QrBox } from "./QrBox";

const POLL_MS = 5_000;

function useLink(o: Order) {
  const qc = useQueryClient();
  const q = useOrderAttempt(o.id, POLL_MS);
  const now = useNow(1_000);
  const write = useWriteAction((key, b: { orderId: string }) => createLink(key, b.orderId));
  const { run } = write;
  const attempt = q.data;
  const make = async () => {
    const r = await run({ orderId: o.id });
    // Chỉ thay lượt trong đơn đang nhớ, để hiện link ngay; đọc lại cả đơn ở dòng dưới.
    if (r.ok)
      qc.setQueryData<Order>(orderKey(o.id), (old) => (old === undefined ? old : { ...old, paymentAttempt: r.data }));
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  };

  const started = useRef(false);
  const live = attempt !== undefined && isLiveLink(attempt, now, q.dataUpdatedAt);
  useEffect(() => {
    if (attempt === undefined || started.current) return;
    started.current = true;
    if (!live) void make();
  });

  // Link có sẵn lúc mở rồi mới hết hạn, bị hủy: không coi là đang tạo.
  const [seen, setSeen] = useState(false);
  if (live && !seen) setSeen(true);
  const status = attempt?.status;
  useEffect(() => {
    if (seen && status !== "pending") void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  }, [qc, seen, status]);

  return {
    q,
    live,
    a: attempt ?? null,
    left: attempt == null ? "" : countdown(attempt.expiresAt, attempt.serverNow, now, q.dataUpdatedAt),
    making: write.pending || (!seen && write.error === null),
    error: write.error,
    make,
  };
}

export function PayLinkDialog({ o, onClose }: { o: Order; onClose: () => void }) {
  const link = useLink(o);
  const { a, live, making } = link;
  const [asking, setAsking] = useState(false);
  const qc = useQueryClient();
  const cancel = useWriteAction((key, b: { orderId: string; version: number }) =>
    unwrap(
      cancelOrderPaymentLink({
        path: { id: b.orderId },
        body: { version: b.version },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const paid = a?.status === "paid" && !making;

  const drop = async () => {
    if (a === null) return;
    const r = await cancel.run({ orderId: o.id, version: a.version });
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    setAsking(false);
    if (r.ok) toast.success(`Đã hủy link thanh toán của đơn ${o.code}`);
    else if (isJustReceived(r.error)) toast.info("Khách vừa chuyển khoản", { description: "Link không hủy nữa." });
    else failToast("Chưa hủy được link", r.error);
  };

  let foot: ReactNode;
  if (asking && live) {
    foot = (
      <PopupFooter
        cancel="Giữ link"
        confirm="Hủy link"
        icon={Trash2}
        danger
        focusCancel
        busy={cancel.pending}
        onCancel={() => {
          setAsking(false);
        }}
        onConfirm={() => void drop()}
      />
    );
  } else if (live && a?.linkUrl !== undefined && link.error === null) {
    const { linkUrl } = a;
    foot = (
      <PopupFooter
        cancel="Đóng"
        confirm="Chép link"
        icon={Copy}
        onCancel={onClose}
        onConfirm={() => {
          copyCode(linkUrl, "Đã chép link thanh toán");
        }}
      />
    );
  } else if (paid || making || link.q.isError || o.codAmount <= 0) {
    foot = <PopupFooter cancel="Đóng" onCancel={onClose} />;
  } else {
    foot = (
      <PopupFooter
        cancel="Đóng"
        confirm="Tạo lại"
        icon={RefreshCw}
        onCancel={onClose}
        onConfirm={() => void link.make()}
      />
    );
  }

  return (
    <Popup
      icon={Link2}
      title={`Link thanh toán đơn ${o.code}`}
      text="Khách mở link, quét mã QR để chuyển khoản"
      size="md"
      busy={cancel.pending}
      onClose={onClose}
    >
      <PopupBody>
        <OrderBrief o={o} />
        {asking && live ? (
          <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
            Hủy thì khách không mở được link này nữa. Khách vẫn chuyển theo mã cũ thì tiền vẫn được ghi vào đơn, kèm một
            dòng báo ở Xác nhận thanh toán, tab Cần xử lý.
          </p>
        ) : (
          <Body link={link} />
        )}
        {live && !asking && link.error === null && (
          <Button
            variant="ghost"
            className="self-start text-destructive hover:text-destructive max-md:h-11"
            onClick={() => {
              setAsking(true);
            }}
          >
            <Trash2 /> Hủy link
          </Button>
        )}
        <LockedItems items={["Sửa số tiền", "Gửi link qua Zalo", "Gửi link qua SMS"]} />
      </PopupBody>
      {foot}
    </Popup>
  );
}

function Body({ link: { q, a, live, left, making, error } }: { link: ReturnType<typeof useLink> }) {
  if (q.isError && q.data === undefined) {
    return <ErrorBlock error={q.error} what="link thanh toán" onRetry={() => void q.refetch()} />;
  }
  if (making) return <LoadingLines />;
  if (error !== null) return <PopupError>{errorMessage(error)}</PopupError>;
  if (a === null) return null;
  if (a.status === "paid") {
    return (
      <p role="status" className="flex items-center gap-3 rounded-lg bg-st-green-bg p-4 text-st-green-fg">
        <CircleCheck className="size-6 shrink-0" aria-hidden />
        <span>
          <span className="block text-base font-semibold">Đã nhận {formatMoney(a.amount)}</span>
          {a.paidAt !== undefined && <span className="text-small">Lúc {formatDateTime(a.paidAt)}</span>}
        </span>
      </p>
    );
  }
  return <Pay a={a} live={live} left={left} />;
}

function Pay({ a, live, left }: { a: PaymentAttempt; live: boolean; left: string }) {
  const download = () => {
    void qrPng(a.qrPayload).then(
      (png) => {
        saveFile(png, `qr-${a.transferCode}.png`);
      },
      (e: unknown) => {
        failToast("Chưa tải được ảnh QR", e);
      },
    );
  };
  const { linkUrl } = a;
  return (
    <>
      {!live && (
        <p role="status" className="rounded-lg bg-muted px-3 py-2">
          {a.status === "cancelled" ? "Link này đã hủy, không nhận tiền nữa." : "Link đã hết hạn."} Đơn giữ nguyên, thu
          khách khi giao. Cần thì tạo link mới.
        </p>
      )}
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-2">
          <QrBox a={a} off={!live} />
          {live && (
            <Button variant="outline" className="w-48 max-md:h-11" onClick={download}>
              <Download /> Tải ảnh QR
            </Button>
          )}
        </div>
        <dl className="flex w-full min-w-0 flex-1 flex-col gap-2.5">
          <Line k="Số tiền">
            <Money value={a.amount} className="text-base font-bold" />
          </Line>
          <Line k="Ngân hàng">{a.bankName}</Line>
          <Line k="Số tài khoản">{a.accountNumber}</Line>
          <Line k="Chủ tài khoản">{a.accountName}</Line>
          <Line k="Nội dung">
            <span className="font-semibold">{a.transferCode}</span>
          </Line>
          {live && (
            <Line k="Còn lại">
              <span role="timer" className="font-semibold">
                {left}
              </span>
            </Line>
          )}
          <Line k="Tình trạng">
            {live ? (
              <StatusBadge hue="amber">Chờ khách chuyển</StatusBadge>
            ) : (
              <StatusBadge hue="gray">{a.status === "cancelled" ? "Đã hủy" : "Hết hạn"}</StatusBadge>
            )}
          </Line>
        </dl>
      </div>
      {live && linkUrl !== undefined && (
        <InputGroup className={INPUT}>
          <InputGroupInput
            readOnly
            aria-label="Link gửi khách"
            value={linkUrl}
            onFocus={(e) => {
              e.currentTarget.select();
            }}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-xs"
              aria-label="Chép link"
              onClick={() => {
                copyCode(linkUrl, "Đã chép link thanh toán");
              }}
            >
              <Copy />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      )}
    </>
  );
}
