# Trạng thái triển khai

Tệp này để phiên sau nối việc ngay, không phải hỏi lại. Nội dung từng việc nằm ở plan module (`docs/plan/<module>.md`)
và plan kỹ thuật (`docs/plan/ky-thuat/`). Thứ tự làm và luật chung: `tong.md`.

## Luật ghi tệp này

- **Xong task nào, sửa ngay trong pull request của task đó:** dòng của task ở tệp `tien-do-*.md`, rồi số của module ở bảng
  "Đang ở đâu". Không lập bảng tổng ở tệp khác.
- Thêm một dòng vào cuối "Nhật ký". Không sửa, không xóa dòng cũ, không sửa plan module để cho khớp với code.
- Chỉ ghi "xong" khi có bằng chứng ở cùng dòng nhật ký: lệnh đã chạy và kết quả, hoặc số pull request đã gộp.
  "Đã viết code" chưa phải "xong".
- Khác plan, gặp câu chưa ai quyết, hoặc sửa một lỗi 2 lần không được: dừng, ghi một dòng nhật ký bắt đầu bằng
  **DỪNG**, rồi báo phiên điều phối.
- Cột "Chủ shop chốt màn" chỉ đánh ✅ sau khi chủ shop nói chốt.

## Đầu mỗi phiên đọc theo thứ tự này

1. `CLAUDE.md` và tệp luật vùng trong `.claude/rules/` (tự nạp).
2. `docs/plan/tong.md`, từ đầu tới hết mục "Chờ chủ shop quyết".
3. Tệp này: bảng "Đang ở đâu" và 10 dòng cuối của "Nhật ký".
4. Plan của **một** module đang làm, và plan kỹ thuật của nó. Không nạp plan của module khác.
5. Màn hình: thêm `DESIGN.md` và `docs/luong-nhanh/<module>.md`.

## Hai làn

Tối đa 2 phiên viết code cùng lúc, mỗi phiên một worktree và một nhánh.

| Làn | Được sửa | Không được sửa |
|---|---|---|
| A, màn hình | `console/` trừ `console/src/api/**` | `internal/`, `openapi/`, `queries/`, `migrations/` |
| B, máy chủ | `internal/`, `cmd/`, `openapi/`, `queries/`, `migrations/`, và `console/src/api/**` qua `make gen` | Phần còn lại của `console/` |

Làn A cần API mới thì ghi vào `console/src/screens/<màn>/pendingApi.ts` và dữ liệu giả, không tự sửa `openapi.yaml`.
Thay đổi `openapi/openapi.yaml` và migration của một module gộp vào `main` trước, làn A mới nối API.

**Làn A đi trước một module** (bản gọt 24/12): dựng xong màn giả module N thì gửi gói bằng chứng cho chủ shop và làm luôn
màn giả module N+1. Chỉ được có **một** module đang chờ chốt: module N chưa chốt thì không sang N+2. Chủ shop yêu cầu
sửa ở module N thì sửa trước, rồi mới làm tiếp N+1.

## Đang ở đâu

**Bảng tổng duy nhất của cả dự án.** Từng task và bằng chứng: `ky-thuat/tien-do-3-module.md` (Sản phẩm, Kho hàng, Khách hàng),
`ky-thuat/tien-do-cac-module-con-lai.md` (các module còn lại). Cập nhật gần nhất: 01/01/2027, bản trên trang thật `b0fc6d4ec`.

| # | Module | Màn hình | Chủ shop chốt màn | Máy chủ | Nối API | Nghiệm thu máy chủ thật | Còn lại |
|---|---|---|---|---|---|---|---|
| 1 | Đơn hàng | 10/10 | ✅ 23/12, 27/12, 29/12 | 15/15 | ✅ 27/12, 29/12 | ✅ 28/12, 29/12 | Tài khoản SPX chạy thật, in ra giấy. Mở khóa 28/12: Yêu cầu về đơn, Đặt cọc, Cần gọi lại, Chuyển chậm: đạt trên trang thật, chốt giao diện 29/12; còn thử quyền CSKH |
| 2 | Sản phẩm | 9/9 | ✅ 25/12, 28/12 | 6/6 | ✅ 28/12 | ✅ 28/12, 29/12 | Thử tab Website bằng tài khoản nhân viên và điện thoại thật |
| 3 | Kho hàng | 9/9 | ✅ 25/12 | 6/6 | ✅ 25/12 | ✅ 28/12 |  |
| 4 | Khách hàng | 7/7 | ✅ 25/12 | 3/3 | ✅ 25/12 | ⬜ Chưa ghi nhận trọn luồng | Nghiệm thu trọn luồng. Chăm sóc khách ở dòng 14, Tích điểm ở dòng 15 |
| 5 | Tổng quan | 4/4 | ✅ 25/12 | 4/4 | ✅ 26/12 | ✅ 28/12 |  |
| 6 | Báo cáo | 6/6 | ✅ 26/12 | 5/5 | ✅ 26/12 | ✅ 28/12 |  |
| 7 | Khuyến mãi | 7/7 | ✅ 27/12, 29/12 | 6/6 | ✅ 25/12, 29/12 | ✅ 28/12 (Coupon), 29/12 (còn lại) | Flash sale đạt trên website 30/12 |
| 8 | Cài đặt | 6/6 | ✅ 25/12 | 3/3 | ✅ 25/12 | ✅ 27/12 | SPX thật, in ra giấy |
| 8 | Phân quyền | 7/7 | ✅ 26/12 | 8/8 | ✅ 28/12 | ✅ 28/12, 29/12 | Quyền đủ việc cho từng nhóm đã lên 01/01 (pull request 462); còn thử bằng tài khoản bán hàng, kho và điện thoại thật |
| 9 | Hộp chat | 11/11 | ✅ 27/12, 01/01 | 5/5 | ✅ 28/12, 01/01 | ✅ 31/12 (gửi thật Facebook, Zalo OA qua Pancake) | Đã gỡ đường nối thẳng Zalo OA (pull request 446). Tab Tự động đã lên, các quy tắc đang tắt: hỏi chủ shop trước khi bật |
| 10 | CTV | 8/8 | ✅ 28/12 | 11/11 | ✅ 28/12 | ✅ 29/12 | Chương trình đang Mở |
| 11 | Website | 8/8 | ⬜ Chưa ghi nhận | 4/4 | ✅ 28/12 | ✅ 30/12 | Trang thật chưa thử tạo, thu hồi khóa |
| | **Cộng dòng 1 đến 11** | **92/92** | | **76/76** | | | |
| 12 | Kênh bán: bán tại quầy | 8/8 | ✅ A1 đến A8 chốt 30/12 | 6/6 | ✅ 31/12 | ✅ 31/12 | Q-1 đến Q-7 xong; bản `64e9737e5` trên trang thật, chạy thử trọn luồng đạt. Chờ chủ shop chốt: giảm tay trên món có chiến dịch, trừ phiếu trả của ca trước |
| 13 | Thanh toán trực tuyến | 6/6 | ✅ 30/12 | 8/9 | ✅ 31/12 | ✅ 31/12, một phần (SePay Test mode) | TT-1 đến TT-8 đã gộp. Còn TT-0: một lần chuyển tiền thật 10.000đ |
| 14 | Chăm sóc khách | 9/10 | ✅ 28/12, 29/12 | ✅ Đợt 1, 2 | ✅ 29/12 | ✅ 29/12 | Việc 10, gửi tự động: màn giả đã chốt, chưa nối; cần gói Zalo OA và mẫu tin |
| 15 | Tích điểm | 6/6 | ⬜ Chưa ghi nhận (31/12 chốt sáu điều về luật) | 6/6 | ✅ 30/12 | ✅ 30/12 | Trừ thiếu điểm khi giao lại đơn đã đảo: chủ shop cho để sau |
| 16 | Hóa đơn điện tử | 9/9 | ✅ 30/12 | 6/6 | ✅ 31/12 | ✅ 01/01, một phần (hãng giả) | Chưa chọn hãng thật. Đơn bán tại quầy chưa xuất được. Chưa thử hóa đơn điều chỉnh trên trang thật |
| 17 | Sổ kế toán | 2/2 | ✅ 30/12 | 1/1 | ✅ 30/12 | ✅ 30/12 | Sổ S2c, S2d, S2e khóa |
| 18 | Nhật ký thao tác | 1/1 | ⬜ Chưa ghi nhận | 1/1 | ✅ 01/01 | ✅ 01/01 | Chưa xem trên điện thoại ở trang thật |
| 19 | Đối soát COD | 0/7 🔒 | | 4/4 | ⬜ | ⬜ | Máy chủ DS-1 đến DS-4 xong; chủ shop giữ khóa màn 01/01 |
| | Live | 🔒 Khóa 01/01 | | | | | Chủ shop giữ khóa. Live AI là việc riêng |

Plan kỹ thuật (bản gọt 24/12, chủ shop duyệt): chỉ viết cho phần máy chủ và vùng rủi ro, ngay trước khi làm module đó.
Module thuần màn hình thì dựng thẳng từ plan module (mỗi việc đã đủ 6 mục).
Giao diện không viết test, trừ luật mà sai là đụng tiền, tồn, quyền.
Từ 25/12 chủ shop cho viết trước theo đợt: phiên code phải rà lại plan với `main` mới nhất trước khi làm mỗi PR.

## Đang chặn

`tong.md` không còn câu nào chờ chủ shop. Việc kỹ thuật chặn PR nào thì plan kỹ thuật ghi ở bảng cổng của module đó.

## Nhật ký

Mỗi dòng: ngày · làn · module, việc · làm gì · bằng chứng. Dòng mới thêm ở cuối.

- 24/12/2026 · điều phối · Đơn hàng · viết plan kỹ thuật cho phần màn hình còn lại và phần máy chủ · tệp ở `docs/plan/ky-thuat/`, chưa code dòng nào.
- 24/12/2026 · điều phối · quy trình · gọt plan theo lời chủ shop "Sửa theo bản gọt": plan màn hình Đơn hàng 10 việc còn 6, bỏ test giao diện trừ luật quyền và tiền; làn A đi trước một module · chưa code dòng nào.
- 24/12/2026 · làn A · Đơn hàng · việc 1 của plan màn hình (menu) xong trên nhánh `feat/don-hang-menu-2412` · `tsc` sạch, `eslint` sạch, `vitest run src` 865/865 qua; tự xem ở 1512 và 375; 15 đường dẫn cũ đều về `/don`. Chưa có gói ảnh.
- 24/12/2026 · làn A · Đơn hàng · việc 2 của plan màn hình xong · `tsc`, `eslint` sạch; `vitest run src qa` 880/880 qua; xem danh sách ở 1512: không còn tên trạng thái cũ, đơn chờ hãng có dòng chữ nhỏ.
- 24/12/2026 · làn A · Đơn hàng · việc 3 của plan màn hình xong · `tsc`, `eslint` sạch; `vitest run src qa` 880/880 qua; xem Copy đơn ở 1512 trên màn giả. Chưa xem ở 375, chưa bấm thử Hết hàng và hai ô lọc trên màn.
- 24/12/2026 · làn A · Đơn hàng · việc 4 của plan màn hình xong · `tsc`, `eslint` sạch; `vitest run src qa` 880/880 qua; xem ở 1512 và 375: hủy đơn Mới kiểu Hết hàng, xóa đơn Mới và đơn Khách hủy, đơn Đang chuyển trả 422, màn Lịch sử sửa xóa. Khác plan: câu lỗi `order_not_deletable` để trong `DeleteOrder.tsx` vì mã chưa có trong openapi; bản giả cấp sẵn quyền `order.delete`. Chưa thử ngắt mạng lúc xóa.
- 24/12/2026 · làn A · Đơn hàng · việc 5 của plan màn hình xong · test viết trước (`returnNotice`, `returnErrors`) FAIL rồi PASS; `tsc`, `eslint` sạch; `vitest run src qa` 882/882 qua; xem ở 1512: trả 1 trong 2 món của đơn Đang chuyển sinh đơn trả DT, tồn không đổi, đơn gốc giữ nhãn; danh sách Trả hàng có hai đường link. Chưa bấm thử trạng thái Thành công trên màn.
- 24/12/2026 · làn A · Đơn hàng · việc 6 của plan màn hình xong · `tsc`, `eslint` sạch; `vitest run src qa` 882/882 qua; xem lịch trình đường kẻ ở 1512 và 375, popup hành trình đơn Đang chuyển ở 1512. Chưa xem: popup hành trình ở 375, đơn gửi lại lần hai, đơn 0 chặng. Màn hình Đơn hàng xong 6/6 việc, chờ chủ shop chốt.
- 24/12/2026 · làn A · Đơn hàng · kiểm bù trên màn giả, không sửa code · phiếu trả trạng thái Thành công: tồn +1, đơn trả sang Thành công, khoản hoàn ghi đã trả; trả quá số bị chặn; form phiếu trả ở 375; thêm đơn thiếu địa chỉ có câu báo; lưu đơn Hết hàng; lọc mã vận đơn ra 1 đơn; lọc sản phẩm 33/33 khớp API giả; thiếu `order.delete` thì mất mục Xóa (test `orderMenu.test.ts`). Không thử được trên màn giả: hành trình đơn gửi lại lần hai (bản giả sinh trùng mã vận đơn), ngắt mạng lúc Xóa. Hai ca này thử ở bước nối API thật.
- 24/12/2026 · điều phối · Đơn hàng · nhánh màn hình gộp vào `main` · pull request #11, CI xanh.
- 24/12/2026 · điều phối · quy trình · chủ shop chốt: một việc một pull request, agent tự push và sửa tới khi CI xanh, chủ shop gộp; `main` sau gộp chạy CI theo phần đổi · `CLAUDE.md`, pull request #12 (CI xanh, chờ gộp).
- 24/12/2026 · làn B · Đơn hàng · máy chủ PR 1–4 của plan kỹ thuật code xong, thêm theo lời chủ shop: xóa đơn tự đóng yêu cầu còn mở, đơn đã xóa có trạng thái `deleted` riêng với website, danh sách trả tên tỉnh và xã · gộp thành một pull request #13; reviewer cả nhánh ĐẠT; `go build`, `go vet`, lint, oasdiff, jscpd qua ở máy. Test cần database: lượt CI đầu đỏ 2 ca (test dựng dữ liệu trên schema cũ), đã sửa, chờ lượt chạy lại. Chưa làm: website hiểu `deleted` (phải xong trước khi lên production).
- 24/12/2026 · làn A · Đơn hàng · gói bằng chứng phần màn hình còn lại (việc 7 bổ sung, 10, 11; giao-hang việc 1) · đi ba đường của việc 8, các thao tác thêm và các ca lỗi ở 1512 và 375 trên màn giả; ảnh ở `docs/plan/bang-chung/don-hang/`, có mục Chưa kiểm. Sửa 2 lỗi tìm được khi đi ca lỗi, mở chọn món hết hàng, hành trình dùng tên của Nhanh. Kết quả test ghi ở pull request. Chờ chủ shop chốt.
- 25/12/2026 · điều phối · Đơn hàng, Tổng quan, Báo cáo · viết plan chi tiết: Đơn hàng PR 5–13 và nối API; Tổng quan, Báo cáo đủ màn hình và máy chủ; thêm bảng tiến độ 8 module · đối số trên Nhanh (chỉ xem): Lợi nhuận ở Tổng quan không khớp báo cáo Doanh thu nên khóa hai cột Lợi nhuận, %DT theo luật đã chốt; chưa code dòng nào.
- 25/12/2026 · điều phối · Báo cáo · dựng xong 6 việc màn hình bằng dữ liệu giả: trang danh sách, Doanh thu, Trạng thái, Kênh bán và nguồn, Bán chạy, Tồn kho · tự kiểm ở 1512, 768, 375; bấm ô ra đúng số đơn; sửa menu Cột tràn khỏi màn điện thoại; ảnh ở `docs/plan/bang-chung/bao-cao/`. Chưa kiểm: số thật, điện thoại thật, link sản phẩm (màn Sản phẩm chưa gộp). Chờ chủ shop chốt rồi mới nối API.
- 25/12/2026 · điều phối · Phân quyền, Cài đặt, Khuyến mãi · viết plan kỹ thuật màn hình và máy chủ (17 việc màn hình, 14 PR máy chủ, 3 lần nối API) · xem lại trên Nhanh (chỉ xem): tab coupon, tự nhập mã, form phí ship báo khách, Mẫu in; chưa code dòng nào.
- 25/12/2026 · điều phối · Tổng quan · dựng đủ 4 việc màn hình bằng dữ liệu giả trên `feat/tong-quan-man-hinh-2512`; máy chủ TQ-1, TQ-2 đã gộp · bằng chứng từng task ở `ky-thuat/tien-do-cac-module-con-lai.md`. Chờ chủ shop chốt giao diện; nối API còn chờ BC-3 cho khối Bán chạy.
- 25/12/2026 · điều phối · Phân quyền · chủ shop chốt bốn điểm: SĐT và phiếu in đều theo ô phân quyền, mật khẩu từ 12 ký tự, phiên 12 giờ và tối đa 7 ngày · hết câu chờ, PQ-6 và PQ-7 không còn bị chặn.
- 25/12/2026 · điều phối · Tổng quan · chủ shop góp ý: bày lại khối Kênh bán, hiện Lợi nhuận và %DT, nhãn Mới màu xanh dương như Nhanh · commit `02482b82`, vitest 256 test đạt, tự bấm 1512, 768, 375. Chờ chủ shop chốt; thêm TQ-4 cho số lợi nhuận thật.
- 25/12/2026 · điều phối · Tổng quan · **chủ shop chốt giao diện**; nối API thật ở pull request 64 · vitest 900 test đạt, tự bấm 1512, 768, 375. Còn TQ-4 (lợi nhuận), BC-3 (bán chạy), chưa đối số với database thật.
- 25/12/2026 · điều phối · Hộp chat, CTV · viết xong plan kỹ thuật màn hình và máy chủ, chia thành 27 task vào bảng tiến độ · mới đối mã và tài liệu Pancake, chưa gọi API Pancake thật. Gửi tin thật và bật chương trình CTV vẫn cần chủ shop OK riêng.
- 25/12/2026 · điều phối · Tổng quan · TQ-4 lợi nhuận và màn nối API đã gộp (PR #69, #64), CI xanh. Còn Bán chạy (chờ BC-3), đối số thật.
- 26/12/2026 · điều phối · Tổng quan · Bán chạy (BC-3) và khối trên Tổng quan đã gộp (PR #130), CI xanh. Đã nối đủ 6 khối. Còn chạy thử hết luồng với database thật, đối số thật khi CRM deploy.
- 25/12/2026 · Đơn hàng · máy chủ PR 7 (sửa giá bán), PR 8 (địa chỉ mặc định), PR 10 (bán âm) đã gộp (PR #82, #84, #103) · reviewer từng nhánh ĐẠT, CI xanh. Test cần database chỉ chạy trên CI. Chưa nối màn hình; chưa có nhãn `unitPrice` ở lịch trình đơn. Tự gửi hàng (đang tắt mặc định) chưa nhận ra đơn gõ giá thấp: chủ shop để sau.
- 27/12/2026 · Khuyến mãi · **chủ shop chốt giao diện Coupon**; KM-3 và màn nối API đã gộp (PR #120, #145), CI xanh. `TestCouponFlow_ScreenToOrder` đi trọn luồng từ tạo mã tới doanh số. Còn bấm màn với máy chủ thật khi có bản dev; việc 6 đến 9 khóa.
- 27/12/2026 · Khuyến mãi · nghiệm thu màn Coupon với máy chủ và PostgreSQL thật trên GitHub, đạt hết 27 bước ([lượt chạy 52109965838](https://github.com/quyenld37/elimaz-crm/actions/runs/52109965838)). Không phải sửa mã nào. Việc 6 đến 9 khóa.
- 28/12/2026 · Khuyến mãi · nghiệm thu lại Coupon trên bản mới nhất, đạt hết 31 bước ([lượt chạy 52145081841](https://github.com/quyenld37/elimaz-crm/actions/runs/52145081841)), thêm doanh số sau giao, mở lại đơn, hai nhóm có quyền; xem trên trang thật · sửa một lỗi: màn đơn ghi giảm giá sản phẩm thành của mã. Việc 6 đến 9 khóa.
- 28/12/2026 · Khuyến mãi · lưu thử trên trang thật (chủ shop đồng ý): tạo mã, lên đơn có mã, hủy đơn trả lại lượt, tắt mã đều đúng; bấm lại 31 bước trên `cfdbb4009`, đạt hết ([lượt chạy 52203862037](https://github.com/quyenld37/elimaz-crm/actions/runs/52203862037)) · còn điện thoại thật.
- 27/12/2026 · Đơn hàng · máy chủ PR 9 (mở lại đơn), PR 6 (đơn trả), PR 12 (phiếu trả), PR 13 (bốn việc nhỏ) và nối API đợt 2 · reviewer từng nhánh ĐẠT; bỏ phần tạm của Đơn hàng ở `pendingApi.ts`, còn lại là của Phân quyền (PQ-5, PQ-6). Chạy trọn luồng với máy chủ và PostgreSQL thật trên GitHub, hãng giả: 25/25 bước đạt ([lượt chạy 52121890505](https://github.com/quyenld37/elimaz-crm/actions/runs/52121890505)); tìm ra và sửa hai lỗi, #185 (gửi hãng luôn bị chặn) và #187 (chi tiết đơn sai trạng thái sau khi gửi). Còn: PR 11 chờ gọi API SPX thật; chủ shop chốt giao diện phần còn lại. Cột Phí trả hàng của Báo cáo Doanh thu mở khóa được.
- 27/12/2026 · điều phối · Website · chủ shop mở khóa: quản lý nhiều website, làm ELIMAZ trước; viết lại `website.md` (bản 2) và plan kỹ thuật, 13 task · mới đối mã, chưa chạy thử. **Chủ shop duyệt bản 2, dặn chưa làm; chờ chủ shop báo.**
- 27/12/2026 · Đơn hàng · **chủ shop chốt giao diện phần còn lại** (mở lại đơn, đơn trả, Trả hàng, Lịch sử sửa xóa), xem trên bản dữ liệu giả · sửa màn Trả hàng: màn hẹp không mất cột Sản phẩm, tên và SKU hiện đủ (PR #193). Còn PR 11 chờ gọi API SPX thật. Lên máy chủ dev 27/12 lúc 22:53 (`5ee9d4384`): CI đầy đủ xanh, diễn tập migration trên bản sao đạt; kiểm chỉ đọc: 66/66 đơn có nhãn chi tiết khớp danh sách, chưa bấm thử trên trang thật.
- 28/12/2026 · Đơn hàng · nghiệm thu trên máy chủ thật, tài khoản chủ · đạt trừ gửi hãng (chưa đơn mới nào gửi được, địa giới chưa ghép mã hãng, chờ PR #219); sửa 3 lỗi màn hình: SĐT +84 sai đầu số, Enter không chọn gợi ý, gõ nhanh rồi Enter chọn nhầm món; tsc, eslint sạch, vitest vùng bị đụng 368/368 đạt. Sửa chưa lên máy chủ. Bản ghi: `bang-chung/don-hang/README.md`.
- 28/12/2026 · Đơn hàng · PR 11 (SPX) đã gộp (PR #221), lên máy chủ 03:10 cùng bản `cec48dc58` · thử bằng một đơn rồi xóa: giá SPX khi chưa lưu, lấy phí theo hãng, nhớ lựa chọn, sửa, hủy, mở lại đều đạt; 31/34 tỉnh có giá, SPX từ chối Quảng Ninh, Bắc Ninh, Đồng Nai. Chưa gửi đơn nào sang SPX. Bản ghi: `bang-chung/don-hang/README.md`.
- 28/12/2026 · CTV · 5 luật chống gian lận (PR #222, #227, #232), màn hình nối API thật (PR #234), chặn chi cho CTV tạm dừng (PR #235) đã gộp · nghiệm thu với máy chủ, database thật trên CI, dữ liệu giả: 100/100 bước, https://github.com/quyenld37/elimaz-crm/actions/runs/52169286572. Chưa bật chương trình; chờ chủ shop chốt giao diện, duyệt quy tắc, điều khoản, thuế.
- 28/12/2026 · Đơn hàng · gửi một đơn giả sang SPX bản thử, xem mã chia trên phiếu, báo hủy · đạt; đủ 34/34 tỉnh có giá. Chưa kiểm: tài khoản SPX chạy thật, hành trình giao hàng thật, in ra giấy. Bản ghi: `bang-chung/don-hang/README.md`.
- 28/12/2026 · Tổng quan · nghiệm thu trên máy chủ dev, tài khoản chủ, chỉ xem · 6 khối khớp số; sửa một lỗi: đơn khách trả ở Đơn mới hiện như đơn bán, nay ghi "Khách trả" và số tiền trả lại. Bản sửa chưa lên máy chủ.
- 28/12/2026 · CTV · **chủ shop chốt giao diện**
- 28/12/2026 · Đơn hàng · sửa lỗi mất khoản hoàn tiền khách (đơn đổi hủy, đơn rẻ đi, hãng giao hỏng); thêm thẻ và danh sách Cần hoàn khách (`don-hang.md` 7h). Chưa deploy
- 28/12/2026 · điều phối · Tiến độ · chủ shop duyệt gộp về một bảng tổng ở tệp này; sửa số lệch của Website, Đơn hàng, Kho hàng, Khách hàng, Cài đặt, Phân quyền, Hộp chat, CTV · đếm lại từ từng dòng task và pull request đã gộp.
- 28/12/2026 · điều phối · Đơn hàng, Sản phẩm, Khuyến mãi · chủ shop duyệt mở khóa 8 mục (pull request 268); viết bước code: 8 việc màn hình, 6 PR máy chủ · mới đối mã, chưa code dòng nào.
- 28/12/2026 · Khuyến mãi · KM-4: chiến dịch có Nơi áp, chọn danh mục cha thì tính cả danh mục con (web, giỏ hàng, banner cùng một luật), xem trước báo số sản phẩm trùng chiến dịch khác · chưa có màn hình, chưa deploy.
- 28/12/2026 · Tổng quan · nghiệm thu lại trên máy chủ dev sau khi PR #252 lên (20:54) · đạt. Tạo một đơn và phiếu trả thử: Đơn mới ghi "Khách trả", −379.000đ; doanh thu, lợi nhuận, số đơn đổi đúng, đơn trả không bị cộng vào. 15 đơn trong ngày cộng tay khớp 8.279.000đ. Cửa hàng, Cột, cách xem biểu đồ đạt; 375, 768 không tràn. Đơn và khách thử đã xóa; ở lại đơn trả đã hủy DH29235646 (phiếu TH0000018), vì đơn trả không xóa riêng được. Chưa kiểm: điện thoại thật.
- 29/12/2026 · Khuyến mãi · KM-5: đơn nhân viên lên và đơn chốt live lấy giá chiến dịch có Nơi áp "Mọi đơn", không cần quyền giảm giá; lệch giá thì báo giá mới, không tạo đơn; sửa đơn giữ giá đã chốt với khách (ADR-56) · form đơn chưa nối, chưa deploy.
- 28/12/2026 · Khuyến mãi · KM-6: mã sinh nhật phát mới dùng được cả ở đơn nhân viên lên, đúng khách mới dùng được; mã đã phát trước đó vẫn chỉ dùng trên web. Chưa deploy.
- 29/12/2026 · Khuyến mãi · **chủ shop chốt giao diện** Chiến dịch giảm giá, Quà sinh nhật, Flash sale và giá chiến dịch ở form đơn; bốn màn gọi API theo hợp đồng thật, mã lỗi và quyền đã đối với máy chủ · vitest cả bộ 1912 test đạt; chưa deploy, chưa nghiệm thu trang thật.
- 29/12/2026 · Khuyến mãi · nghiệm thu trang thật (bản `844eb00c0`) đạt: chiến dịch theo danh mục cha giảm đúng ở form đơn, trang sản phẩm và giỏ web, tạm dừng hay hết giờ thì giá về cũ ở form đơn; quà sinh nhật bấm hai lần chỉ tạo một mã, khách khác dùng bị chặn, hủy đơn trả lại lượt; flash sale báo thiếu hàng, giữ tồn, thêm suất, đóng sớm trả tồn. Đã dọn dữ liệu thử. Sửa hai lỗi nhỏ: lịch không đóng khi bấm lại ngày đang chọn, danh sách gợi ý kẹt mở · chưa thử: mua flash trên website, tin sinh nhật tự gửi từ website.
- 29/12/2026 · Khuyến mãi · thử nốt hai phần ở website trên trang thật, đạt: mua flash sale (6 khách giành 2 suất cuối, đúng 2 người được; khách đã mua không mua thêm; quá 10 phút không điền địa chỉ thì suất trả lại đợt; đơn vào CRM đúng tiền), web tự gửi mail mã sinh nhật rồi báo CRM "đã trao", mã tự áp ở trang đặt hàng, link hủy nhận tin chạy. Web thử bật `FLASH_SALE_ENABLED`, `PROMO_VOUCHER_ENABLED`; `BIRTHDAY_SCHEDULER` để tắt: chủ shop chốt nhân viên xem khách rồi mới gửi mã. Lỗi tìm ra: khách mới mua flash giữ tên "Khách website" (PR 318, đã deploy bản `657b03781`, thử lại trên trang thật đạt); web báo sai ngày gửi quà (phiên web sửa). Đã dọn dữ liệu thử · chưa thử: gửi qua Zalo.
- 29/12/2026 · Đơn hàng · nghiệm thu trang thật bốn màn mở khóa 28/12 (Yêu cầu về đơn, Đặt cọc, Cần gọi lại, Chuyển chậm): đạt; hai lỗi đã sửa, đã lên (PR #322, bản `657b03781`) · chưa thử: quyền CSKH, yêu cầu Trả hàng, ảnh đính kèm, giao lại qua SPX. Chờ chủ shop chốt giao diện.
- 29/12/2026 · Đơn hàng · **chủ shop chốt giao diện** Yêu cầu về đơn, Đặt cọc và Chuyển khoản, Cần gọi lại, Chuyển chậm, hai nút "Hãng đã đổi", "Hãng không đổi" · thử thêm trên trang thật: khách gửi ảnh từ web, CRM hiện và mở được ảnh. Còn: quyền CSKH, giao lại qua SPX.
- 30/12/2026 · điều phối · Kênh bán · chủ shop bảo viết plan POS và Sàn giống Nhanh; xem lại Nhanh (chỉ xem), viết `luong-nhanh/kenh-ban.md` và `kenh-ban.md` bản 2: 9 việc bán tại quầy, 7 việc sàn, 7 câu chờ chủ shop · chưa code dòng nào; chưa xem được hóa đơn in, form trả tại quầy, màn sàn có dữ liệu. **Chờ chủ shop duyệt.**
- 30/12/2026 · điều phối · Tích điểm, Đối soát COD · chủ shop chốt nội dung ("Chốt, viết plan"); xem Nhanh (chỉ xem), viết `tich-diem.md` bản 1 (10 việc) và `tien-cod.md` bản 2 (9 việc, mở khóa, chuyển vào menu Đơn hàng) · bản chốt: pull request #345 đã gộp; hai plan chờ chủ shop duyệt, chưa code dòng nào.
- 30/12/2026 · điều phối · Tích điểm, Đối soát COD · chủ shop bảo viết luôn plan kỹ thuật; khảo sát mã (pricing, coupon, sự kiện đơn, stats khách, hoa hồng, báo cáo, bảng kê COD), viết `ky-thuat/tich-diem-may-chu.md` (TD-1 đến TD-6) và `ky-thuat/doi-soat-may-chu.md` (DS-1 đến DS-4); sửa plan module mấy chỗ khác mã thật; thêm bảng task vào `tien-do-cac-module-con-lai.md` · chờ chủ shop duyệt, chưa code dòng nào.
- 30/12/2026 · điều phối · Hóa đơn điện tử · chủ shop bảo rà Nhanh rồi làm giống Nhanh; xem Nhanh (chỉ xem), viết `luong-nhanh/hoa-don-dien-tu.md` và plan `hoa-don-dien-tu.md` bản 1: 13 việc làm, 2 việc khóa, 6 câu chờ chủ shop; chủ shop chốt hộ kinh doanh, chưa chọn hãng nên chạy với hãng giả · chưa code dòng nào; chưa gọi API hãng nào. **Chờ chủ shop duyệt.**
- 30/12/2026 · điều phối · Kênh bán · **chủ shop duyệt plan bản 2 và 7 câu theo đề xuất** ("Duyệt theo đề xuất"): hóa đơn quầy là đơn kênh Cửa hàng, không bán âm, giấy 80 mm, chung kho, không hoa hồng CTV, Shopee và TikTok Shop trước · bắt đầu dựng màn Phần A bằng dữ liệu giả.
- 30/12/2026 · làn A · Kênh bán · A1 (menu Cửa hàng, mở Bán lẻ) và A2 (màn Bán lẻ) dựng xong bằng dữ liệu giả · `tsc`, `eslint` sạch; tự bấm ở 1512, 768, 375: mở ca, quét mã, món hết hàng, mã giảm giá, đưa thiếu, lưu. Quyền tạm dùng `order.create`; API bán và ca là đề xuất ở `screens/quay/pendingApi.ts`. Chưa kiểm: máy quét thật, phím F trên trình duyệt thật, mất mạng trên màn, hai hóa đơn mở cùng lúc trên màn. Chờ chủ shop chốt.
- 30/12/2026 · làn A · Kênh bán · **chủ shop chốt giao diện A1, A2** ("Chốt, làm tiếp") · thêm sau khi rà bảo mật: khóa chống ghi trùng theo từng hóa đơn, khóa ô chiết khấu khi thiếu `order.discount`, hóa đơn dở gắn với người đăng nhập và xóa khi đăng xuất; `vitest run src/screens/quay src/app src/shell qa` 291/291. Làm tiếp A3 đến A6.
- 30/12/2026 · làn A · Kênh bán · A3 (danh sách, chi tiết hóa đơn), A4 (Tìm hóa đơn), A5 (trả, đổi hàng tại quầy), A6 (chi phí khác, kết ca, lịch sử, Báo cáo kết ca) dựng xong bằng dữ liệu giả · `tsc`, `eslint` sạch, `vitest run src/screens/quay src/app src/shell qa src/screens/reports` 428/428, `make jscpd` 0 đoạn trùng; tự bấm ở 1512, 375: lưu hóa đơn, thêm chi phí, số Kết ca cộng tay khớp, trả quá số bị chặn, lưu phiếu trả, đổi hàng có dòng Trừ tiền trả hàng. Danh sách hóa đơn đọc API đề xuất `GET /pos/sales` (danh sách đơn sẵn có thiếu dòng món, hình thức thanh toán). Chưa kiểm trên màn: lưu Kết ca, ca hôm trước chưa kết, trả hết, tài khoản thiếu quyền. Chờ chủ shop chốt.
- 30/12/2026 · làn A · Kênh bán · **chủ shop chốt giao diện A3 đến A6** ("Chốt, làm tiếp") · làm tiếp A7 (in hóa đơn), A8.
- 30/12/2026 · làn A · Kênh bán · A7 (mẫu Hóa đơn bán lẻ 80 mm, In lại, tự in sau khi lưu) và A8 (kênh Cửa hàng ở Tổng quan và bộ lọc Báo cáo, kiểu phiếu kho Trả hàng hiện kèm khóa, hóa đơn quầy trong lịch sử mua của khách giả) dựng xong · `tsc`, `eslint` sạch, `vitest` 856/856 trên các thư mục đã sửa, `make jscpd` 0 đoạn trùng; tự xem bản in hóa đơn 15 món ở 1512, tổng trên giấy cộng tay khớp. Chưa kiểm: in ra giấy thật, hộp in khi tự in sau lưu. Chờ máy chủ (A9): loại mẫu in `hoadon` để sửa và lưu mẫu, kênh `store` trong báo cáo, kiểu phiếu kho Bán lẻ và Trả hàng, số mua của khách. Chờ chủ shop chốt, kể cả câu quy định đổi trả và lời cảm ơn trên hóa đơn.
- 30/12/2026 · màn hình · Hóa đơn điện tử, việc 1 đến 9 · chủ shop duyệt plan ("Duyệt, dựng màn"); dựng màn bằng dữ liệu giả: trang ba tab Cài đặt, Sản phẩm, Hóa đơn; hai mục menu đơn, dòng hóa đơn ở chi tiết đơn, hộp Xuất hóa đơn ở form thêm đơn; chỉ có ở `dev:gia`, trang thật giữ ổ khóa · tsc, eslint sạch; vitest `src/screens/don src/app src/shared` 403 đạt; tự xem 1512 và 375, phát hành 4 nháp trên dữ liệu giả đạt. **Chờ chủ shop chốt giao diện.**
- 30/12/2026 · làn A · Kênh bán · **chủ shop chốt giao diện A7, A8** ("Chốt, làm tiếp"), giữ hai câu trên hóa đơn và không in SĐT khách · viết plan kỹ thuật A9 `ky-thuat/kenh-ban-quay-may-chu.md`: module `pos` mới, hóa đơn quầy là đơn kênh `store` đi thẳng tới `delivered` trong một transaction, 5 pull request máy chủ (Q-1 đến Q-5), nối màn (Q-6), chạy thử trang thật (Q-7) · chưa code dòng máy chủ nào.
- 30/12/2026 · màn hình · Hóa đơn điện tử · **chủ shop chốt giao diện việc 1 đến 9** ("t chốt giao diện rồi nhé"); pull request #361 đã gộp · làm tiếp phần máy chủ: việc 12, rồi 10, 11, 13.
- 30/12/2026 · điều phối · Hóa đơn điện tử · khảo sát mã (sự kiện đơn, `commands`, hãng giả vận chuyển, quyền, phiếu trả), viết `ky-thuat/hoa-don-dien-tu-may-chu.md` bản 1: HD-1 đến HD-7 · chưa code dòng máy chủ nào; bắt đầu HD-1.
- 30/12/2026 · điều phối · Thanh toán trực tuyến · chủ shop chốt VietQR tự xác nhận, duyệt nội dung và plan module (pull request 383, 384) · soát mã, viết `ky-thuat/thanh-toan-truc-tuyen-may-chu.md` (TT-0 đến TT-8) và `thanh-toan-truc-tuyen-man-hinh.md` · chưa code dòng nào; chờ chủ shop duyệt plan kỹ thuật và bốn điểm khác plan module.
- 30/12/2026 · điều phối · Thanh toán trực tuyến · **chủ shop duyệt plan kỹ thuật và bốn điểm khác plan module** ("Duyệt, dựng màn"), sau khi xem mockup luồng (pull request 386) · bắt đầu Màn 1, nhánh `feat/thanh-toan-truc-tuyen-man`.
- 30/12/2026 · điều phối · Thanh toán trực tuyến · **chủ shop chốt giao diện sáu màn Phần A** ("Chốt giao diện"), pull request 395 · bắt đầu máy chủ TT-1.
- 30/12/2026 · làn A · Kênh bán · Q-6: các màn quầy gọi API thật, bỏ `pendingApi.ts` · quyền `pos.sell`, `pos.return`, `pos.shift`; sửa và lưu được mẫu Hóa đơn bán lẻ; Kho lọc được kiểu Bán lẻ, Trả hàng · nhánh `feat/kenh-ban-q6-noi-man`; tự bấm trọn luồng trên bản giả, số Kết ca cộng tay khớp · chưa thử với máy chủ thật, chưa in ra giấy.
- 31/12/2026 · điều phối · Kênh bán · Q-6 gộp (pull request 400); chủ shop "Đồng ý deploy": bản `64e9737e5` lên trang thật 10:06, chạy thử trọn luồng quầy đạt (mở ca, 3 hóa đơn, 1 phiếu trả, đổi hàng, chi phí, kết ca 780.000đ chênh 0)
- 01/01/2027 · điều phối · Cập nhật bảng tổng theo mã và trang thật · đối chiếu tên các pull request đã gộp 294 đến 472 với plan module và ghi chú nghiệm thu; bản trên trang thật `b0fc6d4ec` · chưa ghi nhận: nghiệm thu trọn luồng Khách hàng, chốt màn Website, chốt màn Tích điểm và Nhật ký thao tác, thử bằng tài khoản bán hàng và kho.
