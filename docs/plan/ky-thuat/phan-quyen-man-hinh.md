# Phân quyền, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/phan-quyen.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** thiếu quyền thì ẩn; chủ shop tích quyền cho nhóm và từng người y như trên Nhanh; có màn đăng nhập. Chạy bằng dữ liệu giả, chủ shop chốt rồi mới nối API.

**Cách làm:** bốn tab dùng chung một danh sách dòng do máy chủ trả về, màn không tự giữ bản thứ hai của 438 dòng. Quyền suy ra từ `getMe`, không suy từ tên nhóm. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/phan-quyen.md`, `docs/luong-nhanh/phan-quyen.md`, `DESIGN.md`. **Làn:** A.

## Chỗ dễ sai, người soát xem kỹ

1. `can(...)` đang tải bị hiểu là "không có quyền": menu nháy mất rồi hiện lại. Có test (việc 1).
2. Nút thả còn đúng một mục khóa: nút vẫn hiện, vì mục khóa không phải thiếu quyền. Có test (việc 1).
3. Tích nhanh nhiều ô, một ô lỗi: chỉ ô đó trả về, các ô khác giữ nguyên. Có test (việc 3).
4. Lưu quyền riêng khi chưa tích ô nào làm người đó mất hết quyền. Có test (việc 4).
5. SĐT đã che bị gửi ngược lên khi sửa đơn hay khách. Có test (việc 1).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `shared/khung/perms.ts`: `usePerms` | Mọi chỗ kiểm quyền. Không viết hàm thứ hai |
| `app/nav.ts`: `canSee`, `hasPermission`; `app/menu.ts`: `buildMenu` | Ẩn mục menu, chặn đường dẫn |
| `shared/khung`: `LockedItem`, `Section`, `Pager`, `ErrorBlock`, `EmptyBlock`, `LoadingLines`, `useColumns`, `ColumnMenu`, `StatusBadge`, `Popup` | Bảng nhân viên, form, dòng khóa |
| `useWriteAction` | Mọi lệnh ghi, kể cả từng ô tích |

`screens/staff/staffRules.ts` (danh sách vai trò cũ) và `screens/roles/` xóa ở việc 3; `/vai-tro` chuyển về tab Phân quyền nhóm.

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export type RowState = "ready" | "waiting" | "locked";
export interface FnRow { id: string; parentId: string | null; level: 1 | 2 | 3; name: string; state: RowState }
export interface RoleColumn { key: string; name: string; version: number; ticked: string[]; hasColumn: boolean }
export interface PermissionMatrix { rows: FnRow[]; roles: RoleColumn[] }
export interface StaffRow { id: string; displayName: string; username: string; roleKey: string | null; warehouseIds: string[] | null;
  hasOwnPermissions: boolean; isOwner: boolean; status: "active" | "locked"; version: number }
export interface StaffPermissions { own: string[] | null; role: string[]; version: number }
export interface ViewLimits { ownOrders: boolean; ownOrdersDays: number | null; byRole: Record<string, { on: boolean; days: number | null }>;
  salesAssignedOnly: boolean; openOtherOrders: boolean; version: number }
export function getPermissionMatrix(): Promise<PermissionMatrix>;
export function setRoleFunction(roleKey: string, rowId: string, body: { on: boolean; version: number }): Promise<RoleColumn>;
export function resetPermissionMatrix(): Promise<PermissionMatrix>;
export function getStaffPermissions(id: string): Promise<StaffPermissions>;
export function setStaffPermissions(id: string, body: { ticked: string[]; version: number }): Promise<StaffPermissions>;
export function clearStaffPermissions(id: string, version: number): Promise<StaffPermissions>;
export function createStaff(b: { username: string; password: string; displayName: string; roleKey: string; warehouseIds: string[] | null }): Promise<StaffRow>;
export function setStaffAccess(id: string, b: { roleKey: string; warehouseIds: string[] | null; version: number }): Promise<StaffRow>;
export function getViewLimits(): Promise<ViewLimits>;
export function putViewLimits(b: ViewLimits): Promise<ViewLimits>;
export function login(b: { username: string; password: string }): Promise<void>;
export function changeMyPassword(b: { current: string; next: string }): Promise<void>;
```

Tên khóa quyền mới: bảng "Khóa quyền mới" ở `phan-quyen-may-chu.md`.

## Các việc

### Việc 1. Thiếu quyền thì ẩn

**Tệp:** sửa `shared/khung/perms.ts`, `app/nav.ts`, `app/menu.ts`, `shell/Layout.tsx`, 25 chỗ `can(` trong `screens/don/`; tạo `shared/khung/NoAccess.tsx`, `shared/phone.ts` và test, `docs/plan/phan-quyen-nut-don-hang.md`.

- [ ] **Bước 1:** lập bảng nút → dòng bảng khớp → khóa quyền cho màn Đơn hàng ở `phan-quyen-nut-don-hang.md`. Nút nào không có dòng thì dừng, hỏi điều phối. Các module khác lập bảng tương tự khi dựng màn của module đó.
- [ ] **Bước 2: test đỏ trước.**
  - `visibleItems(items, can)`: bỏ mục thiếu quyền, giữ mục khóa; mọi mục thiếu quyền → `[]` và nút thả không render.
  - `usePerms` chưa tải xong: menu ở trạng thái đang tải, không vẽ như không có quyền; `can` chưa rõ thì chưa gửi request của khối đó.
  - `isMasked(phone)`: `"******1234"` → `true`; `"0900001234"` → `false`. `phonePatch(old, typed)`: chưa gõ lại → không có khóa `phone` trong thân gửi đi.
- [ ] **Bước 3:** thay nút mờ, Tooltip "Cần quyền…" bằng ẩn hẳn. Đường dẫn không có quyền → `NoAccess`: "Bạn không có quyền truy cập trang này", link "Trở về trang chủ". Lệnh trả 403 → báo thiếu quyền và tải lại `getMe`. SĐT bị che: ẩn "Gọi điện cho khách"; hộp In báo vàng "SĐT khách trên phiếu đang bị che, shipper sẽ không gọi được. Nhờ người có quyền xem SĐT in", vẫn cho in.
- [ ] **Bước 4:** dữ liệu giả có 4 tài khoản (`?as=chu|giamdoc|thukho|rieng`). So từng nút với mục 5 của `docs/luong-nhanh/phan-quyen.md`. Kiểm, commit, báo điều phối đánh ✅.

### Việc 2. Tab Nhân viên

**Tệp:** tạo trong `screens/staff/`: `StaffPage.tsx`, `StaffTable.tsx`, `StaffForm.tsx`, `staffForm.ts` và test, `pendingApi.ts`; tạo `console/qa/fakeNhanVien.ts`; sửa `screens/staff/route.tsx`, `console/qa/devGia.ts`.

- [ ] **Bước 1: test đỏ trước** `staffForm.ts`: thiếu nhóm, tên đăng nhập, mật khẩu, tên đầy đủ → lỗi đúng ô; tên đăng nhập có dấu, khoảng trắng → lỗi; mật khẩu 11 ký tự → "Mật khẩu cần ít nhất 12 ký tự"; không chọn kho → `warehouseIds: null`, không phải `[]`.
- [ ] **Bước 2:** 6 tab trên URL (`?tab=`), Phòng ban và Log profile khóa; bảng, bộ lọc, form, Khóa, Mở khóa, Đặt lại mật khẩu (menu dòng). Người chưa xếp nhóm: cột Nhóm quyền ghi "Chưa xếp nhóm", chữ vàng. Tài khoản chủ: không có Sửa nhóm, Khóa.
- [ ] **Bước 3:** đổi nhóm của người đang có quyền riêng → hỏi lại "Quyền riêng của người này sẽ bị xóa". Kiểm, commit, báo điều phối đánh ✅.

### Việc 3. Tab Phân quyền nhóm

**Tệp:** tạo `RoleMatrix.tsx`, `matrixRules.ts` và test; xóa `screens/roles/`, `staffRules.ts` và test của chúng.

- [ ] **Bước 1: test đỏ trước** `matrixRules.ts`: `applyTick(matrix, role, row, on)` đổi đúng một ô; `rollback` khi lỗi chỉ trả ô đó; 409 → cột nhận bản mới từ máy chủ, các cột khác giữ nguyên; dòng `waiting`, `locked` không tích được.
- [ ] **Bước 2:** dựng bảng 14 cột, tiêu đề và cột Chức năng đứng yên khi cuộn. Dùng `<input type="checkbox">` thuần và `content-visibility: auto` cho từng cụm module, không thêm thư viện; đo thời gian mở và cuộn với đủ 438 dòng, ghi số vào báo cáo. Lệnh ghi của cùng một nhóm chạy lần lượt, vì cùng version.
- [ ] **Bước 3:** nút Khởi tạo mặc định, hỏi lại. 375: chọn một nhóm, hiện danh sách dọc. Kiểm, commit, báo điều phối đánh ✅.

### Việc 4. Tab Phân quyền (từng người)

**Tệp:** tạo `StaffPermissionsTab.tsx`, `ownRules.ts` và test.

- [ ] **Bước 1: test đỏ trước** `ownRules.ts`: tích dòng module → mọi dòng con `ready` được tích, dòng khóa thì không; bỏ một dòng con → dòng cha về trạng thái lưng chừng; `needsEmptyConfirm([])` → `true`; `copyFromRole(role)` chỉ đổi bản đang sửa, chưa gửi gì.
- [ ] **Bước 2:** hàng lọc, So sánh với (nhóm hoặc người khác), dòng chữ đỏ, mũi tên chép quyền nhóm, Lưu, Khởi tạo mặc định. Rời tab khi chưa lưu → hỏi lại. Kiểm, commit, báo điều phối đánh ✅.

### Việc 5. Tab Phân quyền xem dữ liệu

**Tệp:** tạo `ViewLimitsTab.tsx`, `AdvancedDays.tsx`.

- [ ] **Bước 1:** 18 dòng đúng tên Nhanh, 3 làm, 15 khóa. Cài đặt nâng cao 15 nhóm; "Thành viên bình thường", "Nhập liệu website" khóa. Số ngày 0, âm, chữ → đỏ dưới ô.
- [ ] **Bước 2:** dữ liệu giả lọc đơn theo công tắc, để xem được danh sách và số đếm cùng đổi. Kiểm, commit, báo điều phối đánh ✅.

### Việc 6. Đăng nhập, Sửa thông tin tài khoản

**Tệp:** tạo `screens/dang-nhap/{LoginPage.tsx,route.tsx}`, `screens/tai-khoan/{AccountPage.tsx,route.tsx}`; sửa `shell/Layout.tsx` (menu tên người dùng), lớp gọi API chung (xử lý 401).

- [ ] **Bước 1:** trang đăng nhập: tên đăng nhập, mật khẩu, nút hiện mật khẩu, nút Đăng nhập. Sai → "Tên đăng nhập hoặc mật khẩu không đúng", không nói sai ô nào. 429 → "Bạn thử quá nhiều lần, đợi 10 phút". Quên mật khẩu: một dòng "Nhờ người quản lý đặt lại".
- [ ] **Bước 2:** phiên hết hạn giữa chừng → hộp đăng nhập lại ngay trên màn, form đang gõ không mất. Không ghi mật khẩu, mã phiên vào `localStorage` hay log.
- [ ] **Bước 3:** Sửa thông tin tài khoản: tên, email, SĐT, đổi mật khẩu; Đăng nhập 2 lớp khóa. Đăng xuất xóa hết dữ liệu đã tải. Kiểm, commit, báo điều phối đánh ✅.

### Việc 7. Tự kiểm trọn luồng (Opus)

- [ ] Bốn tài khoản giả đi hết màn Đơn hàng và 4 tab ở 1512, 768, 375; so từng dòng với mục 5 của tệp nội dung.
- [ ] Lặp ba phép thử đã làm trên Nhanh: tích riêng "In nhãn đơn hàng" cho Thủ kho → menu chỉ còn Tổng quan; bật "chỉ thấy đơn do mình tạo"; bật công tắc nhân viên bán hàng.
- [ ] Ca lỗi: 403 giữa chừng, 409 khi hai người cùng tích, mất mạng lúc tích, hết phiên lúc đang lên đơn.
- [ ] Gói ảnh ở `docs/plan/bang-chung/phan-quyen/`, có mục "Chưa kiểm gì". Gửi chủ shop chốt.

### Việc 8. Nối API thật (Sonnet; nhánh và pull request riêng)

- [ ] Chờ PQ-1 đến PQ-6 đã gộp. Thay `pendingApi.ts` bằng client sinh; đổi khóa quyền trong các màn đã có sang khóa mới theo bảng.
- [ ] Phần đăng nhập và tạo tài khoản chờ PQ-8.
- [ ] Việc 8 của plan module: 4 tài khoản trên bản dev, lặp các phép thử của việc 7, thêm gọi thẳng API không có quyền → 403. Báo kết quả từng phép thử, kiểm, commit, báo điều phối đánh ✅.
