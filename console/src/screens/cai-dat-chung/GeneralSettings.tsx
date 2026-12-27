// Màn Cài đặt chung (docs/plan/cai-dat.md, việc 4). Thiếu quyền thì khối ẩn. Phần còn lại của
// Nhanh hiện đủ tên, có ổ khóa.
import { LockedBlock } from "../../shared/khung";
import { SettingsPage } from "../../shared/SettingsPage";
import { PickupForm } from "./PickupForm";
import { ShopForm } from "./ShopForm";

const BUSINESS_ITEMS = ["Tên hộ kinh doanh", "Địa chỉ", "Mã số thuế", "Địa điểm kinh doanh"];
const OTHER_GROUPS = ["Sản phẩm", "Kế toán", "Bảo hành", "Xác thực SĐT", "Open API", "Bảo mật", "Doanh nghiệp"];

export function GeneralSettings() {
  return (
    <SettingsPage title="Cài đặt chung" className="max-w-5xl">
      {(can) => (
        <>
          {can("shop.settings.manage") && (
            <>
              <ShopForm />
              <LockedBlock title="Thông tin hộ kinh doanh" items={BUSINESS_ITEMS} />
            </>
          )}
          {/* Ô chọn kho đọc listWarehouses (inventory.read). */}
          {can("shop.settings.manage") && can("inventory.read") && <PickupForm />}
          <LockedBlock title="Cài đặt khác" items={OTHER_GROUPS} />
        </>
      )}
    </SettingsPage>
  );
}
