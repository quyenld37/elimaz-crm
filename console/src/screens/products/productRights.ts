// Quyền của màn Sản phẩm theo đúng khóa máy chủ kiểm (openapi x-permission và handlers_catalog.go). Thiếu thì ẩn.

export function productRights(can: (p: string) => boolean) {
  const detail = can("catalog.detail");
  const update = can("catalog.update");
  const status = can("catalog.status");
  return {
    create: can("catalog.create"),
    detail,
    update,
    status,
    /** Form sửa đọc getProduct rồi gửi updateProduct: đổi trạng thái và đổi trường khác là hai khóa. */
    edit: detail && (update || status),
    /** Hỏi lại trước khi xóa đọc getProduct để lấy version. */
    remove: detail && can("catalog.delete"),
    /** Tab Đã xóa: danh sách và khôi phục cùng khóa. */
    deleted: can("catalog.delete"),
    upload: can("catalog.image.upload"),
    removeImage: can("catalog.image.delete"),
    category: can("catalog.category.manage"),
    attribute: can("catalog.attribute.manage"),
    value: can("catalog.attribute_value.manage"),
    brand: can("catalog.brand.manage"),
    /** Xem và sửa Giá sỉ cùng khóa. */
    wholesale: can("catalog.wholesale.read"),
  };
}
