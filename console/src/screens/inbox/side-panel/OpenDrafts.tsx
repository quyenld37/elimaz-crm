// Đơn nháp đang mở của khách (Task 176; mockup khung-ben-phai.html trạng thái B "don-nhap-live"; HV25): đơn nháp của cả
// nhóm khách (thẻ hội thoại, openDrafts), hạn giữ hàng; "Tiếp tục" mở khung lên đơn với đơn nháp đó (cần order.update và
// order.confirm như máy chủ kiểm).
import type { ChatOrderRef } from "../../../api";
import { shortTime } from "../../../app/time";
import { formatMoney } from "../../products/productRules";
import { Button } from "../../../ui";

export interface OpenDraftsProps {
  drafts: readonly ChatOrderRef[];
  canComplete: boolean;
  onComplete: (draft: ChatOrderRef) => void;
}

export function OpenDrafts({ drafts, canComplete, onComplete }: OpenDraftsProps) {
  if (drafts.length === 0) return null;
  return (
    <div className="sec">
      <h3>Đơn nháp đang mở</h3>
      {drafts.map((d) => (
        <div key={d.id} className="draft-row small">
          <div className="draft-info">
            <span className="draft-l1">
              <b className="ellip" title={`tạo ${shortTime(d.createdAt)}`}>
                {d.code}
              </b>
              <span className="money">{formatMoney(d.grandTotal)}</span>
            </span>
            {d.draftExpiresAt !== undefined && (
              <span className="xs muted">{`giữ hàng tới ${shortTime(d.draftExpiresAt)}`}</span>
            )}
          </div>
          {canComplete && (
            <Button
              size="sm"
              aria-label={`Hoàn tất ${d.code}`}
              onClick={() => {
                onComplete(d);
              }}
            >
              Tiếp tục
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
