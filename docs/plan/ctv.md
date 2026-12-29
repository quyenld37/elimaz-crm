# Plan module CTV (cộng tác viên)

Trạng thái: **bản 1 (23/12/2026), chủ shop đã duyệt plan 24/12/2026 và nói "CTV là làm luôn".** Làm luồng chính của CTV trước, phần phụ khóa. Chưa code giao diện mới. Giao diện: `DESIGN.md`. **Thứ tự:** làm luôn, xếp sau các module ưu tiên và sau Hộp chat theo `tong.md`. Chương trình CTV vẫn để **Tắt** tới khi chủ shop tự bật.
Làm lần lượt từ việc 1. Phát sinh khác plan thì dừng và hỏi.

**Chủ shop 23/12 (đêm):** làm đúng đề bài; **luồng chính trước, chạy được và vận hành thật được, không cần quá phức tạp.** Luồng chính là dòng Mục tiêu ngay dưới: đăng ký → duyệt, có mã và link → đơn web qua mã, link → hoa hồng tự tính → chi theo kỳ. Phiên làm CTV rà lại từng việc: việc nào máy chủ bắt buộc phải có thì mới chạy được một kỳ chi thì giữ, phần còn lại hiện khóa; Báo cáo CTV (việc 7) là phần phụ, khóa trước.

**Mục tiêu:** một người đăng ký → shop xác thực và duyệt → có mã, có link → khách mua qua mã hoặc link → hoa hồng tự tính → mỗi tháng chi một lần, không chi sai, không chi hai lần.

**Nguồn của plan này:** Nhanh không có module này, nên theo bản thiết kế CTV và kế hoạch chủ shop đã duyệt (16/12). Tên gọi, ô nhập lấy từ màn CTV cũ. **Máy chủ đã làm xong gần hết;** việc còn lại là giao diện mới.

**Luật tiền đã chốt trong thiết kế, giao diện chỉ hiện lại, không tự tính:**
- Một tầng, không đa cấp, không thu phí CTV. Một đơn chỉ tính cho một CTV.
- Khách tự gõ mã thì mã thắng link. Bấm nhiều link thì tính link cuối, nhớ 7 ngày.
- Mã CTV không giảm giá cho khách, là ô riêng, không dùng chung ô mã giảm giá.
- CTV mua (qua mã của mình hay của CTV khác): đơn vẫn giao, không tính hoa hồng. Một người nhận mua qua một CTV tới 3.000.000đ trong 30 ngày: giữ lại để người xem. Đủ 5 luật ở việc 11 (chủ shop chốt 27/12, thay luật trùng địa chỉ và 3 đơn một ngày).
- Chỉ tính đơn đặt trên website. Đơn chốt trong chat không tính.

**Phụ thuộc module Website đang khóa (rà 24/12):** hoa hồng chỉ sinh từ đơn web, mà Website đang khóa (`tong.md`: nhận đơn web thật cần mở `website.md` việc 4, 5 và `don-hang.md` việc 15). Nhân viên gắn CTV cho đơn cũng chỉ được với đơn kênh web hoặc đơn đổi (`SetOrderAttribution`). Kỳ chạy thử lấy đơn web từ đâu: mục Rà 24/12 ở cuối tệp.

## Làm giống các bên khác (chủ shop 23/12/2026)

| Mục | Các bên khác | ELIMAZ | Nguồn |
|---|---|---|---|
| Tỷ lệ hoa hồng | YODY 10,5% đơn giao thành công. Shopee thời trang khoảng 3,7%. TikTok Shop do người bán đặt, thường 10 đến 20% | **10%** tiền hàng sau giảm giá, không gồm phí giao. KOC và đối tác: đặt riêng từng người, như TikTok | [YODY](https://yody.vn/post/ban-hang-cung-yody); Shopee, TikTok lấy từ bài viết lại, chưa đọc được bản gốc |
| Đơn nào được tính | Lần bấm link cuối; đơn đã giao; không tính tự mua | Như vậy, nhớ link 7 ngày | Shopee 7 ngày, [Lazada](https://terms.alicdn.com/legal-agreement/terms/platform_service/20230406232923811/20230406232923811.html) bấm cuối |
| Khi nào được duyệt | Lazada: qua hết hạn đổi trả. Đã trả rồi mới hoàn thì trừ kỳ sau | 14 ngày sau giao (đổi trả 7 ngày, thêm 7 ngày đệm) | Lazada, như trên |
| Mức chi tối thiểu | AccessTrade 200.000đ. CityAds (YODY dùng) 1.000.000đ | 200.000đ, trả mỗi tháng một lần | Báo cáo nghiên cứu 02/11 và 10/11 |
| Thuế | Khấu trừ 10%. Từ 01/07/2026 mức áp dụng là từ 5.000.000đ mỗi lần chi | 10% từ 5.000.000đ mỗi lần chi | Điều 50 khoản 2 Nghị định 253/2026 |
| Điều khoản | Shopee, Lazada: tự mua, đơn gian lận, đơn hoàn đều không tính; trả rồi thì thu lại | Bản nháp có đủ các ý ở dưới | Điều khoản Shopee 08/07/2026, Lazada 2023 |

Tỷ lệ trên bản nháp cũ là 3%, 4%, 5%; nay đổi thành 10% để bằng bên cùng ngành thời trang. Ví dụ: đơn 500.000đ trả CTV 50.000đ. Chưa so với lãi thật của shop. **Chủ shop chốt 10% ngày 23/12/2026.** Trong CRM, quy tắc vẫn chỉ có hiệu lực khi Chủ bấm duyệt lúc mở chương trình.

**Các ý của bản điều khoản nháp:** ai được tham gia; đơn nào được tính, đơn nào không; tỷ lệ, ngày duyệt, ngày trả; trừ lại khi khách hoàn; khấu trừ thuế; không giả làm shop, không chạy quảng cáo bằng tên ELIMAZ, không tự hứa giảm giá; shop dùng thông tin cá nhân vào việc gì; khi nào tạm dừng, chấm dứt.
Ý "chạy quảng cáo bằng tên shop" là đề xuất, chưa có nguồn đối chiếu. Phần chữ đầy đủ viết ở việc 6.

**Ai lập, ai duyệt kỳ chi:** theo quyền ở `phan-quyen.md`: người có `affiliate.payout.prepare` lập, người có `affiliate.payout.approve` duyệt. **Không để một người làm cả hai** (máy chủ chặn). Vai trò "Quản lý CTV" của bản cũ không còn (14 nhóm như Nhanh thay 6 vai trò); nhóm nào nhận quyền `affiliate.*` nào chưa xếp, chưa xếp thì chỉ tài khoản chủ có: mục Rà 24/12 ở cuối tệp.

**Khóa nghĩa là:** hiện đúng chỗ, chữ mờ, có ổ khóa, không bấm được.

## Tiến độ

Phần A, dữ liệu giả:

- [x] 1. Danh sách CTV, thêm CTV
- [x] 2. Hồ sơ CTV: xác thực, duyệt, đổi mã, tạm dừng
- [x] 3. Thông tin nhận tiền
- [x] 4. Sổ hoa hồng và mục Cần xem
- [x] 5. Kỳ chi
- [x] 6. Cài đặt CTV: chương trình, quy tắc, thuế, điều khoản, đối soát sổ
- [x] ✅ 7. Báo cáo CTV (chủ shop chốt giao diện 29/12; PR 329, bản 07ec2e248 lên trang thật 30/12 00:16; nghiệm thu: biểu đồ và bảng cùng 6 đơn, cộng tay từng đơn khớp, đổi kỳ, xếp cột, mở hồ sơ, màn trống đều đúng; Xuất dữ liệu còn khóa)
- [x] 8. Tự kiểm trọn luồng ở 1512 và 375 (xong 27/12) → chủ shop chốt giao diện 28/12

Phần B:

- [x] 9. Nối API thật, chạy một kỳ thử
- [x] 10. Test máy chủ cho 6 đường tiền hoa hồng chưa có test (không phải màn hình; làm trước khi chạy kỳ thử)
- [x] 11. Chống gian lận: 5 luật (làm trước việc 9)
- [x] 12. Đơn lúc tạm dừng, số Đang giữ, bỏ CTV khỏi đơn (chủ shop duyệt 28/12)

**Khóa, để sau:** chứng từ khấu trừ thuế cho từng CTV; tệp kê khai thuế 05/KK-TNCN; tính đơn chốt trong chat; báo tin cho CTV khi được duyệt, được trả.

## Duyệt hoa hồng không phụ thuộc hãng vận chuyển (chủ shop 24/12)

**Chủ shop 24/12:** "các bên khác làm thế nào thì làm giống; CRM của mình chủ động, không phụ thuộc hãng vận chuyển".

**Các bên khác làm thế nào** (đọc tài liệu công khai 24/12; không bên nào chờ hãng vận chuyển chuyển tiền về):

| Bên | Hoa hồng được duyệt khi | Đơn hủy, hoàn |
|---|---|---|
| UpPromote (app affiliate cho shop) | Tự duyệt sau N ngày kể từ khi ghi nhận đơn; N đặt bằng số ngày cho đổi trả | Trong thời gian chờ mà hoàn tiền thì hoa hồng bị điều chỉnh |
| GoAffPro (app affiliate cho shop) | Theo trạng thái đơn của shop: đơn đã thanh toán hoặc đang xử lý thì duyệt | Đơn hoàn tiền, đơn hủy thì từ chối |
| Shopline (nền tảng bán hàng) | Đơn đã thanh toán, qua hết thời gian khóa | Sửa đơn hoặc hoàn tiền trong thời gian khóa thì tính lại |
| Shopee Affiliate (Trung tâm trợ giúp Shopee) | Đơn Hoàn thành, tức đã giao thành công; đơn đang chờ xử lý chưa được tính | Đơn hủy, khách từ chối nhận, trả hàng hoàn tiền thì không tính |

**CRM làm:** hoa hồng sang "Được duyệt" khi đủ ba điều, đều là dữ liệu của chính CRM:
1. Đơn ở trạng thái **Thành công** (với đơn thu hộ, Thành công nghĩa là hãng đã giao và khách đã trả tiền).
2. Hết **14 ngày** kể từ ngày giao (số ngày chỉnh được ở Cài đặt CTV).
3. Đơn không có phiếu trả hàng đang mở. Khách trả hàng trong 14 ngày thì hoa hồng của phần trả bị trừ, như đang có.

**Bỏ điều kiện "tiền thu hộ đã về shop".** Lý do: điều kiện này đọc sổ đối soát Tiền COD (`queries/affiliate/orders.sql`, cột `cod_settled`), mà module Tiền COD đang khóa nên không ai ghi tiền về; để nguyên thì mọi đơn thu hộ nằm mãi ở "Chờ duyệt". Hãng chuyển tiền chậm là việc giữa shop với hãng, không liên quan CTV.

**Việc máy chủ** (làm ở việc 9, vùng tiền: test trước, reviewer ĐẠT): đổi mặc định của cài đặt `requireCodSettled` từ bật sang **tắt** (`DefaultSettings` trong `internal/modules/affiliate/settings.go` đang là `true`), và tắt luôn ở bản cài đặt đã lưu trong database nếu có, vì đổi mặc định không đổi bản đã lưu. Ô "Cần tiền thu hộ đã về" ở Cài đặt CTV: **khóa**, mở lại cùng lúc với module Tiền COD nếu sau này shop muốn.


## Menu

Màn cũ có 6 mục ngang hàng. Bản mới còn 5, theo thứ tự hay dùng: **Danh sách CTV, Sổ hoa hồng, Kỳ chi, Báo cáo CTV, Cài đặt CTV**. "Quy tắc hoa hồng" thành một tab trong Cài đặt CTV, không bỏ mục nào.

## Bảng trạng thái

| CTV | Nghĩa | Màu nhãn |
|---|---|---|
| Chờ duyệt | Vừa đăng ký | vàng |
| Đang hoạt động | Có mã, được tính hoa hồng | xanh lá |
| Tạm dừng | Mã ngừng dùng, tiền cũ vẫn giữ | xám |
| Từ chối, Đã đóng | Kết thúc | xám |

| Hoa hồng | Khi nào | Màu nhãn |
|---|---|---|
| Dự kiến | Đơn vừa đặt | tím |
| Chờ duyệt | Đơn đã giao, đang trong 14 ngày chờ đổi trả | vàng |
| Được duyệt | Đơn Thành công, hết 14 ngày kể từ ngày giao, không có trả hàng đang mở | xanh trời |
| Đã trả | Đã chuyển khoản trong kỳ chi | xanh lá |
| Đã hủy | Đơn hủy, hoàn, hoặc không được tính | xám |

---

## Việc 1. Danh sách CTV, thêm CTV

**Mở từ đâu:** menu trái CTV → Danh sách CTV.

**Hiện gì:**
- Tiêu đề, nút **Thêm CTV** góc phải.
- Tab có số đếm: Tất cả, Chờ duyệt, Đang hoạt động, Tạm dừng, Đã đóng, Từ chối. Có người chờ duyệt thì số ở tab đó nền xanh.
- Ô tìm (mã, họ tên), lọc Nhóm.
- Bảng: CTV (mã, họ tên, nhóm); Đăng ký (ngày, trên web hay nhân viên nhập); Giấy tờ (Đã xác thực hay Chưa; thông tin nhận tiền Đã duyệt, Chờ duyệt, Chưa có); 30 ngày qua (số đơn, tiền hàng đã giao); Chờ duyệt; Được duyệt; Trạng thái. Có nút Cột.
- Chân bảng: phân trang 20, 50, 100. Bảng vừa màn hình, chỉ các dòng cuộn.
- Điện thoại: mỗi CTV một thẻ: tên, mã, trạng thái, tiền được duyệt.

**Bấm từng bước:**
1. Thêm CTV → popup: Họ tên, Số điện thoại, Email, Nhóm (CTV, KOC, Đối tác chiến lược), Kênh (mỗi dòng một link) → Lưu → mở luôn hồ sơ, trạng thái Chờ duyệt.
2. Bấm một dòng → popup hồ sơ (việc 2). Đóng lại vẫn đúng chỗ đang xem.

**Khóa gì:** nhóm Người giới thiệu; xuất dữ liệu; gửi tin hàng loạt.

**Khi lỗi:** SĐT đã có CTV khác → báo dưới ô, kèm link hồ sơ đó. Đã đủ số CTV của giai đoạn thử (30) → vẫn thêm được, chỉ không duyệt được, ghi rõ lý do. Chưa có CTV → một câu và nút Thêm CTV.

**API và cách kiểm:** `listAffiliates`, `createAffiliate` đã có. Thiếu: lọc theo nhóm, tổng số trang. Kiểm: 0, 1, 60 CTV; tên dài; số dư âm (chữ đỏ); người không có quyền quản lý.

## Việc 2. Hồ sơ CTV

**Mở từ đâu:** bấm một dòng ở danh sách, hoặc bấm mã CTV ở bất cứ màn nào. Popup lớn; điện thoại là ngăn kéo.

**Hiện gì:** đầu popup: họ tên, mã (nút sao chép), nhãn trạng thái, **một nút đặc cho việc kế tiếp**, menu Thao tác. Dòng tiền ngay dưới: Dự kiến, Đang giữ, Chờ duyệt, **Được duyệt** (số to nhất), Đã trả, Thuế đã khấu trừ. Các tab:

| Tab | Nội dung |
|---|---|
| Thông tin | Họ tên, SĐT, email, nhóm, kênh, ngày đăng ký, cách xác thực, đã chấp nhận điều khoản chưa; link giới thiệu kèm lượt bấm 30 ngày |
| Nhận tiền | Việc 3 |
| Đơn và hoa hồng | Các đơn của CTV này, như bảng ở việc 4 |
| Lịch sử số dư | Mỗi lần cộng trừ một dòng: ngày, loại (Ghi nhận, Duyệt, Hoàn hàng, Thu hồi, Điều chỉnh, Chi trả), mã đơn, số tiền, người làm |

**Người đang Chờ duyệt** thấy một dải 3 bước ở đầu tab Thông tin: Duyệt và cấp mã → Nhập thông tin nhận tiền → Kiểm CCCD, duyệt thông tin nhận tiền (chủ shop đổi 29/12/2026: duyệt trước, kiểm CCCD lúc nhận tiền). Bước nào xong thì có dấu tích, bước kế tiếp là nút đặc.

**Bấm từng bước:**
1. Xác thực danh tính → chọn cách: Gặp trực tiếp, Gọi video, Qua VNeID, Cách khác; ghi chú (nhắc: không ghi số giấy tờ, không lưu ảnh giấy tờ) → Lưu.
2. Duyệt → chọn nhóm; mã để trống thì hệ thống tự cấp, dạng tên + 3 số → Duyệt → có mã và link, sao chép gửi CTV.
3. Đổi mã → hỏi lại, ghi rõ "Link cũ sẽ không còn tác dụng".
4. Tạm dừng, Đóng, Từ chối → bắt nhập lý do. Kích hoạt lại được từ Tạm dừng.
5. Điều chỉnh số dư → Cộng thêm hoặc Trừ bớt, số tiền, lý do ít nhất 10 chữ; dưới ô ghi sẵn số dư trước và sau → Lưu. Không sửa, không xóa được dòng cũ, chỉ ghi thêm dòng mới.
6. Xóa → chỉ khi CTV Đã đóng hoặc Từ chối, và hết số dư; phải gõ lại mã để xác nhận. Xóa là gắn cờ "đã xóa": hồ sơ ẩn khỏi các màn, dữ liệu vẫn còn trong database (chủ shop 24/12 tối, xem mục Chưa rõ).

**Khóa gì:** nhắn tin cho CTV từ đây; gộp hai CTV.

**Khi lỗi:** chưa xác thực vẫn duyệt được, kỳ chi mới chặn. Duyệt thông tin nhận tiền khớp tên CTV thì ghi luôn đã xác thực; khác tên thì phải xác thực riêng. Người khác vừa sửa → tải bản mới, phần đang gõ hỏi trước. Mã đã từng dùng → báo dưới ô, không cấp lại.

**API và cách kiểm:** `getAffiliate`, `updateAffiliate`, `verifyAffiliateIdentity`, `approveAffiliate`, `setAffiliateStatus`, `changeAffiliateCode`, `createAffiliateAdjustment`, `getAffiliateLedger`, `eraseAffiliatePersonalData` đã có; riêng `eraseAffiliatePersonalData` hiện còn ghi đè dữ liệu, đổi sang gắn cờ ở việc 9. Kiểm: từng trạng thái đúng nút; đổi SĐT thì phải xác thực lại; hồ sơ đã xóa.

## Việc 3. Thông tin nhận tiền

**Mở từ đâu:** hồ sơ CTV → tab Nhận tiền.

**Hiện gì:** nhãn Chờ duyệt hoặc Đã duyệt; số CCCD, mã số thuế, số tài khoản **chỉ hiện 4 số cuối**; ngân hàng, chủ tài khoản; có cam kết thuế hay không. Tên chủ tài khoản khác tên CTV → khối cảnh báo vàng.

**Bấm từng bước:**
1. Nhập → popup: Số CCCD, Mã số thuế cá nhân, Ngân hàng (chọn trong danh sách, không bắt gõ mã BIN), Số tài khoản, Tên chủ tài khoản, ô tích cam kết thuế mẫu 08/CK-TNCN → Lưu → Chờ duyệt.
2. Duyệt → người có quyền duyệt chi so lại rồi bấm. Tên khác nhau thì bắt nhập lý do.
3. Xem đầy đủ → nhắc "Thao tác được ghi nhật ký" → hiện số, đóng popup là mất, không lưu trên máy.

**Khóa gì:** tải ảnh giấy tờ (cố ý không lưu); tự tra tên chủ tài khoản với ngân hàng.

**Khi lỗi:** sai định dạng → báo dưới ô. Sửa thông tin đã duyệt → quay về Chờ duyệt, kỳ chi sau mới dùng.

**API và cách kiểm:** `putAffiliatePayoutProfile`, `verifyAffiliatePayoutProfile`, `revealAffiliatePayoutProfile` đã có. Danh sách ngân hàng để sẵn trong màn. Kiểm: số đầy đủ không lọt vào đường link, bộ nhớ trình duyệt hay log.

## Việc 4. Sổ hoa hồng và mục Cần xem

**Mở từ đâu:** menu CTV → Sổ hoa hồng. Hai tab: **Hoa hồng** và **Cần xem** (có số đếm).

**Hiện gì, tab Hoa hồng:** ô tìm (mã CTV, mã đơn), lọc Trạng thái. Bảng: Đơn (mã, ngày), CTV, Sản phẩm và số lượng, Tiền tính hoa hồng, Tỷ lệ, Hoa hồng, Trạng thái. Bấm dòng mở ngăn kéo **"Vì sao ra số này"**, đọc từ trên xuống: khách đến từ mã hay link → quy tắc nào được áp → tiền hàng × tỷ lệ = hoa hồng → đã hoàn bao nhiêu → ngày được duyệt → thuộc kỳ chi nào.

**Hiện gì, tab Cần xem:** ba nhóm việc, nhóm nào trống thì ẩn:
1. **Đơn đang giữ lại:** đơn, CTV, vì sao giữ (Nghi CTV tự mua, Trùng địa chỉ với CTV, Đơn dồn dập), giá trị; hai nút Cho tính, Không tính.
2. **Hoa hồng chưa có quy tắc:** kèm nút mở quy tắc. Khoản này chưa có số tiền, xử lý bằng điều chỉnh có lý do.
3. **Sổ lệch:** kèm nút sang đối soát.

**Bấm từng bước:** Cần xem → đọc lý do → bấm mã đơn xem đơn ngay trên màn → Cho tính (hỏi lại) hoặc Không tính (bắt nhập lý do) → dòng rời danh sách, số đếm giảm.

**Khóa gì:** không có. Nút Xuất Excel dùng được, cho kế toán đối chiếu.

**Khi lỗi:** hai người cùng xử lý một dòng → người sau thấy ai đã xử lý. Không còn gì để xem → một câu "Không có gì cần xem".

**API và cách kiểm:** `listAffiliateCommissions`, `getAffiliateCommission`, `exportAffiliateCommissions`, `listAffiliateAttributions`, `reviewAffiliateAttribution`, `setAffiliateOrderAttribution` đã có. Kiểm: đơn 1 và 5 món, hoàn 1 trong 2 món, đơn đổi hàng, hoa hồng đã trả rồi mới hoàn.

## Việc 5. Kỳ chi

**Mở từ đâu:** menu CTV → Kỳ chi.

**Hiện gì:**
- Danh sách: Tháng, Loại (Thử, Thật), Trạng thái, Số khoản, Tổng thực nhận, Đã trả mấy trên mấy. Nút **Lập kỳ**.
- Bấm một kỳ → popup lớn, trên cùng là **dải 4 bước**: Lập → Duyệt → Chuyển khoản → Đóng kỳ, đang ở bước nào thì sáng bước đó. Dưới là bảng từng CTV: mã, tên, Tổng, Thuế, **Thực nhận**, Trạng thái, và lý do nếu không chi. Dòng cuối là tổng cộng.
- Khoản không chi vẫn hiện, gom xuống dưới: Dồn sang kỳ sau (dưới 200.000đ hoặc số âm), Bị chặn (chưa xác thực, thiếu hoặc chưa duyệt thông tin nhận tiền, chưa chấp nhận điều khoản đang dùng, đang tạm dừng, chưa xác nhận thuế).
- Kỳ thử có dải vàng "Kỳ thử, không chuyển tiền".

**Bấm từng bước:**
1. Lập kỳ → chọn tháng, loại. Kỳ đầu tiên phải là kỳ thử.
2. Xem bảng → số liệu mới thì bấm Làm mới.
3. **Duyệt** → hỏi lại, ghi tổng tiền. **Người duyệt phải khác người lập.** Duyệt rồi không sửa được số.
4. Xuất bảng chuyển khoản → tải tệp Excel, có trang Chuyển khoản và trang Bảng kê thuế → chuyển tiền ở ngân hàng. **CRM không tự chuyển tiền.**
5. Từng dòng: Ghi đã trả (mã giao dịch, ngày) hoặc Chuyển lỗi (lý do, tiền quay về số dư).
6. Mọi khoản xong → kỳ tự đóng.
7. Kỳ thử: kế toán so số → Đối soát thử xong, ghi kết quả.

**Khóa gì:** chuyển khoản tự động; chứng từ khấu trừ thuế; tệp 05/KK-TNCN.

**Khi lỗi:** có hàng hoàn phát sinh sau khi lập → không cho duyệt, nhắc Làm mới. Sổ lệch → mọi nút chi khóa, link sang đối soát. Chưa xác nhận thuế → kỳ thật không duyệt được. Kỳ đã có khoản đã trả → không hủy được. CTV bị tạm dừng hay đóng sau khi lập kỳ → không duyệt, không xuất bảng chuyển khoản: kỳ đang lập thì Làm mới, kỳ đã duyệt thì ghi Chuyển lỗi cho khoản đó; vẫn ghi được Đã trả vì tiền có thể đã chuyển.

**API và cách kiểm:** `listAffiliatePayoutRuns`, `createAffiliatePayoutRun`, `refreshAffiliatePayoutRun`, `approveAffiliatePayoutRun`, `exportAffiliatePayoutRun`, `recordAffiliatePayoutPaid`, `markAffiliatePayoutFailed`, `cancelAffiliatePayoutRun`, `completeAffiliatePayoutTrial` đã có. Tệp xuất chứa số tài khoản: chỉ người có quyền, mỗi lần tải ghi nhật ký. Kiểm: một người vừa lập vừa duyệt bị chặn; bấm Ghi đã trả hai lần chỉ ghi một; 0, 1, 40 khoản.

**Khoản trừ vào kỳ nào (chủ shop chốt 30/12):** hoa hồng của một món được duyệt sau ngày cuối kỳ rồi khách trả hàng → cả khoản cộng và khoản trừ để sang kỳ sau, kỳ này không trừ trước. Hoa hồng đã nằm trong kỳ này hay đã trả ở kỳ trước → trừ ngay. Khoản trừ gõ tay → trừ ngay.

## Việc 6. Cài đặt CTV

**Mở từ đâu:** menu CTV → Cài đặt CTV. Bốn tab.

**Tab Chương trình:**
- Chế độ: **Tắt** (mặc định), Thử (tối đa 30 CTV), Mở. Bên cạnh là danh sách điều kiện để mở, có dấu tích: có quy tắc mặc định đã duyệt; điều khoản đã phát hành; đã xong một kỳ thử; đã xác nhận thuế.
- Ghi nhận đơn: nhớ link 7 ngày, link cuối hay link đầu, mã thắng link, cho CTV lên đơn hộ khách, ngưỡng đơn dồn dập 3.
- Duyệt và chi: chờ 14 ngày sau giao, ngưỡng chi 200.000đ, hai người duyệt kỳ chi. Ô "Cần tiền thu hộ đã về": khóa, mặc định tắt (chủ shop 24/12, xem mục "Duyệt hoa hồng không phụ thuộc hãng vận chuyển").
- Thuế: 10% khi một lần chi từ 5.000.000đ. Nút **Xác nhận sau khi hỏi kế toán**, bắt ghi đã hỏi ai, ngày nào. Sửa số thuế thì mất xác nhận.

**Tab Quy tắc hoa hồng:** bảng Tên, Phạm vi (Mặc định, Nhóm, Sản phẩm, Riêng CTV), Áp cho, Tỷ lệ, Hiệu lực, Trạng thái, Phiên bản. Nút Tạo quy tắc. Ô **Thử quy tắc**: chọn CTV, sản phẩm, ngày → hiện quy tắc nào được áp và vì sao.
- Màn cũ bắt dán mã dài của sản phẩm, danh mục. Bản mới **chọn bằng ô tìm** tên hoặc mã sản phẩm.
- Quy tắc đã duyệt không sửa được: Tạo phiên bản mới, hoặc Ngừng. Đơn cũ giữ tỷ lệ cũ.
- Tỷ lệ tối đa 30%, không lùi ngày bắt đầu về quá khứ. Quy tắc nháp: mặc định 10%, CTV 10%; KOC và Đối tác chiến lược đặt riêng từng người. Migration và code không seed quy tắc nào (rà 24/12; bản trước ghi "máy chủ có sẵn bản nháp 3%, 4%, 5%" là chưa đúng với mã): tạo quy tắc mặc định 10% qua API ở việc 9; server có dòng nháp cũ thì Ngừng (chưa kiểm database server). **Nháp thì chưa có hiệu lực.**

**Tab Điều khoản:** các phiên bản, trạng thái Nháp, Đang dùng, Bản cũ. Soạn bản mới → Lưu nháp → Phát hành (hỏi lại, vì phát hành rồi không sửa được; **mọi CTV phải chấp nhận lại, ai chưa chấp nhận thì kỳ chi sau bị chặn**).

**Tab Đối soát sổ:** lần chạy gần nhất khớp hay lệch, nút Đối soát ngay, bảng chỗ lệch, nút Mở khóa kỳ chi (hỏi lại, chỉ khi đã sửa nguyên nhân).

**Bấm từng bước:** sửa → thanh "Có thay đổi chưa lưu" hiện ở đáy → Lưu hoặc Hủy.

**Khóa gì:** tính đơn chốt trong chat; mở nhóm Người giới thiệu.

**Khi lỗi:** bật chương trình khi thiếu điều kiện → không cho, chỉ đúng điều kiện còn thiếu, bấm vào là tới chỗ làm.

**API và cách kiểm:** các API cài đặt, quy tắc, điều khoản, đối soát, thuế đã có. Kiểm: bật khi thiếu từng điều kiện; hai quy tắc trùng phạm vi; hai người cùng sửa.

## Việc 7. Báo cáo CTV

**Mở từ đâu:** menu CTV → Báo cáo CTV.

**Hiện gì:** chọn khoảng ngày (mặc định 30 ngày). Biểu đồ cột số đơn theo ngày. Bảng theo CTV: Lượt bấm, Đơn, Tỷ lệ ra đơn, Đơn khách cũ, Hủy, Doanh thu đã giao, Dự kiến, Chờ duyệt, Được duyệt, Đã trả; dòng tổng ở cuối bảng, thay cho các ô số ở trên của màn cũ.

**Bấm từng bước:** đổi ngày → biểu đồ và bảng đổi theo; bấm tên cột để xếp; bấm CTV mở hồ sơ.

**Khóa gì:** xuất dữ liệu. **Khi lỗi:** chưa có số liệu → một câu, không vẽ biểu đồ rỗng. Chưa có lượt bấm thì tỷ lệ ghi "—", không ghi 0%.

**API và cách kiểm:** `getAffiliateReport` đã có. Kiểm: 0 và 60 CTV, 1 ngày và 90 ngày.

## Việc 8. Tự kiểm trọn luồng

Dữ liệu giả, ở 1512 và 375:
1. Đăng ký trên web → xác thực → duyệt → có mã → đơn web 2 món → đã giao → được duyệt → kỳ thử → kỳ thật → đã trả.
2. Đơn đã trả hoa hồng rồi khách hoàn 1 món → số dư trừ ở kỳ sau.
3. CTV tự mua → không tính. Một người mua tới mốc → vào Cần xem → Không tính (từ 27/12 theo việc 11, thay ca trùng địa chỉ).
4. Khoản dưới 200.000đ → dồn sang kỳ sau.

## Việc 9. Nối API thật

- Thêm ở máy chủ: lọc danh sách theo nhóm, tổng số dòng. Còn lại dùng API đã có.
- **Tắt điều kiện tiền thu hộ** (mục "Duyệt hoa hồng không phụ thuộc hãng vận chuyển"): đổi mặc định `requireCodSettled` thành tắt (`internal/modules/affiliate/settings.go`, đang `true`), kể cả bản cài đặt đã lưu trong database. Test trước: đơn thu hộ Thành công, hết 14 ngày, tiền chưa về → hoa hồng vẫn sang Được duyệt.
- **Đổi `ErasePersonalData` sang gắn cờ đã xóa**, không ghi đè số điện thoại, không xóa email, kênh, ghi chú (chủ shop 24/12 tối). Ba điểm chưa chốt (cột cờ, hồ sơ nhận tiền, danh sách ẩn ra sao) ở mục Rà 24/12 ở cuối tệp; chưa chốt thì chưa sửa hàm này. Ca test ở việc 10.
- Quy tắc hoa hồng: migration và code không seed quy tắc nào. Tạo quy tắc mặc định 10% (nháp) qua API; server có dòng nháp cũ 3%, 4%, 5% thì Ngừng (chưa kiểm database server). Chủ bấm duyệt mới có hiệu lực.
- Kiểm lại phần CTV trên website (trang của CTV trong tài khoản khách, ô mã giới thiệu ở trang đặt hàng) khớp với CRM. Website đang khóa: đơn web cho kỳ thử lấy từ đâu ở mục Rà 24/12 ở cuối tệp.
- Chạy một kỳ thử với đơn thử, kế toán so số. **Chương trình vẫn để Tắt** tới khi chủ shop tự bật.
- Tiền là vùng rủi ro: test trước, reviewer ĐẠT rồi mới commit. Hook chưa ép vì `internal/modules/affiliate` có thể chưa nằm trong `HIGH_RISK_DIRS` (`queries/`, `migrations/`, `openapi/` thì có); phiên code tự gọi reviewer.

## Việc 10. Test máy chủ cho 6 đường tiền hoa hồng chưa có test

Việc máy chủ, không có màn. Lấy từ đợt rà code 23/12. Làm trước khi chạy kỳ thử ở việc 9.

**Hiện tại:** tìm cả kho, không tệp test nào gọi 6 hàm dưới đây. Module CTV có tỷ lệ test trên code 0,30; các module khác 1,0 đến 1,8.

**Tệp:** tạo `internal/modules/affiliate/payout_edge_test.go` và `attribution_staff_test.go`; dùng lại phần dựng dữ liệu của `flow_test.go`. Không sửa code chạy thật, trừ `ErasePersonalData` (đổi sang gắn cờ ở việc 9; ca test của hàm này viết theo hành vi mới, thất bại trước rồi mới sửa hàm). Test lộ ra lỗi thật thì dừng, báo chủ shop.

- [ ] **`CancelRun`** (`payouts.go:272`), hủy kỳ chi
  - Kỳ chưa có khoản đã trả → `RunCancelled`, có `ClosedAt`; lập kỳ mới thì các dòng hoa hồng đó hiện lại đúng một lần.
  - Kỳ có một khoản `PayoutPaid` → `ErrInvalidTransition`, không gì đổi.
  - Kỳ đã đóng hoặc đã hủy → từ chối. Sai `version` → lỗi xung đột.
- [ ] **`MarkFailed`** (`payouts.go:424`), ghi khoản chuyển không thành
  - Lý do 2 ký tự; lý do dài hơn 500 byte → lỗi `reason`.
  - Khoản đã duyệt → `PayoutFailed`, lưu lý do, dòng hoa hồng nhả về kỳ sau.
  - Là khoản mở cuối cùng của kỳ → kỳ thành `RunClosed`. Còn khoản khác `PayoutApproved` → kỳ vẫn mở.
  - Khoản nháp hoặc đã trả → từ chối.
- [ ] **`UnlockPayouts`** (`settings.go:202`), mở khóa kỳ chi
  - Đang khóa, lần đối soát gần nhất khớp → `PayoutsLocked = false`.
  - Không khóa; chưa có lần đối soát; lần gần nhất lệch → cả ba `ErrInvalidTransition`.
- [ ] **`ReviewAttribution`** (`orders.go:501`), xử lý ghi nhận đang tạm giữ
  - Từ chối với lý do dưới 3 ký tự → lỗi `reason`. Ghi nhận không ở trạng thái tạm giữ → `ErrInvalidTransition`.
  - Nhả → `ReviewOK`, hoa hồng được tính. Từ chối → `ReviewRejected`, lý do `manual`, hoa hồng đã vào sổ bị đảo.
- [ ] **`SetOrderAttribution`** (`orders.go:525`), nhân viên gắn hay đổi CTV của đơn
  - Lý do dưới 10 ký tự → lỗi `reason`. Đơn không phải kênh web và không phải đơn đổi → `ErrInvalidTransition`.
  - Đơn đã giao, hủy hoặc hoàn mà không có quyền ghi đè → `ErrAttributionLocked`; có quyền → được.
  - CTV không hoạt động → `ErrInvalidTransition`. Đơn chưa có ghi nhận mà bỏ CTV → `ErrNotFound`.
  - Đơn chưa có ghi nhận, gắn CTV → ghi nhận mới nguồn `SourceStaff`, `ReviewOK`.
  - Đơn đã có ghi nhận, bỏ CTV → giữ CTV cũ, `ReviewRejected`, lý do `manual`. Đơn đã có ghi nhận, đổi CTV → CTV mới, nguồn `SourceStaff`, `ReviewOK`. Phiên bản lệch → `ErrVersionConflict`. (Đã đọc mã 24/12, hàm `changeAttribution`.)
- [ ] **`ErasePersonalData`** (`affiliates.go:409`), xóa CTV đã đóng: **gắn cờ đã xóa, không ghi đè** (chủ shop 24/12 tối; hành vi mới, sửa hàm ở việc 9)
  - CTV đang hoạt động → `ErrInvalidTransition`. Đã đóng nhưng còn số dư hoặc còn kỳ chi mở → `ErrBalanceOpen`.
  - Đã đóng hoặc Từ chối, hết số dư → hồ sơ có cờ đã xóa kèm thời điểm; số điện thoại, email, kênh, ghi chú danh tính, họ tên, mã số thuế **còn nguyên** trong database. Mã hiện tại còn ghi đè số điện thoại thành `ERASED-<id>` và xóa email, kênh, ghi chú: ca này phải thất bại trước khi sửa.
  - Gọi lần hai → trả về như cũ, không đổi gì.
  - Đã chốt 24/12 (mục Rà 24/12 ở cuối tệp): cờ là `erased_at`; hồ sơ nhận tiền giữ nguyên, không gọi `EraseProfile`; CTV đã xóa ẩn khỏi danh sách CTV, có ô lọc Đã xóa.
- [ ] Kiểm: `scripts/agent/ci-task.sh` xanh (test cần database, chạy trên GitHub); reviewer một lượt vì là vùng tiền.

**Được:** hủy kỳ, chi lỗi, mở khóa chi, gán và duyệt đơn cho CTV, xóa dữ liệu cá nhân có test canh trước khi bật chương trình. **Mất / rủi ro:** không đổi hành vi (trừ `ErasePersonalData`, đổi ở việc 9); tốn lượt chạy GitHub. **Tốn:** khoảng 300 đến 400 dòng test, nửa ngày (ước, chưa đo). **Cách khác:** không làm, để 6 đường này chạy thật khi chưa ai thử; không chọn vì là tiền trả cho người ngoài.

## Việc 11. Chống gian lận: 5 luật (chủ shop chốt 27/12)

**Trạng thái:** 5 luật đã chốt 27/12; chủ shop duyệt plan và giao làm hết 28/12.

**Bản chất:** CTV chỉ được tiền khi thật sự mang về một khách mua hàng và khách giữ hàng. Khoản nhỏ cho qua để không làm khổ người thật; chỉ chặn chỗ mất tiền lớn. Luật chỉ đụng tới **hoa hồng**: đơn vẫn giao, kho và doanh thu không đổi.

| Luật | Nội dung |
|---|---|
| 1. CTV mua thì không tính | SĐT nhận hoặc hồ sơ khách của đơn là của một CTV (chính người đó hay CTV khác) → **Không tính**. CTV khác chỉ xét khi người mua đã được duyệt làm CTV **trước** lúc đặt đơn: khách mua xong mới đăng ký làm CTV thì đơn cũ vẫn tính |
| 2. Mốc theo người nhận | Cộng tiền hàng các đơn **cùng SĐT hoặc cùng địa chỉ nhận**, qua cùng một CTV, trong **30 ngày**. Tới **3.000.000đ** thì đơn làm chạm mốc và các đơn sau được **Giữ**; đơn trước đó vẫn tính. Hai số này sửa được ở Cài đặt CTV |
| 3. Cộng tiền bằng tay cần hai người | Gắn hoặc đổi CTV của đơn, cộng số dư: chỉ là **đề nghị**, người khác duyệt mới có hiệu lực. Người nhập tài khoản nhận tiền không tự duyệt. Cho tính đơn máy giữ: cần quyền riêng. Chủ shop tự làm được các việc này |
| 4. Xét lại | Đơn được xét lại khi sửa thông tin, đổi hàng, và ngay trước khi duyệt hoa hồng. Đơn đổi không bao giờ nhẹ hơn đơn gốc |
| 5. Giấy tờ và trả hàng muộn | Mỗi CCCD một CTV. Trùng số tài khoản ngân hàng chỉ **cảnh báo**. Đơn **đã trả** hoa hồng mà phải hoàn tiền cho khách: chỉ Chủ shop lập được phiếu |

**Bỏ hai luật cũ:** giữ đơn vì trùng địa chỉ CTV, và giữ khi có 3 đơn một ngày.

**Ví dụ phải đúng (quần 879.000đ, hoa hồng 10%):**

| Tình huống | Kết quả |
|---|---|
| Mẹ CTV mua 600.000đ, SĐT của mẹ, giao cùng nhà | Tính 60.000đ |
| Khách mua 4 lần, tổng 2.000.000đ | Tính hết |
| Khách mua một đơn 5.000.000đ | Giữ; người có quyền bấm Cho tính → tính 500.000đ |
| Thử đặt 50 quần, mỗi quần một đơn, đổi SIM, giao cùng nhà | 3 đơn đầu tính 263.700đ; từ đơn thứ 4 giữ |
| Thử mua bằng SĐT của mình qua mã của Mẫu | Không tính |
| Nhân viên gắn Thử vào đơn của chị Lan, chưa ai duyệt | Thử 0đ |
| Đơn đang giữ đem đổi size | Đơn đổi cũng giữ |

**Mở từ đâu:** Sổ hoa hồng → tab Cần xem; hồ sơ CTV; Kỳ chi; Cài đặt CTV → Chương trình.

**Hiện gì:**
- **Cần xem**, nhóm "Đơn máy giữ": người mua đã mua bao nhiêu qua CTV này trong 30 ngày, mốc là bao nhiêu, các đơn cùng SĐT hoặc cùng địa chỉ.
- **Cần xem**, nhóm mới "Chờ người thứ hai duyệt": gắn CTV hoặc cộng số dư, ai đề nghị, lúc nào, lý do, số tiền.
- **Hồ sơ CTV:** đề nghị đang chờ của CTV đó; cảnh báo trùng số tài khoản; báo trùng CCCD kèm link hồ sơ kia.
- **Kỳ chi**, mỗi CTV: số đơn, số người nhận khác nhau, số đơn gắn tay, số đơn từng giữ rồi cho tính.
- **Cài đặt CTV:** ô "Giữ khi một người mua tới" (đ) và "Trong" (ngày). Bỏ ô mốc 3 đơn một ngày.
- **Sổ tiền:** "Hoàn hàng" và "Không tính" là hai chữ riêng.
- **CTV** chỉ thấy "Đang kiểm tra" hoặc "Không tính", không thấy vì dấu hiệu nào.

**Bấm từng bước:**
1. Đơn máy giữ: mở ra xem các đơn cùng người nhận → còn nghi thì gọi **người mua** theo SĐT trên đơn → Cho tính hoặc Không tính (nhập lý do).
2. Gắn CTV: chọn CTV, nhập lý do → Gửi duyệt → người khác vào Cần xem → Duyệt hoặc Từ chối. Từ chối thì đơn giữ nguyên CTV cũ.
3. Cộng số dư: như trên. Trừ số dư, bỏ CTV khỏi đơn, bấm Không tính: có hiệu lực ngay như cũ.

**Khóa gì:** tự tạm dừng CTV; gửi tin cho CTV.

**Khi lỗi:** tự duyệt đề nghị của mình → "Người đề nghị không tự duyệt được". Người khác đã xử lý → hiện ai, lúc nào. CTV bị tạm dừng trước khi duyệt đề nghị → không duyệt được, nói rõ lý do. Trùng CCCD → "CCCD này đã dùng ở hồ sơ <mã>". Nhân viên lập phiếu trả của đơn đã trả hoa hồng → "Đơn này đã trả 500.000đ hoa hồng. Chỉ Chủ shop lập được phiếu hoàn tiền."

**API và cách kiểm:** `ky-thuat/ctv-chong-gian-lan.md`.

**Không chặn được, đã nói với chủ shop:** nhờ người khác đặt, giao nơi khác, mỗi người dưới mốc; CTV chia hoa hồng cho khách quen của shop; hai người trong shop thông đồng; đổi cả SIM lẫn địa chỉ; địa chỉ viết khác hẳn nhau, hoặc đơn thiếu xã (chỉ so được SĐT).

**Được:** mọi khoản cộng cho CTV đều qua luật hoặc người thứ hai. **Mất:** có đơn thật bị giữ, phải có người xem mỗi tuần. **Tốn:** 3 pull request máy chủ, sửa 5 màn. **Cách khác:** giữ như cũ, soát tay trước kỳ chi; không chọn vì dễ sót.

**Chỉnh mốc:** chạy chế độ Thử một kỳ chi, đếm số đơn bị giữ và số giữ nhầm, rồi chủ shop quyết. Mốc mới chỉ áp cho hoa hồng chưa duyệt.

## Việc 12. Đơn lúc tạm dừng, số Đang giữ, bỏ CTV khỏi đơn (chủ shop duyệt 28/12/2026)

**a. Đơn đặt lúc CTV bị tạm dừng:** xét theo lúc khách đặt, không theo lúc shop xác nhận.
- Đặt trong lúc tạm dừng → 0đ, kể cả khi CTV hoạt động lại rồi shop mới xác nhận.
- Đặt trước lúc tạm dừng → vẫn tính, dù máy xử lý đơn sau đó.
- Đơn đổi hàng theo đơn gốc (cách chạy có từ trước, không đổi): đơn gốc được tính thì đơn đổi cũng được tính, kể cả khi đổi trong lúc tạm dừng.
- CTV bị dừng trước bản này: lấy lần sửa hồ sơ gần nhất làm lúc bắt đầu dừng. Khi deploy, nếu đã có CTV bị dừng thì đối chiếu với nhật ký.
- Lùi về bản chạy cũ: bản cũ không ghi khoảng dừng. Trong lúc đó đừng tạm dừng hay kích hoạt lại CTV.
- Dừng nhầm: kích hoạt lại CTV → menu Thao tác, Gắn vào đơn → người thứ hai duyệt.

**b. Số Đang giữ:** hồ sơ CTV tách hoa hồng của đơn máy giữ thành ô riêng, bớt khỏi Dự kiến và Chờ duyệt. Cột Chờ duyệt ở Danh sách CTV cũng không gồm phần đang giữ. Chỉ đổi cách hiện, tiền trả không đổi.

**c. Bỏ CTV khỏi đơn:**
- **Mở từ đâu:** Sổ hoa hồng → Vì sao ra số này → Bỏ CTV khỏi đơn. Cần quyền `affiliate.attribution.manage`.
- **Bấm từng bước:** ghi lý do 10 đến 500 chữ → Bỏ CTV → hoa hồng cả đơn về 0đ, có hiệu lực ngay, lưu ai bấm và lúc nào. Khoản đã duyệt hoặc đã trả thì trừ vào số dư.
- **Khi lỗi:** đơn đã giao mà thiếu quyền → "Nhờ Chủ shop bỏ". Người khác vừa sửa → tải bản mới, giữ chữ đang gõ.

**API và cách kiểm:** `getAffiliate` (`held`), `setAffiliateOrderAttribution`; bảng `affiliate.affiliate_suspensions` (migration 0865). Test: `internal/modules/affiliate/suspend_test.go`, `console/src/screens/ctv/DropAttribution.test.tsx`.

## Việc chủ shop phải tự bấm trước khi mở chương trình

| Việc | Vì sao CRM không tự làm |
|---|---|
| Bấm duyệt quy tắc 10% (mức đã chốt 23/12) | Máy chủ chỉ cho Chủ duyệt; nên so với giá vốn trước khi bấm |
| Hỏi kế toán về thuế | Mức 10% từ 5 triệu là luật chung; chưa rõ hoa hồng CTV được xếp là tiền công hay thu nhập kinh doanh, và hộ kinh doanh chi trả thì làm thế nào |
| Nội dung điều khoản CTV | Nên có người biết luật đọc |
| Chỉ định hai người khác nhau: một người có quyền lập kỳ chi (`affiliate.payout.prepare`), một người có quyền duyệt (`affiliate.payout.approve`), theo `phan-quyen.md` | Máy chủ không cho một người vừa lập vừa duyệt. Nhóm nào nhận quyền nào chưa xếp (mục Rà 24/12 ở cuối tệp) |

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Kế toán có cần CRM in chứng từ khấu trừ thuế không | Khóa; kế toán làm ở phần mềm của họ, lấy số từ trang Bảng kê thuế của tệp xuất |
| Giữ dữ liệu nhận tiền của CTV đã đóng bao lâu | **Chủ shop 24/12 (tối): xóa chỉ là chuyển cờ "đã xóa", không xóa sạch dữ liệu.** CRM không tự xóa. Nhân viên bấm Xóa ở hồ sơ CTV đã đóng và hết số dư thì hồ sơ được đánh dấu đã xóa và ẩn khỏi các màn, dữ liệu vẫn còn trong database. Máy chủ hiện đang ghi đè số điện thoại, xóa email, kênh, ghi chú (hàm `ErasePersonalData`): **phải đổi thành đánh dấu đã xóa**, việc máy chủ ở việc 9; ca test của hàm này ở việc 10 viết theo hành vi mới |
| Khi nào mở module này | **Chủ shop 24/12: làm luôn.** Dựng và nối API theo thứ tự ở `tong.md`; chương trình vẫn Tắt tới khi chủ shop bật |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Xóa CTV bằng cờ** (kỹ thuật): dùng lại cột `erased_at` làm cờ đã xóa. CTV đã xóa ẩn khỏi danh sách CTV, có ô lọc "Đã xóa" để xem lại; Sổ hoa hồng, Kỳ chi cũ và Báo cáo vẫn hiện tên.
- **Quyền:** bảng mặc định ở `phan-quyen.md`, mục Rà 24/12. Lập kỳ chi: Kế toán, Giám đốc. Duyệt: Giám đốc, khác người lập.
- **Kỳ chạy thử khi Website đang khóa** (kỹ thuật): thử bằng test tích hợp và một đơn kênh web tạo qua API web ở máy thử. Chạy với đơn thật chờ Website mở nhận đơn (`website.md` việc 4, 5).
- **4 tab của việc 6, Điều chỉnh số dư, Đổi mã:** giữ là làm (plan đã duyệt, máy chủ có API).

**Chủ shop chốt 24/12 ("OK theo đề xuất"):**
- **Xóa CTV: giữ hồ sơ nhận tiền** (số CCCD, mã số thuế, số tài khoản). Mã hiện tại xóa hồ sơ này (`EraseProfile`): việc 9 bỏ bước xóa đó, chỉ gắn cờ `erased_at`.

**Còn chờ chủ shop:** không.

## Rà 25/12: viết plan kỹ thuật

Plan: `ky-thuat/ctv-man-hinh.md`, `ky-thuat/ctv-may-chu.md`. Đối mã trên `main`, chưa chạy thử gì.

- **Đơn Thành công mới duyệt hoa hồng:** mã còn một kẽ hở khi hãng vừa đảo "đã giao", vá ở CTV-2.
- **Tắt điều kiện tiền thu hộ:** sửa cả bản cài đặt đã lưu, vì đổi mặc định không đủ.
- **Người đã xóa đăng ký lại được** (kỹ thuật): là hồ sơ mới, không lấy lại mã, số dư, thông tin nhận tiền cũ. Không làm thì SĐT đó kẹt mãi.
- **Hồ sơ đã xóa** xem ở ô lọc Đã xóa, chỉ đọc, không hiện SĐT.
- **Danh sách ngân hàng** chép sẵn từ VietQR.
- **Test 6 đường tiền:** 5 đường ở CTV-1, đường xóa CTV ở CTV-3.
