// Màn Cài đặt chung (docs/plan/cai-dat.md, việc 4). Hai khối làm, mỗi khối một quyền: thiếu thì ẩn. Phần còn lại của
// Nhanh hiện đủ tên, có ổ khóa.
import { LoadingLines, LockedSection, PageHeader, usePerms } from "../../shared/khung";
import { PickupForm } from "./PickupForm";
import { ShopForm } from "./ShopForm";

const BUSINESS_ITEMS = ["Tên hộ kinh doanh", "Địa chỉ", "Mã số thuế", "Địa điểm kinh doanh"];
const OTHER_GROUPS = ["Sản phẩm", "Kế toán", "Bảo hành", "Xác thực SĐT", "Open API", "Bảo mật", "Doanh nghiệp"];

export function GeneralSettings() {
  const { can, loaded } = usePerms();
  if (!loaded) {
    return (
      <div className="p-4 md:px-6 md:pt-5">
        <LoadingLines />
      </div>
    );
  }
  const shop = can("shop.settings.manage");
  return (
    <div className="flex max-w-5xl flex-col gap-4 p-4 md:gap-6 md:px-6 md:pt-5">
      <PageHeader title="Cài đặt chung" />
      {shop && <ShopForm />}
      {shop && <LockedSection title="Thông tin hộ kinh doanh" items={BUSINESS_ITEMS} />}
      {can("fulfillment.settings.manage") && <PickupForm />}
      <LockedSection title="Cài đặt khác" items={OTHER_GROUPS} />
    </div>
  );
}
