# Plan Sổ kế toán

Trạng thái: **MỞ KHÓA, VIỆC 1, 2 ĐÃ CHỐT (màn bằng số giả), CHỜ VIỆC 3 (chủ shop 30/12/2026: "Mở khóa, làm việc 1", rồi "Chốt, làm việc 2", "Chốt việc 2").** Màn chạy bằng số giả, chỉ có ở `npm run dev:gia`; trên trang thật mục Sổ kế toán vẫn có ổ khóa tới khi xong việc 3. Trước đó, chủ shop 24/12/2026: "khóa menu lại đã, chưa làm đâu". Lời cũ, **chủ shop 23/12/2026: "chỉ vẽ đã chứ chưa dùng".** Nghĩa là chỉ dựng màn bằng dữ liệu giả (việc 1, 2) để xem; không nối số thật, không làm phần máy chủ. Trong CRM chạy thật, mục này trên menu có ổ khóa, để không ai lấy số giả đi kê khai. Chưa code. Nội dung của Nhanh và mẫu gốc: `docs/luong-nhanh/ke-toan.md`. Giao diện: `DESIGN.md`.

**Phạm vi, đang tạm chọn:** làm như Nhanh, là phần **Báo cáo → Sổ kế toán**, không thành module riêng trên menu. CRM **không thay phần mềm kế toán**: chỉ lấy số có sẵn trong đơn và kho, dựng thành sổ để in, xuất Excel, đưa kế toán.

**Khóa nghĩa là:** hiện đúng chỗ, chữ mờ, có ổ khóa, không bấm được.

## Làm được sổ nào

| Sổ | CRM có số liệu chưa | Lần này |
|---|---|---|
| S1a, S2a, S2b: doanh thu | Có, từ đơn hàng và phiếu trả hàng | **Làm** |
| S2d: hàng hóa nhập, xuất, tồn | Có số lượng, giá vốn từng sản phẩm và giá trên phiếu nhập; **chưa có giá trị tồn đầu kỳ** kế toán chốt | Khóa |
| S2c: doanh thu, chi phí | Thiếu lương, điện nước, thuê nhà, lãi vay… CRM không có chỗ nhập chi phí | Khóa |
| S2e: tiền mặt, tiền gửi | CRM chưa có sổ quỹ, phiếu thu, phiếu chi | Khóa |

**Hệ quả cần biết:** nếu shop nộp thuế thu nhập theo lãi (doanh thu trừ chi phí) thì luật cần đủ bốn sổ S2b, S2c, S2d, S2e. Khi đó CRM lần này chỉ lo được S2b, ba sổ kia kế toán vẫn làm ở phần mềm của họ.

## Tiến độ

- [x] 1. Màn Sổ kế toán, ba sổ doanh thu (dữ liệu giả) ✅ 30/12/2026, chủ shop chốt 30/12. Mở: `/bao-cao/so-ke-toan` ở `npm run dev:gia`. Đã tự xem ở 1512 và 375: tạo sổ S1a, S2a, S2b; báo lỗi khi thiếu thuế suất; dòng tổng ghim đáy; bấm số hiệu mở popup đơn; đổi bộ lọc thì bảng cũ mờ và có dòng nhắc; kỳ không có chứng từ. Test: `console/src/screens/reports/ledger/ledger.test.ts` (8 ca). Ca khó xem bằng `?mau=0`, `3`, `5000`, `tra`. Chưa làm ở việc này: "rời màn rồi quay lại vẫn còn đang tính" (cần máy chủ, việc 3); Báo cáo đã lưu, Xuất dữ liệu, In báo cáo hiện có khóa (việc 2). Quyền tạm theo báo cáo Doanh thu, vai Kế toán là việc 3.
- [x] 2. Xuất Excel, in sổ, sổ đã lưu (dữ liệu giả) ✅ 30/12/2026, chủ shop chốt 30/12. Đã tự xem ở 1512 và 375: hộp xem trước bản in A4 theo mẫu (đầu sổ, bảng, dòng thuế cuối nhóm ngành nghề, chỗ ký), dòng nhắc khi thiếu tên hộ hoặc mã số thuế kèm link Cài đặt chung, Lưu sổ, tab Báo cáo đã lưu, mở sổ đã lưu có dòng "Số liệu lúc…", Tạo lại. Tệp Excel đã ghi thử ra máy và mở được bằng Quick Look của macOS. Test: `console/src/screens/reports/ledger/ledgerForm.test.ts` (6 ca: tổng trên màn, bản in, tệp Excel bằng nhau tới từng đồng). Xem ca tệp hỏng bằng `?tep=hong`. Bản số giả: sổ đã lưu chỉ giữ trong tab đang mở, tệp Excel dựng trên trình duyệt; việc 3 chuyển cả hai về máy chủ. Tên hộ, địa chỉ, mã số thuế, địa điểm lấy từ Cài đặt chung (đã có sẵn). Tên mẫu ("Mẫu số S2a-HKD") và tên sổ trên bản in cần kế toán soát với Thông tư.
- [x] 3. Máy chủ ✅ 30/12/2026. Máy chủ tính sổ; màn lấy số từ máy chủ, mở trên trang thật cho người có quyền xem báo cáo Doanh thu; lưu sổ trên máy chủ, nút Lưu sổ và tab Báo cáo đã lưu đã nối API. Đã tự xem bằng số giả ở 1512 và 375: Lưu sổ, danh sách sổ đã lưu, mở sổ có dòng "Số liệu lúc…", Tạo lại. Test màn: `ledgerForm.test.ts` (mục "sổ đã lưu", 3 ca). Trang thật (bản `27fe7abd5`, 30/12/2026, tài khoản chủ shop): tạo S2a tháng 12/2026 ra 133 dòng, tổng 17.405.465đ, GTGT 174.055đ, TNCN 87.027đ, phí ship 2.240.000đ; Lưu sổ (201), tab Báo cáo đã lưu, mở sổ đã lưu, Tạo lại, hộp xem trước bản in, S1a lọc kênh Website đều chạy. Chưa thử trên trang thật: tải tệp Excel, S2b, màn 375, lưu sổ 12 tháng. Khác plan: Xuất Excel và In giữ ở trình duyệt.
- [ ] 4. (khóa, để sau) Sổ S2d
- [ ] 5. (khóa, để sau) Sổ S2c, S2e: cần phần Thu chi trước

---

## Việc 1. Màn Sổ kế toán, ba sổ doanh thu

**Mở từ đâu:** menu trái Báo cáo → Sổ kế toán.

**Hiện gì.** Nhanh chia 6 trang riêng; ở đây gộp **một màn**, đổi sổ bằng ô chọn, để không phải nhớ mã sổ:

```
Sổ kế toán                                             [Tạo sổ]
[ S2a · Doanh thu, thuế theo % ▾ ] [Tháng 12/2026 – 12/2026] [Cửa hàng ▾] [Kênh bán ▾]
[Nhóm ngành nghề ▾]  [Thuế GTGT (%)]  [Thuế TNCN (%)]
Bộ lọc │ Báo cáo đã lưu 0                        Xuất dữ liệu   In báo cáo
Số hiệu   Ngày tháng   Kênh bán   Diễn giải      Số tiền   Thuế GTGT   Thuế TNCN
 …
Tổng trong kỳ                                         …          …           …
```

- Ô chọn sổ có đủ 6 sổ, mỗi sổ một dòng tên và một dòng "Dùng khi nào". S2c, S2d, S2e có ổ khóa và ghi còn thiếu gì.
- Bộ lọc đổi theo sổ, đúng như Nhanh: S1a không có ô thuế; S2a có Nhóm ngành nghề, Thuế GTGT, Thuế TNCN; S2b không có Thuế TNCN.
- Cột đúng như Nhanh. Dòng tổng ghim ở đáy bảng, chữ đậm, thay cho dải số ở trên của Nhanh.
- **Hàng trả lại** là dòng riêng, số âm chữ đỏ, để kế toán thấy vì sao doanh thu giảm.
- Bảng vừa màn hình, chỉ dòng cuộn, phân trang 20, 50, 100. Điện thoại: mỗi chứng từ một thẻ, dòng tổng dính đáy.

**Bấm từng bước:**
1. Chọn sổ, tháng, nhập thuế suất → bấm Tạo sổ → bảng hiện số liệu. Lần sau mở lại vẫn nhớ sổ và thuế suất vừa dùng.
2. Bấm số hiệu → mở popup đơn hoặc phiếu trả hàng ngay trên màn, để dò lại số.
3. Đổi bộ lọc sau khi đã tạo → dòng nhắc "Bộ lọc đã đổi, bấm Tạo sổ để tính lại", bảng cũ mờ đi. Không để số cũ đứng cạnh bộ lọc mới.

**Khóa gì:** S2c, S2d, S2e; Cửa hàng khi shop chỉ có một; sửa tay từng dòng sổ (sai thì sửa ở đơn gốc).

**Khi lỗi:** tháng không có đơn → "Kỳ này chưa có doanh thu", không phải bảng trống. Chưa nhập thuế suất → báo dưới ô, **không tự điền số**, vì thuế suất do kế toán quyết. Tính lâu → hiện đang tính, rời màn rồi quay lại vẫn còn.

**API và cách kiểm:** chưa có, làm ở việc 3. Kiểm: 0, 3, 5.000 chứng từ; tháng có hàng trả lại nhiều hơn bán; kỳ 1 tháng và 12 tháng.

## Việc 2. Xuất Excel, in sổ, sổ đã lưu

**Mở từ đâu:** hai nút trên bảng; tab Báo cáo đã lưu.

**Hiện gì:** bản in và tệp Excel **theo đúng mẫu của Thông tư 152**, khác cách bày trên màn:
- Đầu sổ: Hộ, cá nhân kinh doanh; Địa chỉ; Mã số thuế; Mẫu số; tên sổ; Địa điểm kinh doanh; Kỳ kê khai; Đơn vị tính.
- Bản in S1a: Ngày tháng, Diễn giải, Số tiền. S2a, S2b: Số hiệu, Ngày tháng, Diễn giải, Số tiền; thuế là dòng cuối của nhóm ngành nghề, không phải cột.
- Cuối sổ: ngày tháng năm, chỗ ký của người đại diện.
- Diễn giải chỉ ghi "Bán hàng", "Khách trả hàng" và mã đơn. **Không có tên, SĐT, địa chỉ khách.**

**Bấm từng bước:**
1. In báo cáo → xem trước khổ A4 → In.
2. Xuất dữ liệu → tải tệp Excel.
3. Lưu → sổ vào tab Báo cáo đã lưu: tên sổ, kỳ, người lưu, ngày lưu. **Sổ đã lưu giữ nguyên số lúc lưu**, dù sau đó đơn có đổi; mở ra có dòng "Số liệu lúc 09:14 ngày 05/01", nút Tạo lại để so.

**Khóa gì:** gửi thẳng cho cơ quan thuế; nối phần mềm kế toán; ký số.

**Khi lỗi:** chưa có tên hộ hoặc mã số thuế → vẫn xem được, nhưng khi in nhắc điền ở Cài đặt, kèm link. Tệp hỏng giữa chừng → nút Thử lại.

**API và cách kiểm:** dùng lại cách chạy nền và xuất Excel của báo cáo bán hàng (`createSalesReportRun`, `getSalesReportRunFile`). Kiểm: tổng trên màn, bản in, tệp Excel bằng nhau tới từng đồng; tên hộ dài; sổ 1 trang và 20 trang.

## Việc 3 (khóa, để sau). Máy chủ

- **Tính ba sổ doanh thu** từ đơn và phiếu trả hàng, có lọc kỳ, kênh bán. Chưa có API.
- **Lưu sổ** kèm số liệu lúc lưu, người lưu.
- **Thông tin hộ kinh doanh** (tên hộ, địa chỉ, mã số thuế, địa điểm): CRM chưa có chỗ lưu; thêm vào plan Cài đặt.
- Quyền: vai trò Kế toán xem, tạo, xuất; Bán hàng và Kho không thấy.
- Tiền là vùng rủi ro: test trước, reviewer ĐẠT. Trước khi dùng thật, **so một tháng với số kế toán đang có**.

## Việc 4 (khóa, để sau). Sổ S2d, hàng hóa nhập, xuất, tồn

**Hiện gì:** chọn sản phẩm; Số hiệu, Ngày tháng, Diễn giải, Đơn vị tính, Đơn giá, Nhập, Xuất, Tồn (số lượng và thành tiền), Ghi chú; dòng Số dư đầu kỳ, Cộng phát sinh, Số dư cuối kỳ.

**Bấm từng bước:** chọn tháng, sản phẩm → Tạo sổ → bấm số hiệu mở phiếu kho.

**Muốn mở khóa cần:** giá trị tồn đầu kỳ của từng sản phẩm do kế toán chốt; mọi phiếu nhập có giá. Đơn giá xuất tính theo công thức của Thông tư, máy chủ tính, không tính trên màn.

**Khi lỗi:** phiếu nhập thiếu giá → liệt kê phiếu nào, không ra sổ. **Kiểm:** đối chiếu số lượng cuối kỳ với tồn kho thật.

## Việc 5 (khóa, để sau). Sổ S2c và S2e

**Hiện gì:** S2c: doanh thu, 6 nhóm chi phí, chênh lệch, thuế. S2e: tiền mặt và từng tài khoản ngân hàng: đầu kỳ, thu vào, chi ra, cuối kỳ.

**Muốn mở khóa cần một phần Thu chi:** nơi ghi mọi khoản thu, khoản chi của shop, chia theo quỹ và nhóm chi phí. Đây là việc lớn, chưa viết plan. Được: đủ bốn sổ, thấy được lãi. Mất: nhân viên phải nhập mọi khoản chi hằng ngày; dễ thành **nhập hai lần** nếu kế toán đã có phần mềm riêng. Đề xuất: chưa làm.

## Đã chốt cho việc 3 (chủ shop 30/12/2026: "Làm theo đề xuất")

| Điều | Chốt |
|---|---|
| Doanh thu ghi vào ngày nào | Ngày giao thành công, như báo cáo Doanh thu của CRM |
| Phí ship khách trả | Không cộng vào doanh thu, tách thành số riêng |
| Hàng trả lại | Ghi trừ ở tháng khách trả, không sửa tháng bán |
| Đơn đã giao rồi bị hãng đảo thành hoàn (chủ shop giao tự quyết 30/12/2026: "đúng luồng và chính xác cho sau này") | Tháng đã giao giữ nguyên dòng bán; ghi một dòng trừ ở ngày bị đảo, cả tiền hàng lẫn phí ship. Báo cáo Doanh thu giữ cách tính cũ (bỏ đơn khỏi tháng đã giao), nên hai số lệch nhau ở tháng có đơn bị đảo, cộng mọi tháng thì bằng nhau |

### Việc 3, phần đã làm trên máy chủ

- `GET /api/v1/reports/sales/ledger` (`getSalesLedger`, quyền `report.revenue.read`): mỗi đơn đã giao một dòng, mỗi phiếu
  khách trả hay đổi hàng một dòng trừ, mỗi lần giao bị đảo một dòng trừ. Không có đơn bị đảo thì tổng khớp báo cáo Doanh thu
  theo thời gian.
- Lọc: kỳ (tối đa 366 ngày), kênh của đơn. Thuế suất gửi bằng phần vạn (1% là 100); máy chủ tính thuế từng dòng, Tổng là
  cộng các dòng.
- Phí ship khách trả là cột riêng `shipping`, không nằm trong `amount`.
- Chạy nền được (khóa báo cáo `ledger`), nên rời màn quay lại vẫn còn kết quả.
- Quyền: dùng lại khóa của báo cáo Doanh thu. Kế toán có sẵn; Bán hàng, Kho không có. Chưa tách khóa riêng cho sổ.
- Lưu sổ (30/12/2026): bảng `reporting.saved_ledgers` chỉ ghi thêm; lúc lưu máy chủ tự tính lại sổ rồi giữ nguyên các dòng. Ai mở được, xét theo quyền lúc mở: người xem được mọi Page mở được mọi sổ; người chỉ có vài Page chỉ mở được sổ mình lưu khi quyền hiện tại còn phủ hết các Page lúc lưu. Sổ chỉ gồm một số Page thì màn ghi "Chỉ gồm đơn của các Page người lưu được xem". Tối đa 20.000 dòng một sổ.
- Chưa đo: lưu sổ chạy trong giao dịch ghi (hạn 5 giây mỗi câu), xem sổ được 30 giây; sổ 12 tháng rất nặng có thể xem được mà lưu lỗi.

### Việc 3, phần nối màn (30/12/2026)

- Màn gọi `getSalesLedger` qua `useReport` như các báo cáo khác: sổ nặng thì máy chủ chạy nền, màn chờ và báo khi xong; lỗi
  thì hiện "Chưa tính được sổ" kèm nút Thử lại. Màn không tự tính tiền hay thuế.
- Kênh bán là ba kênh của đơn: Facebook, Website, Nhập tay.
- Thêm loại dòng "Hãng hoàn hàng đã báo giao" (số âm) cho lần giao bị đảo; dưới bảng có dòng phí ship khách trả trong kỳ.
- Rời màn rồi quay lại trong cùng tab: sổ vừa tạo được tính lại và hiện lại.
- Xuất Excel và In giữ ở trình duyệt (khác dòng "chuyển về máy chủ" ở việc 2): tệp chỉ xếp lại đúng số máy chủ trả, nên
  không cần thêm đường xuất trên máy chủ.
- Số giả của `npm run dev:gia` chuyển sang API giả `console/qa/fakeSoKeToan.ts`, cùng dạng với máy chủ. Kỳ 01/2025 rỗng,
  02/2025 trả nhiều hơn bán.
- Test: `ledger.test.ts` (`ledgerParams`, `parseLedger`, số giả), `ledgerForm.test.ts` (`noteOf` ba loại dòng).

## Chưa rõ, cần hỏi kế toán

Chỉ cần trả lời khi mở khóa module này (đang khóa menu, không dựng màn).

| Câu hỏi | Vì sao cần | Tạm làm |
|---|---|---|
| Shop đang nộp thuế theo cách nào, tức dùng S1a, S2a hay bộ S2b đến S2e | Quyết định cần sổ nào, có đáng làm phần này không | Làm cả ba sổ doanh thu |
| Doanh thu ghi vào ngày nào: ngày khách nhận hàng, ngày gửi hàng hay ngày xuất hóa đơn | Đơn cuối tháng sẽ rơi vào tháng khác. Thông tư không ghi rõ; Nhanh chưa bấm Tạo sổ nên chưa biết | Ngày giao thành công |
| Phí ship khách trả có tính vào doanh thu không | Đổi tổng doanh thu | Tách thành số riêng, chưa cộng |
| Hàng trả lại ghi trừ ở tháng trả hay sửa tháng bán | Đổi số của tháng đã kê khai | Ghi trừ ở tháng trả |
| Kế toán có đang dùng sổ này trên Nhanh không ("Báo cáo đã lưu" đang là 0) | Không ai dùng thì để cuối cùng | Xếp sau các module khác |
