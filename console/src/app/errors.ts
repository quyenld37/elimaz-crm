// Lỗi của API trên màn hình. Thân lỗi luôn {"error": "<mã>", "request_id": "<id>", ...trường
// thêm như available}; ERROR_MESSAGES có câu tiếng Việt cho mọi mã trong x-error-codes của openapi/openapi.yaml
// (test errors.test.ts đọc tệp đó). Câu chỉ chèn trường số đã biết ({available}), không bao giờ chèn chữ từ máy chủ.

/** Câu khi mã lạ (thường do màn hình cũ hơn API): kèm mã yêu cầu để tra log. */
export const TEXT_UNKNOWN_ERROR = "Có lỗi, chưa làm được. Thử lại sau ít phút";
/** Câu khi yêu cầu không tới được máy chủ (mạng, cổng vào). */
export const TEXT_NETWORK = "Mất kết nối, chưa rõ đã lưu chưa. Bấm lại để gửi lại, không bị trùng";
/** Như trên nhưng khi chỉ tải dữ liệu để xem: không có gì để lưu hay gửi trùng. */
const TEXT_NETWORK_READ = "Mất kết nối. Kiểm tra mạng rồi bấm Thử lại";

export const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  // Chung (M0)
  already_processed: "Việc này đã được xử lý rồi. Tải lại trang để xem kết quả",
  bad_origin: "Yêu cầu không đến từ trang CRM. Tải lại trang rồi thử lại",
  bad_request: "Dữ liệu gửi lên không đúng dạng. Tải lại trang rồi thử lại",
  body_too_large: "Dữ liệu gửi lên quá lớn",
  forbidden: "Bạn chưa được cấp quyền làm việc này",
  idempotency_key_invalid: "Yêu cầu thiếu mã chống trùng hợp lệ. Tải lại trang rồi thử lại",
  idempotency_key_required: "Yêu cầu thiếu mã chống trùng. Tải lại trang rồi thử lại",
  idempotency_key_reused: "Nội dung đã đổi so với lần gửi trước. Bấm lưu lại một lần nữa",
  internal: "Hệ thống gặp lỗi, chưa làm được. Thử lại sau ít phút",
  invalid_input: "Có ô nhập chưa đúng. Kiểm tra lại các ô được đánh dấu",
  job_state_conflict: "Việc nền đã đổi trạng thái. Tải lại để xem trạng thái mới",
  login_failed: "Tên đăng nhập hoặc mật khẩu không đúng",
  login_required: "Phiên đã hết, đăng nhập lại để tiếp tục",
  mfa_required: "Cần đăng nhập lại có bước xác minh thứ hai",
  not_found: "Không tìm thấy, có thể đã bị xóa",
  not_implemented: "Chức năng này chưa có",
  rate_limited: "Bạn thao tác quá nhanh. Chờ một lát rồi thử lại",
  request_in_progress: "Yêu cầu trước vẫn đang chạy. Chờ một lát",
  retry_later: "Hệ thống đang bận, thử lại sau ít giây",
  stream_unavailable: "Chưa nhận được tin báo tức thời. Trang vẫn tự tải lại định kỳ",
  unauthenticated: "Phiên đã hết hạn, tải lại trang",
  unsupported_media_type: "Dạng dữ liệu gửi lên không được nhận",
  version_conflict: "Người khác vừa sửa mục này. Tải lại để xem bản mới rồi sửa lại",
  // Nhân viên và vai trò
  cannot_modify_self: "Bạn không thể sửa quyền hay khóa chính mình",
  email_taken: "Email này đã có trong hệ thống",
  password_policy: "Mật khẩu quá dễ đoán, chọn mật khẩu khác",
  username_missing: "Người này chưa có tên đăng nhập nên chưa đặt mật khẩu được",
  username_taken: "Tên đăng nhập này đã có",
  wrong_password: "Mật khẩu hiện tại không đúng",
  function_locked: "Dòng này chưa mở, không tích được. Tải lại trang để xem bảng mới",
  grant_exceeds_actor: "Vượt quá quyền của bạn: chỉ đổi được quyền và kho mà chính bạn đang có",
  last_owner: "Phải còn ít nhất một Chủ đang hoạt động",
  owner_role_locked: "Tài khoản chủ luôn đủ quyền: không khóa, không đổi nhóm, kho hay quyền được",
  role_archived: "Vai trò đã lưu trữ, không gán được",
  role_name_taken: "Đã có vai trò cùng tên",
  roles_fixed: "Danh sách nhóm quyền là cố định, không thêm hay lưu trữ được",
  unknown_permission: "Có quyền không còn trong hệ thống. Tải lại trang",
  ip_not_allowed: "Máy gọi không nằm trong dải IP được phép của khóa",
  permission_not_allowed_for_key: "Khóa cho website chỉ nhận các quyền web.*",
  // Bán tại quầy
  note_required: "Tiền lệch so với máy tính: ghi chú lý do rồi mới kết ca.",
  shift_already_open: "Ca đã được mở từ trước",
  shift_not_open: "Chưa mở ca. Vào màn Bán lẻ bấm Tiền vào ca rồi làm lại.",
  shift_stale: "Ca hôm trước chưa kết. Kết ca cũ ở màn Bán lẻ, mở ca mới rồi làm lại.",
  payment_short: "Khách đưa chưa đủ tiền. Bán tại quầy không ghi nợ.",
  shift_changed: "Trong lúc đếm tiền có hóa đơn, phiếu trả hoặc chi phí mới. Số đã cập nhật, xem lại rồi kết ca.",
  shift_closed: "Ca này đã kết, không sửa được nữa.",
  sale_fully_returned: "Hóa đơn này đã trả hết, không lập thêm phiếu trả được.",
  fee_exceeds: "Phí trả hàng lớn hơn tiền trả lại.",
  refund_mismatch: "Tiền trả khách vừa đổi. Đóng phiếu, mở lại hóa đơn rồi nhập lại.",
  return_credit_used: "Phiếu trả này đã trừ tiền vào một hóa đơn khác. Đóng hóa đơn này và lập hóa đơn thường.",
  return_credit_exceeds: "Khoản trừ tiền trả hàng lớn hơn tiền trả khách của phiếu.",
  return_credit_other_shift: "Phiếu trả thuộc ca khác, không trừ vào hóa đơn này được",
  // Sản phẩm, danh mục
  already_exists: "Đã có mục cùng tên hoặc cùng mã",
  attribute_in_use: "Chưa xóa được vì đang có sản phẩm dùng: còn {products}",
  attribute_protected: "Không xóa được màu, size và thuộc tính bắt buộc khi lên kệ",
  barcode_taken: "Mã vạch đã dùng cho sản phẩm khác",
  brand_in_use: "Chưa xóa được vì đang có sản phẩm dùng: còn {products}",
  category_cycle: "Không đặt danh mục làm con của chính nó hay của danh mục con",
  category_in_use: "Danh mục đang có sản phẩm hoặc danh mục con",
  category_too_deep: "Danh mục lồng quá nhiều cấp",
  code_taken: "Mã này đã có",
  duplicate_option: "Có hai biến thể trùng màu và size",
  invalid_article: "Bài viết có khối không hợp lệ. Kiểm tra lại các khối được đánh dấu",
  invalid_price: "Giá không hợp lệ",
  not_for_sale: "Biến thể này không bán được (đã ngừng bán)",
  not_ready_for_shelf: "Sản phẩm chưa đủ điều kiện hiện lên website",
  sku_taken: "Mã hàng đã có",
  // Kho
  document_not_draft: "Phiếu đã ghi sổ hoặc đã hủy, không sửa được",
  document_not_editable: "Phiếu này không sửa, xóa được: chỉ phiếu nhập, xuất đã ghi sổ mới sửa, xóa được",
  insufficient_stock: "Không đủ hàng: còn {available}",
  stock_short: "Tồn thực không đủ cho đơn đang giữ: trên kệ còn {available}. Điều chỉnh tồn, đổi kho hoặc hủy đơn",
  stocktake_not_open: "Phiên kiểm kho đã đóng",
  stocktake_open: "Kho đang có phiên kiểm kho chưa xong",
  supplier_archived: "Nhà cung cấp đã lưu trữ",
  supplier_name_taken: "Đã có nhà cung cấp cùng tên",
  supplier_not_for_kind: "Chỉ phiếu nhập mới có nhà cung cấp",
  supplier_in_use: "Nhà cung cấp đang có phiếu nhập nháp: ghi sổ hay hủy phiếu trước khi xóa",
  product_code_deleted: "Mã này thuộc một mẫu trong Đã xóa: khôi phục mẫu đó hoặc dùng mã khác",
  customer_deleted: "Khách này đã bị xóa: khôi phục ở mục Đã xóa trước khi lên đơn",
  // Đơn, vận chuyển
  mixed_sellers: "Đơn có sản phẩm của người bán khác",
  out_of_stock: "Không đủ hàng: còn {available}",
  shipment_exists: "Đơn đã có vận đơn",
  total_overflow: "Tổng tiền quá lớn",
  variant_not_for_sale: "Có biến thể đã ngừng bán",
  // Tệp, ảnh, nhập Excel
  file_not_ready: "Tệp đang được xử lý, chờ một lát",
  file_purpose_not_allowed: "Không tải được loại tệp này vào chỗ này",
  file_too_large: "Tệp quá lớn",
  file_type_not_allowed: "Loại tệp này không được nhận",
  media_not_supported: "Trang này chưa gửi được ảnh, video từ CRM",
  import_not_ready: "Tệp nhập chưa kiểm xong hoặc còn dòng lỗi",
  restore_expired: "Đã quá hạn khôi phục",
  unknown_preset: "Bộ kích thước ảnh này chưa có",
  upload_missing: "Tệp chưa tải lên xong. Tải lại tệp",
  // Khách, đơn, mã giảm giá (M2)
  address_incomplete: "Địa chỉ giao chưa đủ tỉnh, xã, số nhà",
  coupon_locked_after_use: "Mã đã có người dùng: chỉ đổi được tên, hạn cuối, số lượt, trạng thái",
  coupon_rejected: "Mã giảm giá không dùng được cho đơn này",
  points_insufficient: "Khách chỉ có {balance} điểm",
  points_over_limit: "Đơn này tiêu tối đa {maxPoints} điểm. Sửa số điểm tiêu rồi lưu lại",
  points_below_min: "Số điểm tiêu thấp hơn mức tối thiểu. Sửa số điểm tiêu rồi lưu lại",
  points_disabled: "Chương trình tích điểm vừa tắt. Xóa số điểm tiêu rồi lưu lại",
  discount_needs_approval: "Mức giảm giá này cần người có quyền duyệt",
  identity_taken: "Thông tin này đã thuộc một khách khác",
  import_file_invalid: "Tệp nhập không dùng được. Tải lại tệp đúng mẫu",
  import_too_large: "Tệp nhập quá lớn hoặc quá nhiều dòng",
  invalid_phone: "Số điện thoại không hợp lệ",
  phone_masked: "Số điện thoại đang bị che. Gõ lại đủ số, hoặc để nguyên nếu không đổi số",
  level_order: "Mức tiền phải tăng dần theo hạng, hạng thấp nhất bắt đầu từ 0",
  invalid_tag_rule: "Quy tắc nhãn chưa đúng. Kiểm tra lại các điều kiện",
  invalid_transition: "Đơn đang ở trạng thái không làm được việc này. Tải lại để xem trạng thái mới",
  line_discount_exceeds: "Giảm giá dòng lớn hơn thành tiền của dòng",
  max_uses_below_used: "Số lượt tối đa nhỏ hơn số lượt đã dùng",
  merge_not_latest: "Phải hoàn tác lần gộp sau trước",
  merge_same_customer: "Hai hồ sơ đã là một khách",
  merge_window_expired: "Đã quá 30 ngày, không hoàn tác gộp được",
  awaiting_payment: "Đơn đang chờ khách chuyển khoản",
  needs_approval: "Đơn đang chờ duyệt giảm giá",
  order_discount_exceeds: "Giảm giá đơn lớn hơn tạm tính",
  order_locked_by_shipment: "Đơn đã gửi hãng vận chuyển, không sửa được mục này",
  query_too_short: "Gõ thêm để tìm. Số điện thoại thì gõ đủ số hoặc 4 số cuối",
  return_not_allowed:
    "Đơn hoặc phiếu trả không ở trạng thái làm được việc này. Nếu hãng đã hoàn cả đơn, kho nhận ở phiếu Hãng hoàn",
  return_qty_exceeds:
    "Số lượng trả vượt số còn trả được. Đơn chỉ giao được một phần thì xóa phiếu cũ, lập lại đúng số khách đã nhận",
  qty_mismatch: "Số tốt, hỏng, thiếu của mỗi dòng phải cộng đúng bằng số trên phiếu, và đủ mọi dòng",
  setting_out_of_range: "Giá trị cài đặt ngoài khoảng cho phép",
  shipment_already_attached: "Đơn đã có vận đơn khác",
  traffic_source_inactive: "Nguồn đơn đã tắt",
  unknown_admin_unit: "Không tìm thấy tỉnh hoặc xã đã chọn",
  variant_not_found: "Có sản phẩm không còn trong danh mục",
  ward_not_in_province: "Xã/phường không thuộc tỉnh đã chọn",
  // Vận chuyển, tiền (M3, Task M3-04)
  address_unmapped: "Hãng chưa nhận địa chỉ này (tỉnh hoặc xã chưa khớp mã của hãng). Báo quản lý đối chiếu địa giới",
  item_weight_missing:
    "Có món chưa nhập cân nặng nên chưa giao một phần được: nhập cân nặng (gam) cho biến thể ở Sản phẩm, hoặc chọn Không giao một phần",
  capability_not_supported: "Hãng hoặc tài khoản này không hỗ trợ việc này",
  carrier_account_unavailable:
    "Tài khoản hãng chưa sẵn sàng (chưa kết nối, tạm dừng hoặc lỗi khóa). Chọn tài khoản khác hoặc báo quản lý",
  cod_locked_by_shipment: "Đơn đã gửi hãng, không đổi được tiền thu hộ. Ghi tiền sau khi vận đơn kết thúc hoặc đã hủy",
  correction_blocked:
    "Chưa sửa được: đơn đã có phiếu khách trả hoặc đổi hàng (phiếu chưa nhận thì hủy phiếu trước), hoặc tiền COD đã về trong bảng kê đã chốt (kế toán điều chỉnh tiền trước)",
  exchange_credit_pending:
    "Đơn đổi chưa có phiếu cấn trừ tiền món trả. Chờ vài giây rồi gửi lại; chờ lâu mà chưa có thì tích Gửi không cấn trừ (khách trả đủ COD, tiền món trả hoàn qua Nghĩa vụ hoàn)",
  create_in_progress: "Đang gửi hãng hoặc chưa rõ hãng đã tạo vận đơn. Chờ kết quả hoặc xử lý mục Không rõ trước",
  source_order_not_found: "Không lấy được thông tin từ đơn gốc: đơn không còn, của khách khác, hoặc bạn không được xem",
  order_not_deletable: "Bạn không thể xóa đơn hàng đang chuyển, thành công hoặc đã chuyển hoàn",
  order_not_shippable: "Đơn chưa ở trạng thái gửi hãng được (phải Đã xác nhận và chưa có vận đơn)",
  payment_exceeds_total: "Tổng tiền đã thu sẽ vượt tổng đơn. Kiểm lại số tiền",
  prepaid_below_bank_receipts: "Tiền chuyển khoản không được nhỏ hơn số ngân hàng đã báo về",
  preview_stale: "Dữ liệu đã đổi sau khi xem trước. Xem trước lại rồi xác nhận",
  quote_stale: "Báo phí đã hết hạn hoặc đơn đã đổi. Bấm so phí lại",
  address_fee_not_available:
    "Hãng không xem trước được phí đổi địa chỉ cho vận đơn này (hãng không hỗ trợ hoặc vận đơn không còn đổi được địa chỉ)",
  refund_exceeds_remaining: "Số tiền chi vượt số còn phải hoàn cho khách",
  shipment_not_cancellable: "Hãng đã lấy hàng, không hủy được vận đơn. Chờ hãng chuyển hoàn",
  shipment_return_not_allowed:
    "Vận đơn này không yêu cầu hoàn được (chưa lấy hàng thì hủy thường; đã giao, đang hoàn hay hãng không hoàn qua API)",
  shipment_return_requested: "Đã có yêu cầu hoàn đang chờ hãng hoặc hãng đã nhận. Tải lại trang",
  statement_changed: "Bảng kê vừa được người khác thay đổi. Tải lại rồi chốt lại",
  statement_duplicate: "Tệp bảng kê này đã được nhập trước đó",
  statement_nothing_to_post:
    "Bảng kê này không có dòng nào khớp vận đơn trong hệ thống nên không có tiền để ghi. Không chốt được",
  print_template_keyword: "Mẫu in có từ khóa sai, đặt sai chỗ hoặc phần lặp chưa đóng. Sửa từ khóa rồi lưu lại",
  print_template_unsafe: "Mẫu in có phần không được phép (mã chạy, ảnh từ ngoài, kiểu chữ lạ) hoặc thẻ chưa đóng",
  print_template_too_long: "Mẫu in dài quá 100 KB. Bỏ bớt nội dung hoặc dùng ảnh nhỏ hơn",
  tracking_code_conflict: "Mã vận đơn của hãng đã dùng cho vận đơn khác",
  // Chiến dịch giảm giá web
  campaign_running: "Chiến dịch đang bật. Tạm dừng trước rồi mới sửa hoặc xóa",
  campaign_changed: "Giá chiến dịch vừa đổi hoặc đã hết. Xem lại giá mới rồi bấm Lưu lại",
  percent_too_high: "Phần trăm giảm vượt mức tối đa cài đặt của shop (mặc định 50%)",
  preview_required: "Cần xem trước giá của bản hiện tại (hoặc xem lại vì hàng đã đổi) rồi mới bật",
  // Đợt mã của website
  batch_conflict: "Đã có lô mã cùng tên với điều khoản khác",
  batch_managed_by_website: "Đợt mã do website tạo, không sửa hay xóa ở đây được",
  // Đơn web
  coupon_invalid: "Mã giảm giá không dùng được cho đơn này",
  item_unavailable: "Có sản phẩm đã ngừng bán trên website",
  quote_changed: "Giá hoặc tổng tiền đã đổi. Xem lại giỏ hàng rồi đặt lại",
  too_fast: "Khách đặt quá nhiều đơn trong thời gian ngắn. Thử lại sau ít phút",
  coupon_attempts_exceeded: "Khách nhập sai mã giảm giá quá nhiều lần. Thử lại sau ít phút hoặc đặt không dùng mã",
  // Lượt mua flash sale
  phone_required: "Cần số điện thoại hợp lệ của khách để mua flash sale",
  // Tạm dừng nhận đơn web
  another_run_in_progress: "Một lượt phát quà sinh nhật khác đang chạy. Chờ vài phút rồi xem lượt chạy cuối",
  invalid_gift_settings:
    "Cài đặt quà chưa đúng: mệnh giá 10.000–1.000.000 (bước 1.000), đơn tối thiểu tới 100.000.000, phát trước 0–30 ngày, hạn 1–60 ngày, đăng ký trước 0–120 ngày",
  carrier_not_on_web: "Hãng này chưa bật hiện trên website hoặc đang tạm dừng. Bật hãng trước rồi mới chọn ưu tiên",
  last_web_carrier: "Phải còn ít nhất một hãng hiện trên website. Bật hãng khác trước rồi mới tắt hãng này",
  too_many_fee_rules: "Tối đa 100 dòng phí ship. Xóa bớt dòng không dùng rồi thêm lại",
  web_orders_paused: "ELIMAZ đang tạm dừng nhận đơn trên website. Mở lại ở màn Nhận đơn web",
  shipping_carrier_unavailable: "Hãng giao khách chọn không còn giao trên website. Khách cần chọn lại cách giao",
  shipping_fee_mismatch: "Phí giao khách chọn không khớp báo phí hiện tại. Khách cần xem lại phí giao",
  // Đợt flash sale
  not_editable: "Đợt flash sale đã lên lịch hoặc đã mở, không sửa được nữa",
  not_a_discount: "Giá flash phải thấp hơn giá bán thường của sản phẩm",
  invalid_flash_window: "Giờ kết thúc phải sau giờ bắt đầu, và một đợt dài tối đa 7 ngày",
  flash_overlap: "Một sản phẩm của đợt đã nằm trong đợt flash sale khác trùng giờ",
  flash_sale_empty: "Đợt chưa có sản phẩm nào, thêm sản phẩm rồi lên lịch",
  flash_not_active: "Đợt chưa lên lịch hoặc đã đóng. Tải lại để xem trạng thái mới",
  flash_ended: "Giờ kết thúc của đợt đã qua, sửa giờ rồi lên lịch lại",
  // Banner trang chủ
  too_many_banners: "Tối đa 8 banner trên trang chủ",
  invalid_banner:
    "Banner chưa đúng: chữ quá dài (nhỏ 40, tiêu đề 60, nút 30, mô tả ảnh 120 ký tự), loại hoặc màu lạ, hoặc ghim trùng",
  banner_campaign_required: "Banner giảm giá cần chọn chiến dịch",
  banner_category_required: "Banner danh mục cần chọn danh mục",
  banner_image_required: "Banner ảnh cần ảnh cho máy tính, mô tả ảnh và nơi đến khi bấm",
  banner_window_invalid: "Thời gian kết thúc phải sau thời gian bắt đầu",
  too_many_pins: "Mỗi banner ghim tối đa 3 sản phẩm",
  pin_not_in_source: "Sản phẩm ghim phải đang bán và thuộc chiến dịch hoặc danh mục của banner",
  banner_image_invalid: "Ảnh banner không còn hoặc không phải ảnh tải lên cho banner. Tải ảnh lại",
  too_many_looks: "Tối đa 500 bộ phối",
  too_many_home_looks: "Tối đa 6 bộ phối trên trang chủ. Tắt bớt một bộ trước khi bật bộ khác",
  invalid_look:
    "Bộ phối chưa đúng: cần tên (tối đa 28 ký tự), chữ không quá dài, chiều cao người mẫu 130–200 cm, tối đa 6 danh mục",
  look_items_invalid: "Mỗi bộ phối có 1 đến 3 sản phẩm khác nhau",
  look_dot_invalid: "Chấm sản phẩm phải nằm trong ảnh",
  look_photo_invalid: "Ảnh người mẫu phải là một ảnh của sản phẩm trong bộ. Chọn lại ảnh",
  look_window_invalid: "Thời gian kết thúc phải sau thời gian bắt đầu",
  // Yêu cầu về đơn hàng
  window_closed: "Đơn đã quá hạn đổi, trả hàng",
  qty_exceeded: "Số lượng yêu cầu vượt số còn đổi được của đơn",
  photo_required: "Yêu cầu đổi vì hàng lỗi hay giao nhầm cần kèm ảnh",
  too_many_files: "Mỗi yêu cầu kèm tối đa 5 ảnh",
  duplicate_open: "Đơn đã có một yêu cầu hủy đang xử lý",
  file_rejected: "Ảnh không dùng được: không phải ảnh hợp lệ, quá lớn, hoặc quá nhỏ (ảnh banner cần rộng từ 600 px)",
  file_not_found: "Không dùng được ảnh kèm (không có hoặc đã gắn yêu cầu khác)",
  request_not_allowed: "Đơn hay yêu cầu không ở trạng thái cho việc này",
  // Khách hủy đơn web
  cannot_cancel: "Đơn đã giao, đã hoàn hay đã hủy nên khách không hủy được",
  // Hoàn tất đơn nháp flash sale
  hold_expired: "Đã hết thời gian giữ suất flash sale, đơn nháp đã hủy",
  // Hộp chat, Live
  already_assigned: "Hội thoại đã có người khác nhận. Tải lại để xem ai đang phụ trách",
  assignee_not_allowed: "Nhân viên này không còn hoạt động hoặc không được xem Page này",
  attachment_not_ready: "Ảnh đang được xử lý, chờ vài giây rồi thử lại",
  attachment_rejected: "Tệp không gửi được: sai loại, quá lớn hoặc kênh chat không nhận. Thử tệp khác",
  channel_read_only: "Page đang ở chế độ chỉ xem, chưa gửi được. Quản lý bật gửi thật ở màn Kênh kết nối",
  comment_claimed: "Comment này đã được lên đơn. Tải lại để xem đơn",
  oauth_state_invalid: "Phiên đăng nhập Facebook đã hết hạn hoặc đã dùng. Bấm Kết nối Page lại từ đầu",
  open_draft_exists: "Khách đã có đơn nháp trong phiên live này. Thêm vào đơn đó, hoặc chọn tạo đơn mới",
  page_connected_elsewhere: "Page này đang nối với một cửa hàng khác",
  page_not_accessible: "Tài khoản chưa có quyền nhắn tin và kiểm duyệt trên Page này",
  private_reply_used: "Comment này đã được nhắn riêng một lần, không nhắn riêng thêm được",
  seller_mismatch: "Sản phẩm không thuộc người bán của Page này",
  conversation_customer_mismatch:
    "Khách của đơn không phải khách của hội thoại này. Lên đơn cho khách của hội thoại, hoặc gộp hồ sơ trước",
  send_not_allowed: "Không gửi được lúc này: đã quá thời hạn trả lời của Facebook hoặc khách đã chặn Page",
  template_variable_missing: "Mẫu trả lời thiếu thông tin để điền. Kiểm tra khách, đơn rồi thử lại",
  // Báo cáo
  bad_params: "Bộ lọc của báo cáo không hợp lệ. Tải lại trang rồi chọn lại",
  bad_date: "Ngày không hợp lệ: ngày đầu phải trước ngày cuối và không quá hôm nay",
  range_too_long: "Khoảng thời gian tối đa 366 ngày. Thu hẹp khoảng rồi xem lại",
  unknown_report: "Không có báo cáo này. Tải lại trang rồi thử lại",
  export_forbidden: "Bạn chưa được cấp quyền xuất Excel",
  run_not_found: "Không tìm thấy lần chạy báo cáo này",
  no_snapshot: "Chưa có số tồn của ngày này. Chọn ngày khác",
  run_not_ready: "Báo cáo chưa chạy xong. Chờ một lát rồi tải",
  run_expired: "Tệp đã hết hạn tải. Chạy lại báo cáo để có tệp mới",
  too_many_runs: "Bạn đang có nhiều báo cáo chờ chạy. Chờ xong bớt rồi tạo thêm",
  // Phần khởi động
  opening_exists: "Kho này đã có phiên kiểm kho mở sổ",
  warehouse_not_empty: "Kho đã có hàng hoặc phiếu kho, không mở sổ được",
  uncounted_lines: "Còn mã hàng chưa đếm. Đếm đủ rồi đăng",
  ambiguous_code: "Mã này trùng ở nhiều người bán. Chọn đúng mã hàng",
  unknown_code: "Không tìm thấy mã hàng này",
  negative_count: "Số đếm không được âm",
  import_already_applied: "Tệp này đã được cộng vào phiên kiểm rồi",
  legacy_return_exists: "Kiện hàng hoàn này đã được nhập trước đó",
  use_go_live: "Bật gửi tin ở mục Mở gửi Page",
  page_read_only: "Page đang chỉ xem, chưa bật được tự động",
  mode_mismatch: "Chế độ gửi của Page đã đổi. Tải lại trang rồi thử lại",
  old_tool_not_confirmed: "Xác nhận đã tắt tự động ở công cụ cũ trước khi mở gửi",
  tag_in_use: "Nhóm này đang dùng cho kịch bản VIP lâu chưa mua. Tắt kịch bản đó trước rồi xóa.",
  care_result_locked:
    "Không sửa được kết quả này. Chỉ sửa được kết quả của chính bạn, trong ngày, khi khách chưa có lần chăm sóc mới hơn",
  care_task_exists: "Khách đang có việc cùng loại chưa làm",
  customer_do_not_contact: "Khách này đang bật Không liên hệ. Tắt trong hồ sơ khách rồi thêm việc",
  customer_no_ads: "Khách này không nhận quảng cáo nên không thêm được việc mời mua",
  rule_not_configured: "Có quy tắc tự động chưa cài đặt cho Page này",
  import_exists: "Tệp này đã được nhập trước đó",
  run_in_progress: "Đang có một lượt chạy đêm mở chưa xong",
  step_out_of_order: "Làm xong bước trước rồi mới bắt đầu bước này",
  step_not_skippable: "Bước này không được bỏ qua",
  checkpoint_not_passed: "Mốc kiểm chưa đạt, chưa mở bán được",
  checkpoint_stale: "Kết quả kiểm đã cũ. Kiểm lại mốc rồi mở bán",
  not_decider: "Chỉ người quyết của lượt chạy mới làm được việc này",
  live_already_completed: "Đêm mở thật đã hoàn tất trước đó",
  run_closed: "Lượt chạy đã dừng hoặc đã xong",
  decider_invalid: "Người quyết phải là nhân viên đang làm và có quyền quyết đêm mở",
  exit_not_met: "Chưa đủ điều kiện kết thúc theo dõi sau mở bán",
  // Chương trình cộng tác viên (CTV)
  not_affiliate: "Người này chưa là cộng tác viên",
  affiliate_phone_taken: "Số điện thoại này đã có cộng tác viên khác dùng",
  already_applied: "Người này đã đăng ký rồi",
  terms_outdated: "Điều khoản đã có bản mới hơn. Tải lại rồi chọn lại",
  terms_exists: "Phiên bản điều khoản này đã có. Chọn ngày phiên bản khác",
  program_closed: "Chương trình CTV đang đóng, chưa nhận thao tác này",
  pilot_full: "Đã đủ số CTV của giai đoạn thử",
  tier_closed: "Nhóm CTV này chưa được mở",
  retroactive_rule: "Ngày hiệu lực không được trước hôm nay",
  self_approval: "Người lập không tự duyệt",
  payout_stale: "Có hoàn hàng mới, bấm Làm mới trước khi duyệt",
  payouts_locked: "Kỳ chi đang khóa vì sổ lệch",
  trial_required: "Cần xong một kỳ đối soát thử",
  tax_unconfirmed: "Chính sách thuế chưa xác nhận",
  period_not_ended: "Tháng chưa kết thúc",
  run_exists: "Đã có kỳ chi của tháng này",
  attribution_locked: "Đơn đã giao, cần quyền ghi đè",
  balance_open: "CTV còn số dư hay kỳ chi mở",
  click_too_old: "Lượt bấm đã quá hạn nhớ link",
  holder_mismatch: "Tên chủ tài khoản khác tên CTV, cần lý do",
  keys_missing: "Máy chủ chưa cấu hình khóa mã hóa. Báo người quản trị",
  invoice_blocked: "Hóa đơn còn lý do chặn, sửa rồi bấm Tạo lại trước khi phát hành",
  invoice_entity_inactive: "Pháp nhân xuất hóa đơn đang tắt hoặc chưa kết nối được với hãng",
  invoice_entity_missing: "Chưa có pháp nhân xuất hóa đơn",
  invoice_issued_locked: "Hóa đơn đã phát hành",
  invoice_issuing_in_progress: "Còn hóa đơn đang phát hành. Chờ phát hành xong rồi đổi hãng hoặc mã số thuế",
  invoice_name_inactive: "Tên này đã tắt, chọn tên khác",
  invoice_name_taken: "Tên này đã có",
  invoice_not_draft: "Chỉ xóa được hóa đơn nháp và hóa đơn cần xử lý",
  invoice_not_issued: "Hóa đơn chưa phát hành",
  invoice_order_before_start: "Đơn tạo trước ngày áp dụng xuất hóa đơn",
  invoice_order_not_delivered: "Đơn phải ở trạng thái Thành công mới tạo được hóa đơn",
  invoice_order_unsupported: "Đơn đổi, trả hàng và đơn bán lẻ tại cửa hàng không tạo hóa đơn",
  invoice_provider_unavailable: "Chưa lấy được tệp từ hãng hóa đơn, thử lại sau",
  payment_account_not_ready: "Tài khoản nhận tiền chưa đủ điều kiện để bật. Kiểm lại khóa và trạng thái",
  payment_method_unavailable: "Shop đang tắt cách thanh toán này",
  payment_link_disabled: "Chưa bật ở Cài đặt → Thanh toán",
  payment_link_unavailable: "Đơn không còn tạo được link thanh toán",
  payment_just_received: "Khách vừa chuyển khoản",
  order_already_paid: "Đơn đã trả đủ, không gắn thêm được",
  refund_not_open: "Đơn chưa có khoản phải hoàn nào đang mở. Chờ vài giây rồi bấm lại",
  payment_provider_unavailable: "Chưa hỏi được ngân hàng, thử lại sau",
  invoice_provider_unknown: "Hãng hóa đơn này chưa được bật trên máy chủ",
  invoice_series_invalid: "Ký hiệu hóa đơn phải viết liền 6 đến 8 ký tự chữ hoa và số",
  invoice_tax_code_invalid: "Mã số thuế phải có 10 hoặc 13 chữ số",
  policy_incomplete: "Thiếu điều kiện để mở chương trình (quy tắc mặc định, điều khoản, kỳ thử, thuế)",
  profile_unverified: "Hồ sơ nhận tiền của CTV vừa đổi, chưa duyệt lại: duyệt hồ sơ rồi làm tiếp",
  affiliate_suspended:
    "Kỳ chi có CTV đang tạm dừng hoặc đã đóng. Kỳ đang lập thì bấm Làm mới; kỳ đã duyệt thì ghi Chuyển lỗi cho khoản đó.",
  identity_unverified:
    "Kỳ chi có CTV chưa xác thực lại danh tính sau khi đổi họ tên hoặc SĐT. Xác thực ở hồ sơ CTV rồi làm tiếp. Chưa xác thực được thì bấm Làm mới (kỳ đang lập) hoặc ghi Chuyển lỗi (kỳ đã duyệt).",
  duplicate_identity: "CCCD này đã dùng ở hồ sơ CTV khác",
  affiliate_commission_paid: "Đơn này đã trả hoa hồng cho CTV. Việc này làm shop phải hoàn tiền, chỉ Chủ shop làm được",
  approval_required: "Việc này cần người khác duyệt. Tải lại trang rồi gửi duyệt",
  affiliate_buyer: "Người mua của đơn này là CTV nên đơn không được tính hoa hồng",
  request_open: "Đơn này đang có một đề nghị chờ duyệt. Xử lý đề nghị đó trước",
  default_rule_needed: "Chương trình đang chạy cần quy tắc mặc định: tạo bản mới và duyệt thay vì ngừng",
};

/** Câu cho từng lý do từ chối mã giảm giá (CouponRejectReason: checkCoupon.reason, thân lỗi coupon_rejected.reason). */
export const COUPON_REASON_MESSAGES: Readonly<Record<string, string>> = {
  not_found: "Không có mã này",
  disabled: "Mã đã bị tắt",
  not_started: "Mã chưa tới ngày dùng",
  expired: "Mã đã hết hạn",
  exhausted: "Mã đã hết lượt dùng",
  min_subtotal: "Đơn chưa đủ giá trị tối thiểu của mã",
  channel: "Mã không dùng cho kênh này",
  bound_other: "Mã dành riêng cho khách khác",
  customer_limit: "Khách đã dùng hết lượt của mã này",
  seller: "Mã không áp cho sản phẩm của người bán này",
  zero_discount: "Mã không giảm được cho đơn này",
};

/** Lỗi API có mã (thân {"error", "request_id", ...}). code rỗng khi thân không đúng dạng (ví dụ 502 của cổng vào). */
const forbiddenListeners = new Set<() => void>();

/** Nghe mọi lệnh ghi, lệnh xem bị máy chủ từ chối 403 (quyền đổi giữa chừng): vỏ tải lại /api/v1/me. Trả hàm hủy. */
export function onForbidden(fn: () => void): () => void {
  forbiddenListeners.add(fn);
  return () => {
    forbiddenListeners.delete(fn);
  };
}

export function emitForbidden(): void {
  for (const fn of forbiddenListeners) fn();
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | undefined;
  /** Các trường thêm của thân lỗi (ví dụ available, variantId). */
  readonly details: Readonly<Record<string, unknown>>;
  /** Thời gian chờ theo header Retry-After (ms); null khi không có hoặc sai dạng. */
  readonly retryAfterMs: number | null;

  constructor(o: {
    status: number;
    code: string;
    requestId?: string;
    details: Record<string, unknown>;
    retryAfterMs?: number | null;
  }) {
    super(`API ${String(o.status)} ${o.code}`);
    this.name = "ApiError";
    this.status = o.status;
    this.code = o.code;
    this.requestId = o.requestId;
    this.details = o.details;
    this.retryAfterMs = o.retryAfterMs ?? null;
  }
}

/** Yêu cầu không tới được máy chủ, hoặc không có câu trả lời: chưa rõ máy chủ đã làm hay chưa. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super("không tới được máy chủ", { cause });
    this.name = "NetworkError";
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Retry-After: số giây (RFC 9110 cũng cho ngày giờ HTTP; API chỉ gửi số giây). Sai dạng → null.
function parseRetryAfter(v: string | null): number | null {
  if (v === null || !/^\d+$/.test(v.trim())) return null;
  return Number(v.trim()) * 1000;
}

/** Kết quả của một hàm trong client sinh (dạng mặc định {data, error, response}). */
export interface ClientResult<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * Đổi kết quả của client sinh thành dữ liệu; lỗi HTTP → ApiError, không có câu trả lời → NetworkError.
 * Dùng: `unwrap(getProduct({ path: { id } }))`.
 */
export async function unwrap<T>(p: Promise<ClientResult<T>>): Promise<T> {
  let r: ClientResult<T>;
  try {
    r = await p;
  } catch (e) {
    throw new NetworkError(e);
  }
  const res = r.response;
  if (res === undefined) throw new NetworkError(r.error);
  if (res.ok) {
    // 2xx: máy chủ đã làm xong. Đọc thân hỏng (mạng rớt giữa chừng, thân sai dạng) → NetworkError để đường ghi giữ
    // khóa và gửi lại cùng khóa (máy chủ trả lại kết quả đã lưu), không coi là lỗi dứt khoát. Client sinh trả {} cho 204.
    if (r.error !== undefined || r.data === undefined)
      throw new NetworkError(r.error ?? new Error("2xx không có dữ liệu"));
    return r.data;
  }
  const body = isRecord(r.error) ? r.error : {};
  const { error: code, request_id: requestId, ...details } = body;
  throw new ApiError({
    status: res.status,
    code: typeof code === "string" ? code : "",
    requestId: typeof requestId === "string" ? requestId : undefined,
    details,
    retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
  });
}

// fill thay {tên} bằng trường số nguyên không âm của details; thiếu thì bỏ cả phần ": còn {tên}".
function fill(text: string, details: Readonly<Record<string, unknown>>): string {
  return text.replace(/(?::\s*[^{:]*)?\{(\w+)\}/g, (whole, name: string) => {
    const v = details[name];
    return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? whole.replace(`{${name}}`, String(v)) : "";
  });
}

/**
 * Đơn đã trả hoa hồng cho CTV, việc này làm shop phải hoàn tiền nên chỉ Chủ shop làm được (CTV-9). `only`: việc chỉ Chủ
 * shop làm được, nói theo hộp đang mở. Mã khác → undefined.
 */
export function paidCommissionText(
  err: unknown,
  only = "Việc này làm shop phải hoàn tiền, chỉ Chủ shop làm được.",
): string | undefined {
  if (!(err instanceof ApiError) || err.code !== "affiliate_commission_paid") return undefined;
  const paid = err.details.paidCommissionAmount;
  return `Đơn này đã trả ${typeof paid === "number" ? `${paid.toLocaleString("vi-VN")}đ ` : ""}hoa hồng. ${only}`;
}

/** Câu tiếng Việt cho một lỗi bất kỳ (ApiError, NetworkError hay lỗi khác). */
export function errorMessage(err: unknown): string {
  if (err instanceof NetworkError) return TEXT_NETWORK;
  if (!(err instanceof ApiError)) return TEXT_UNKNOWN_ERROR;
  const paid = paidCommissionText(err);
  if (paid !== undefined) return paid;
  const text = Object.hasOwn(ERROR_MESSAGES, err.code) ? ERROR_MESSAGES[err.code] : undefined;
  if (text !== undefined) return fill(text, err.details);
  return err.requestId === undefined ? TEXT_UNKNOWN_ERROR : `${TEXT_UNKNOWN_ERROR} (mã yêu cầu ${err.requestId})`;
}

/** Câu của một lỗi khi tải dữ liệu để xem (khối "Chưa tải được…"). */
export function readErrorMessage(err: unknown): string {
  return err instanceof NetworkError ? TEXT_NETWORK_READ : errorMessage(err);
}
