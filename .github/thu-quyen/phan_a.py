"""A. Đăng nhập."""
from chung import *

SAI = "Tên đăng nhập hoặc mật khẩu không đúng"
NHIEU = "Bạn thử quá nhiều lần, đợi 10 phút"


def a():
    chu = may["chu"]
    nv = tao_nv("thu.ngan", "controller", hien="Kiểm Soát Thử")
    with trinh_duyet() as b:
        with ca("A1 đăng nhập đúng, sai, tên lạ"):
            for rong in (1512, 375):
                m = Man(b, rong)
                m.mo("/don")
                kiem(f"A1 [{rong}] chưa đăng nhập mà mở thẳng /don thì về màn đăng nhập", "/dang-nhap" in m.p.url and m.p.locator("#dn-ten").count() == 1, m.p.url)
                m.anh("A1-dang-nhap")
                m.dang_nhap(nv["ten"], "Sai-mat-khau-123")
                m.p.get_by_text(SAI).wait_for()
                kiem(f"A1 [{rong}] sai mật khẩu: báo đúng câu, ô mật khẩu tự xóa", m.p.input_value("#dn-mat-khau") == "", SAI)
                m.anh("A1-sai-mat-khau")
                m2 = Man(b, rong)
                m2.mo("/dang-nhap").dang_nhap("khong.co.ai", "Sai-mat-khau-123")
                m2.p.get_by_text(SAI).wait_for()
                kiem(f"A1 [{rong}] tên lạ: cùng một câu với sai mật khẩu", SAI in m2.chu())
                m2.dong()
                m.dang_nhap(nv["ten"].upper(), nv["pw"])
                m.p.wait_for_url(lambda u: "/dang-nhap" not in u)
                m.yen()
                kiem(f"A1 [{rong}] đăng nhập đúng (gõ tên chữ HOA) thì vào lại /don", m.p.url.split("8443")[1].startswith("/don") and m.p.get_by_role("heading", name="Đơn hàng").count() > 0, m.p.url)
                if rong > 600:
                    kiem("A1 [1512] góc tài khoản dưới menu hiện tên người đang đăng nhập", "Kiểm Soát Thử" in m.p.content(), m.p.get_by_role("button", name=re.compile("^Tài khoản")).last.inner_text())
                m.anh("A1-vao-duoc")
                m.dong()
            t = {}
            for ten in (nv["ten"], "ten.la.hoan.toan"):
                s = time.time()
                r = vao(ten, "Sai-mat-khau-123", dia_chi="192.0.2.77")[0]
                t[ten] = (ma(r), json.dumps(r[1], sort_keys=True).replace(str(r[1].get("request_id")), ""), round(time.time() - s, 2))
            x = list(t.values())
            kiem("A1 API: sai mật khẩu và tên lạ trả cùng mã, cùng thân, thời gian lệch < 0,3 giây", x[0][:2] == x[1][:2] and abs(x[0][2] - x[1][2]) < .3, [y[0::2] for y in x])

        with ca("A2 khóa tạm"):
            k = tao_nv("bi.khoa.tam", "cs", hien="Bị Khóa Tạm")
            kq = [ma(vao(k["ten"], "Sai-mat-khau-123", dia_chi="192.0.2.80")[0]) for _ in range(5)]
            r = vao(k["ten"], k["pw"], dia_chi="192.0.2.81")[0]
            kiem("A2 sai 5 lần rồi nhập ĐÚNG từ máy lạ: vẫn bị từ chối, cùng mã với sai mật khẩu", ma(r) == kq[0] and r[0] == 401, kq + [ma(r)])
            m = Man(b, 1512, dia_chi="192.0.2.82")
            m.mo("/dang-nhap").dang_nhap(k["ten"], k["pw"])
            m.p.get_by_text(SAI).wait_for()
            m.anh("A2-khoa-tam")
            kiem("A2 màn: đang khóa tạm, nhập đúng cũng báo cùng câu (không lộ là đang khóa)", SAI in m.chu())
            m.dong()
            kiem("A2 người đang làm việc không bị văng khi có người ngoài gõ sai", me(k)[0] == 200)
            r = vao(k["ten"], k["pw"], quen=k["quen"], dia_chi="192.0.2.83")[0]
            kiem("A2 máy quen vẫn đăng nhập được trong lúc máy lạ bị khóa tạm", r[0] == 204, ma(r))
            trong_shop(f"UPDATE identity.user_credentials SET locked_until = now() - interval '1 second' WHERE user_id = '{k['id']}'")
            r = vao(k["ten"], k["pw"], dia_chi="192.0.2.84")[0]
            kiem("A2 hết 15 phút (tua giờ trong database) thì máy lạ vào lại được", r[0] == 204, ma(r))
            kq = [vao(f"la.{i}", "Sai-mat-khau-123", dia_chi="192.0.2.90")[0][0] for i in range(22)]
            kiem("A2 một địa chỉ thử quá 20 lần trong 10 phút thì 429", kq[:20] == [401] * 20 and kq[20:] == [429, 429], kq)
            m = Man(b, 375, dia_chi="192.0.2.90")
            m.mo("/dang-nhap").dang_nhap(nv["ten"], nv["pw"])
            m.p.get_by_text(NHIEU).wait_for()
            m.anh("A2-qua-nhieu-lan")
            kiem("A2 màn báo quá nhiều lần", True, NHIEU)
            m.dong()

        with ca("A3 nhiều máy, đổi mật khẩu"):
            d = tao_nv("doi.mk", "controller", hien="Đổi Mật Khẩu")
            may1, may2 = Man(b, 1512, dia_chi="192.0.2.101"), Man(b, 375, dia_chi="192.0.2.102")
            for m in (may1, may2):
                m.mo("/dang-nhap").dang_nhap(d["ten"], d["pw"])
                m.p.wait_for_url(lambda u: "/dang-nhap" not in u)
            ds = goi("GET", "/api/v1/auth/sessions", ai=d)[1]["sessions"]
            kiem("A3 mở ba máy cùng lúc đều sống, danh sách phiên có đủ ba", len(ds) == 3 and sum(s["current"] for s in ds) == 1, f"{len(ds)} phiên")
            may1.mo("/tai-khoan")
            may1.anh("A3-tai-khoan")
            nut = may1.p.get_by_role("button", name="Đổi mật khẩu", exact=True)

            def doi(cu, moi, lai=None):
                may1.p.fill("#tk-mk-cu", cu), may1.p.fill("#tk-mk-moi", moi), may1.p.fill("#tk-mk-lai", lai or moi)
                nut.click()
                may1.p.wait_for_timeout(1500)
                return may1.chu()
            kiem("A3 mật khẩu ngắn bị từ chối", "ít nhất 12 ký tự" in doi(d["pw"], "Ngan-123"))
            t = doi(d["pw"], "password123456")
            kiem("A3 mật khẩu dễ đoán bị từ chối", "dễ đoán" in t, "password123456")
            may1.anh("A3-mat-khau-yeu")
            kiem("A3 mật khẩu chứa tên đăng nhập bị từ chối", "không được chứa tên đăng nhập" in doi(d["pw"], d["ten"] + "-2026-dai"))
            moi = mat_khau()
            t = doi(mat_khau(), moi)
            kiem("A3 sai mật khẩu hiện tại bị từ chối", "không đúng" in t.lower() or "chưa đúng" in t.lower(), [x for x in t.splitlines() if "mật khẩu" in x.lower()][-4:])
            for yeu in ("Ngan-123", "password123456", d["ten"] + "-2026-dai", d["pw"]):
                r = goi("PUT", "/api/v1/me/password", {"current": d["pw"], "next": yeu}, ai=d)
                kiem(f"A3 API cũng từ chối mật khẩu yếu ({'trùng mật khẩu cũ' if yeu == d['pw'] else yeu})", ma(r) == "422 password_policy", ma(r))
            t = doi(d["pw"], moi)
            kiem("A3 đổi mật khẩu đúng: có câu báo đã đổi", "Đã đổi mật khẩu" in t)
            may1.anh("A3-da-doi")
            may1.mo("/don")
            kiem("A3 máy vừa đổi vẫn dùng tiếp", "/dang-nhap" not in may1.p.url and may1.p.locator("#dn-ten").count() == 0)
            kiem("A3 phiên cũ ở máy khác bị đóng (API 401)", me(d)[0] == 401)
            may2.mo("/don")
            may2.yen(1200)
            kiem("A3 máy khác bị đưa về đăng nhập", may2.p.locator("#dn-ten").count() == 1, may2.p.url)
            may2.anh("A3-may-khac-bi-dong")
            kiem("A3 mật khẩu cũ không vào được, mật khẩu mới vào được", vao(d["ten"], d["pw"])[0][0] == 401 and vao(d["ten"], moi)[0][0] == 204)
            may2.dong()

        with ca("A4 đăng xuất"):
            ck = next(c["value"] for c in may1.ctx.cookies() if c["name"] == "__Host-crm_session")
            may1.p.get_by_role("button", name=re.compile("^Tài khoản")).last.click()
            may1.p.get_by_role("menuitem", name="Đăng xuất").click()
            may1.p.locator("#dn-ten").wait_for()
            kiem("A4 đăng xuất trên màn thì về đăng nhập, cookie cũ không dùng lại được", goi("GET", "/api/v1/me", phien=che(ck))[0] == 401)
            may1.mo("/don")
            kiem("A4 bấm lại đường cũ vẫn phải đăng nhập", may1.p.locator("#dn-ten").count() == 1)
            may1.dong()

        with ca("A5 đóng một phiên từ xa"):
            p1, p2 = vao(nv["ten"], nv["pw"])[1], vao(nv["ten"], nv["pw"])[1]
            s2 = next(s["id"] for s in goi("GET", "/api/v1/auth/sessions", phien=p2)[1]["sessions"] if s["current"])
            r = goi("DELETE", f"/api/v1/auth/sessions/{s2}", phien=p1)
            kiem("A5 đóng một phiên của mình từ máy khác", r[0] == 204 and goi("GET", "/api/v1/me", phien=p2)[0] == 401 and goi("GET", "/api/v1/me", phien=p1)[0] == 200, ma(r))
            sc = goi("GET", "/api/v1/auth/sessions", ai=chu)[1]["sessions"][0]["id"]
            r = goi("DELETE", f"/api/v1/auth/sessions/{sc}", phien=p1)
            kiem("A5 không đóng được phiên của người khác", r[0] == 404 and me(chu)[0] == 200, ma(r))

        with ca("A6 tài khoản bị khóa"):
            for rong in (1512, 375):
                k = tao_nv(f"bi.khoa.{rong}", "controller", hien="Người Bị Khóa")
                m = Man(b, rong, k)
                m.mo("/don")
                truoc = m.p.locator("#dn-ten").count() == 0
                r = goi("POST", f"/api/v1/identity/users/{k['id']}/lock", ai=chu)
                m.p.reload()
                m.yen(1200)
                m.anh("A6-bi-khoa-van-ra")
                kiem(f"A6 [{rong}] đang mở màn mà bị khóa: tải lại là văng ra đăng nhập", truoc and r[0] == 200 and m.p.locator("#dn-ten").count() == 1, ma(r))
                m.dang_nhap(k["ten"], k["pw"])
                m.p.get_by_text(SAI).wait_for()
                kiem(f"A6 [{rong}] tài khoản khóa đăng nhập đúng mật khẩu: cùng câu báo", vao(k["ten"], k["pw"], quen=k["quen"])[0][0] == 401)
                goi("POST", f"/api/v1/identity/users/{k['id']}/unlock", ai=chu)
                kiem(f"A6 [{rong}] mở khóa: phiên cũ không sống lại, đăng nhập mới vào được", me(k)[0] == 401 and vao(k["ten"], k["pw"], dia_chi="192.0.2.120")[0][0] == 204)
                m.dong()
        n = dong("SELECT action, count(*) FROM identity.audit_logs WHERE action LIKE 'identity.%' OR action LIKE 'auth.%' GROUP BY 1 ORDER BY 1")
        kiem("A7 nhật ký có ghi các việc tài khoản", len(n) > 3, dict(n))
        t = trong_shop("SELECT coalesce(string_agg(coalesce(before::text,'') || coalesce(after::text,''), ''), '') FROM identity.audit_logs")
        kiem("A7 nhật ký không chứa mật khẩu, cookie", not any(v in t for v in bi_mat))


def cho15():
    """Khóa tạm 15 phút, chờ thật bằng đồng hồ, không tua giờ."""
    k = tao_nv("cho.that", "cs", hien="Chờ Thật")
    with trinh_duyet() as b, ca("A8 chờ thật 15 phút"):
        dau = time.time()
        for _ in range(5):
            vao(k["ten"], "Sai-mat-khau-123", dia_chi="192.0.2.80")
        khoa = time.time()
        kiem("A8 vừa sai 5 lần: nhập đúng từ máy lạ bị từ chối", vao(k["ten"], k["pw"], dia_chi="192.0.2.81")[0][0] == 401)
        time.sleep(max(0, dau + 14 * 60 - time.time()))
        kiem("A8 phút thứ 14 vẫn bị từ chối", vao(k["ten"], k["pw"], dia_chi="192.0.2.82")[0][0] == 401)
        time.sleep(max(0, khoa + 15 * 60 + 10 - time.time()))
        m = Man(b, 375, dia_chi="192.0.2.83")
        m.mo("/dang-nhap").dang_nhap(k["ten"], k["pw"])
        m.p.wait_for_url(lambda u: "/dang-nhap" not in u)
        kiem("A8 quá 15 phút: đăng nhập trên màn vào được", "/dang-nhap" not in m.p.url, m.p.url)
        m.dong()
