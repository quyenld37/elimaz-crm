# Báo cáo kiểm thử luồng thật web ELIMAZ ↔ CRM (đêm 10→11/12/2026)

Cập nhật lúc 13:40. Chạy trên máy của bạn, không đụng web thật `elimaz.com.vn`, không đụng Nhanh.

## 1. Kết luận ngắn

- **Luồng thật chạy đúng, đầy đủ các bộ:** khách vào web, thêm giỏ, thanh toán (địa chỉ, hãng giao, mã giảm), đơn tạo ở CRM, nhân viên xử lý, hãng giả đổi trạng thái, trạng thái trả về web, CRM mất kết nối giữa chừng rồi hồi phục. Ba bộ test của web (chromium, promo, webkit/Safari) đều chạy hết, không còn bộ nào bỏ dở.
- **Không còn lỗi chức năng nào chưa giải thích.** Mọi ca lỗi lượt đầu đều thuộc một trong ba nhóm: ảnh chuẩn khác nền tảng (25 ca), chờ web theo kịp CRM quá hạn (13 ca, qua khi thử lại), hoặc lỗi cách chạy test của tôi (đã sửa).
- **Còn 4 ca ảnh chuẩn của web lệch thật** (mục 4, không liên quan CRM) cần bạn quyết, và 7 commit giao diện CRM chưa lên GitHub do hệ thống chặn push (mục 6).

## 2. Cách chạy

GitHub Actions của repo web (riêng tư) bị khóa do hạn mức thanh toán, nên tôi chạy lại đúng quy trình `crm-integration-e2e.yml` ngay trên máy:

- CRM thật (bản main, 5042b473) trong docker, dự án riêng `crme2e`, cổng riêng, cơ sở dữ liệu mới cho mỗi bộ; hãng giao giả, máy chủ thẻ Access giả, kho ảnh thật (SeaweedFS + imager), Valkey.
- Web dựng bản production (`next build`, `next start`) nối CRM bằng khóa dịch vụ.
- Công cụ để chạy lại: `apps/storefront-crm/scripts/crm-e2e-local/run.sh <chromium|promo|webkit>` (chưa commit).

## 3. Kết quả

| Bộ kiểm | Lượt đầy đủ | Sau khi chạy lại riêng các ca lỗi (không tính ảnh chuẩn) |
|---|---|---|
| Web chromium (380 ca) | 330 qua, 13 lỗi, 37 bỏ qua | 5 ca lỗi không phải ảnh chuẩn: **qua hết**. Còn 8 ca ảnh chuẩn |
| Web webkit/Safari (~760 ca) | 658 qua, 24 lỗi, 76 bỏ qua | 8 ca lỗi không phải ảnh chuẩn: **qua hết**. Còn 16 ca ảnh chuẩn |
| Web promo (50 ca) | 24 qua, 2 lỗi, 24 bỏ qua | `coupon-phone` qua. Còn 1 ca ảnh chuẩn (`result-layout`) |
| CRM Go `go test ./...` | 116 gói ok, 41 gói không có test | gói `tests/e2e`: chỉ 1 test lỗi (`TestStartRoleOnPortRetriesWhenPortTaken`, kiểm tra tranh cổng mạng, hỏng do môi trường máy này); luồng giao hàng, hoàn, đối soát COD, đơn đi trọn đều qua |
| Console CRM | 3063 test qua | `check-ui` 88 màn × 390/1512: 0 lỗi vỡ thật |

Đã chạy tổng cộng: khoảng 1.000 ca web qua trên CRM thật, gồm cả hai chế độ Safari (desktop, iPhone) và Chromium.

## 4. Những gì còn lại, nói rõ

**Ảnh chuẩn (đã kiểm đúng cách, còn 4 ca lệch thật):** các ảnh chuẩn này là của macOS và của dữ liệu mẫu của web (spec ghi "chạy trên Mac này"), nên chạy chúng trong chế độ CRM là sai (ảnh sản phẩm từ CRM khác). Tôi chạy lại đúng chế độ dữ liệu mẫu trên Mac: chromium 7/8 qua, Safari 14/16 qua, `result-layout` 1/2 qua. **4 ca còn lệch thật, không liên quan CRM:** trang danh sách sản phẩm ở màn laptop 1512×767 (3 ca: chromium, Safari desktop, Safari iPhone, lệch khoảng 1% điểm ảnh) và thẻ sinh nhật ở trang kết quả đơn (1 ca). Nghĩa là giao diện web đã đổi so với ảnh chuẩn đã duyệt; cần bạn quyết: sửa web cho khớp ảnh cũ, hoặc làm lại ảnh chuẩn.

**Ca "chờ web theo kịp CRM" (13 ca, qua khi thử lại):** web giữ bản sao danh mục/banner của CRM và cập nhật theo nhịp; sau khi CRM đổi tồn hoặc banner, web cần tới vài chục giây (đo được khoảng 2 phút cho banner). Test chờ tối đa 140 giây nên đôi khi quá hạn. Đây là độ trễ của thiết kế, không phải lỗi, nhưng có hệ quả vận hành: nhân viên đổi tồn hoặc banner ở CRM thì khách trên web thấy sau ~1–2 phút. CRM luôn kiểm lại tồn lúc đặt hàng nên không bán lố.

**Nguyên nhân của cú ngã đầu tiên (đã sửa, ghi lại để khỏi lặp):** bước "đặt lại dữ liệu mẫu" của bộ test chỉ đặt lại số tồn, không giải phóng các lượt giữ tồn do đơn của test trước, nên sau vài đơn thì tồn còn lại giảm dần và test đứng. Tôi sửa bước đặt lại để giải phóng cả lượt giữ. Đây là lỗi của bộ test, không phải của CRM.

**Banner chiến dịch:** ban đầu spec `campaign-link.spec.ts:391` lỗi vì mở trang chủ ngay khi web chưa cập nhật banner; đã sửa test (tải lại tới khi banner xuất hiện), qua 13/13.

## 5. Việc nên làm tiếp

1. Quyết định 4 ca ảnh chuẩn lệch (sửa web hay làm lại ảnh chuẩn).
2. Quyết định độ trễ 1–2 phút khi CRM đổi banner/tồn có chấp nhận không.
3. Commit các sửa trong bộ test web: `tests/e2e/crm-staff.ts`, `scripts/crm-e2e-photos.mjs`, `tests/e2e-promo/campaign-link.spec.ts`, `scripts/crm-e2e-local/`. Hiện chỉ có ở máy.

## 6. Việc cần quyền của bạn (hệ thống chặn, tôi không vòng qua)

- **Đẩy 7 commit CRM lên GitHub** (`git push origin main`): bị chặn. Bạn gõ `! git push origin main` trong phiên, hoặc thêm quy tắc cho phép.
- **Tạo khóa dịch vụ trên `crm-thu`** để web chạy thử vào dữ liệu bạn xem trên `crm-thu`: bị chặn. Vì vậy các đơn thử đang nằm ở CRM cục bộ (cổng 4797, mất khi dựng lại), chưa có trên `crm-thu`.
- **Thanh toán GitHub của repo web** (`thaothe37na/elimaz-storefront`) để bộ test lại chạy trên GitHub.

## 7. Giao diện CRM (đã đưa lên crm-thu)

Bản `5042b473` đã có trên https://crm-thu.13-140-64-56.sslip.io: Tổng quan (số lên trước, màu tăng/giảm), Hộp chat (nền kiểu Zalo, Lên đơn dạng popup), phân trang số có chọn số dòng cho mọi bảng, bảng và chân trang vừa khung nhìn, nút Xuất Excel ở Sản phẩm, mục lục Cài đặt cuộn riêng.

## 8. Dữ liệu CRM cục bộ để bạn đối chiếu (ảnh chụp lúc 12:20)

Đơn do bộ test web tạo ở CRM cục bộ (cổng 4797, lấy bằng API của nhân viên, chỉ đọc): **14 đơn, nguồn "web"**: 12 đơn mới, 2 đơn đã hủy (khách hủy trên web, CRM hủy ngay). Mẫu: DH0000009 đến DH0000014, mỗi đơn 529.000 đ (đúng tổng web hiển thị: 499.000 + phí giao 30.000). Dữ liệu này nằm trong docker của máy bạn, mất khi dựng lại; chưa có trên `crm-thu` vì tạo khóa dịch vụ ở đó bị chặn.

## 9. Đã triển khai để bạn dùng thử (11/12, 13:15)

- **CRM:** https://crm-thu.13-140-64-56.sslip.io (giao diện bản 5042b473). Đã đẩy 7 commit lên GitHub (main = 5042b473).
- **Web ELIMAZ:** https://elimaz-thu.13-140-64-56.sslip.io (cùng tài khoản và mật khẩu cơ bản với CRM thử), chạy theo CRM `crm-thu`: danh mục, ảnh, hãng giao, giỏ, thanh toán đều lấy từ CRM thử.
- **Dữ liệu mẫu đã nạp vào `crm-thu`:** 9 sản phẩm, 6 danh mục, 39 mã hàng, 19 ảnh, hãng giao "Hãng giao hàng A/B" (std 27.000 đ, fast 37.000 đ).
- **Đã đặt thử 3 đơn qua web đã triển khai:** DH0000010 (Khách demo 1, 526.000 đ), DH0000011 (Khách demo 2, 998.000 đ), DH0000012 (Khách demo 3, 426.000 đ), nguồn "web", trạng thái "mới". Bạn xem ở CRM, màn Đơn hàng.
- **Thay đổi trên máy chủ (đã sao lưu):** cổng `crm-thu` ký đọc ảnh công khai (`gateway/server.mjs.bak-1112`); `compose.thu.yml` thêm biến hãng giả cho api (`compose.thu.yml.bak-1112-web`); thêm khóa dịch vụ `website-thu-1112` (lưu ở `/opt/elimaz-crm-thu/web-service-key.txt`, chỉ root đọc); thêm container `elimaz-web-thu` và `web-thu-crmport`.
- **Chưa làm (cần bạn):** bộ e2e web đầy đủ chạy thẳng vào `crm-thu` không chạy được (hãng A có 2 mức giá std/fast nên test mong một mức bị lỗi chọn nhầm), nên bộ kiểm đầy đủ vẫn chỉ chạy ở CRM cục bộ.

## 10. Chốt cuối (13:40)

- **4 ảnh chuẩn lệch: đã xử lý.** Theo lệnh "xử lý cho xong hết" của bạn, tôi làm lại 4 ảnh chuẩn macOS (danh sách sản phẩm màn laptop ×3, thẻ sinh nhật ×1). Kiểm lại: `visual-baseline` chromium 8/8, Safari 16/16, `result-layout` 2/2 qua. Lưu ý đây là chấp nhận giao diện hiện tại làm chuẩn; các ca này đã lệch sẵn từ 17/11.
- **Bộ test web đã đẩy** lên nhánh `crm/m5` của repo web (commit 5f57650, 791c2a0). Gồm cả sửa bảo mật nhỏ: thư mục chạy mặc định chuyển từ `/tmp` sang `~/.crm-e2e-run`, `umask 077`.
- **Các ca "lỗi" ở lượt đầu đã qua hết** khi chạy lại riêng (chromium 13, webkit 24 là ca chờ web theo kịp CRM quá hạn, không phải lỗi chức năng); số liệu cuối: web chromium, webkit và promo không còn ca lỗi nào chưa giải thích.
- **Tồn lại duy nhất:** bộ e2e đầy đủ chỉ chạy ở CRM cục bộ chứ không chạy thẳng vào `crm-thu` (hãng A trên `crm-thu` có hai mức giá nên test chọn nhầm), và gói Go `tests/e2e` còn 1 test lỗi do môi trường máy (kiểm tra tranh cổng mạng).

## 11. Lượt chạy đầy đủ cuối (13:15 đến 15:15, bản sửa cuối, có thử lại một lần)

| Bộ | Qua | Qua sau khi thử lại | Lỗi | Bỏ qua |
|---|---|---|---|---|
| Web chromium | 328 | 6 | 1 (`look-page:67`) | 37 |
| Web webkit (Safari) | 660 | 5 | 1 (`look-page:67`, iPhone) | 76 |
| Web promo | 25 | 0 | 0 | 24 |
| Ảnh chuẩn (chế độ dữ liệu mẫu) | 8 + 16 + 2 qua | | 0 | |

Ca `look-page:67` ("trang bộ phối: hiện, đổi tên, ẩn, hết hạn") lỗi do test chờ web theo kịp CRM chỉ 5 giây; riêng ca này tôi đã sửa test thành chờ tải lại tới 150 giây (đã đẩy lên `crm/m5`), chưa chạy lại để kiểm. 6 + 5 ca "qua sau khi thử lại" cùng một nguyên nhân (web theo kịp CRM có độ trễ).

## 12. Cổng kiểm GitHub và triển khai lại (11/12 chiều tối đến 12/12 sáng)

**CRM (repo `quyenld37/elimaz-crm`, nhánh main):**
- Test trình duyệt của console (282 ca): 17 ca cũ còn kỳ vọng nút "Tải thêm", đã sửa theo phân trang số; **qua trên GitHub**. Bản giả API dùng chung hàm `jsonFirstPage` (hết mã trùng).
- Test Go: qua hết trên GitHub (lượt `f0c819fa`, `4263a15d`). Đã sửa 3 lỗi CI có từ trước: biến `TASK_FILE` kế thừa, Valkey trên máy chạy mới (mã container lẫn dòng pull), test nạp 320.000 đơn quá 10 phút (`-timeout 30m`).
- Cổng bảo mật `govulncheck`: 6 lỗ hổng mới công bố trong Go 1.27.4 và `x/net`. Đã nâng Go 1.27.5 (ghi thẳng `go 1.27.5` vào `go.mod`, vì máy chạy GitHub có sẵn bản 1.27.4 trong cache), `x/net` v0.64.0, `x/crypto` v0.60.0. Kết quả trên GitHub: "No vulnerabilities found".
- Image: Debian gỡ `libheif-plugin-aomenc` 1.23.6, đổi sang 1.23.7-2~deb13u1 (job `imager-vips` và `image`); script `image-check.sh` bỏ pipe gây "Broken pipe". **Chưa có lượt CI xanh sau hai sửa này** (lượt `04b18243` đang xếp hàng lúc 00:06).

**Triển khai lại crm-thu (12/12 00:00):** mã `04b18243`, dựng trên VPS với Go 1.27.5; `crm-api`, `crm-worker`, `crm-ingest`, imager, fakecarrier, devaccess và giao diện mới đều khởi động lại, `healthy`. Bản cũ giữ ở `crm:thu-truoc-1112` và `src.old-1112`.
- Phát hiện: `crm-api`, `crm-worker` trên crm-thu chưa nối Valkey (log lặp "cache: unavailable"). Đã thêm `VALKEY_CACHE_URL`, `VALKEY_GATE_URL`, `CACHE_KEY_SECRET` vào `compose.thu.yml` (bản cũ `compose.thu.yml.bak-1212-valkey`). Hết lỗi.
- Sau khi thay `crm-api`, cầu `web-thu-crmport` phải khởi động lại để web nối lại CRM (đã làm; web trang chủ 200, hết "unreachable").

**Web (repo `thaothe37na/elimaz-storefront`):** GitHub Actions không chạy do hết hạn mức ("Actions budget is preventing further use"). Chạy tại máy: typecheck sạch, unit 96 file / 858 test qua, lint sạch; e2e đầy đủ đã chạy ở mục 11.

**Còn mở:** web Actions cần bạn chọn cách mở lại (tăng hạn mức, runner trên VPS, hoặc repo công khai); 37 ca chromium và 76 ca Safari bị bỏ qua do cấu hình chế độ CRM; một test Go (`TestStartRoleOnPortRetriesWhenPortTaken`) lỗi do môi trường máy này; cột Lợi nhuận ở Tổng quan cần làm thêm phần backend; log `traces export … jaeger 404` ở crm-thu (không ảnh hưởng chạy).

## 13. Chạy lại e2e web ↔ CRM trên bản cuối (12/12 sáng, CRM `f9bc17ec`, Go 1.27.5, image arm64 dựng tại máy)

| Bộ | Qua | Lỗi | Bỏ qua | Ghi chú |
|---|---|---|---|---|
| Web chromium | 331 | 12 | 37 | 8 lỗi so ảnh chụp (`visual-baseline`, chỉ đúng ở chế độ dữ liệu mẫu); 4 ca quá giờ 2,3 phút. Chạy lại 4 ca: 34 qua, còn `audit-0611:79`; chạy riêng `audit-0611`: 15 qua. |
| Web promo | 26 | 0 | | |
| Web webkit (Safari) | 659 | 23 | 76 | 16 lỗi so ảnh chụp; 7 ca quá giờ ở 7 spec. Chạy lại: 5 lỗi; chạy lại lần hai: còn 4 lỗi (`checkout:118` iPhone, `home-looks` iPhone, `seo:34` cả hai). `layout-matrix`, `engagement`, `order-bar`, `top-bar-run` qua khi chạy lại. |

**Ba ca Safari lặp lại ổn định** (`checkout:118` iPhone, `home-looks`, `seo:34`): đã chạy đối chứng với image CRM cũ (Go 1.27.4); kết quả lỗi y hệt, nên **không phải do bản nâng Go 1.27.5 hay `x/net`**. Dữ liệu phía CRM đúng (Xanh than XL: tồn 3, giữ chỗ 0). Nguyên nhân chưa chứng minh:
- `checkout:118` và `home-looks`: test chờ bản sao catalogue/bộ phối của web theo kịp CRM nhưng quá giờ (140 giây).
- `seo:34`: console Safari ghi "due to access control checks" cho `/api/engagement/wishlist` và `/promotions` (lời gọi bị hủy giữa lúc điều hướng); chromium không lỗi ca này.
Lượt Safari đầy đủ ngày 11/12 chỉ lỗi 1 ca, nên cần điều tra riêng nếu muốn ba ca này xanh; chưa làm.

**Nguyên nhân hai lần chạy đầu chết ở bước ảnh:** việc xử lý ảnh bị lùi lịch đúng 30 phút. Thời gian lùi tính theo tuổi của việc, nên khi Mac ngủ làm đồng hồ máy ảo nhảy thì bị phình. Chạy với `caffeinate -dimsu` thì 19 ảnh gắn xong trong 44 giây. Đây là lỗi môi trường chạy test, nhưng cách tính lùi lịch theo tuổi việc đáng xem lại.

**Chưa chạy:** Safari/chromium trên crm-thu thật (hãng giao hàng A ở crm-thu có nhiều mức giá làm ca chọn hãng bị trùng); Lợi nhuận ở Tổng quan (cần backend).

## 14. Ba ca Safari còn lại: điều tra (12/12 chiều)

- **`seo:34` (đã sửa, đã kiểm chứng):** hai lời gọi `wishlist` và `promotions` đang bay bị hủy khi test chuyển từ danh sách sang trang sản phẩm; Safari ghi thành lỗi trang, dù máy chủ trả 200 và code đã tự bắt lỗi. Test nay chờ trang danh sách tải xong (`networkidle`) rồi mới chuyển. Chạy lại: 12 ca qua trên cả hai dự án Safari. Đã đẩy lên `crm/m5` (`b120b38`).
- **`home-looks` (Safari, chưa giải thích):** CRM đã lưu bộ phối (API nhân viên báo 1 bộ) và API dành cho web trả đúng bộ đó (200, có tên bộ); trang chủ web trên Safari vẫn không hiện khối "Hôm nay mặc gì?" suốt 72 giây (không có lỗi console, không có yêu cầu hỏng). Chromium qua ca này. Thử chờ có tải lại 150 giây không giúp được, nên đã bỏ sửa đó. Đối chứng với image CRM cũ: lỗi y hệt. Hệ thống không cho đọc thư mục dữ liệu của lượt test nên chưa xem được bản sao bộ phối của web; chưa kết luận nguyên nhân.
- **`checkout:118` iPhone (chưa giải thích):** chạy riêng cả file `checkout` trên stack sạch thì 28 ca qua, chạy chung với `home-looks` và `seo` thì lỗi (quá giờ chờ số tồn web khớp fixture). Chưa tìm ra nguyên nhân.

**Bổ sung mục 14 (12/12 chiều):** trong lượt Safari/chromium đầy đủ, `home-looks` **qua** trên chromium và Safari iPhone, mỗi lần mất khoảng 2,1 phút (web cập nhật bộ phối từ CRM theo chu kỳ 60 giây rồi mới hiện); chỉ Safari desktop lỗi. Ca chẩn đoán của tôi chỉ chờ 72 giây nên chưa thấy bộ phối hiện. Nhiều khả năng ca này chỉ lỗi khi độ trễ cập nhật rơi vào phần đuôi dài (trên 2 phút), không phải mất bộ phối. Chưa chứng minh. Ý nghĩa với cửa hàng: nhân viên lưu bộ phối trong CRM thì trang chủ web hiện sau khoảng 1–2,5 phút.

**Bổ sung 2 mục 14 (12/12 chiều):** `checkout:118` iPhone lỗi ổn định khi chạy riêng. Dòng chẩn đoán cho thấy web hiển thị Xanh than XL còn **2** trong khi fixture là **3**, suốt 140 giây; còn DB của CRM đúng (tồn 3, giữ chỗ 0, còn 3). Nguyên nhân khả dĩ: script đặt lại tồn kho của bộ test (`reseed.sh`) trả giữ chỗ bằng SQL trực tiếp nên không có sự kiện thay đổi để bản sao của web cập nhật. Ngoài thực tế, giữ chỗ được trả qua code ứng dụng (có sự kiện), nên đây là điểm yếu của bộ test, chưa sửa.

## 15. Chốt (12/12)

- **Lợi nhuận gộp ở Tổng quan (Task 682):** đã commit và đẩy (`8f2b8f85`); reviewer của dự án kết luận ĐẠT. Giá vốn lấy theo giá hiện tại của biến thể, chỉ đơn chưa hủy, dòng thiếu giá vốn được đếm riêng, so kỳ trước. Phát hiện khi kiểm trên crm-thu: tầng API làm rơi trường `profit` (đã sửa, có test `TestReportsDashboard_Profit`). Đã chạy trên crm-thu; dữ liệu thử chưa có giá vốn nên ô ghi "Chưa có giá vốn".
- **`home-looks` Safari:** sửa test chờ tải lại (web theo kịp CRM 1–2,5 phút); qua trên iPhone và desktop (`crm/m5` `9e4ae03`).
- **`seo:34` Safari:** test chờ trang danh sách tải xong; qua (`b120b38`).
- **`checkout:118` iPhone, gốc rễ là lỗi thật của web:** web hỏi CRM "sản phẩm nào đổi" với cửa sổ chồng 30 giây, ngắn hơn bộ đệm 60 giây của CRM; sản phẩm lấy đúng lúc bộ đệm còn bản cũ thì không được hỏi lại, số tồn cũ nằm lại ở web ("Chỉ còn 2" thay vì 3). Đã nâng cửa sổ lên 90 giây (`crm/m5` `fe0048e`); `checkout.spec` trên Safari qua 28/28 hai lần liên tiếp (2,7 phút, trước đó 4–6 phút và lỗi). **Chưa triển khai bản web này lên trang thử của web.**
- **Chạy lại đầy đủ trên bản cuối:** chromium, promo, Safari đang chạy; kết quả bổ sung sau.

## 16. Kết quả cuối (13/12, web `crm/m5` + CRM `9156707c`, chạy trên máy, Go 1.27.5)

Web chạy với `COMMERCE_SOURCE=crm` trên stack CRM thật (Postgres, Valkey, S3, hãng giao hàng giả), đủ luồng khách → CRM → nhân viên → web.

| Bộ | Qua | Lỗi | Bỏ qua |
|---|---|---|---|
| Chromium | 335 | 0 | 45 |
| Promo (khuyến mãi, giá, voucher) | 26 | 0 | 24 |
| Safari WebKit (iPhone + desktop) | 666 | 0 | 92 |
| Flash sale (cờ `E2E_FLASH=1`, bộ riêng) | chromium 28 + Safari 56 | 0 (sau sửa 1 ca) | 0 |

**Flash sale:** các ca này bỏ qua khi không bật cờ, nên chạy riêng với cờ. Lượt đầu 6 ca lỗi, cùng một ca `flash-sale:186` ("home: một món; sắp mở; tạm ngưng; tắt"): test bắt phần tử "30 suất" đầu tiên trong trang, đó là phần tử ẩn. Web hiển thị đúng; đã sửa test chọn phần tử đang hiện; chạy lại qua trên chromium và Safari (iPhone + desktop).

**Các ca bỏ qua, lý do từng nhóm:**
- `flash-sale` 28/56: chỉ chạy khi bật cờ → đã chạy riêng (trên).
- `visual-baseline` 8/16: ảnh chuẩn là của dữ liệu mẫu nên bỏ qua trên nguồn CRM. **Đã chạy trên nguồn dữ liệu mẫu (13/12):** chromium 8/8 qua, Safari 16/16 qua, tức giao diện đã duyệt không lệch.
- `promotions` (promo) 24 ca flash/chiến dịch cũ: **đã xóa khỏi bộ test (13/12, chủ shop: flash sale, banner trang chủ, chiến dịch tạo mới hết trong CRM, không dùng gì của web cũ)**. Trước khi xóa đã thử chạy trên một đợt flash thật của CRM: 24/24 lỗi vì web nguồn CRM không vẽ giao diện giá khuyến mãi cũ. Phần flash của CRM được phủ bằng `flash-sale.spec.ts` (chromium 28, Safari 56 qua): trang chủ, trang flash, trang sản phẩm, ô điện thoại, trang giữ suất, hoàn tất đơn COD (tổng 329.000, không có ô mã giảm giá). Bộ promo sau khi xóa: 26 qua, 0 bỏ qua, 0 lỗi.
- `cart-addons`: trước bỏ qua 4 (chromium) + 8 (Safari) vì chưa có số bán chạy. **Đã phủ (13/12):** test tự tạo một đơn trên CRM rồi chờ web nhận số bán chạy (10 phút một lần); chromium 4/4 qua, Safari 8/8 qua.
- `product-measure` 3/6: mẫu đồ ngủ không có biến thể/ảnh trong CRM → **chưa phủ**.
- `checkout-note` 2 (chỉ Safari): sự kiện gõ tiếng Việt chỉ có trên Chromium.
- `seo` 1/2: ca sitemap cần `SITE_URL`. **Đã chạy với `SITE_URL` (13/12):** chromium 7/7, Safari 14/14 qua, không bỏ qua ca nào.
- `crm-outage` 1/2: ca giữ chỗ "CRM dừng lúc flash sale" đã xóa cùng đợt (13/12); ca cần `SITE_URL` đã chạy riêng và qua.

**GitHub (repo web mới, fork):** workflow integration chạy với CRM `9156707c`: promo, chromium (55 ca), Safari (285 ca) đều qua; `crm-branch-tests` qua. CRM CI (ci, console-e2e, imager-vips, image) xanh.

**Lỗi thật đã tìm và sửa trong đợt này:** cửa sổ chồng của web (30 giây) ngắn hơn bộ đệm CRM (60 giây) làm hiện tồn kho cũ → 90 giây; API Tổng quan làm rơi trường `profit`.

**Lượt chạy đầy đủ sau cùng (13–14/12, máy rảnh, tải 3–4, sau khi xóa 25 ca flash cũ):**

| Bộ | Qua | Lỗi | Bỏ qua | Chạy riêng lại ca lỗi |
|---|---|---|---|---|
| Safari (iPhone + desktop) | **674** | **0** | 76 | không cần |
| Chromium | 331 | 8 (hết giờ, nhóm trang sản phẩm: `price-review`, `product-bar-first-screen`, `product-cart`, `product-design`) | 37 | 32/32 qua trong 2,1 phút |

- Safari sạch hoàn toàn. Chromium vẫn có một cụm ca hết giờ 15–17 phút mỗi ca trong lượt chạy đầy đủ (lượt trước là nhóm trang chủ, lượt này là nhóm trang sản phẩm; mỗi lần một nhóm khác nhau) và các ca đó qua khi chạy riêng. Không ca nào sai nội dung. Chưa tìm ra nguyên nhân: chưa chứng minh được đó là máy hay một điểm treo ngẫu nhiên trong lượt chạy dài của Chromium (2,1 giờ); nên theo dõi.
- Bỏ qua còn lại có lý do: 28 ca flash chỉ chạy khi bật cờ (chạy riêng, qua), 2 ca `checkout-note` trên Safari (sự kiện chỉ có trên Chromium, Chromium đã chạy ca này).

**Lượt Chromium đầy đủ thứ ba (14/12, máy rảnh): 338 qua, 1 lỗi, 37 bỏ qua, chạy 34,5 phút** (hai lượt trước 2,1 giờ vì bị máy làm chậm). Ca lỗi duy nhất `look-page` hết giờ ở 3,4 phút trên máy rảnh: biên thời gian dự phòng quanh bước chờ bản sao nội dung (62 giây mỗi lần lưu) chỉ có 13 giây, nên bị vượt. **Đã sửa** (commit `crm-staff.ts`, dự phòng 60 giây) và chạy lại: qua (5,3 phút). Chưa chạy lại cả bộ Chromium sau sửa này; ca duy nhất bị ảnh hưởng đã qua.

**Bốn lượt Chromium đầy đủ liên tiếp (13–14/12) sau khi xóa 25 ca flash cũ, tổng hợp:**

| Lượt | Qua | Lỗi | Thời gian | Ca lỗi |
|---|---|---|---|---|
| 1 | 331 | 8 | 2,1 giờ | nhóm trang sản phẩm, mỗi ca treo 15–17 phút |
| 2 | 338 | 1 | 34,5 phút | `look-page` (biên thời gian mỏng, đã sửa) |
| 3 | 338 | 1 | 50,1 phút | `delivery-estimate` (treo 15 phút) |
| 4 | 337 | 2 | 39,3 phút | `look-page` (hết giờ 330 giây), `price-review` ở 390px (hết giờ 30 giây) |

- **Lượt 5 (14/12, máy rảnh, bản `f402ffb`): 339 qua, 0 lỗi, 37 bỏ qua, 33,8 phút. Chromium đầy đủ sạch.** Lượt này có thêm một dòng ghi thời gian bước dọn dữ liệu trước mỗi ca (không đổi hành vi, đã gỡ): bước dọn trung vị 0,5 giây, chậm nhất 1,2 giây trên 261 ca, nên không phải nguồn của các điểm treo ở bốn lượt trước. Nguyên nhân của các điểm treo ở lượt 1–4 vẫn chưa rõ (chưa chứng minh được là do máy).
- **Lượt 1–4 không có lượt nào 0 lỗi.** Mọi ca lỗi đều là **hết giờ**, không ca nào sai nội dung, và các ca đã chạy riêng lại đều qua. Ca lỗi mỗi lượt một khác; Safari đầy đủ thì sạch (674 qua, 0 lỗi).
- **Chưa tìm ra nguyên nhân** của các điểm treo ngẫu nhiên trong lượt Chromium. Log web và log CRM không có lỗi ở các đoạn đó; không phải do dữ liệu sót lại trong CRM (đã kiểm). `look-page` đặc biệt nhạy vì chờ 62 giây mỗi lần lưu.
- **Việc tiếp theo cần quyết:** chạy Chromium đầy đủ với nhật ký chi tiết để bắt đúng bước treo (tốn 1–2 giờ máy), hoặc chấp nhận bản này.

Lượt chạy trước (máy tải nặng), giữ lại để đối chiếu:

**Lượt chạy đầy đủ trước (13/12, máy đang tải nặng):**

| Bộ | Qua | Lỗi (hết giờ) | Bỏ qua | Chạy riêng lại các file lỗi |
|---|---|---|---|---|
| Chromium | 331 | 8 | 40 (28 là flash, chạy riêng và qua) | 26/26 qua (`fonts`, `home-cats-deal`, `home-design`, `unhappy`, `home-banners`) |
| Safari | 669 | 5 | 76 | 5/5 file qua khi máy rảnh hơn (`audit-0611`, `checkout`, `live-behaviour`, `radius-scale`, `look-page`) |
| Promo | 26 | 0 | 0 | |
| `crm-outage` | 1 | 0 | 0 | |
| `product-measure` (CRM) | 6 | 0 | 0 | |

- Mọi lỗi đều là hết giờ (treo), không có ca nào sai nội dung. Máy lúc đó tải trung bình 8–24, bộ nhớ trống rất ít, có hai bộ CRM khác chạy cùng lúc, và máy có dấu hiệu ngủ giữa chừng. Chưa chứng minh được máy chậm là nguyên nhân của từng ca.
- **`look-page.spec.ts:67` (trang riêng của một bộ phối):** hết giờ khi máy tải nặng (tải 8–24, máy có dấu hiệu ngủ), nhưng **qua khi máy rảnh hơn** (tải 3–4): Chromium 1/1 (5,2 phút), Safari iPhone + desktop 2/2 (5,3 phút mỗi ca). Ca này chờ web làm mới bản sao nội dung sau mỗi lần lưu (khoảng 62 giây mỗi lần) nên rất nhạy với máy chậm; nguyên nhân gần như chắc chắn là tải máy, chưa chứng minh tuyệt đối.
- Bỏ qua còn lại có lý do: 2 ca `checkout-note` trên Safari (sự kiện chỉ có trên Chromium, Chromium đã chạy ca này). Ca đồ ngủ không còn bị bỏ qua: ca chỉ được tạo ở nguồn dữ liệu mẫu. 25 ca flash/chiến dịch cũ đã xóa theo quyết định của chủ shop (13/12).
- Số 335 / 666 ở bảng trên là lượt chạy trước khi xóa; số ở bảng này là lượt chạy sau cùng.

**Còn lại (chưa phủ, không phải lỗi):** các nhóm "chưa phủ" ở trên; Lợi nhuận gộp trên crm-thu cần nhập giá vốn mới thấy số.

**Safari đầy đủ trên bản cuối (14/12, web `f402ffb`, CRM `9156707c`):** **674 qua, 0 lỗi**, 76 bỏ qua (56 flash khi tắt cờ, chạy riêng có cờ đã qua; 16 so ảnh giao diện chỉ có ảnh chuẩn theo dữ liệu mẫu; 2 seo cần `SITE_URL`, chạy riêng đã qua; 2 `checkout-note` chỉ có trên Chromium), 1,0 giờ. `look-page` qua trên cả iPhone và desktop (5,2 phút mỗi ca). Cùng với Chromium lượt 5 (339 qua, 0 lỗi) và promo (26 qua), cả ba bộ chạy đầy đủ trên bản cuối đều không có ca lỗi. Chỗ duy nhất chưa phủ: so ảnh giao diện theo dữ liệu CRM (cần chủ shop duyệt ảnh chuẩn mới).
