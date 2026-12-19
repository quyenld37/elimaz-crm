# Kế hoạch triển khai bước 4: làm lại giao diện toàn bộ module (chủ shop duyệt 19/12)

Gốc: `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` (quy trình 5 bước). Tệp này chia bước 4 thành task, thứ tự, và một
vòng làm cố định cho mọi task. Số task là số đề xuất; phiên điều phối cấp số thật trong `danh-so-task-toan-cuc.md`.
Mọi con số ngày là ước, chưa đo.

## 1. Luật cho mọi task (không có ngoại lệ)

1. **Duyệt ảnh trước, code sau.** Ảnh mẫu dựng bằng code của bộ mới (khung + shadcn), dữ liệu giả khó, chưa nối máy chủ.
   Chủ shop OK ảnh mẫu rồi mới code thật.
2. **Chỉ bộ mới.** Không sửa, không thêm, không dùng `src/ui` và CSS cũ. Màn làm lại viết mới từ đầu; code cũ của màn đó
   cùng test cũ của nó xóa ngay trong task.
3. **Chỉ test phần mới.** Test giao diện bộ cũ bỏ khỏi lệnh chạy (Task 720). Giữ test nghiệp vụ (luật, tính tiền, nhãn…)
   vì màn mới dùng lại.
4. **Không tự đoán.** Màn thật có mà mẫu không có (nút, tab, trạng thái, quyền): liệt kê, chủ shop chốt từng chỗ trước
   khi dựng ảnh mẫu. Luồng mới cần máy chủ làm thêm: báo riêng, không làm trong task giao diện.
5. **Giữ chữ trên màn** (tên trạng thái, nút, cột) trừ chỗ chủ shop đổi.
6. **Mỗi lần báo ba dòng:** đã xong gì · chưa xong gì · việc tiếp theo.
7. Commit cục bộ sau khi chủ shop OK ảnh cuối; không push, không deploy. Phiên điều phối gộp nhánh. Tối đa 2 phiên làm
   cùng lúc, hai phiên không chạm cùng tệp.
8. **Thứ tự kiểm** (chủ shop 19/12): test, tsc, eslint trên máy → `scripts/agent/ci-task.sh` → máy dò vỡ và ảnh trên
   GitHub → agent `soat-anh` ĐẠT → chủ shop OK ảnh → commit. Mỗi lượt GitHub đỏ thì sửa hết các lỗi của
   lượt đó rồi mới đẩy lại, không đẩy từng lỗi một. Agent `reviewer` chỉ khi task đổi logic tiền/đơn/kho/quyền ở
   backend hoặc API (chủ shop 16/12: "ko cần dùng agent review đâu nhé, chỉ test trên github là được rồi"). Mỗi lượt
   `soat-anh` chỉ đưa ảnh của các màn task đó đổi. **Chỉ chạy ca bị ảnh hưởng, mọi lượt** (chủ shop 19/12: "sửa case
   nào cũng thế chứ, chỉ test những case ảnh hưởng thôi"; Task 719c): máy dò vỡ, so mẫu, so ảnh, impeccable, ảnh mẫu tự
   chọn theo tệp đổi so với commit cha (`console/qa/chonCa.ts`): màn của một module → ca của module đó; vỏ (`shell`,
   `app`, `main.tsx`) → mọi ca màn thật; khung dùng chung, `components/ui`, theme, gói → chạy đủ; chỉ đổi một tệp `qa/`
   → chỉ bước của tệp đó; docs, Go → không chạy. Không có lượt bắt buộc chạy đủ trước khi gộp. Đầu báo cáo do-vo ghi
   chạy bao nhiêu ca, bỏ bao nhiêu, vì sao; tóm tắt của lượt chạy ghi danh sách tệp và lý do.
9. **Màn con là trang riêng trong menu, không có hàng tab con** (chủ shop 19/12, đổi quyết định "1: Hàng tab con" của
   Task 719): màn con của một mục menu hiện trong menu (thanh trái mở rộng, menu điện thoại), mỗi màn con là một trang
   riêng. Riêng màn danh sách: thêm, sửa, xem chi tiết làm ngay trong màn đó ("xuyên suốt trong 1 thao tác"), không
   điều hướng sang trang mới. Áp cho mọi module.
10. **Bộ cũ đã xóa** (chủ shop 19/12, Task 719b: "trắng kệ nó, giờ làm lại từng module thì t sẽ xem lại từng module"):
   `src/ui`, CSS cũ, `theme-cu.css` và mọi tệp màn dùng chúng đã xóa; mọi đường vẫn còn và trỏ về trang chung "Màn này
   đang làm lại" (`src/shell/DangLamLai.tsx`). Task module thay phần tử đó bằng màn mới; code, test cũ của màn đọc lại
   từ git (`git show 41cddb47:<đường>`, danh sách test đã mất ở mục 719b của `docs/tasks/task-719.md`).

## 2. Vòng làm cố định của một task module

| Vòng | Việc | Chủ shop làm gì |
|---|---|---|
| V1. Đọc | Đọc màn thật; liệt kê chỗ thật có mà mẫu không có, chỗ rối; đề xuất kèm đánh đổi | Chốt từng chỗ |
| V2. Ảnh mẫu | Dựng bằng khung, dữ liệu giả khó, trên trang thử khung; chụp trên GitHub 1512, 1280, 390; mọi trạng thái (thường, trống, 1 dòng, nhiều dòng, còn trang sau, đang tải, lỗi, không quyền, đang lưu, lưu lỗi, chọn nhiều). Màn có mẫu: ảnh đặt cạnh mẫu. Module lớn chia 2–3 phần, phần trước OK mới làm phần sau | OK hoặc sửa trên ảnh |
| V3. Code | Ráp đúng ảnh mẫu đã OK, nối máy chủ thật; xóa code và test cũ; test mới theo từng ca của ảnh | — |
| V4. Kiểm | Chụp màn thật đặt cạnh ảnh mẫu đã OK, sửa chỗ lệch; máy dò vỡ (768–1920, 390); cổng kiểm (reviewer chỉ khi đổi logic tiền/đơn/kho/quyền, chủ shop 16/12) | OK ảnh cuối |
| V5. Chốt | Commit, báo phiên điều phối | — |

Không còn kiểu "code xong rồi mới cho xem".

## 3. Danh sách task

Mẫu: "Có" = màn mẫu bước 1 (video, `src/mau1812`) đã duyệt kiểu; "Thử" = có bản thử trên trang khung (`src/khung1812`);
"Không" = chưa có, V2 là lượt duyệt kiểu đầu tiên (rủi ro làm lại cao nhất, chia phần nhỏ).

### Đợt 0: chuẩn bị (chung, làm trước mọi module)

| Task | Việc | Ước | Duyệt |
|---|---|---|---|
| 720 | Bỏ test giao diện bộ cũ khỏi lệnh chạy, cổng kiểm chỉ chạy test liên quan tệp đổi | 0,5 ngày | Không (cấu hình) |
| 721 | Công cụ chụp màn thật trên GitHub: API giả dữ liệu khó (`qa/fakeApi.ts`) + danh sách ca theo module; máy dò vỡ soát cả màn thật; bỏ `check-ui.ts` | 1 ngày | Không (công cụ) |
| 719a | Duyệt vỏ app đã làm (thanh trái, thanh trên, tab con, menu điện thoại): ảnh thật 1512, 390 | 0,5 ngày | Ảnh vỏ: OK / sửa / bỏ |

### Đợt 1: module có mẫu (làm trước, rủi ro thấp, đặt khuôn cho module sau)

| Task | Module (menu) | Màn | Mẫu | Ước | Phần ảnh mẫu |
|---|---|---|---|---|---|
| 719 | Đơn hàng | Danh sách + chi tiết đơn; khối Vận chuyển, Thu tiền, Hoàn tiền, Phiếu trả; tab Đóng gói (bỏ Kho → Đóng gói); Đơn trùng | Có (danh sách, chi tiết); Không (các khối, Đóng gói) | 8–10 ngày | 3 phần: danh sách + chi tiết · các khối · Đóng gói + Đơn trùng |
| 722 | Đơn hàng | Lên đơn | Thử | 2–3 ngày | 1 |
| 723 | Sản phẩm | Danh sách sản phẩm, Sửa mẫu, Nhập Excel | Có | 4–5 ngày | 2: danh sách · form sửa mẫu |
| 724 | Khách hàng | Khách hàng, Hồ sơ khách, Gộp khách, Góp ý | Có | 4–5 ngày | 2: danh sách + hồ sơ · gộp + góp ý |
| 725 | Hộp chat | Hộp chat, Hội thoại | Có | 4–5 ngày | 2 |

### Đợt 2: module chưa có mẫu, nối với Đơn

| Task | Module | Màn | Mẫu | Ước | Phần |
|---|---|---|---|---|---|
| 726 | Đơn hàng | Yêu cầu về đơn, Cài đặt đơn; dựng **khung cài đặt chung** và trang mục lục Cài đặt (chủ shop 19/12) | Không | 2,5 ngày | 1 |
| 727 | Vận chuyển | Tự gửi hãng, Chờ duyệt gửi, Cần gọi lại, Đơn kẹt, Cần xem, Hãng hủy, Giữ hàng quá hạn, Kết nối/Tài khoản/Cài đặt vận chuyển | Không | 4–5 ngày | 2: danh sách việc · cài đặt hãng |
| 728 | Tiền | Đối soát COD, Lệch đối soát, Chưa chuyển tiền, Bảng kê COD, Nghĩa vụ hoàn | Không | 3 ngày | 1–2 |
| 729 | Kho | Tồn kho, Phiếu kho, Kiểm kho, Kiểm kho mở sổ, Nhà cung cấp, Hàng hoàn đơn cũ, Nhận hàng hoàn, Phiếu nhặt hàng (trang in giữ nguyên) | Thử | 5–6 ngày | 3 |

### Đợt 3: các module còn lại

| Task | Module | Màn | Mẫu | Ước | Phần |
|---|---|---|---|---|---|
| 730 | Hộp chat (phần kênh) | Kênh kết nối, Cài đặt hộp chat, Page Facebook, Cài đặt Page, Nhãn, Mẫu trả lời, Live | Không | 4–5 ngày | 2 |
| 731 | Khuyến mãi | Mã giảm giá, Chiến dịch giảm giá, Flash sale, Quà sinh nhật | Không | 4–5 ngày | 2 |
| 732 | CTV | Danh sách CTV, Hồ sơ, Sổ hoa hồng, Kỳ chi, Quy tắc, Báo cáo, Cài đặt CTV | Không | 4–5 ngày | 2 |
| 733 | Website | Banner, Bộ phối, Hãng trên web, Nhận đơn web, Khóa dịch vụ | Không | 3 ngày | 1–2 |
| 734 | Báo cáo | Tổng quan, Báo cáo đơn, Hãng vận chuyển, Chiết khấu, Bán chạy, Tồn và xuất nhập tồn, Tệp xuất (khung biểu đồ `chart` của shadcn dựng ở đây) | Thử (Tổng quan) | 4–5 ngày | 2 |
| 735 | Hệ thống, Quản trị, Cài đặt | Sự kiện lỗi, Sức khỏe, Việc nền, Tệp bị mất, Nhật ký thao tác, Vai trò, Nhân viên, trang Tất cả cài đặt; bỏ màn Bộ component (đồ của bộ cũ) | Không | 3–4 ngày | 2 |

### Đợt 4: bước 5 của quy trình (dọn và deploy)

| Task | Việc | Ước | Duyệt |
|---|---|---|---|
| 736 | Phần xóa `src/ui`, CSS cũ, `theme-cu.css`, màn cũ đã làm ở 719b (chủ shop 19/12). Còn lại: bỏ luật lint, ghi chú còn nhắc bộ cũ, cờ `khung` của Screen, trang "Màn này đang làm lại" khi không còn đường nào dùng; ảnh toàn app lần cuối | 0,5 ngày | Ảnh toàn app |
| — | Phiên điều phối gộp một lần, deploy một lần, kiểm trên máy chủ (cần OK riêng của chủ shop) | — | OK deploy |

## 4. Thứ tự và chạy song song (chủ shop chốt 19/12: "Làm cách lai")

- Đợt 0 làm tuần tự: 720 → 721 → 719a.
- Đơn hàng (719) làm một mình: module đặt khuôn cho các module sau.
- Sau đó song song tối đa 2 phiên, chỉ ghép cặp module không đụng tệp của nhau:
  723 ‖ 724 → 725 → 722 → 726 ‖ 729 → 727 ‖ 728 → 730 ‖ 731 → 732 ‖ 733 → 734 ‖ 735.
- Tệp dùng chung (menu, route, `shared/khung`, theme, danh sách ca chụp `console/qa/manThat.ts`) chỉ một phiên được sửa
  (Thợ A); phiên kia cần đổi thì báo điều phối.
- Lịch duyệt ảnh xếp so le: chủ shop mỗi lúc chỉ duyệt một bộ ảnh.
- Một cặp phải làm lại vì đụng tệp hay lệch khuôn: các module còn lại chuyển sang làm tuần tự.
- Khung cài đặt chung dựng ở 726 (cùng trang mục lục Cài đặt, ước thêm nửa ngày); màn cài đặt của 727, 730, 732, 733,
  735 dùng lại khung này, không tự dựng kiểu riêng; 726 xong khung trước khi các task đó tới màn cài đặt.
- Đợt 4 khi mọi task trên đã gộp.
- Được: gần nhanh như song song. Mất: đoạn đầu chậm hơn, ước thêm 1 tuần (ước, chưa đo). Cách khác: song song ngay từ
  Đợt 1 (nhanh hơn nhưng chưa có khuôn từ Đơn, dễ lệch kiểu); tuần tự hết (chậm nhất).

### Màn trong Cài đặt → task (chủ shop 19/12)

| Task | Đường |
|---|---|
| 735 | trang Tất cả cài đặt `/cai-dat`; `/nhan-vien`, `/nhan-vien/:id/quyen`; `/vai-tro`, `/vai-tro/:id`; `/nhat-ky-thao-tac`; `/suc-khoe`; `/he-thong/su-kien-loi`, `/he-thong/viec-nen`, `/he-thong/tep-bi-mat` |
| 726 | `/cai-dat/don` |
| 727 | `/settings/auto-dispatch`, `/settings/carriers`, `/settings/carriers/:id`, `/settings/fulfillment` |
| 730 | `/settings/channels` (kèm `/settings/channels/facebook/callback`), `/settings/inbox`, `/settings/pages/:pageId`, `/settings/tags`, `/settings/templates` |
| 733 | `/website/khoa-dich-vu` |
| 732 | `/ctv/cai-dat` |
| Bỏ | `/bo-component` (xóa ở 735) |

Mọi đường màn của app gắn với một task trong `console/qa/manThat.ts`; test báo đỏ kèm tên đường khi có đường chưa có
task (Task 721).

## 4a. Vai trong đội (chủ shop 19/12)

- **Điều phối:** cấp số, đẩy nhánh tạm, kiểm lượt chạy, gộp, push/deploy khi chủ shop OK.
- **Thợ A:** task tuần tự và task đầu mỗi cặp; duy nhất được sửa tệp dùng chung. Task: 720, 721, 719 (+719a), 723, 725,
  722, 726, 727, 730, 732, 734, 736.
- **Thợ B:** task thứ hai mỗi cặp; cần đổi tệp dùng chung thì báo điều phối. Task: 724, 729, 728, 731, 733, 735.
- **Soát code:** agent `reviewer` chỉ khi task đổi logic tiền/đơn/kho/quyền ở backend hoặc API (chủ shop 16/12), Opus;
  task giao diện thay bằng cổng kiểm `ci-task.sh` xanh trên GitHub.
- **Soát ảnh:** agent `soat-anh` (chỉ đọc), chạy sau khi tải ảnh GitHub, trước khi gửi chủ shop; CHƯA ĐẠT thì sửa
  trước, không gửi.

## 4b. Bẫy giao diện (mỗi phiên đọc trước khi làm; lỗi lặp lần 2 thì thêm một dòng)

- Không có hàng tab con (luật 9): màn con là trang riêng trong menu; màn danh sách giữ thêm/sửa/xem trong một màn.
- Số đếm trên menu của màn đã xóa (Giao hàng, Yêu cầu về đơn, Duyệt gửi…) mất theo màn cũ ở 719b; task làm lại module
  dựng lại `badge` trong `route.tsx`.

- Gọi script đúng dạng: dòng lệnh bắt đầu bằng `scripts/agent/...sh`, không `cd` ở đầu, không gán biến trước lệnh,
  không bọc qua tệp nháp.
- Gửi điều phối SHA đủ 40 ký tự, lấy từ `git rev-parse`, không gõ tay.
- Chữ cắt "…" có chủ đích phải đánh dấu `data-cat-chu`, nếu không máy dò vỡ báo đỏ.
- So ảnh lúc chưa có ảnh chuẩn là bỏ qua, không phải "không lệch". Không báo "không lệch" khi chưa có ảnh chuẩn.
- Xem bằng trình duyệt trên Mac không thay được ảnh chụp và máy dò vỡ trên GitHub.
- Báo chủ shop bằng tiếng Việt, ba dòng: đã xong · chưa xong · tiếp theo.

## 5. Tổng và đánh đổi

- Tổng công ước 61,5–74,5 ngày công (cộng các dòng ở mục 3); chạy theo cách lai (mục 4) ước 7–9 tuần lịch, cộng thời gian chờ
  chủ shop duyệt (ước, chưa đo). Cao hơn ước 3–4 tuần ở tệp gốc: tệp gốc chưa tính vòng ảnh mẫu trước khi code và chưa
  tách khối Vận chuyển, Kho.
- Chủ shop duyệt: mỗi task 2–4 lượt (V1 chốt, V2 từng phần, V4 ảnh cuối); 17 task, toàn bộ ước 35–50 lượt.
- Được: sai lộ ở ảnh, trước khi code; mọi module cùng một vòng nên không lệch kiểu; code cũ xóa dần theo task, không ở
  song song.
- Mất: nhiều lượt chờ duyệt; mỗi lượt chụp trên GitHub ước 5–10 phút cộng nhịp phiên điều phối đẩy nhánh tạm.
- Cách khác: (a) duyệt một lần mỗi module ở cuối: ít lượt chờ, nhưng sai là làm lại cả module (kiểu đã hỏng các lần
  trước); (b) 3–4 phiên song song: nhanh hơn, nhưng vượt luật tối đa 2 phiên và chủ shop phải duyệt dồn.

## 6. Chủ shop cần chốt trước khi chạy kế hoạch

**Chủ shop 19/12 ("triển khai plan này giúp t"): nhận cả 3 đề xuất như đang viết dưới đây.**


1. Danh sách task và thứ tự đợt ở mục 3, 4 (thêm, bớt, đổi thứ tự).
2. Gom Hệ thống + Quản trị + Cài đặt thành một task (735), bỏ màn Bộ component.
3. Số lượt duyệt mỗi task (mục 2) có ổn không, hay gộp V2 thành một lượt cho module nhỏ.
