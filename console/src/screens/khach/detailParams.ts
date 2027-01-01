// Popup một khách nằm trên đường link của danh sách: ?khach=<mã nội bộ>&the=mua&ky=…&loai=…; form thêm, sửa: ?sua=moi
// hoặc ?sua=<mã nội bộ>. Chỉ có mã, không tên, SĐT.

/** Mở (hay đóng, id rỗng) popup: về tab Thông tin, bỏ lọc lịch sử mua của khách trước. */
export const openPatch = (id: string) => ({ khach: id, the: "", ky: "", loai: "", sua: "" });

/** location.state của chi tiết khách mở từ một dòng của danh sách: đóng thì lùi một bước lịch sử. */
export const FROM_LIST = { tuDanhSach: true };
export const isFromList = (state: unknown): boolean =>
  typeof state === "object" && state !== null && "tuDanhSach" in state;
