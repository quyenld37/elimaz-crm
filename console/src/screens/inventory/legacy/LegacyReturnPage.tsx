// Màn Kho — Hàng hoàn đơn cũ (kế hoạch M7 Task 273; mockup đã duyệt docs/mockups/m7/hang-hoan-don-cu.html, MO08; làm lại
// theo mockup nhom-san-pham-kho mục 9, Task 641). Nhập vào kho hàng hoàn của đơn bán trên công cụ cũ (trước ngày mở CRM):
// không tạo đơn hay vận đơn, mỗi kiện một lần theo mã tham chiếu. Hàng hoàn của đơn tạo trong CRM vẫn nhận ở "Nhận hàng
// hoàn" (M3). Hai cột: trái nhập kiện, phải danh sách "Đã nhập" theo ngày luôn thấy (S15).
import { useState } from "react";
import { PageHeader } from "../../../ui";
import "../stocktake.css";
import "../m7.css";
import { LegacyReturnForm } from "./LegacyReturnForm";
import { LegacyReturnList } from "./LegacyReturnList";

export function LegacyReturnPage() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [focus, setFocus] = useState<{ day: string; id: string } | null>(null);
  return (
    <div className="stk-wide">
      <PageHeader title="Hàng hoàn đơn cũ" />
      <p className="small muted m7-lead">
        Nhập vào kho hàng hoàn của đơn bán trên công cụ cũ (trước ngày mở CRM). Không tạo đơn hay vận đơn; mỗi kiện nhập
        một lần theo mã tham chiếu. Tồn tăng ngay khi bấm Nhập kho.
      </p>
      <div className="m7-cols">
        <LegacyReturnForm
          onCreated={() => {
            setRefreshKey((k) => k + 1);
          }}
          onJump={(day, id) => {
            setFocus({ day, id });
          }}
        />
        <LegacyReturnList focus={focus} refreshKey={refreshKey} />
      </div>
    </div>
  );
}
