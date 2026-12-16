# Yêu cầu chức năng — Chăm sóc khách (mục 6) và Hướng dẫn sử dụng (mục 5)

Nguồn: tin nhắn chủ shop 16/12/2026 (mục 5, 6 trong 11 việc giao diện CRM) và câu trả lời 6 câu hỏi cùng ngày.
Mockup: `docs/mockups/ux-1612/` (`khach`, `huong-dan`). Việc **lớn** (tiền, gửi tin cho khách, tích hợp Pancake):
phỏng vấn → đặc tả → gọi API thật → chia phần. Chủ shop OK từng phần rồi mới code.

## Chủ shop đã trả lời (16/12)

1. Nhóm khách (VIP, nhóm A, B…) phải **tự cấu hình và tự phân loại** được.
2. Mã tặng nhóm: **mỗi khách một mã riêng**.
3. Mức giảm mặc định theo từng nhóm: **OK**.
4. Gửi mã: **gửi tự động**, qua Pancake.
5. Việc chăm sóc hằng ngày: tìm hiểu các hãng lớn đang làm thế nào; **module quan trọng**.
6. Hướng dẫn: OK với 8 màn, **thêm màn Báo cáo** và mọi màn khó.

## Các hãng lớn chăm sóc khách thế nào (tìm 16/12, nguồn cuối mục)

Nguồn chủ yếu là blog của các nền tảng (Klaviyo, Shopify, Brevo, Omnisend), nên con số chỉ để tham khảo, không phải số
đã kiểm chứng. Điểm chung:

- **Theo hành trình khách, không gửi đồng loạt.** Mỗi mốc (vừa mua, đã nhận hàng, sắp thành khách quen, lâu chưa quay lại,
  sinh nhật) có một kịch bản: chờ bao lâu, nhắn gì, khi nào thì dừng.
- **Sau mua là mốc giá trị nhất, hay bị bỏ quên nhất:** cảm ơn trong 48 giờ; hỏi đã nhận hàng, gợi ý phối đồ, cách giữ
  đồ; mời đánh giá sau khi hết hạn đổi trả, để không gợi ý đổi trả. Mục tiêu là đơn thứ hai.
- **Kéo khách quay lại theo nhịp mua của chính shop**, không theo con số cứng 60 hay 90 ngày. Ví dụ: chưa mua quá 2 lần
  khoảng cách mua trung bình của khách đó. Gửi 2–5 lần, mỗi lần cách 5–7 ngày; khách mua thì dừng ngay.
- **VIP chọn theo tổng chi, số lần mua, độ gắn bó;** có quyền lợi riêng (xem hàng mới trước, ưu đãi lớn hơn) và được
  nhân viên chăm 1–1, không nhận tin hàng loạt. Hạng lên xuống tự động.
- **Thời trang thêm "hàng về lại đúng size":** khách hỏi size đã hết thì báo ngay khi có hàng (Klaviyo coi đây là
  luồng nên làm trước).
- **Canifa** (qua chương trình liên kết ngân hàng): hạng thẻ Silver / Gold / Diamond giảm 5–15% hàng nguyên giá, voucher
  tháng sinh nhật, hạng có hạn 1 năm. Không tìm được tài liệu công khai về CRM nội bộ của Canifa hay IVY moda.

Nguồn: [Klaviyo CRM bán lẻ](https://www.klaviyo.com/platform/crm-retail) ·
[Brevo: tự động hóa cho thời trang](https://www.brevo.com/blog/fashion-email-marketing-automations/) ·
[Shopify: kéo khách quay lại](https://shopify.com/enterprise/running-winback-campaigns) ·
[Omnisend: khách VIP](https://www.omnisend.com/blog/vip-customers/) ·
[Retainful: giữ chân khách](https://www.retainful.com/blog/customer-retention-strategies) ·
[Attribuly: chuỗi tin kéo khách quay lại](https://blog2.attribuly.com/winback-email-best-practices-jewelry-luxury-accessories/) ·
[Klaviyo: phân nhóm khách đồ cao cấp](https://www.klaviyo.com/blog/luxury-ecommerce-segmentation) ·
[Fudge: các luồng Klaviyo cho thời trang](https://www.fudge.ai/guides/klaviyo-flows-fashion/) ·
[VPBank × Canifa](https://www.vpbank.com.vn/uu-dai/retail/other-promotion-category/maf-ctkm-canifa).

## Đề xuất: module "Chăm sóc khách"

**Đã có sẵn trong CRM, dùng lại (không làm mới):**

- Nhãn tự gắn theo quy tắc: số đơn, số đơn đã giao, số đơn hoàn, tổng chi, số ngày chưa mua, tỷ lệ hoàn; tối đa 10 điều
  kiện mỗi nhãn. **Nhóm VIP, A, B… là các nhãn này**, chủ shop tự đặt tên và điều kiện (đáp câu 1).
- "Tạo mã riêng hàng loạt" (mỗi khách một mã), Quà sinh nhật tự tạo mã, dòng thời gian khách, hộp chat qua Pancake.

**Làm mới, chia 4 phần (mỗi phần OK riêng):**

| Phần | Làm gì | Ước công |
|---|---|---|
| A. Nhóm khách | Màn Khách: thẻ các nhóm (nhãn có quy tắc) với số khách, % doanh số, nút làm ngay; "Cài đặt nhóm" sửa điều kiện ngay trên màn | 1–2 ngày |
| B. Tặng mã theo nhóm | Mỗi nhóm có mức giảm mặc định; bấm "Tặng mã" → hộp xác nhận số khách → tạo mã riêng mỗi khách, bỏ qua khách đã có mã còn hạn | 2–3 ngày (vùng tiền) |
| C. Kịch bản chăm sóc + việc hằng ngày | Kịch bản bật/tắt được (bảng dưới); mỗi ngày CRM tạo việc cho nhân viên phụ trách; nhân viên ghi kết quả (đã gọi, không nghe máy, hẹn lại, khách mua); báo cáo tỷ lệ quay lại theo kịch bản | 4–5 ngày |
| D. Gửi tự động qua Pancake | Bước của kịch bản có thể "gửi tin tự động" kèm mã; trước khi thiết kế phải gọi API gửi tin của Pancake thật một lần | ước 3–5 ngày, chưa đo |

**Kịch bản mặc định đề xuất** (chủ shop sửa số):

| # | Kịch bản | Khi nào | Làm gì | Dừng khi |
|---|---|---|---|---|
| K1 | Cảm ơn sau mua | Đơn giao thành công, ngay hôm đó | Tin cảm ơn + cách giữ đồ | — |
| K2 | Hỏi thăm sau nhận | 3 ngày sau giao | Việc cho nhân viên: hỏi vừa size không, có cần đổi | Khách đã nhắn trước |
| K3 | Mời mua lần 2 | Khách mới, 30 ngày chưa mua lại | Tin + mã lần 2 (mức của nhóm "Khách mới") | Khách mua |
| K4 | Kéo khách quay lại | Chưa mua quá 2 lần khoảng mua trung bình (tối thiểu 45 ngày) | 2 tin cách 7 ngày, lần 2 kèm mã | Khách mua hoặc nhắn |
| K5 | VIP lâu chưa mua | Nhóm VIP, như K4 | Việc gọi 1–1 cho nhân viên (không gửi tin hàng loạt) | Khách mua |
| K6 | Sinh nhật | Đã có (Quà sinh nhật) | Giữ nguyên; VIP có mức quà riêng | — |
| K7 | Hàng về đúng size | Khách hỏi size đã hết (ghi trong chat), hàng nhập về | Tin báo có hàng | Đã báo |
| K8 | Sau đơn hoàn | Đơn hoàn của khách đã mua ≥ 2 đơn | Việc gọi hỏi lý do | Đã gọi |

## Chủ shop trả lời lượt 2 (16/12)

1. Gửi tự động là chăm sóc, không phải spam liên tục → vẫn muốn gửi tự động. **Agent soát lại chính sách Meta (trang
   chính sách cập nhật 28/09/2026):** trong 24 giờ sau tin cuối của khách được gửi cả nội dung khuyến mãi; quá 24 giờ chỉ
   được gửi bằng message tag, và tag **cấm** nội dung khuyến mãi (ưu đãi, mã giảm giá), không phụ thuộc gửi ít hay nhiều;
   dùng sai có thể bị hạn chế quyền nhắn tin của trang. Các tag sau mua (POST_PURCHASE_UPDATE…) bị bỏ từ 27/04/2026.
   Ngoài 24 giờ, Meta chỉ cho gửi khuyến mãi qua Sponsored Messages (trả tiền) hoặc One-Time Notification / Marketing
   Messages (khách bấm đồng ý nhận trước). Nguồn: [chính sách Messenger](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy),
   [Send API](https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages),
   [Marketing Messages FAQ](https://developers.facebook.com/documentation/business-messaging/messenger-platform/marketing-messages-on-messenger/faq).
   → Đề xuất giữ: tin hỏi thăm không có mã (K1, K2) gửi tự động được khi còn khung; tin có mã ngoài 24 giờ chuyển thành
   việc cho nhân viên, hoặc dùng Marketing Messages khi khách đã đồng ý nhận. Chờ chủ shop chốt.
2. Việc chăm sóc **không có bước nhận việc**: CRM chỉ 1–2 người dùng, ai vào thấy việc hay tin của khách thì chủ động
   xử lý; việc xong ghi tên người làm.
3. Số tin chăm sóc tối đa mỗi khách mỗi tuần: **cài đặt được** (mặc định 2).
4. Thứ tự A → B → C → D: **OK**. Gửi tự động qua **trang Facebook và Zalo OA** của shop (nối qua Pancake), không dùng nick
   cá nhân.

## Lượt 3 (16/12)

- Chủ shop hỏi lại câu 1 ("nhắn đến Messenger là được mà"). Agent giữ ý, kèm nguồn Meta ở trên: nhắn được, nhưng quá 24
  giờ thì tin có mã giảm giá phải đi đường Marketing Messages (khách đồng ý nhận) hoặc tin trả tiền. Phần D thiết kế
  theo đó; chủ shop chưa chốt.
- Zalo OA: luật gửi tin chủ động cho người theo dõi (tin tư vấn, ZNS) phải kiểm bằng tài liệu Zalo và gọi thử API thật
  trước khi thiết kế phần D.

## Hướng dẫn sử dụng (mục 5) — chủ shop OK 16/12

Nút "? Hướng dẫn" mở khung bên phải (điện thoại tràn màn), nội dung viết trong mã cùng màn. Danh sách màn (12):

- 8 màn đã chốt: Đơn, Lên đơn, Giao hàng, Tồn kho, Phiếu kho, Kiểm kho, Mã giảm giá, Quà sinh nhật.
- Thêm Báo cáo (chủ shop yêu cầu).
- Thêm 3 màn khó: Đóng gói (quét, in nhãn); Tiền COD (đối soát, chênh lệch); Nhận hàng hoàn.

Ước 1,5 ngày công; mình viết nháp nội dung, chủ shop duyệt.

## Các ca (thành test)

| # | Loại | Tình huống (có số thật) | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Nhóm "VIP" (nhãn: tổng chi ≥ 5tr trong… , ≥ 3 đơn giao) có 48 khách; bấm "Tặng mã", mức mặc định 10% tối đa 100.000 ₫, hạn 14 ngày | Hộp xác nhận ghi 48 khách; xác nhận → 48 mã riêng gắn SĐT từng khách |
| 2 | Khó | 3 trong 48 khách đã có mã của đợt trước còn hạn | Tạo 45 mã; báo "3 khách đã có mã còn hạn, bỏ qua" |
| 3 | Khó | Khách đã hủy nhận tin | Vẫn tạo mã, không gửi tin; ghi lý do trên dòng việc |
| 4 | Lỗi / bị chặn | Nhân viên không có quyền `promotion.manage` | Nút "Tặng mã" tắt, lý do "Bạn chỉ có quyền xem khuyến mãi" |
| 5 | Thường | Khách mua đơn đầu, giao 10/12; không mua thêm tới 09/01 | 09/01 có việc K3 (hoặc tin tự động nếu trong khung cho phép) |
| 6 | Khó | K4 đã gửi tin 1; khách mua trước tin 2 | Không gửi tin 2; kịch bản ghi "khách mua lại" |
| 7 | Thường | Đổi điều kiện nhóm VIP từ ≥ 5tr thành ≥ 4tr | Số khách nhóm cập nhật; khách mới vào nhóm có nhãn VIP |
| 8 | Thường | Nhân viên mới mở Phiếu kho, bấm "? Hướng dẫn" | Khung bên phải mở bước "Nhập hàng mới"; không rời trang, đóng bằng ✕ hoặc Esc |

**Không làm:** điểm thưởng tích lũy; app khách hàng; video hướng dẫn.

**Chủ shop duyệt:** thứ tự A → B → C → D OK 16/12; phần D chờ chốt câu 1 và câu 4 ở mục lượt 2

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn (một lần / mỗi lần; ước ghi "ước") | Cách khác |
|---|---|---|---|---|---|
| 16/12 | Mã tặng nhóm là mã riêng mỗi khách (chủ shop chốt) | Không ai chia sẻ mã; biết ai đã dùng | Mỗi khách một tin riêng | Dùng lại "Tạo mã riêng hàng loạt" (ước 2–3 ngày) / không tốn thêm | Mã chung: nhanh hơn, nhưng mã lan ra ngoài nhóm |
| 16/12 | (đề xuất) Nhóm khách = nhãn tự gắn theo quy tắc đã có | Chủ shop tự cấu hình được ngay, không thêm bảng mới | Điều kiện chỉ gồm 6 trường đang có (số đơn, tổng chi, số ngày chưa mua…) | Ước 1–2 ngày (màn) / 0 | Bảng nhóm riêng: linh hoạt hơn, thêm 2–3 ngày và trùng với nhãn |
| 16/12 | (đề xuất) Gửi tự động chỉ trong khung kênh cho phép, ngoài khung thành việc cho nhân viên | Không bị khóa trang Facebook | Một phần tin vẫn phải gửi tay | Ước thêm 0,5 ngày trong phần D | Gửi hết tự động: nhanh hơn, rủi ro khóa trang |
| 16/12 | (đề xuất) Hướng dẫn viết trong mã cùng màn | Không cần máy chủ, đổi cùng màn | Sửa nội dung phải ra bản mới | Ước 1,5 ngày / 0 | Trang hướng dẫn riêng: rời màn đang làm, dễ cũ |

## Kết quả

(chưa làm)
