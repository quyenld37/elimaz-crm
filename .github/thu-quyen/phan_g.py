"""G. Đổi quyền khi người kia đang mở màn."""
from chung import *


def g():
    chu = may["chu"]
    don = dong("SELECT id, code FROM ord.orders WHERE status = 'confirmed' ORDER BY id DESC LIMIT 1")[0]
    with trinh_duyet() as b:
        for rong in (1512, 375):
            def trang(m):
                return len((m.p.locator("main").inner_text() if m.p.locator("main").count() else m.chu()).strip()) < 5

            with ca(f"G1 [{rong}] gỡ quyền"):
                x = tao_nv(f"g.mot.{rong}", "controller", hien="Đang Mở Màn")
                m = Man(b, rong, x)
                m.mo("/don", 1000)
                kiem(f"G1 [{rong}] đối chứng: đang xem danh sách đơn", don[1] in m.chu())
                m.p.evaluate("window.__con = 1")

                def con_don():
                    n = m.p.locator("nav[aria-label='Mục chính']" if rong < 600 else "[role=navigation][aria-label='Menu']")
                    return "Đơn" in " ".join(n.all_inner_texts())
                co_truoc = con_don()
                r = rieng(x, [HANG_CUA["catalog.read"]])
                kiem(f"G1 [{rong}] gỡ quyền: lần gọi API kế tiếp 403 ngay", r[0] == 200 and goi("GET", "/api/v1/orders", ai=x)[0] == 403, ma(r))
                m.api.clear()
                if rong > 600:
                    m.p.get_by_role("navigation", name="Menu").get_by_role("link", name="Lịch sử sửa xóa").first.click()
                else:
                    m.p.locator(f"a:has-text('{don[1]}')").first.click()
                m.yen(2500)
                t = m.chu()
                m.anh("G1-sau-khi-go-quyen")
                bi = [a for a in m.api if a[0] == 403]
                kiem(f"G1 [{rong}] bấm tiếp trên màn đang mở: không trắng, không lỗi JavaScript, có câu báo", not trang(m) and not m.loi and ("quyền" in t), m.loi or [z for z in t.splitlines() if "quyền" in z][:4])
                if rong < 600:
                    m.p.keyboard.press("Escape")
                    m.p.wait_for_timeout(800)
                het = time.time()
                while con_don() and time.time() - het < 75:
                    m.p.wait_for_timeout(1000)
                lau = round(time.time() - het)
                m.anh("G1-menu-sau")
                kiem(f"G1 [{rong}] menu tự rút theo quyền mới sau lần bấm bị từ chối (docs/plan/phan-quyen.md việc 1), không cần tải lại trang",
                     co_truoc and not con_don() and lau < 30 and m.p.evaluate("window.__con") == 1, f"{len(bi)} API 403; mục Đơn hàng còn trên menu thêm {lau} giây" + (" (hết giờ chờ, vẫn còn)" if con_don() else ""))
                m.mo("/don", 800)
                m.anh("G1-tai-lai")
                kiem(f"G1 [{rong}] tải lại: báo không có quyền, menu không còn mục Đơn hàng", KHONG_QUYEN in m.chu() and not con_don())
                rieng(x, [HANG_CUA["catalog.read"], HANG_CUA["order.read"]])
                m.mo("/don", 1000)
                kiem(f"G1 [{rong}] cấp lại quyền: vào được ngay, không phải đăng nhập lại", don[1] in m.chu())
                m.dong()

            with ca(f"G2 [{rong}] gỡ quyền lúc đang gõ dở form"):
                x = tao_nv(f"g.hai.{rong}", "controller", hien="Đang Gõ Đơn")
                m = Man(b, rong, x)
                m.mo("/don/moi", 1200)
                m.p.locator("#khach-sdt").fill("0999811223")
                m.p.wait_for_timeout(600)
                tich("controller", HANG_CUA["order.create"], False)
                m.p.get_by_role("button", name="Lưu", exact=True).last.click()
                m.yen(1800)
                m.anh("G2-dang-go-don")
                kiem(f"G2 [{rong}] đang gõ đơn thì nhóm mất quyền lên đơn: màn không trắng, không lỗi JavaScript", not trang(m) and not m.loi, m.loi or m.chu()[-250:])
                r = goi("POST", "/api/v1/orders", {}, ai=x)
                kiem(f"G2 [{rong}] máy chủ từ chối lên đơn ngay", ma(r) == "403 forbidden", ma(r))
                tich("controller", HANG_CUA["order.create"], True)
                m.dong()

            with ca(f"G2 [{rong}] gỡ quyền sửa đơn lúc form đã điền đủ"):
                x = tao_nv(f"g.sua.{rong}", "controller", hien="Đang Sửa Đơn")
                m = Man(b, rong, x)

                def sua(ten):
                    m.mo(f"/don?don={don[0]}", 1200)
                    m.p.get_by_role("button", name="Thao tác").last.click()
                    m.p.get_by_role("menuitem", name="Sửa", exact=True).click()
                    m.p.locator("#khach-name").wait_for()
                    m.p.wait_for_timeout(1000)
                    m.p.locator("#khach-name").fill(ten)
                ten_db = lambda: dong(f"SELECT ship_address->>'name' FROM ord.orders WHERE id = '{don[0]}'")[0][0]
                sua(f"Tên Được Lưu {rong}")
                m.p.get_by_role("button", name="Lưu", exact=True).last.click()
                m.yen(2500)
                kiem(f"G2 [{rong}] đối chứng: còn quyền thì sửa đơn lưu được", ten_db() == f"Tên Được Lưu {rong}", ten_db())
                sua("Tên Không Được Lưu")
                r = tich("controller", HANG_CUA["order.update"], False)
                m.api.clear()
                m.p.get_by_role("button", name="Lưu", exact=True).last.click()
                m.yen(1500)
                m.anh("G2-luu-bi-tu-choi")
                t = m.chu()
                kiem(f"G2 [{rong}] bấm Lưu sau khi bị gỡ quyền: máy chủ 403, có câu báo, đơn không đổi, chữ đang gõ còn nguyên, không trắng",
                     r[0] == 200 and any(z[0] == 403 and z[1] != "GET" for z in m.api) and "quyền" in t and ten_db() == f"Tên Được Lưu {rong}" and not m.loi and not trang(m)
                     and m.p.locator("#khach-name").count() == 1 and m.p.locator("#khach-name").input_value() == "Tên Không Được Lưu", ([z for z in m.api if z[0] >= 400], [z for z in t.splitlines() if "quyền" in z][:3], m.loi))
                tich("controller", HANG_CUA["order.update"], True)
                m.dong()

            with ca(f"G3 [{rong}] khóa, đặt lại mật khẩu lúc đang mở màn"):
                x = tao_nv(f"g.ba.{rong}", "controller", hien="Bị Khóa Giữa Chừng")
                m = Man(b, rong, x)
                m.mo("/don", 1000)
                moi = mat_khau()
                goi("PUT", f"/api/v1/identity/staff/{x['id']}/password", {"password": moi}, ai=chu)
                if rong > 600:
                    m.p.get_by_role("navigation", name="Menu").get_by_role("link", name="Lịch sử sửa xóa").first.click()
                else:
                    m.p.locator(f"a:has-text('{don[1]}')").first.click()
                m.yen(2000)
                m.anh("G3-hoi-dang-nhap-lai")
                kiem(f"G3 [{rong}] bị đặt lại mật khẩu: bấm tiếp thì hiện ô đăng nhập lại, không trắng", m.p.locator("#dn-ten").count() == 1 and not m.loi, m.p.url)
                m.dang_nhap(x["ten"], moi)
                m.yen(2500)
                m.anh("G3-lam-tiep")
                kiem(f"G3 [{rong}] đăng nhập lại tại chỗ rồi làm tiếp được", m.p.locator("#dn-ten").count() == 0 and not trang(m) and not m.loi, m.p.url)
                m.dong()

            with ca(f"G4 [{rong}] đổi nhóm, đổi kho, đổi giới hạn"):
                x = tao_nv(f"g.bon.{rong}", "controller", hien="Đổi Nhóm Giữa Chừng")
                m = Man(b, rong, x)
                m.mo("/kho/phieu", 1000)
                kiem(f"G4 [{rong}] đối chứng: đang ở màn kho", KHONG_QUYEN not in m.chu())
                r = xep(x, "vendor")
                m.p.reload()
                m.yen(1000)
                kiem(f"G4 [{rong}] đổi sang nhóm Nhà cung cấp: màn kho báo không có quyền, không trắng", r[0] == 200 and KHONG_QUYEN in m.chu() and not trang(m))
                m.anh("G4-doi-nhom")
                xep(x, "controller")
                m.mo("/don", 1000)
                co = don[1] in m.chu()
                gioi_han(ownOrders=True)
                m.mo("/don", 1000)
                kiem(f"G4 [{rong}] bật 'chỉ đơn mình tạo': danh sách đang có đơn thành rỗng, có câu báo rỗng", co and don[1] not in m.chu() and not trang(m) and not m.loi, m.chu()[-150:])
                m.anh("G4-gioi-han")
                gioi_han()
                m.dong()
