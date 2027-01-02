// Bảng nối tay: khóa quyền → đúng một dòng ("Module>Tên dòng" trong docs/plan/phan-quyen-bang-khop.md). Bảng "Khóa quyền
// mới" của phan-quyen-may-chu.md gọi dòng bằng tên rút gọn nên không nối bằng máy được. `with`: khóa kèm.
export const ROLES = [
  ["data_entry", "Nhập liệu", "NL"],
  ["controller", "Kiểm soát viên", "KSV"],
  ["reconciler", "Đối soát viên", "ĐSV"],
  ["accounting", "Kế toán", "KT"],
  ["store_manager", "Cửa hàng trưởng", "CHT"],
  ["cashier", "Nhân viên thu ngân", "TN"],
  ["cs_lead", "Trưởng nhóm CSKH", "TNCS"],
  ["cs", "Chăm sóc khách hàng", "CS"],
  ["purchaser", "Nhân viên thu mua", "TM"],
  ["sales", "Nhân viên bán hàng", "BH"],
  ["stock_keeper", "Thủ kho", "TK"],
  ["stock_staff", "Nhân viên kho", "NVK"],
  ["director", "Giám đốc", "GĐ"],
  ["vendor", "Nhà cung cấp", "NCC"],
] as const;

export interface RowKey {
  row: string;
  key: string;
  with?: readonly string[];
}

const k = (row: string, key: string, ...also: string[]): RowKey => ({
  row,
  key,
  ...(also.length === 0 ? {} : { with: also }),
});

const DOC = ["inventory.read", "inventory.documents.create", "inventory.documents.post"];

export const ROW_KEYS: readonly RowKey[] = [
  k("Sản phẩm>Danh sách sản phẩm", "catalog.read"),
  k("Sản phẩm>Chi tiết sản phẩm", "catalog.detail", "catalog.read"),
  k("Sản phẩm>Thêm sản phẩm", "catalog.create"),
  k("Sản phẩm>Sửa sản phẩm", "catalog.update", "catalog.manage"),
  k("Sản phẩm>Đổi trạng thái sản phẩm", "catalog.status", "catalog.manage"),
  k("Sản phẩm>Xóa sản phẩm", "catalog.delete"),
  k("Sản phẩm>Upload ảnh sản phẩm", "catalog.image.upload", "files.upload"),
  k("Sản phẩm>Xóa ảnh sản phẩm", "catalog.image.delete"),
  k("Sản phẩm>Xem giá nhập sản phẩm", "catalog.cost.read"),
  k("Sản phẩm>Xem giá sỉ", "catalog.wholesale.read"),
  k("Sản phẩm>Log sửa xóa sản phẩm", "catalog.log.read"),
  k("Sản phẩm>Quản lý thương hiệu sản phẩm", "catalog.brand.manage"),
  k("Sản phẩm>Danh sách thuộc tính", "catalog.attribute.manage"),
  k("Sản phẩm>Giá trị thuộc tính", "catalog.attribute_value.manage"),
  k("Sản phẩm>Sản phẩm tồn kho", "inventory.balance.read", "inventory.read"),
  k("Kho hàng>Danh sách phiếu XNK", "inventory.documents.read", "inventory.read"),
  k("Kho hàng>Chi tiết hóa đơn xuất nhập kho", "inventory.documents.detail", "inventory.read"),
  k("Kho hàng>Thêm phiếu nhập nhà cung cấp", "inventory.receipt.create", ...DOC),
  k("Kho hàng>Thêm phiếu trả nhà cung cấp", "inventory.supplier_return.create", ...DOC),
  k("Kho hàng>Danh sách phiếu kiểm kho", "inventory.stocktake.read", "inventory.read"),
  k("Kho hàng>Thêm phiếu kiểm kho", "inventory.stocktake"),
  k("Kho hàng>Tạo phiếu bù trừ kiểm kho", "inventory.stocktake.apply"),
  k("Bán hàng>Thêm hóa đơn bán lẻ", "pos.sell"),
  k("Hóa đơn điện tử>Cài đặt hóa đơn điện tử", "invoice.settings.manage"),
  k("Hóa đơn điện tử>Danh sách sản phẩm xuất hóa đơn điện tử", "invoice.product.manage"),
  k("Hóa đơn điện tử>Danh sách hóa đơn điện tử", "invoice.read"),
  k("Hóa đơn điện tử>Tạo hóa đơn điện tử nháp", "invoice.draft.create"),
  k("Hóa đơn điện tử>Xóa hóa đơn điện tử nháp", "invoice.draft.delete"),
  k("Hóa đơn điện tử>Phát hành hóa đơn điện tử", "invoice.issue"),
  k("Cài đặt thanh toán>Cổng thanh toán và Bank QR Code", "payment.settings.manage"),
  k("Bán hàng>Danh sách hóa đơn trả hàng", "order.return.read"),
  k("Bán hàng>Trả hàng từ đơn hàng online", "order.return"),
  k("Bán hàng>Trả hàng từ hóa đơn bán lẻ", "pos.return"),
  k("Đơn hàng>Danh sách đơn đặt hàng", "order.read", "fulfillment.read"),
  k("Đơn hàng>Thêm đơn hàng", "order.create"),
  k("Đơn hàng>Cho phép sửa giá sản phẩm khi tạo đơn hàng", "order.price"),
  // docs/quyen.md: người ghi phiếu thu mặc định trùng đúng người sửa đơn.
  k("Đơn hàng>Sửa đơn hàng", "order.update", "cash.payments.record"),
  k("Đơn hàng>Sửa ghi chú đơn hàng", "order.note"),
  k("Đơn hàng>Xác nhận đơn hàng", "order.confirm"),
  k("Đơn hàng>Xóa đơn đặt hàng", "order.delete"),
  k("Đơn hàng>Xác nhận nhặt hàng và Đóng gói", "fulfillment.pack"),
  k("Đơn hàng>Gửi đơn hàng sang hãng vận chuyển", "fulfillment.ship", "fulfillment.quote"),
  k("Đơn hàng>Copy đơn hàng", "order.copy"),
  k("Đơn hàng>Danh sách đơn hàng đã bị xóa", "order.deleted.read"),
  k("Đơn hàng>Đổi trạng thái và ngày giao hàng", "order.cancel", "order.duplicates.resolve"),
  k("Đơn hàng>Hủy đơn hàng đã gửi HVC", "fulfillment.cancel"),
  k("Đơn hàng>In nhãn đơn hàng", "fulfillment.print"),
  k("Đơn hàng>Cho tự sửa chiết khấu đơn hàng", "order.discount"),
  k("Đơn hàng>Nhập kho đơn hàng", "order.return.receive"),
  k("Đơn hàng>Hiển thị số điện thoại khách hàng", "customer.phone.read"),
  k("Khách hàng>Danh sách khách hàng", "customer.read"),
  k("Khách hàng>Chi tiết khách hàng", "customer.detail", "customer.read"),
  k("Khách hàng>Thêm khách hàng", "customer.create"),
  k("Khách hàng>Sửa thông tin khách hàng", "customer.write"),
  k("Khách hàng>Xóa khách hàng", "customer.delete"),
  k("Khuyến mại>Cài đặt Coupon (Mã giảm giá)", "promotion.manage", "promotion.read"),
  k("Báo cáo>Báo cáo doanh thu", "report.revenue.read", "report.sales.read"),
  k("Báo cáo>Trạng thái đơn hàng", "report.order_status.read", "report.sales.read"),
  k("Báo cáo>Theo nguồn", "report.source.read", "report.sales.read"),
  k("Báo cáo>Theo kênh bán", "report.channel.read", "report.sales.read"),
  k("Báo cáo>Sản phẩm", "report.best_sellers.read", "report.sales.read"),
  k("Báo cáo>Theo trạng thái từng sản phẩm", "report.inventory.read"),
  k("Doanh nghiệp>Phân quyền nhân viên", "identity.roles.manage"),
  k("Doanh nghiệp>Danh sách nhân viên", "identity.users.manage"),
  k("Doanh nghiệp>Quản lý nguồn đơn hàng", "order.source.manage"),
  k("Doanh nghiệp>Quản lý danh mục sản phẩm", "catalog.category.manage"),
  k("Doanh nghiệp>Danh sách mẫu in", "print.templates.read"),
  k("Doanh nghiệp>Cài đặt mẫu in", "print.templates.manage", "print.templates.read"),
  k("Cài đặt>Cài đặt chung", "shop.settings.manage"),
  k(
    "Cài đặt>Cài đặt đơn hàng và vận chuyển",
    "fulfillment.settings.manage",
    "order.settings.manage",
    "fulfillment.carrier_accounts.read",
    "fulfillment.carrier_accounts.manage",
  ),
  k("Cài đặt>Phân quyền xem dữ liệu", "identity.view_limits.manage"),
  k("Website>Quản lý banner", "content.manage", "content.read", "files.upload"),
];

/** Máy chủ đã làm (KHO-5), PQ-2 mới đặt khóa: coi như tích được, chưa có khóa. */
export const READY_WITHOUT_KEY: readonly string[] = [
  "Kho hàng>Sửa hóa đơn XNK",
  "Kho hàng>Sửa ghi chú hóa đơn / phiếu XNK",
  "Kho hàng>Xóa phiếu XNK",
  "Kho hàng>Sửa nhập/xuất kho",
  "Kho hàng>Danh sách sản phẩm XNK",
  "Kho hàng>Sửa sản phẩm XNK",
  "Kho hàng>Xóa sản phẩm XNK",
];

/** Khóa đi kèm của các dòng CRM thêm (phan-quyen-bang-khop.md, "Dòng thêm ở cuối bảng"). */
export const CRM_WITH: Readonly<Record<string, readonly string[]>> = {
  "affiliate.attribution.release": ["affiliate.read"],
  "affiliate.payout.prepare": ["affiliate.read"],
  "affiliate.payout.approve": ["affiliate.read"],
};
