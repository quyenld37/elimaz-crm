# Sản phẩm: nghiệm thu trên máy chủ thật (27/12/2026)

Bấm trên `crm.elimaz.com.vn`, bản `df93b03e`, tài khoản chủ, Chrome, cỡ 1512. Dữ liệu thử: một sản phẩm `[TEST]`, mã
`TEST-2712`, trạng thái Mới, không nhập tồn đầu; thử xong đã xóa, nằm ở mục Đã xóa.

| Việc | Kết quả |
|---|---|
| Danh sách Màu sắc 16 giá trị, Kích thước 4 giá trị | Đạt |
| Lưu khi để trống | Đạt: báo đỏ Tên, Mã, Màu, Size |
| Lưu với mã đã có | Đạt: "Mã này đã có", không tạo thêm |
| Tìm màu gõ không dấu ("den" ra Đen) | Đạt |
| Thêm 2 màu, 2 size; bấm Lưu hai lần liền | Đạt: một sản phẩm, 4 dòng, tự sinh mã vạch |
| Tải ảnh lên | Lần đầu lỗi "Tải lên chưa trọn, chọn lại ảnh"; đạt sau khi chạy lại phần cài đặt kho ảnh: ảnh hiện ở form, chi tiết, danh sách, mục Đã xóa; giá các dòng giữ nguyên |
| Tìm tên không dấu; chi tiết, tab Tồn kho, XNK | Đạt |
| Sửa giá một dòng, thêm màu | Đạt: chỉ dòng đó đổi giá, thêm 2 dòng |
| Hai tab cùng sửa một dòng | Đạt: người lưu sau bị chặn, giá không bị đè |
| Thoát khi chưa lưu | Đạt: có hỏi lại |
| Xóa, xem mục Đã xóa, khôi phục, xóa lại | Đạt: khôi phục đủ 6 dòng, giá còn nguyên |
| Danh mục, Thuộc tính (chỉ xem) | Đạt; số sản phẩm của danh mục gồm cả Ngừng bán, như plan |
| Danh sách ở khung 375 | Đạt: không cuộn ngang |

## Lỗi tải ảnh (đã sửa 27/12)

Kho ảnh chỉ nhận tệp từ địa chỉ `crm-thu…`; gửi từ `https://crm.elimaz.com.vn` bị trả 403 ở bước hỏi trước (CORS).
`CONSOLE_ORIGINS` trong tệp biến đã có cả hai địa chỉ, nhưng container `s3-bootstrap` tạo ngày 30/11, trước lần sửa
15/12, nên luật CORS của `crm-tmp` chưa được đặt lại. Không phải lỗi mã.

Đã sửa bằng cách tạo lại container đó (chủ shop OK). Kiểm lại câu hỏi trước: hai địa chỉ của CRM trả 200, địa chỉ lạ
trả 403. Cách làm ghi ở `docs/RUNBOOK.md`, mục "Đổi địa chỉ CRM".

## Thử nốt tối 27/12

Thêm một sản phẩm `[TEST]` mã `TEST-2712B`, một danh mục và một thuộc tính `[TEST]`.

| Việc | Kết quả |
|---|---|
| Danh mục: thêm, trùng mã, bấm Lưu hai lần, sửa tên, xóa | Đạt; còn sản phẩm thì bị chặn xóa |
| Thuộc tính: thêm, trùng mã, thêm giá trị, giá trị trùng, đổi tên, xóa | Đạt; đang dùng thì bị chặn xóa |
| Thêm giá trị liên tiếp | **Lỗi:** lưu xong mất con trỏ, chữ đầu của giá trị sau bị mất |
| Đang bán, tồn đầu 3 và 2 | Đạt: một phiếu `NK-000040`, tồn 3 và 2, giá vốn 100.000đ; danh sách, XNK, màn Kho khớp nhau |
| Mất mạng khi lưu (giả lập ở trình duyệt) | Đạt: báo "Mất kết nối", chữ đã gõ còn nguyên |
| Máy chủ đã ghi phiếu nhưng mất câu trả lời | Đạt: máy tự gửi lại, vẫn một phiếu, tồn không nhân đôi |
| Trang tự tải lại (20 giây một lần) mà bị lỗi | **Lỗi:** form Thêm bị che khối thuộc tính và bảng màu, size; đọc mã và test thấy form Sửa bị gỡ cả form, mất chữ đang gõ |
| Form thêm, sửa ở khung 375 | Đạt: không tràn, nút Lưu luôn thấy |

Hai lỗi trên đã sửa, có test `taiLaiLoi.test.tsx`. Lên máy chủ 28/12 cùng bản `401e338f6`, thử lại trên CRM thật:

| Thử lại 28/12 | Kết quả |
|---|---|
| Form Sửa đang gõ dở, giả lập mở lại tab mà mọi lượt tải đều bị từ chối (429) | Đạt: chữ và bảng màu, size còn nguyên; bỏ giả lập, bấm Lưu được |
| Form Thêm, cùng cách thử | Đạt: khối Thuộc tính, Sản phẩm con còn nguyên |
| Gõ liền ba giá trị "Nút đồng", "Nút gỗ", "Nút bọc", chỉ bấm Enter | Đạt: đủ chữ, con trỏ vẫn ở ô nhập |

Đã dọn: xuất hết tồn bằng phiếu `XK-000041`, xóa sản phẩm, danh mục, thuộc tính `[TEST]`. Hai phiếu kho ở lại lịch sử.

Trong lúc thử, máy chủ có lúc báo "Bạn thao tác quá nhanh": mỗi tài khoản được 300 lượt gọi mỗi phút, cộng mọi tab và mọi máy
đang đăng nhập cùng tài khoản. Trang của lượt thử chỉ gọi khoảng 45 lượt mỗi phút; phần còn lại từ đâu chưa kiểm.

## Đối chiếu nốt với plan (28/12)

Bản `401e338f6`, tài khoản chủ, Chrome 1512, 768 và 606 (Chrome không thu nhỏ hơn). Dùng lại `TEST-2712`, thêm danh mục
`[TEST] Cha 2812`, `[TEST] Con 2812` và màu "Test rêu 2812".

| Việc | Kết quả |
|---|---|
| Sắp xếp 5 cột hai chiều; lọc trạng thái, tồn, danh mục, ID, cửa hàng; phân trang; không có kết quả | Đạt; số đang bán 16, ngừng bán 15 khớp database |
| Cột: bật ID, Lỗi, tải lại vẫn giữ; về mặc định; thu gọn nhóm | Đạt |
| Mục khóa ở menu, Thao tác, Lọc thêm, các tab; đường cũ `/nhap-excel`, `/kho/nha-cung-cap` | Đạt: khóa hoặc về màn đang dùng |
| Bấm Mã sản phẩm con | Đạt: sang Xuất nhập kho, đã lọc đúng dòng |
| Chi tiết: giá và lãi, Tồn kho, XNK lọc theo màu size, ảnh theo màu, xem ảnh lớn, Thêm sản phẩm con | Đạt; tồn 56 = 51 trong kho + 5 đang giao |
| Form Sửa: thêm màu mới tại chỗ, thiếu giá, trùng mã vạch, tệp không phải ảnh | Đạt: báo đỏ đúng ô, đúng ảnh |
| Form Sửa: kích thước, giá cho mọi dòng, dòng con Ngừng bán, danh mục, đủ 4 trạng thái, thoát khi chưa lưu | Đạt |
| Sửa sản phẩm con **và** ảnh trong một lần Lưu | **Lỗi:** sản phẩm con lưu được, ảnh không, báo nhầm "Người khác vừa sửa". Lưu riêng ảnh thì đạt |
| Màu: đổi tên thì sản phẩm và ảnh đổi theo; trùng tên, đang dùng thì chặn | Đạt |
| Danh mục: thêm con điền sẵn cha, đổi thứ tự tại dòng, không chọn được chính nó hay con làm cha, còn con hoặc còn sản phẩm thì chặn xóa, dòng tổng | Đạt |
| Form thêm đơn tìm sản phẩm trạng thái Mới (không lưu đơn) | Đạt |
| Màn 768 và 606 | Đạt: không tràn ngang |

Lỗi trên sửa ở [PR 224](https://github.com/quyenld37/elimaz-crm/pull/224), test trong `useSaveProduct.test.ts`. Lên máy
chủ 28/12 cùng bản `cec48dc58`, thử lại trên CRM thật: **đạt**. Đổi giá mọi sản phẩm con, thêm một ảnh, đổi thứ tự ảnh
rồi Lưu một lần: giá, ba ảnh và ảnh bìa đều đúng, không còn báo nhầm.

Quyền nhân viên mới kiểm bằng test: màn hình `quyen.test.tsx` (9 test xanh ngày 28/12); máy chủ có
`TestCatalogAPI_CostHidden`, `TestCatalogAPI_UpdateVariant_KeepsCostWithoutPermission`,
`TestCatalogAPI_CreateWithCostNeedsPermission`, `TestProducts_SortCostNeedsPermission` (chạy trên CI).

Đã dọn: xóa `TEST-2712`, hai danh mục và màu thử.

## Tab Website (việc 13), trên CRM thật 29/12

Bản `d0878cac5`, sản phẩm thử `TEST-WEB2912`, thử bằng Chrome.

| Ca | Kết quả |
|---|---|
| Thêm mới chọn Đang bán, thiếu ảnh và danh mục | Đạt: lưu ở Mới, liệt kê đúng hai thứ thiếu, bấm Chưa chọn danh mục nhảy tới đúng ô |
| Bài viết: đoạn văn có `&`, `<b>`; tiêu đề; tải hai ảnh một lần | Đạt: chữ giữ nguyên, thành hai khối ảnh |
| Kéo khối đổi thứ tự | Đạt; nhả chuột ngay khi vừa chạm khối thì trượt, đã sửa ở `ArticleEditor.tsx`, lên máy chủ bản `a3a93adcd`, kéo lại hai chỗ đã trượt: đạt |
| Hiện lên website | Đạt: sang Đang bán, database đúng thứ tự khối |
| Chi tiết, tab Website; Xem trên website | Đạt: mở đúng trang sản phẩm |
| Website hiện mô tả ngắn | Đạt |
| Website hiện bài viết chi tiết | Đạt, web bản `38918f2`: đúng thứ tự khối, chữ `&`, `<b>` giữ nguyên, hai ảnh tải được, Xem thêm và Thu gọn chạy đúng (Chrome 1512). Cỡ điện thoại do phiên web kiểm |
| Xóa sản phẩm đang bán, đang trong giỏ | Đạt: trang sản phẩm báo "Trang này không còn ở đây", giỏ báo "Món này đã ngừng bán" |
| Ẩn sản phẩm đang trong giỏ khách (`EA27.020`), rồi hiện lại | Đạt: giỏ báo "Món này đã ngừng bán", không đặt được; hiện lại thì giỏ như cũ |

Đã dọn: xóa `TEST-WEB2912` (nằm ở mục Đã xóa 30 ngày).

## Chưa kiểm

- Đăng nhập bằng vai trò khác chủ shop: cổng máy chủ chỉ vào bằng tài khoản chủ.
- Điện thoại thật (mới thử khung hẹp trong Chrome).
