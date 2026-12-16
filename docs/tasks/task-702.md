# Task 702 — Mã đơn ngẫu nhiên DH + 8 số

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không; nextCode không xuất, gọi ở create_m2.go và flashbuy.go, chữ ký giữ
- Gói phụ thuộc ngược (go list): không đổi API; chỉ nội bộ internal/modules/order
- Operation OpenAPI bị chạm, oasdiff: không (mã vẫn là chuỗi)
- Chỗ dùng trên màn hình: hiện mã đơn ở mọi nơi; dạng DH + số giữ, ô tìm (orderCodePattern ^DH[0-9]+$) không đổi
- Câu sqlc, bảng, pha migration: queries/ord/code.sql bỏ NextOrderCode, thêm OrderCodeTaken; không migration (CHECK ^DH[0-9]{7,}$ đã cho 8 số)
- Test sẽ chạy: go build, go vet trên Mac; TestSchemaExtendsM1Orders và gói order trên GitHub (cần DB, không chạy Docker trên Mac)
- Lượt CI đầu (run 49745115229) lộ thêm 2 chỗ dùng: test kiến trúc ADR-29 (tests/arch/sellerfilter_test.go) và TestSeedStaging_DataInvariantsAndDeterminism (cmd/crm), cùng --seed không còn ra cùng mã đơn

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: không có hàm sinh mã ngẫu nhiên dùng chung; crypto/rand của thư viện chuẩn
- Dùng lại / viết mới vì: sửa tại chỗ hàm duy nhất sinh mã đơn

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x: khớp kiến trúc, đổi gói order nội bộ, một chỗ sinh mã như Q26. 6.x: hai đơn đồng thời rút trúng cùng một mã chưa có (~1e-8) thì unique (tenant_id, code) chặn, đơn sau lỗi và khách đặt lại; ghi shortcut trong code. Các mục còn lại không áp dụng: không đổi luồng khóa, hàng đợi, sự kiện.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: không áp dụng
- Việc chính: không áp dụng
- Bớt: không áp dụng
- Ảnh trước/sau: không áp dụng
- check-ui: không áp dụng
- impeccable: không áp dụng

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Mã mới DH + 8 số ngẫu nhiên, không trùng mã cũ | TestSchemaExtendsM1Orders (checkCreateAfter) | `ci-task.sh` (GitHub run 49748456963, gói order -race) | test (1)–(6) success; gói order PASS |
| Dữ liệu staging: cùng --seed cùng trạng thái, tổng tiền; mã DH + 8 số, không trùng | TestSeedStaging_DataInvariantsAndDeterminism (checkOrderCodes) | như trên (cmd/crm) | PASS (lượt 49745115229 đỏ ở đây trước khi sửa) |
| OrderCodeTaken miễn lọc người bán có lý do | tests/arch TestSellerFilterProductCode | như trên (job static, test kiến trúc) | PASS; static chỉ còn đỏ ở prettier editRules.prop.test.ts (lỗi có sẵn, sửa ở commit riêng); chạy lại ci-task sau khi sửa |

## Test bị xóa hoặc tắt

- Nới TestSeedStaging_DataInvariantsAndDeterminism (chủ shop OK 16/12, cách A): bỏ so mã đơn giữa hai lần cùng --seed, so trạng thái và tổng tiền; thêm checkOrderCodes (mọi mã DH + 8 số, không trùng). Lý do: mã ngẫu nhiên không thể cùng nhau theo seed; cách B (cho Writer nhận nguồn số) thêm tham số chỉ để phục vụ công cụ seed.

## Khác kế hoạch

- Thêm dòng miễn queries/ord/code.sql#OrderCodeTaken vào sellerExempt (chủ shop OK 16/12): mã duy nhất theo tenant, không theo người bán; chỉ trả boolean, như VariantExists.

## Việc phát hiện thêm

- Main đỏ cổng tĩnh trước task này: gocognit ở products_prop_test.go (240c81a7), jscpd ở ProductEdit.test.tsx (87794132). Đã sửa ở commit riêng (chủ shop OK 16/12).

## Reviewer

Kết luận: ĐẠT (agent reviewer, Opus, 16/12). Không có phát hiện phải sửa. Đã kiểm: va mã đồng thời bị unique
(tenant_id, code) chặn, create_m2.go và flashbuy.go lọc theo tên ràng buộc nên không nhầm thành đơn trùng; chạy lại trong
RetryTx an toàn; EXISTS trong tx tenant đúng phạm vi; DH%08d luôn qua CHECK, không trùng mã 7 số cũ; không câu nào sắp
theo code. Ghi chú không bắt buộc (không sửa): lỗi "8 lần rút" dùng errors.New tại chỗ; mục code.go trong danh sách cho
phép của test nextval nay thừa, vô hại.

## Bối cảnh (chủ shop 16/12)
Web mới hiện mã đơn CRM (DH…) cho khách thay mã ELIMAZ-uuid. Mã đánh số liên tiếp thì dò được đơn người khác trên trang tra cứu
và lộ số đơn của shop. Chủ shop: "chắc phải dùng random"; chọn cách A (CRM sinh "DH" + 8 số ngẫu nhiên).

## Làm
- order.nextCode: crypto/rand 8 chữ số, thử lại khi mã đã có trong shop (query OrderCodeTaken). Sequence ord.order_code_seq giữ, không dùng nữa cho đơn mới.
- Vẫn khớp CHECK ^DH[0-9]{7,}$, ô tìm DH + số, phiếu in. Mã cũ giữ nguyên.
- schema_test: mã sau migrate là DH + 8 số, khác mã M1.
- Web (storefront-crm, nhánh crm/m5, commit 835424f, không nằm trong commit này): giới hạn tra cứu sai 10 lần/giờ theo SĐT, thêm lớp chống dò.
