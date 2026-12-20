// Màn Kho — Hàng hoàn đơn cũ (kế hoạch M7 Task 273, MO08; Task 641; Task 729 làm lại trên khung). Nhập vào kho hàng hoàn
// của đơn bán trên công cụ cũ (trước ngày mở CRM): không tạo đơn hay vận đơn, mỗi kiện một lần theo mã tham chiếu. Hàng
// hoàn của đơn tạo trong CRM vẫn nhận ở "Nhận hàng hoàn". Hai cột: trái nhập kiện, phải "Đã nhập" theo ngày (S15).
import { useState } from "react";
import { PageHeader } from "../../../shared/khung";
import { LegacyReturnForm } from "./LegacyReturnForm";
import { LegacyReturnList } from "./LegacyReturnList";

export function LegacyReturnPage() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [focus, setFocus] = useState<{ day: string; id: string } | null>(null);
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 pb-24 md:p-6 md:pb-24">
      <PageHeader title="Hàng hoàn đơn cũ" aside="Nhập hàng hoàn của đơn bán trước ngày mở CRM." />
      <div className="grid min-w-0 gap-4 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3">
          <LegacyReturnForm
            onCreated={() => {
              setRefreshKey((k) => k + 1);
            }}
            onJump={(day, id) => {
              setFocus({ day, id });
            }}
          />
        </div>
        <div className="min-w-0 lg:col-span-2">
          <LegacyReturnList focus={focus} refreshKey={refreshKey} />
        </div>
      </div>
    </div>
  );
}
