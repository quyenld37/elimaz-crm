# ADR-28 — Bỏ trang admin; mọi việc quản lý nằm trên màn CRM

Trạng thái: đã duyệt (chủ shop chốt 12/11/2026); thay phần "admin giữ nguyên" của ADR-22
Ngày: 12/11/2026
Kiểm bằng: dời admin sang CRM ở M5 (Task 195, 198, 450–468) — yêu cầu về đơn hàng: `TestRequest_MessagesAndCustomer`, `TestRequest_Transitions` (internal/modules/order/requests_test.go), `TestOrderRequestAPI_WebAndStaffFlow` (internal/httpapi/handlers_order_requests_test.go); hãng trên web: `TestSaveWebCarrierSettings`, `TestWebCarriers_ShowOnWebOrder` (internal/modules/fulfillment/webcarriers_test.go), `TestWebCarrierSettingsAPI` (internal/httpapi/handlers_web_carriers_test.go); chiến dịch web: `TestWebCampaign_Lifecycle` (internal/modules/promotion/webcampaign_test.go), `TestWebCampaignAPI_Lifecycle` (internal/httpapi/handlers_web_campaigns_test.go), `TestWebCampaigns` (internal/httpapi/web/campaigns_test.go); banner, bộ phối (module `content`): `TestSaveBanners_ReplaceByRevision` (internal/modules/content/banners_test.go), `TestSaveLooks_ReplaceByRevision` (internal/modules/content/looks_test.go), `TestBannersAPI_SaveRulesAndRead` (internal/httpapi/handlers_banners_test.go), `TestLooksAPI_SaveRulesAndRead` (internal/httpapi/handlers_looks_test.go), `TestWebHomeBanners`, `TestWebHomeLooks` (internal/httpapi/web/banners_test.go, looks_test.go); sinh nhật: `TestRegisterBirthday_NewCustomerFirstWins` (internal/modules/customer/birthdays_test.go), `TestRunBirthdayGifts_OnlyEligibleOnce` (internal/modules/promotion/birthday_run_test.go), `TestBirthdayAPI_SettingsRunTodoExport` (internal/httpapi/handlers_birthdays_test.go); góp ý, nhận đơn web, nhật ký: `TestSubmitFeedback_LinksByPhone` (internal/modules/customer/feedback_test.go), `TestWebIntake_PauseAndReopen` (internal/modules/order/webintake_test.go), `TestAuditLogsAPI_List` (internal/httpapi/handlers_audit_test.go); nhập dữ liệu admin: `TestImportWebsite_SampleDryRunApplyAgain` (cmd/crm/import_website_test.go). Tắt admin: sau đêm mở M7

Nội dung đầy đủ: spec `docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`, mục ADR-28. Tệp này không chép lại quyết định.

Đích đến là một địa chỉ: màn CRM. Mọi mục của admin được dời sang CRM hoặc bỏ, rồi tắt ứng dụng admin. Website khi đó
đọc banner, bộ phối, chiến dịch từ CRM giống như đọc sản phẩm và tồn. Lịch dời theo bảng trong spec.

## Kiểm ở đâu

- Không còn đường dẫn nào của website gọi tới admin; tắt admin trên bản thử mà website và CRM chạy bình thường: chưa có,
  làm ở mốc M5 và sau ngày mở.
