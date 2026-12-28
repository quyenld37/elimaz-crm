import { TriangleAlert } from "lucide-react";

/** Website chưa lấy dữ liệu từ CRM lần nào: sửa được, nhưng khách chưa thấy gì đổi. */
export function NotLiveBar() {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      Website chưa lấy dữ liệu từ CRM. Sửa ở đây được lưu lại, khách chưa thấy.
    </p>
  );
}
