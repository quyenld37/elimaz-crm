"""Diễn tập chuyển đăng nhập theo docs/RUNBOOK.md. Câu SQL lấy nguyên văn từ RUNBOOK. Mọi bí mật sinh lúc chạy và che trong log."""
import base64, collections, http.client, itertools, json, os, pathlib, pty, re, secrets, select, statistics, subprocess, sys, threading, time, urllib.parse, uuid

GOC = pathlib.Path(__file__).resolve().parents[2]
RUNBOOK = (GOC / "docs/RUNBOOK.md").read_text()
ENV = pathlib.Path(os.environ["RUNNER_TEMP"]) / "dien-tap.env"
ORIGIN = "https://crm.invalid"
DC = ["docker", "compose", "-f", str(GOC / "docker/compose.prod.yml"), "-f", str(GOC / ".github/dien-tap/compose.yml"),
      "--env-file", str(ENV), "--profile", "migrate"]
CHU, KHO = "chu@dien-tap.test", "kho@dien-tap.test"
bien, bi_mat, ket_qua = {}, [], []


def che(v):
    print(f"::add-mask::{v}", flush=True)
    bi_mat.append(v)
    return v


def mat_khau():
    return che("Dt-" + secrets.token_urlsafe(18))


def sach(s):
    for v in bi_mat:
        s = s.replace(v, "***")
    return s


def kiem(ten, dat, ghi=""):
    ket_qua.append((ten, bool(dat), sach(str(ghi))))
    print(("ĐẠT   " if dat else "KHÔNG ") + ten + (f"  [{sach(str(ghi))}]" if ghi != "" else ""), flush=True)
    return dat


def chay(cmd, vao=None, bat=True):
    p = subprocess.run(cmd, input=vao, text=True, capture_output=True, timeout=300)
    if bat and p.returncode:
        print(sach(p.stdout[-3000:] + p.stderr[-3000:]), flush=True)
        raise SystemExit(f"lệnh lỗi {p.returncode}: {' '.join(cmd[-4:])}")
    return p


def dat_bien(**kw):
    bien.update(kw)
    ENV.write_text("".join(f"{k}={v}\n" for k, v in bien.items()))
    ENV.chmod(0o600)


def khoi_sql(co):
    """Khối ```sql đầu tiên của RUNBOOK có chuỗi co, bỏ thụt lề."""
    for m in re.finditer(r"^( *)```sql\n(.*?)^ *```", RUNBOOK, re.S | re.M):
        if co in m[2]:
            return "\n".join(d[len(m[1]):] for d in m[2].splitlines()) + "\n"
    raise SystemExit("RUNBOOK thiếu khối SQL: " + co)


def psql(sql, vai="crm_owner"):
    return chay(DC + ["exec", "-T", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-U", vai, "-d", "crm"], sql).stdout.strip()


def shop():
    return psql("SELECT id FROM platform.tenants")


def trong_shop(sql):
    return psql(f"BEGIN; SELECT set_config('app.tenant_id', '{shop()}', true);\n{sql};\nCOMMIT;").split("\n", 1)[-1]


def runbook_sql(co):
    return psql(khoi_sql(co).replace("<mã shop>", shop())).splitlines()


def dung_len():
    s = lambda: che(secrets.token_hex(24))
    for d in (GOC / "docker/compose.prod.env.example").read_text().splitlines():
        if d and not d.startswith("#"):
            k, v = d.split("=", 1)
            bien[k] = v
    chu, app, fs = s(), s(), s()
    dat_bien(CRM_IMAGE="crm:dien-tap", CRM_POSTGRES_IMAGE="crm-postgres:dien-tap", POSTGRES_PASSWORD=s(), HEALTH_TOKEN=s(),
             SELFTEST_WEBHOOK_SECRET=s(), S3_ACCESS_KEY_ID=s(), S3_SECRET_ACCESS_KEY=s(),
             CRM_APP_DATABASE_URL=f"postgres://crm_app:{app}@postgres:5432/crm?sslmode=disable",
             CRM_OWNER_DATABASE_URL=f"postgres://crm_owner:{chu}@postgres:5432/crm?sslmode=disable",
             ACCESS_TEAM_DOMAIN="devaccess:8443", ACCESS_AUD="dien-tap-aud", ACCESS_MFA_CLAIM="amr", ACCESS_MFA_VALUES="mfa",
             CONSOLE_ORIGINS=ORIGIN, STAFF_AUTH="access", SESSION_KEYS="")
    chay(DC + ["up", "-d", "--wait", "postgres", "devaccess"])
    sql = khoi_sql("CREATE ROLE crm_owner")
    for v in (chu, app, fs):
        sql = sql.replace("<mới>", v, 1)
    psql(sql, "postgres")
    chay(DC + ["run", "--rm", "-T", "crm-migrate"])
    chay(DC + ["run", "--rm", "-T", "crm-migrate", "seed-dev", CHU])
    len_api()


nhat_ky = []  # log của mọi container crm-api đã chạy: đổi chế độ là dựng lại, log cũ mất


def len_api():
    if c := cid():
        p = chay(["docker", "logs", c])
        nhat_ky.append(p.stdout + p.stderr)
    chay(DC + ["up", "-d", "--wait", "crm-api"])


def cid(dv="crm-api"):
    return chay(DC + ["ps", "-q", dv]).stdout.strip()


def ip(dv, mang):
    return chay(["docker", "inspect", "-f", f'{{{{(index .NetworkSettings.Networks "crm_{mang}").IPAddress}}}}', cid(dv)]).stdout.strip()


may = {}  # địa chỉ crm-api, đọc lại sau mỗi lần dựng


def goi(cach, duong, than=None, the=None, phien=None, quen=None, dia_chi="203.0.113.10", khoa=True, noi=None):
    h = {"Host": "crm.invalid", "Origin": ORIGIN, "Cf-Connecting-Ip": dia_chi}
    cks = [f"__Host-crm_session={phien}"] * bool(phien) + [f"__Host-crm_device={quen}"] * bool(quen)
    if cks:
        h["Cookie"] = "; ".join(cks)
    if the:
        h["Cf-Access-Jwt-Assertion"] = the
    if cach != "GET":
        h["Content-Type"] = "application/json"
        if khoa:
            h["Idempotency-Key"] = str(uuid.uuid4())
    c = noi or http.client.HTTPConnection(may["ip"], 4190, timeout=30)
    c.request(cach, duong, None if than is None else json.dumps(than).encode(), h)
    r = c.getresponse()
    raw = r.read()
    if noi is None:
        c.close()
    try:
        obj = json.loads(raw) if raw else {}
    except ValueError:
        obj = {}
    return r.status, obj, r.headers.get_all("Set-Cookie") or []


def ma(r):
    return f"{r[0]} {r[1].get('error', '') if isinstance(r[1], dict) else ''}".strip()


def the(email):
    c = http.client.HTTPConnection(ip("devaccess", "default"), 4195, timeout=10)
    c.request("GET", "/token?" + urllib.parse.urlencode({"email": email}))
    return che(c.getresponse().read().decode().strip())


def vao(ten, pw, **kw):
    r = goi("POST", "/api/v1/auth/login", {"username": ten, "password": pw}, khoa=False, **kw)
    ck = {c.split("=", 1)[0]: che(c.split("=", 1)[1].split(";")[0]) for c in r[2]}
    return r, ck.get("__Host-crm_session"), ck.get("__Host-crm_device")


def me(**kw):
    return goi("GET", "/api/v1/me", **kw)


def che_do(v):
    dat_bien(STAFF_AUTH=v)
    len_api()
    may["ip"] = ip("crm-api", "edge")


def go_tty(cmd, tra_loi):
    """Chạy cmd trong một terminal thật (pty), chờ từng câu hỏi rồi gõ như người."""
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(cmd[0], cmd)
    man, tim, con, han = "", 0, list(tra_loi), time.time() + 90
    while time.time() < han:
        if select.select([fd], [], [], 1)[0]:
            try:
                b = os.read(fd, 4096)
            except OSError:
                break
            if not b:
                break
            man += b.decode(errors="replace")
        if con and (i := man.find(con[0][0], tim)) >= 0:
            tim = i + len(con[0][0])
            time.sleep(0.5)  # người gõ sau khi thấy câu hỏi
            os.write(fd, (con.pop(0)[1] + "\n").encode())
    else:
        os.kill(pid, 9)
    return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), man


def dat_mk(ten, pw, email=None, xac_nhan=None):
    cmd = DC + ["run", "--rm", "-it", "crm-migrate", "identity", "set-password", "--username", ten]
    if email:
        cmd += ["--email", email]
    rc, man = go_tty(cmd, [("Mật khẩu mới: ", pw), ("mật khẩu mới: ", pw), ("xác nhận: ", xac_nhan or ten)])
    lo = pw in man
    print("  màn hình: " + " / ".join(d.strip() for d in sach(man).splitlines() if "mật khẩu" in d.lower() or "tên đăng nhập" in d or "chưa đổi" in d))
    return rc, man, lo


def dau_vet():
    return trong_shop("""SELECT coalesce(string_agg(u.id::text || coalesce(u.username::text, '-') || coalesce(md5(c.password_hash), '-'), ',' ORDER BY u.id), '')
        || (SELECT count(*) FROM platform.metrics_minute WHERE name = 'login_password_server')
        FROM identity.users u LEFT JOIN identity.user_credentials c ON c.user_id = u.id""")


def buoc_1():
    che_do("access")
    t = the(CHU)
    r = me(the=t)
    kiem("access lúc đầu: thẻ của chủ vào được", r[0] == 200, ma(r))
    r = goi("POST", "/api/v1/identity/users", {"email": KHO, "displayName": "Kho Thử"}, the=t)
    kiem("access: tạo nhân viên bằng email như cũ", r[0] == 201, ma(r))
    nv = r[1]
    r = goi("PUT", f"/api/v1/identity/staff/{nv['id']}/access", {"version": nv["version"], "roleKey": "stock_staff", "warehouseIds": None}, the=t)
    kiem("access: xếp nhóm kho", r[0] == 200, ma(r))

    dat_bien(SESSION_KEYS="k1:" + che(base64.b64encode(secrets.token_bytes(32)).decode()))
    che_do("access")
    kiem("B1: đặt SESSION_KEYS, giữ access, api lên và thẻ vẫn vào được", me(the=t)[0] == 200)
    n = runbook_sql("u.username IS NULL OR c.user_id IS NULL")
    kiem("B1: SQL đếm người thiếu, trước khi đặt", n[-1] == "2", n[-1])

    pw = {"chu": mat_khau(), "kho": mat_khau()}
    truoc = dau_vet()
    rc, man, _ = dat_mk("chu.shop", pw["chu"], CHU, xac_nhan="chu.shopp")
    kiem("B1: gõ lại sai tên thì thoát khác 0, không đổi gì, không ghi chỉ số", rc != 0 and dau_vet() == truoc, f"mã thoát {rc}")
    p = chay(DC + ["run", "--rm", "-T", "crm-migrate", "identity", "set-password", "--username", "chu.shop", "--email", CHU],
             f"{pw['chu']}\n{pw['chu']}\nchu.shop\n", bat=False)
    kiem("B1: không có TTY thì từ chối, không đổi gì", p.returncode != 0 and dau_vet() == truoc and "bàn phím" in p.stderr, f"mã thoát {p.returncode}")
    rc, man, lo = dat_mk("chu.shop", pw["chu"], CHU)
    kiem("B1: set-password lần đầu (--username --email) qua TTY", rc == 0 and "đã đặt mật khẩu cho" in man and "gán mới" in man, f"mã thoát {rc}")
    kiem("B1: mật khẩu không hiện trên màn hình", not lo)
    rc, man, _ = dat_mk("kho.mot", pw["kho"], KHO)
    kiem("B1: set-password cho nhân viên", rc == 0, f"mã thoát {rc}")
    pw["chu"] = mat_khau()
    rc, man, _ = dat_mk("chu.shop", pw["chu"])
    kiem("B1: set-password lần sau, không --email", rc == 0 and "gán mới" not in man, f"mã thoát {rc}")
    n = runbook_sql("u.username IS NULL OR c.user_id IS NULL")
    kiem("B1: SQL đếm người thiếu ra 0", n[-1] == "0", n[-1])
    kiem("B1: có chỉ số cho cảnh báo password-server", psql("SELECT sum(sum) FROM platform.metrics_minute WHERE name = 'login_password_server'") == "3")
    kiem("B1: ở access, đăng nhập bằng mật khẩu là 404", vao("chu.shop", pw["chu"])[0][0] == 404)
    return t, pw


def buoc_4(t, pw):
    che_do("password")
    kiem("B4: chỉ có thẻ Access thì 401", me(the=t)[0] == 401, ma(me(the=t)))
    r, p1, q1 = vao("CHU.shop", pw["chu"], the=t)
    kiem("B4: chủ đăng nhập (thẻ Access vẫn đi kèm)", r[0] == 204 and p1 and q1, ma(r))
    r = me(phien=p1, the=t)
    kiem("B4: /me của chủ", r[0] == 200 and r[1].get("isOwner") and r[1].get("username") == "chu.shop", ma(r))
    _, p2, _ = vao("chu.shop", pw["chu"], dia_chi="203.0.113.11")
    r = goi("PUT", "/api/v1/me/password", {"current": pw["chu"], "next": pw["chu"]}, phien=p1, quen=q1)
    kiem("B4: mật khẩu mới trùng cũ → 422 password_policy", ma(r) == "422 password_policy", ma(r))
    moi = mat_khau()
    r = goi("PUT", "/api/v1/me/password", {"current": moi, "next": mat_khau()}, phien=p1, quen=q1)
    kiem("B4: sai mật khẩu cũ → 422 wrong_password", ma(r) == "422 wrong_password", ma(r))
    r = goi("PUT", "/api/v1/me/password", {"current": pw["chu"], "next": moi}, phien=p1, quen=q1)
    kiem("B4: tự đổi mật khẩu", r[0] == 204, ma(r))
    kiem("B4: phiên đang dùng còn, phiên khác đóng", me(phien=p1)[0] == 200 and me(phien=p2)[0] == 401)
    r = goi("POST", "/api/v1/auth/logout", {}, phien=p1)
    kiem("B4: đăng xuất, phiên cũ 401", r[0] == 204 and me(phien=p1)[0] == 401, ma(r))
    kiem("B4: mật khẩu cũ không vào được", vao("chu.shop", pw["chu"])[0][0] == 401)
    pw["chu"] = moi
    r, p1, q1 = vao("chu.shop", moi, quen=q1)
    kiem("B4: đăng nhập lại bằng mật khẩu mới", r[0] == 204, ma(r))

    kho_tk = {"username": "quan.ly", "password": mat_khau(), "displayName": "Quản Lý Thử", "roleKey": "director", "warehouseIds": None}
    r = goi("POST", "/api/v1/identity/users", kho_tk, phien=p1)
    kiem("B4: chủ tạo tài khoản quản lý", r[0] == 201, ma(r))
    r = goi("GET", "/api/v1/identity/permission-matrix", phien=p1)
    v = next((x["version"] for x in r[1].get("roles", []) if x["key"] == "director"), None)
    r = goi("PUT", "/api/v1/identity/roles/director/functions/" + urllib.parse.quote("doanh-nghiep/nhan-vien/danh-sach-nhan-vien", safe=""), {"on": True, "version": v}, phien=p1)
    kiem("B4: chủ tích quyền quản lý nhân viên cho nhóm", r[0] == 200, ma(r))
    r, m, _ = vao("quan.ly", kho_tk["password"], dia_chi="203.0.113.12")
    kiem("B4: quản lý đăng nhập", r[0] == 204, ma(r))
    tk = {"username": "ban.hang", "password": mat_khau(), "displayName": "Bán Hàng Thử", "roleKey": "sales", "warehouseIds": None}
    r = goi("POST", "/api/v1/identity/users", tk, phien=m)
    kiem("B4: quản lý tạo tài khoản bán hàng (không có email)", r[0] == 201, ma(r))
    bh = r[1].get("id")
    r = goi("POST", "/api/v1/identity/users", {**tk, "username": "cao.hon", "roleKey": "controller"}, phien=m)
    kiem("B4: quản lý không tạo được người quyền cao hơn", ma(r) == "403 grant_exceeds_actor", ma(r))
    _, b, _ = vao("ban.hang", tk["password"], dia_chi="203.0.113.13")
    kiem("B4: bán hàng vào được", me(phien=b)[0] == 200)
    moi_bh = mat_khau()
    r = goi("PUT", f"/api/v1/identity/staff/{bh}/password", {"password": moi_bh}, phien=m)
    kiem("B4: quản lý đặt lại mật khẩu", r[0] == 200, ma(r))
    kiem("B4: phiên cũ của người bị đặt lại đã đóng", me(phien=b)[0] == 401)
    kiem("B4: mật khẩu cũ hỏng, mật khẩu mới vào được", vao("ban.hang", tk["password"], dia_chi="203.0.113.13")[0][0] == 401
         and vao("ban.hang", moi_bh, dia_chi="203.0.113.13")[0][0] == 204)
    _, k, _ = vao("kho.mot", pw["kho"], dia_chi="203.0.113.14")
    a, c = goi("GET", "/api/v1/catalog/products", phien=k), goi("GET", "/api/v1/identity/users", phien=k)
    kiem("B4: quyền theo nhóm: kho xem sản phẩm 200, danh sách nhân viên 403", a[0] == 200 and c[0] == 403, f"{ma(a)}, {ma(c)}")
    return p1, k, (tk["username"], moi_bh)


def duong_lui(t, pw, chu1, kho1, bh):
    sql = "UPDATE identity.user_sessions SET revoked_at"
    runbook_sql(sql)
    kiem("Lui 2: SQL đóng phiên lần một, mọi phiên 401", me(phien=chu1)[0] == 401 and me(phien=kho1)[0] == 401)
    kiem("Lui 2: không còn máy quen", trong_shop("SELECT count(*) FROM identity.user_devices") == "0")
    r, kho2, _ = vao("kho.mot", pw["kho"], dia_chi="203.0.113.15")
    kiem("Lui 2→3: máy chủ còn nhận đăng nhập, có phiên mới (lý do của bước 4)", r[0] == 204 and me(phien=kho2)[0] == 200)
    che_do("access")
    kiem("Lui 3: thẻ của chủ vào được ở access", me(the=the(CHU))[0] == 200)
    kiem("Lui 3: nhân viên có email vào được, cookie phiên không dùng được, không thẻ là 401",
         me(the=the(KHO))[0] == 200 and me(phien=kho2)[0] == 401 and me()[0] == 401)
    x = [ma(goi(c, d, b, the=the(CHU))) for c, d, b in (
        ("POST", "/api/v1/auth/login", {"username": "a", "password": "b"}), ("POST", "/api/v1/auth/logout", {}), ("GET", "/api/v1/auth/sessions", None),
        ("GET", "/api/v1/me/account", None), ("PUT", "/api/v1/me/password", {"current": "a", "next": "b"}))]
    kiem("Lui 3: các đường đăng nhập trả 404", all(s.startswith("404") for s in x), x)
    r = me(the=the("nguoi-la@dien-tap.test"))
    kiem("Lui 3: thẻ của email không thuộc ai thì không vào được", r[0] in (401, 403), ma(r))
    n = trong_shop("SELECT count(*) FROM identity.user_sessions WHERE revoked_at IS NULL")
    kiem("Lui 4: trước khi chạy SQL lần hai còn phiên mở", n == "1", n)
    runbook_sql(sql)
    n = trong_shop("SELECT count(*) FROM identity.user_sessions WHERE revoked_at IS NULL")
    kiem("Lui 4: SQL đóng phiên lần hai, không còn phiên mở", n == "0", n)
    moi = mat_khau()
    rc, _, _ = dat_mk("kho.mot", moi)
    kiem("Lui 5: đặt lại mật khẩu người nghi lộ, lúc đang ở access", rc == 0, f"mã thoát {rc}")
    che_do("password")
    kiem("Bật lại password: phiên cũ không sống lại", all(me(phien=p)[0] == 401 for p in (chu1, kho1, kho2)))
    r, kho3, _ = vao("kho.mot", moi, dia_chi="203.0.113.16")
    kiem("Bật lại password: mật khẩu lộ hỏng, mật khẩu mới vào được", vao("kho.mot", pw["kho"], dia_chi="203.0.113.16")[0][0] == 401 and r[0] == 204)
    kiem("Bật lại password: chủ và người không có email vào được", vao("chu.shop", pw["chu"])[0][0] == 204 and vao(*bh)[0][0] == 204)
    che_do("access")
    che_do("password")
    kiem("Đối chứng: lui rồi bật lại mà không chạy SQL thì phiên còn sống", me(phien=kho3)[0] == 200)


def chuyen_va_lui():
    t, pw = buoc_1()
    duong_lui(t, pw, *buoc_4(t, pw))
    len_api()
    log = "".join(nhat_ky)
    kiem("Log crm-api không có mật khẩu, cookie, thẻ", not any(v in log for v in bi_mat), f"{len(log.splitlines())} dòng, {len(nhat_ky)} lần dựng")


def pct(ds, p):
    ds = sorted(ds)
    return ds[min(len(ds) - 1, int(len(ds) * p))] if ds else float("nan")


def dot(ten, luong, giay, phien, doi_ip):
    """luong khách gửi đăng nhập sai liên tục trong giay giây; đồng thời đo /me và bộ nhớ."""
    dung, dem, tg, tg_me, mem, so = time.time() + giay, collections.Counter(), [], [], [], itertools.count(secrets.randbelow(2**20))

    def khach():
        noi = http.client.HTTPConnection(may["ip"], 4190, timeout=30)
        while time.time() < dung:
            n = next(so)
            d = f"10.{n >> 16 & 255}.{n >> 8 & 255}.{n & 255}" if doi_ip else "203.0.113.50"
            s = time.perf_counter()
            r = goi("POST", "/api/v1/auth/login", {"username": f"gia.{n}", "password": "Sai-hoan-toan-9-lan"}, khoa=False, dia_chi=d, noi=noi)
            dem[r[0]] += 1
            if r[0] == 401:
                tg.append((time.perf_counter() - s) * 1000)
            elif r[0] == 429:
                time.sleep(0.2)

    def doc_me():
        noi = http.client.HTTPConnection(may["ip"], 4190, timeout=30)
        while time.time() < dung:
            s = time.perf_counter()
            r = goi("GET", "/api/v1/me", phien=phien, noi=noi)
            if r[0] == 200:
                tg_me.append((time.perf_counter() - s) * 1000)
            else:
                dem[f"me {r[0]}"] += 1
            time.sleep(0.3)

    def bo_nho():
        while time.time() < dung:
            o = chay(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}} {{.CPUPerc}}", cid()]).stdout.split()
            mem.append((float(re.sub(r"[^\d.]", "", o[0])) * (1024 if "GiB" in o[0] else 1), float(o[-1].rstrip("%"))))

    ts = [threading.Thread(target=khach) for _ in range(luong)] + [threading.Thread(target=doc_me), threading.Thread(target=bo_nho)]
    [x.start() for x in ts]
    [x.join() for x in ts]
    ghi = (f"trả lời {dict(dem)}; 401: {len(tg) / giay:.1f}/giây, p50 {pct(tg, .5):.0f} ms, p99 {pct(tg, .99):.0f} ms, lớn nhất {max(tg, default=0):.0f} ms; "
           f"/me: {len(tg_me)} lần, p50 {pct(tg_me, .5):.1f} ms, p99 {pct(tg_me, .99):.1f} ms; bộ nhớ lớn nhất {max(m for m, _ in mem):.0f} MiB, CPU lớn nhất {max(c for _, c in mem):.0f}%")
    print(f"SỐ ĐO {ten}: {ghi}", flush=True)
    return dem, tg, tg_me, ghi


def tai_bam():
    dat_bien(SESSION_KEYS="k1:" + che(base64.b64encode(secrets.token_bytes(32)).decode()))
    pw = mat_khau()
    rc, _, _ = dat_mk("chu.shop", pw, CHU)
    che_do("password")
    r, p, _ = vao("chu.shop", pw)
    kiem("Tải: chuẩn bị xong, chủ đăng nhập", rc == 0 and r[0] == 204, ma(r))
    print(f"runner: {os.cpu_count()} CPU", flush=True)
    dot("nền, không ai đăng nhập", 0, 15, p, True)
    dem, _, _, ghi = dot("đúng chữ RUNBOOK: 4 khách, một địa chỉ", 4, 20, p, False)
    kiem("Tải: từ một địa chỉ chỉ 20 lần được xét, còn lại 429", dem[401] == 20 and dem[429] > 0, ghi)
    dem, tg, tme, ghi = dot("4 khách, mỗi lần một địa chỉ, 60 giây", 4, 60, p, True)
    kiem("Tải: 4 lần cùng lúc, mọi lần 401, p99 trong mốc 500 ms đầu (< 600 ms đo ở ngoài)", set(dem) == {401} and pct(tg, .99) < 600, ghi)
    kiem("Tải: /me p99 < 200 ms", tme and pct(tme, .99) < 200, f"p99 {pct(tme, .99):.1f} ms")
    for n in (16, 64):
        _, _, _, ghi = dot(f"{n} khách, mỗi lần một địa chỉ, 30 giây", n, 30, p, True)
        kiem(f"Tải: {n} khách cùng lúc (tham khảo)", True, ghi)
    lenh = next(m[1] for m in re.finditer(r"^ *```bash\n(.*?)^ *```", RUNBOOK, re.S | re.M) if "do_tai 4 480" in m[1])
    lenh = lenh.replace("<C>", " ".join(f"'{x}'" for x in DC)).replace("https://crm.<tên miền>", ORIGIN)
    ra = chay(["bash", "-c", "set -eu\n" + lenh]).stdout.strip().splitlines()
    print("SỐ ĐO lệnh RUNBOOK: " + " // ".join(ra), flush=True)
    m = re.fullmatch(r"401: 480 p99: ([\d.]+) max: [\d.]+ khac: 0", ra[0])
    kiem("Tải: lệnh do_tai chép nguyên từ RUNBOOK chạy được, đạt tiêu chí", len(ra) == 2 and m and float(m[1]) < 0.6, " // ".join(ra))
    c = cid()
    dinh = pathlib.Path(f"/sys/fs/cgroup/system.slice/docker-{c}.scope/memory.peak")
    if dinh.exists():
        kiem("Tải: đỉnh bộ nhớ cgroup dưới 512 MiB", int(dinh.read_text()) < 512 << 20, f"{int(dinh.read_text()) >> 20} MiB")
    o = chay(["docker", "inspect", "-f", "{{.State.OOMKilled}} {{.RestartCount}} {{.HostConfig.Memory}}", c]).stdout.strip()
    kiem("Tải: không bị giết vì hết bộ nhớ, không khởi động lại, giới hạn 512 MiB", o == f"false 0 {512 << 20}", o)


def lui_image():
    che_do("access")
    t = the(CHU)
    r = goi("POST", "/api/v1/identity/users", {"username": "ban.hang", "password": mat_khau(), "displayName": "Không Email", "roleKey": "sales", "warehouseIds": None}, the=t)
    kiem("Lui image: tạo người không có email ở bản hiện tại", r[0] == 201, ma(r))
    for ten, tot in (("pq7", True), ("truoc-pq7", False)):
        dat_bien(CRM_IMAGE=f"crm:{ten}")
        p = chay(DC + ["up", "-d", "--wait", "crm-api"], bat=False)
        if p.returncode:
            kiem(f"Lui image {ten}: api lên được trên database mới", False, p.stderr[-300:])
            continue
        may["ip"] = ip("crm-api", "edge")
        a, b = me(the=t), goi("GET", "/api/v1/identity/users", the=t)
        c = goi("GET", "/api/v1/catalog/products", the=t)
        ghi = f"/me {ma(a)}, danh sách nhân viên {ma(b)}, sản phẩm {ma(c)}"
        if tot:
            kiem("Lui image về bản PQ-7: chạy bình thường", a[0] == b[0] == c[0] == 200, ghi)
        else:
            kiem("Lui image quá bản PQ-7: danh sách nhân viên hỏng, đúng như RUNBOOK cảnh báo", b[0] >= 500, ghi)


PHAN = {"chuyen-va-lui": chuyen_va_lui, "tai-bam": tai_bam, "lui-image": lui_image}
try:
    dung_len()
    PHAN[sys.argv[1]]()
except BaseException as e:
    kiem("Kịch bản chạy hết", False, f"{type(e).__name__}: {e}")
    print(sach(chay(DC + ["logs", "--no-color", "--tail", "40", "crm-api"], bat=False).stdout), flush=True)
    import traceback
    print(sach(traceback.format_exc()), flush=True)
hong = [x for x in ket_qua if not x[1]]
bang = "| Kết quả | Việc | Ghi chú |\n|---|---|---|\n" + "".join(f"| {'ĐẠT' if d else '**KHÔNG**'} | {t} | {g.replace('|', '/')} |\n" for t, d, g in ket_qua)
with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
    f.write(f"## {sys.argv[1]}: {len(ket_qua) - len(hong)}/{len(ket_qua)} đạt\n\n{bang}")
print(f"{len(ket_qua) - len(hong)}/{len(ket_qua)} đạt")
sys.exit(1 if hong else 0)
