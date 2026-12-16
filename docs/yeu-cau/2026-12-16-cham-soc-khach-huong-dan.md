# Yêu cầu chức năng — Chăm sóc khách theo nhóm (mục 6) và Hướng dẫn sử dụng (mục 5)

Nguồn: tin nhắn chủ shop 16/12/2026, mục 5 và 6 trong danh sách 11 việc giao diện CRM. Mockup: `docs/mockups/ux-1612/`
(`khach`, `huong-dan`). Việc vừa (chạm mã giảm giá, tức là tiền): chủ shop trả lời câu hỏi và OK rồi mới code.

## Phần chủ shop điền

**Mục tiêu:** nhân viên thấy ngay khách nào cần chăm sóc hôm nay, và tặng mã cho cả một nhóm khách (VIP, lâu không mua,
tiềm năng) trong vài lần bấm. Nhân viên mới tự học cách dùng từng màn mà không cần hỏi.

**Ai dùng, ở màn nào:** nhân viên bán hàng, chủ shop · màn Khách hàng, hồ sơ khách, Mã giảm giá · nút "? Hướng dẫn"
trên 8 màn hay dùng.

**Các ca** (agent điền nháp, chủ shop sửa số cho đúng):

| # | Loại | Tình huống (có số thật) | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Nhóm "Mua nhiều" có 48 khách; bấm "Tặng mã" trên thẻ nhóm, chọn giảm 10%, tối đa 100.000 ₫, hạn 14 ngày | Tạo 48 mã riêng (mỗi khách một mã, gắn SĐT khách), hiện danh sách để chép tin hoặc gửi |
| 2 | Thường | Khách A sinh nhật hôm nay, thuộc nhóm "Mua nhiều" | Ô "Việc chăm sóc hôm nay" có dòng "Gọi chúc sinh nhật A"; bấm "Đã chăm sóc" thì dòng biến mất, ghi vào dòng thời gian của khách |
| 3 | Khó | 3 trong 48 khách đã có mã của đợt tặng trước còn hạn | Không tạo mã thứ hai cho 3 khách đó; báo "3 khách đã có mã còn hạn, bỏ qua" |
| 4 | Khó | Khách đã hủy nhận tin (như khách hủy nhận quà sinh nhật) | Vẫn tạo được mã, nhưng không vào danh sách gửi tin; ghi rõ lý do |
| 5 | Lỗi / bị chặn | Nhân viên không có quyền `promotion.manage` bấm "Tặng mã" | Nút tắt kèm lý do "Bạn chỉ có quyền xem khuyến mãi" |
| 6 | Thường | Nhân viên mới mở Phiếu kho, bấm "? Hướng dẫn" | Khung bên phải mở các bước "Nhập hàng mới"; không rời trang, đóng bằng ✕ hoặc Esc |

**Không làm:** gửi tin hàng loạt tự động qua Zalo/Facebook (cần Pancake, việc khác); điểm thưởng, hạng thành viên kiểu
tích điểm; video hướng dẫn.

## Phần agent điền, chủ shop duyệt trước khi code

**Câu hỏi cho chủ shop** (chưa trả lời thì chưa code):

1. **Nhóm VIP:** CRM đang có 5 nhóm tự chia: Phổ thông, Mua thường xuyên, Mua nhiều, Lâu không mua, Tiềm năng. Dùng
   luôn "Mua nhiều" làm VIP (đổi tên thành VIP), hay thêm một nhóm VIP riêng? Ngưỡng VIP: chi từ bao nhiêu tiền trong
   bao lâu?
2. **Mã tặng nhóm:** mỗi khách một mã riêng (dùng "Tạo mã riêng hàng loạt" đã có, chống chia sẻ mã), hay một mã chung
   cho cả nhóm (dễ chép hơn, nhưng ai cũng dùng được)? Mình đề xuất mã riêng.
3. **Mức giảm mặc định từng nhóm** (để bấm một lần là xong): ví dụ VIP 10% tối đa 100k, Lâu không mua 50k đơn từ 300k,
   Tiềm năng 30k đơn đầu. Anh/chị cho số.
4. **Gửi mã thế nào:** giai đoạn này chỉ "Chép tin" và "Mở Zalo" từng khách như Quà sinh nhật (không cần tích hợp
   mới), hay phải gửi tự động? Gửi tự động phải đi qua Pancake (đã chốt 15/12), là một việc lớn riêng.
5. **Việc chăm sóc hằng ngày:** những loại nào? Đề xuất: sinh nhật hôm nay; khách Mua nhiều quá 45 ngày chưa mua; khách
   mua lần đầu 7 ngày trước (hỏi đã nhận hàng chưa); đơn hoàn của khách quen. Có cần ghi "Đã chăm sóc" kèm ghi chú
   không?
6. **Hướng dẫn sử dụng:** bắt đầu với 8 màn (Đơn, Lên đơn, Giao hàng, Tồn kho, Phiếu kho, Kiểm kho, Mã giảm giá, Quà
   sinh nhật) có được không? Mình viết nháp nội dung, anh/chị đọc duyệt.

**Kế hoạch** (sau khi có câu trả lời):

- Phần A (Hướng dẫn, chỉ màn hình, không chạm máy chủ): một component `ui/GuidePanel` (khung bên phải, điện thoại tràn
  màn) + nội dung từng màn trong mã. Ước 1 ngày công.
- Phần B (Tặng mã cho nhóm): nút trên thẻ nhóm mở hộp "Tặng mã" → gọi lại luồng "Tạo mã riêng hàng loạt" đã có, thêm danh
  sách khách đích. Cần API tạo đợt mã gắn danh sách khách (vùng tiền: test đủ ca 1, 3, 4, 5; reviewer Opus). Ước 2–3
  ngày công.
- Phần C (Việc chăm sóc hôm nay): truy vấn mới theo các luật ở câu 5 + nút "Đã chăm sóc" ghi vào dòng thời gian. Ước 2
  ngày công.

**Chủ shop duyệt:** chưa

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn (một lần / mỗi lần; ước ghi "ước") | Cách khác |
|---|---|---|---|---|---|
| 16/12 | (đề xuất) Mã tặng nhóm là mã riêng mỗi khách | Không ai chia sẻ mã; biết khách nào đã dùng | Phải chép tin từng khách nếu chưa gửi tự động | Dùng lại "Tạo mã riêng hàng loạt" (ước 2–3 ngày) / không tốn thêm | Mã chung: 0,5 ngày, nhưng mã lan ra ngoài nhóm |
| 16/12 | (đề xuất) Hướng dẫn viết trong mã cùng màn | Không cần máy chủ, đổi theo màn | Sửa nội dung phải ra bản mới | Ước 1 ngày / 0 | Trang hướng dẫn riêng (docs): rời màn đang làm, dễ cũ |

## Kết quả

(chưa làm)
