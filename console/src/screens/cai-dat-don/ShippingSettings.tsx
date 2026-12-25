// Màn Đơn hàng và vận chuyển (docs/plan/cai-dat.md, việc 3). Khối nào thiếu quyền thì ẩn hẳn; khối chưa làm hiện đủ tên
// mục như Nhanh, có ổ khóa.
import { Lock } from "lucide-react";
import { LoadingLines, PageHeader, Section, TEXT_LATER, usePerms } from "../../shared/khung";
import { CarrierAccounts } from "./CarrierAccounts";
import { FeeRules } from "./FeeRuleList";

const ORDER_ITEMS = [
  "Số ngày tạm giữ",
  "Số ngày đang chuyển",
  "Số ngày cho phép nhân viên sửa đơn từ ngày tạo",
  "Chặn đặt hàng theo số có thể bán",
  "Cho cập nhật đơn thành công về trước ngày hiện tại",
  'Hiện "Chờ nhập", "Đặt trước" khi xem tồn',
  "Yêu cầu nhập thông tin khách hàng",
  "Tắt tự nhận diện địa chỉ khi dán",
  "Trạng thái đơn khi tạo đơn trả lại",
  "Tự gắn nhân viên bán hàng theo Facebook page",
  "Tự gắn người tạo đơn làm nhân viên bán hàng",
  "Tự gắn nhân viên phụ trách khách",
  "Cho phép lọc ID đơn hoặc khách khi đang lọc kho",
  "Không cho thêm sản phẩm cùng một lô",
  "Chỉ cho nhân viên xem báo cáo đơn của mình",
  "Tạo phiếu xuất kho thủ công cho đơn hàng",
];
const SHIPPING_ITEMS = [
  "Khai giá hàng hóa",
  "Hàng dễ vỡ",
  "Giao hàng một phần",
  "Tự động thêm ghi chú khi gửi sang hãng",
  "Cho khách xem hàng",
  "Lấy SĐT của nhân viên tạo đơn",
  "Chọn kho lấy hàng khác",
  "Trạng thái đơn khi gửi hãng bị lỗi",
  "Trạng thái đơn sau khi gửi hãng",
  "Trạng thái đơn sau khi hãng báo Đã chuyển hoàn",
  "Shop tự mang hàng ra bưu cục",
  "Thu phí khi khách từ chối nhận hàng",
];
const OTHER_ITEMS = ["Tự gửi hãng", "Khuyến mại vận chuyển", "Tài khoản ngân hàng nhận COD", "Hóa đơn phí vận chuyển"];

export function ShippingSettings() {
  const { can, loaded } = usePerms();
  if (!loaded) {
    return (
      <div className="p-4 md:px-6 md:pt-5">
        <LoadingLines />
      </div>
    );
  }
  const order = can("order.settings.manage");
  const shipping = can("fulfillment.settings.manage");
  return (
    <div className="flex flex-col gap-4 p-4 md:gap-6 md:px-6 md:pt-5">
      <PageHeader title="Đơn hàng và vận chuyển" />
      {can("fulfillment.carrier_accounts.read") && <CarrierAccounts />}
      {shipping && <FeeRules />}
      {order && <Locked title="Cài đặt đơn hàng" items={ORDER_ITEMS} />}
      {shipping && <Locked title="Cài đặt vận chuyển" items={SHIPPING_ITEMS} />}
      {order && <Locked title="Khác" items={OTHER_ITEMS} />}
    </div>
  );
}

function Locked({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <Section title={title} aside={<span className="text-xs text-muted-foreground">{TEXT_LATER}</span>}>
      <ul className="grid gap-x-6 md:grid-cols-2 xl:grid-cols-3">
        {items.map((t) => (
          <li
            key={t}
            aria-disabled="true"
            className="flex min-h-9 items-center justify-between gap-3 py-1.5 text-muted-foreground"
          >
            {t}
            <Lock aria-label="Đang khóa" className="size-3.5 shrink-0" />
          </li>
        ))}
      </ul>
    </Section>
  );
}
