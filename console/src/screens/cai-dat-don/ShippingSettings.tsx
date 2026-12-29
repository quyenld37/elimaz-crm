// Màn Đơn hàng và vận chuyển (docs/plan/cai-dat.md, việc 3). Khối nào thiếu quyền thì ẩn hẳn; khối chưa làm hiện đủ tên
// mục như Nhanh, có ổ khóa.
import { LockedBlock } from "../../shared/khung";
import { SettingsPage } from "../../shared/SettingsPage";
import { CarrierAccounts } from "./CarrierAccounts";
import { FeeRules } from "./FeeRuleList";
import { RefuseFeeSetting } from "./RefuseFeeSetting";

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
];
const OTHER_ITEMS = ["Tự gửi hãng", "Khuyến mại vận chuyển", "Tài khoản ngân hàng nhận COD", "Hóa đơn phí vận chuyển"];

export function ShippingSettings() {
  return (
    <SettingsPage title="Đơn hàng và vận chuyển">
      {(can) => {
        const order = can("order.settings.manage");
        const shipping = can("fulfillment.settings.manage");
        return (
          <>
            {can("fulfillment.carrier_accounts.read") && <CarrierAccounts />}
            {shipping && <FeeRules />}
            {shipping && can("fulfillment.read") && <RefuseFeeSetting />}
            {order && <LockedBlock title="Cài đặt đơn hàng" items={ORDER_ITEMS} />}
            {shipping && <LockedBlock title="Cài đặt vận chuyển" items={SHIPPING_ITEMS} />}
            {order && <LockedBlock title="Khác" items={OTHER_ITEMS} />}
          </>
        );
      }}
    </SettingsPage>
  );
}
