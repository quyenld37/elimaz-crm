// Xem trước phí đổi địa chỉ trong hộp "Đổi địa chỉ giao" (Task 624, SPX 2.3; QĐ-624-2). Chỉ khi máy chủ báo
// addressFeePreview (tài khoản api, hãng ước tính qua API, vận đơn còn đổi được địa chỉ). Chọn đủ tỉnh và xã → POST
// requestAddressFeeEstimate (lệnh nền hỏi hãng) → đọc getAddressFeeEstimate mỗi 1,5 s tới khi có kết quả (tối đa ~40 s).
// Chỉ để xem: lỗi hay chưa có kết quả thì báo, KHÔNG chặn nút "Gửi yêu cầu cho hãng".
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getAddressFeeEstimate, requestAddressFeeEstimate, type AddressFeeEstimate, type Shipment } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Notice, formatMoney } from "../../ui";
import { shipmentCarrier } from "./CancelDialog";

/** Khoảng hỏi lại kết quả và số lần hỏi tối đa (27 × 1,5 s ≈ 40 s). */
export const FEE_POLL_MS = 1500;
export const FEE_POLL_MAX = 27;

const TEXT_STILL_OK = " Vẫn gửi yêu cầu đổi địa chỉ được.";

interface Want {
  provinceCode: string;
  wardCode: string;
}

/** Kết quả lần POST cho một cặp tỉnh/xã: mã lần ước tính, hay câu lỗi. */
interface Asked {
  want: string;
  id?: string;
  message?: string;
}

/** Câu cho lần ước tính lỗi (mã errorCode) của hãng carrier. */
export function feeErrorText(carrier: string, code: string | undefined): string {
  if (code === "spx_99001") return `${carrier} chưa ước tính được phí cho địa chỉ này.`;
  if (code === "timeout" || code === "rate_limited") return `${carrier} chưa trả lời phí đổi địa chỉ.`;
  return `Chưa xem trước được phí đổi địa chỉ${code === undefined ? "" : ` (mã ${code})`}.`;
}

function feeBody(carrier: string, e: AddressFeeEstimate): string {
  return `Phí đổi địa chỉ: ${formatMoney(e.adjustmentFee ?? 0)} · Phí ship theo địa chỉ mới: ${formatMoney(e.shippingFee ?? 0)} (${carrier} ước tính, chưa gồm thay đổi khác của đơn).`;
}

/** Khung xem trước phí của vận đơn s cho tỉnh, xã đang chọn; không hiện gì khi hãng không hỗ trợ hay chưa chọn đủ. */
export function AddressFeePreview({
  s,
  provinceCode,
  wardCode,
}: {
  s: Shipment;
  provinceCode: string;
  wardCode: string;
}) {
  const enabled = s.addressFeePreview === true && provinceCode !== "" && wardCode !== "";
  const want = enabled ? `${provinceCode}|${wardCode}` : "";
  const [asked, setAsked] = useState<Asked | null>(null);
  const write = useWriteAction((key, b: Want & { shipmentId: string }) =>
    unwrap(
      requestAddressFeeEstimate({
        path: { id: b.shipmentId },
        body: { provinceCode: b.provinceCode, wardCode: b.wardCode },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  // Một lần POST mỗi cặp tỉnh/xã; đổi lựa chọn khi lần trước còn chạy → chờ xong rồi hỏi cặp mới.
  useEffect(() => {
    if (want === "" || write.pending || asked?.want === want) return;
    void write.run({ shipmentId: s.id, provinceCode, wardCode }).then((r) => {
      setAsked(r.ok ? { want, id: r.data.id } : { want, message: errorMessage(r.error) });
    });
  }, [want, write, asked, s.id, provinceCode, wardCode]);

  const current = asked?.want === want ? asked : null;
  const id = current?.id;
  const qc = useQueryClient();
  const key = ["address-fee-estimate", s.id, id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => unwrap(getAddressFeeEstimate({ path: { id: s.id, estimateId: id ?? "" } })),
    enabled: id !== undefined,
    refetchInterval: (query) =>
      query.state.data?.status === "pending" && query.state.dataUpdateCount < FEE_POLL_MAX ? FEE_POLL_MS : false,
  });
  if (!enabled) return null;
  const carrier = shipmentCarrier(s);
  if (current?.message !== undefined) {
    return (
      <Notice tone="warn" title="Chưa xem trước được phí đổi địa chỉ.">
        {`${current.message}${TEXT_STILL_OK}`.trim()}
      </Notice>
    );
  }
  const e = q.data;
  const polls = qc.getQueryState(key)?.dataUpdateCount ?? 0;
  if (q.isError) {
    return <Notice tone="warn">{`${feeErrorText(carrier, undefined)}${TEXT_STILL_OK}`}</Notice>;
  }
  if (e === undefined || (e.status === "pending" && polls < FEE_POLL_MAX)) {
    return <Notice tone="info">{`Đang hỏi ${carrier} phí đổi địa chỉ…`}</Notice>;
  }
  if (e.status === "ok") {
    return (
      <Notice tone="info" title="Phí đổi địa chỉ">
        {feeBody(carrier, e)}
      </Notice>
    );
  }
  const code = e.status === "pending" ? "timeout" : e.errorCode;
  return <Notice tone="warn">{`${feeErrorText(carrier, code)}${TEXT_STILL_OK}`}</Notice>;
}
