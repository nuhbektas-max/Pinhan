"""python3 tests/test_server.py — Flask API uçtan uca testi (geçici SQLite)."""
import os, sys, tempfile, unittest
tmp = tempfile.mkdtemp()
os.environ["PINHAN_DB"] = os.path.join(tmp, "t.db")
os.environ["PINHAN_SECRET"] = "test"
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
import app as srv  # noqa: E402
import push  # noqa: E402
from flask.testing import FlaskClient  # noqa: E402


class _Client(FlaskClient):
    """Eski testlerin telefonla girişi için: davet yoksa test veritabanına davet açar (şoför/yönetici/veli telefonlarına göre)."""
    def post(self, path, *a, **kw):
        j = kw.get("json")
        if path == "/api/login" and j and "phone" in j and "invite" not in j and "username" not in j and str(j.get("code", "")).upper() == "ANK-001":
            ph = srv.norm_phone(j["phone"])
            if len(ph) >= 10:
                con = srv.sqlite3.connect(srv.DB_PATH)
                if ph == "5320000099":  # yönetici: şifreyle
                    con.execute("UPDATE vehicles SET admin_user='boss', admin_hash=? WHERE code='ANK-001'", (srv.generate_password_hash("pw"),)); con.commit(); con.close()
                    return super().post(path, json={"code": j["code"], "username": "boss", "password": "pw"})
                role = "driver" if ph == "5320000001" else "parent"
                row = con.execute("SELECT code FROM invites WHERE phone=?", (ph,)).fetchone()
                if not row:
                    con.execute("INSERT INTO invites (id, vehicle_id, phone, role, name, code, created) VALUES (?,1,?,?,?,?,0)", ("i" + ph, ph, role, "T", "123456")); con.commit()
                con.close()
                j = dict(j, invite="123456")
                return super().post(path, json=j)
        return super().post(path, *a, **kw)


srv.app.test_client_class = _Client
srv.LEGAL_REQUIRED = False   # eski testler onay ekranından bağımsız; Legal sınıfı açar


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        srv.init_db(); srv.seed(demo=True); cls.c = srv.app.test_client()

    def login(self, phone, code="ank-001"):
        r = self.c.post("/api/login", json={"code": code, "phone": phone}); return r, r.get_json()

    def op(self, tok, op, **args):
        return self.c.post("/api/op", json={"token": tok, "op": op, "args": args})

    def state(self, tok):
        return self.c.get("/api/state", query_string={"token": tok}).get_json()

    def test_flow(self):
        r, d = self.login("0532 000 00 01"); self.assertEqual(d["role"], "driver"); dt = d["token"]
        _, p = self.login("05320000013"); self.assertEqual(p["role"], "parent"); pt = p["token"]
        self.assertEqual(self.login("05329999999")[1]["role"], "parent")  # kayıtsız numara: öğrencisiz veli (çocuk ekleyip onaya gönderir)
        self.assertEqual(self.login("123")[0].status_code, 401)
        self.assertEqual(self.login("05320000001", "XXX")[0].status_code, 401)
        st = self.state(dt); self.assertEqual(len(st["students"]), 6)
        pst = self.state(pt); self.assertEqual(len(pst["students"]), 1); kid = pst["students"][0]
        self.assertEqual(self.c.get("/api/state?token=bad").status_code, 401)
        # sefer + geofence
        self.assertEqual(self.op(dt, "startTrip", mode="morning").status_code, 200)
        self.op(dt, "pushLocation", lat=kid["lat"] + 0.02, lng=kid["lng"], speed=30, bearing=0)
        self.assertFalse([e for e in self.state(pt)["events"] if e["type"] == "approach"])
        self.op(dt, "pushLocation", lat=kid["lat"] + 0.003, lng=kid["lng"], speed=30, bearing=0)
        self.op(dt, "pushLocation", lat=kid["lat"] + 0.002, lng=kid["lng"], speed=95, bearing=0)
        pst = self.state(pt)
        self.assertEqual(len([e for e in pst["events"] if e["type"] == "approach"]), 1)
        self.assertFalse([e for e in pst["events"] if e["type"] == "speed"])  # hız logu veliye görünmez
        self.assertTrue([e for e in self.state(dt)["events"] if e["type"] == "speed"])
        self.assertEqual(pst["live"]["speed"], 95)
        # veli izni + yetki
        self.assertEqual(self.op(pt, "setAbsence", id=kid["id"], morning=True, evening=False).status_code, 200)
        other = self.state(dt)["students"][0]["id"]
        self.assertEqual(self.op(pt, "setAbsence", id=other, morning=True).status_code, 403)
        self.assertEqual(self.op(pt, "pushLocation", lat=1, lng=1).status_code, 403)
        self.assertEqual(self.op(pt, "startTrip", mode="morning").status_code, 403)
        # biniş + konum önerisi
        self.op(dt, "stopAction", id=kid["id"], action="picked")
        self.assertTrue([e for e in self.state(pt)["events"] if e["type"] == "picked"])
        self.op(pt, "setHome", id=kid["id"], lat=40.1, lng=32.9, address="Test Mah.")
        self.op(pt, "proposeLocation", id=kid["id"], lat=39.9, lng=32.8)
        self.assertIsNotNone(self.state(dt)["students"][2]["pendingLoc"])
        self.op(dt, "resolveLocation", id=kid["id"], approve=True)
        self.assertEqual(self.state(pt)["students"][0]["lat"], 39.9)
        # içe aktarma + sefer bitişi
        self.op(dt, "importStudents", replace=True, students=[{"name": "Test Öğrenci", "parentName": "V", "parentPhone": "05321112233", "lat": 39.9, "lng": 32.8}])
        self.assertEqual(len(self.state(dt)["students"]), 1)
        self.op(dt, "endTrip"); self.assertIsNone(self.state(dt)["trip"]); self.assertIsNone(self.state(dt)["live"])
        self.assertEqual(self.login("05321112233")[1]["role"], "parent")


class Push(unittest.TestCase):
    def test_push(self):
        c = srv.app.test_client(); sent = []
        push.sender = lambda tok, ti, bo, da: (sent.append((tok, ti, da["type"])), "invalid" if tok == "DEAD" + "x" * 20 else "ok")[1]
        lg = lambda ph: c.post("/api/login", json={"code": "ANK-001", "phone": ph}).get_json()["token"]
        dt, pt, pt2 = lg("05320000001"), lg("05320000011"), lg("05320000012")
        reg = lambda tok, t: c.post("/api/op", json={"token": t, "op": "registerPush", "args": {"token": tok}}).status_code
        self.assertEqual(reg("short", pt), 400)
        self.assertEqual(reg("P1" + "x" * 30, pt), 200); self.assertEqual(reg("P2" + "x" * 30, pt2), 200)
        self.assertEqual(reg("D1" + "x" * 30, dt), 200); self.assertEqual(reg("DEAD" + "x" * 20, pt), 200)
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        op(dt, "importStudents", replace=True, students=[
            {"name": "Elif", "parentName": "A", "parentPhone": "05320000011", "lat": 39.9, "lng": 32.8},
            {"name": "Ahmet", "parentName": "B", "parentPhone": "05320000012", "lat": 39.95, "lng": 32.9}])
        kid = c.get("/api/state", query_string={"token": dt}).get_json()["students"][0]
        op(dt, "startTrip", mode="morning").status_code
        op(dt, "stopAction", id=kid["id"], action="picked")
        for th in __import__("threading").enumerate():
            if th is not __import__("threading").current_thread() and th.daemon: th.join(2)
        picked = [s for s in sent if s[2] == "picked"]
        self.assertTrue(picked and all(s[0][:2] in ("P1", "DE") for s in picked))  # yalnız Elif'in velisi (P2 yok)
        self.assertTrue(any(s[0].startswith("P1") for s in picked))
        self.assertTrue(any(s[0].startswith("P2") for s in sent if s[2] == "trip"))  # sefer: tüm veliler
        op(pt, "setAbsence", id=kid["id"], morning=True, evening=False)
        for th in __import__("threading").enumerate():
            if th.daemon and th is not __import__("threading").current_thread(): th.join(2)
        self.assertTrue(any(s[0].startswith("D1") and s[2] == "absence" for s in sent))  # şoföre
        con = __import__("sqlite3").connect(os.environ["PINHAN_DB"])
        self.assertEqual(con.execute("SELECT count(*) FROM push_tokens WHERE token LIKE 'DEAD%'").fetchone()[0], 0)  # ölü token silindi
        push.sender = push.send_fcm


class Photos(unittest.TestCase):
    JPG = "data:image/jpeg;base64," + __import__("base64").b64encode(b"\xff\xd8\xff\xe0" + b"0" * 50).decode()

    def test_photo(self):
        c = srv.app.test_client()
        lg = lambda ph: c.post("/api/login", json={"code": "ANK-001", "phone": ph}).get_json()["token"]
        dt = lg("05320000001")
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        op(dt, "importStudents", replace=True, students=[
            {"name": "Elif", "parentName": "A", "parentPhone": "05320000011"}, {"name": "Ahmet", "parentName": "B", "parentPhone": "05320000012"}])
        sts = c.get("/api/state", query_string={"token": dt}).get_json()["students"]
        elif_ = next(s for s in sts if s["name"] == "Elif"); p1, p2 = lg("05320000011"), lg("05320000012")
        self.assertEqual(op(dt, "setPhoto", id=elif_["id"], photo=self.JPG).status_code, 403)      # şoför yükleyemez
        self.assertEqual(op(p2, "setPhoto", id=elif_["id"], photo=self.JPG).status_code, 403)      # başka veli yükleyemez
        self.assertEqual(op(p1, "setPhoto", id=elif_["id"], photo="data:image/png;base64,AAAA").status_code, 400)
        self.assertEqual(op(p1, "setPhoto", id=elif_["id"], photo="data:image/jpeg;base64,AAAA").status_code, 400)  # JPEG imzası yok
        self.assertEqual(op(p1, "setPhoto", id=elif_["id"], photo=self.JPG).status_code, 200)
        st = c.get("/api/state", query_string={"token": p1}).get_json()["students"][0]
        self.assertTrue(st["hasPhoto"]); self.assertNotIn("photo", st)                               # state fotoğraf baytı taşımaz
        raw = c.get("/api/state", query_string={"token": dt}).get_data(as_text=True); self.assertNotIn("base64", raw)
        get = lambda t: c.get("/api/photo/" + elif_["id"], headers={"X-Token": t} if t else {})
        r = get(p1); self.assertEqual((r.status_code, r.mimetype), (200, "image/jpeg")); self.assertIn("no-store", r.headers["Cache-Control"])
        self.assertEqual(get(dt).status_code, 200)                                                    # şoför görür
        self.assertEqual(get(p2).status_code, 404)                                                    # başka veli göremez
        self.assertEqual(get(None).status_code, 401)
        self.assertEqual(c.get("/api/photo/" + elif_["id"] + "?token=" + p1).status_code, 401)        # token URL'de kabul edilmez
        op(dt, "upsertStudent", student=dict(elif_, name="Elif Y"))                                   # şoför düzenlemesi fotoğrafı silmez
        self.assertEqual(get(p1).status_code, 200)
        self.assertEqual(op(p1, "setPhoto", id=elif_["id"], photo="").status_code, 200); self.assertEqual(get(p1).status_code, 404)


class Admin(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        srv.init_db(); srv.seed(demo=True)

    def test_admin(self):
        c = srv.app.test_client()
        r = c.post("/api/login", json={"code": "ANK-001", "phone": "0532 000 00 99"}); self.assertEqual(r.get_json()["role"], "admin")
        at = r.get_json()["token"]; dt = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000001"}).get_json()["token"]
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        self.assertEqual(op(at, "setSettings", geofenceM=250).status_code, 200)
        self.assertEqual(op(at, "upsertStudent", student={"name": "Y", "parentName": "P", "parentPhone": "05321110000"}).status_code, 200)
        self.assertEqual(c.get("/api/state", query_string={"token": at}).get_json()["vehicle"]["geofenceM"], 250)
        for o, a in [("startTrip", {"mode": "morning"}), ("pushLocation", {"lat": 1, "lng": 1}), ("endTrip", {}), ("setRoute", {})]:
            self.assertEqual(op(at, o, **a).status_code, 403, o)
        st = c.get("/api/state", query_string={"token": at}).get_json()
        self.assertIn("adminPhone", st["vehicle"])
        pt = c.post("/api/login", json={"code": "ANK-001", "phone": "05321110000"}).get_json()["token"]
        self.assertNotIn("adminPhone", c.get("/api/state", query_string={"token": pt}).get_json()["vehicle"])
        # yönetici push token + şoför olayları (izin bildirimi) yöneticiye de gider
        sent = []; push.sender = lambda tok, ti, bo, da: (sent.append((tok, da["type"])), "ok")[1]
        self.assertEqual(op(at, "registerPush", token="ADMIN" + "x" * 20).status_code, 200)
        sid = next(s["id"] for s in st["students"] if s["name"] == "Y")
        op(pt, "setAbsence", id=sid, morning=True, evening=False)
        for th in __import__("threading").enumerate():
            if th.daemon and th is not __import__("threading").current_thread(): th.join(2)
        self.assertTrue(any(s[0].startswith("ADMIN") and s[1] == "absence" for s in sent)); push.sender = push.send_fcm
        # diğer testler için temizlik
        op(at, "deleteStudent", id=sid); op(at, "setSettings", geofenceM=500); op(at, "unregisterPush", token="ADMIN" + "x" * 20)


class Requests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        srv.init_db(); srv.seed(demo=True)

    def test_parent_adds_staff_approves(self):
        c = srv.app.test_client()
        L = lambda ph: c.post("/api/login", json={"code": "ANK-001", "phone": ph}).get_json()
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        S = lambda t: c.get("/api/state", query_string={"token": t}).get_json()
        new = L("0532 999 88 77"); self.assertEqual(new["role"], "parent")
        pt, at, dt, other = new["token"], L("05320000099")["token"], L("05320000001")["token"], L("05320000011")["token"]
        st = S(pt); self.assertEqual(st["students"], []); self.assertIsNone(st["live"]); self.assertTrue(st["vehicle"]["driverPhone"])  # şoför bilgisi tüm velilere açık
        self.assertEqual(op(pt, "addChildRequest", name="Deniz", cls="1-A").status_code, 400)  # adres/konum yok
        self.assertEqual(op(at, "addChildRequest", name="X", address="a").status_code, 403)  # yalnızca veli
        self.assertEqual(op(pt, "addChildRequest", name="Deniz", cls="1-A", address="Çankaya", lat=39.9, lng=32.8, parentName="Veli").status_code, 200)
        rid = S(pt)["requests"][0]["id"]
        self.assertEqual(len(S(at)["requests"]), 1); self.assertEqual(S(other)["requests"], [])
        self.assertFalse(any(s["name"] == "Deniz" for s in S(dt)["students"]))  # onaylanana kadar öğrenci değil
        self.assertEqual(op(pt, "resolveRequest", id=rid, approve=True).status_code, 403)  # veli onaylayamaz
        # ret → veli görür, düzeltip yeniden gönderir
        op(dt, "resolveRequest", id=rid, approve=False, reason="Adres eksik")
        self.assertEqual((S(pt)["requests"][0]["status"], S(pt)["requests"][0]["reason"]), ("rejected", "Adres eksik"))
        op(pt, "addChildRequest", id=rid, name="Deniz", cls="1-A", address="Çankaya, tam adres", lat=39.9, lng=32.8)
        self.assertEqual(S(pt)["requests"][0]["status"], "pending")
        self.assertEqual(op(at, "resolveRequest", id=rid, approve=True, edit={"cls": "2-B"}).status_code, 200)
        st = S(pt); self.assertEqual(st["requests"], []); kid = st["students"][0]
        self.assertEqual((kid["name"], kid["cls"], kid["lat"]), ("Deniz", "2-B", 39.9))
        self.assertTrue(any(e["type"] == "childok" for e in st["events"]))
        logs = [e["message"] for e in S(at)["events"] if e["type"] == "childlog"]
        self.assertTrue(any("şoför reddetti (Adres eksik)" in m for m in logs) and any("yönetici onayladı" in m for m in logs), logs)
        self.assertFalse(any(e["type"] == "childlog" for e in S(pt)["events"]))  # karar günlüğü yalnız şoför/yönetici
        op(at, "deleteStudent", id=kid["id"])


class AdminPassword(unittest.TestCase):
    def test_user_password_login(self):
        import os
        os.environ.update(DRIVER_PHONE="0544 000 11 22", ADMIN_USER="admin", ADMIN_PASSWORD="Test-Pass-123")
        srv.init_db(); srv.seed(demo=True)
        con = srv.sqlite3.connect(srv.DB_PATH); con.execute("DELETE FROM invites WHERE role='driver'"); con.commit(); con.close()
        srv.apply_credentials()
        for k in ("DRIVER_PHONE", "ADMIN_USER", "ADMIN_PASSWORD"): os.environ.pop(k)
        c = srv.app.test_client()
        lg = lambda **b: c.post("/api/login", json=dict(code="ANK-001", **b))
        r = lg(username="admin", password="Test-Pass-123"); self.assertEqual(r.status_code, 200); self.assertEqual(r.get_json()["role"], "admin")
        tok = r.get_json()["token"]
        st = c.get("/api/state", query_string={"token": tok}).get_json(); self.assertIn("students", st)
        self.assertEqual(c.post("/api/op", json={"token": tok, "op": "startTrip", "args": {"mode": "morning"}}).status_code, 403)  # sefer şoförün
        self.assertEqual(lg(username="admin", password="yanlis").status_code, 401)
        self.assertEqual(lg(username="baska", password="Test-Pass-123").status_code, 401)
        self.assertEqual(lg(phone="05320000099", invite="000000").status_code, 401)  # yalnız telefonla yönetici girişi yok
        con = srv.sqlite3.connect(srv.DB_PATH); self.assertEqual(con.execute("SELECT driver_phone FROM vehicles").fetchone()[0], "5440001122"); con.close()  # şoför telefonu görüntü için uygulandı
        self.assertEqual(lg(phone="05440001122", invite="123456").status_code, 401)  # davetsiz şoför giremez
        self.assertNotIn("Test-Pass-123", open(srv.DB_PATH, "rb").read().decode("latin-1"))  # şifre düz metin saklanmaz
        for _ in range(5): lg(username="admin", password="x")
        self.assertEqual(lg(username="admin", password="Test-Pass-123").status_code, 429)  # kilit
        srv._FAILS.clear()
        # temizlik: diğer testler için telefonla yönetici girişi geri gelsin
        con = srv.sqlite3.connect(srv.DB_PATH); con.execute("UPDATE vehicles SET admin_hash='', admin_user='', driver_phone='5320000001'"); con.commit(); con.close()


class Invites(unittest.TestCase):
    def test_admin_defines_users(self):
        srv.init_db(); srv.seed(demo=True)
        c = srv.app.test_client()
        con = srv.sqlite3.connect(srv.DB_PATH); con.execute("DELETE FROM invites"); con.commit(); con.close()
        at = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000099"}).get_json()["token"]  # (test kılıfı: şifreli yönetici)
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        S = lambda t: c.get("/api/state", query_string={"token": t}).get_json()
        L = lambda ph, inv, code="ANK-001": c.post("/api/login", json={"code": code, "phone": ph, "invite": inv})
        self.assertEqual(L("05441112233", "123456").status_code, 401)  # tanımsız numara giremez
        self.assertEqual(op(at, "addInvite", phone="123", role="driver").status_code, 400)
        self.assertEqual(op(at, "addInvite", phone="05441112233", role="root").status_code, 400)
        self.assertEqual(op(at, "addInvite", phone="0544 111 22 33", role="driver", name="Kemal Usta").status_code, 200)
        self.assertEqual(op(at, "addInvite", phone="05441112233", role="parent").status_code, 400)  # aynı numara iki kez
        self.assertEqual(op(at, "addInvite", phone="05446667788", role="parent", name="Veli Bir").status_code, 200)
        inv = {i["phone"]: i for i in S(at)["invites"]}
        self.assertEqual((inv["5441112233"]["role"], len(inv["5441112233"]["code"])), ("driver", 6))
        self.assertEqual(S(at)["vehicle"]["driverName"], "Kemal Usta")
        self.assertEqual(L("05441112233", "000000").status_code, 401)  # yanlış kod
        self.assertEqual(L("05441112233", inv["5441112233"]["code"], "BASKA").status_code, 401)
        dr = L("05441112233", inv["5441112233"]["code"]); self.assertEqual(dr.get_json()["role"], "driver"); dt = dr.get_json()["token"]
        pt = L("0544 666 77 88", inv["5446667788"]["code"]).get_json()["token"]
        self.assertNotIn("invites", S(dt)); self.assertNotIn("invites", S(pt))
        self.assertEqual(op(dt, "addInvite", phone="05440000000", role="parent").status_code, 403)  # yalnız yönetici
        self.assertEqual(op(pt, "removeInvite", id=inv["5441112233"]["id"]).status_code, 403)
        self.assertGreater(next(i for i in S(at)["invites"] if i["phone"] == "5441112233")["lastLogin"], 0)
        # ikinci yönetici telefonu: kendi numarası + kodla girer, kullanıcı tanımlayabilir; silinince oturumu düşer
        self.assertEqual(op(at, "addInvite", phone="05449990011", role="admin", name="Yönetici 2").status_code, 200)
        a2i = next(i for i in S(at)["invites"] if i["phone"] == "5449990011")
        a2r = L("05449990011", a2i["code"]); self.assertEqual(a2r.get_json()["role"], "admin"); a2 = a2r.get_json()["token"]
        self.assertEqual(op(a2, "addInvite", phone="05441230000", role="parent").status_code, 200)
        self.assertEqual(op(dt, "addInvite", phone="05440000001", role="admin").status_code, 403)  # şoför yönetici ekleyemez
        self.assertEqual(op(at, "removeInvite", id=a2i["id"]).status_code, 200)
        self.assertEqual(c.get("/api/state", query_string={"token": a2}).status_code, 401)
        # silinince açık oturum da düşer
        self.assertEqual(op(at, "removeInvite", id=inv["5446667788"]["id"]).status_code, 200)
        self.assertEqual(c.get("/api/state", query_string={"token": pt}).status_code, 401)
        self.assertEqual(L("05446667788", inv["5446667788"]["code"]).status_code, 401)
        self.assertEqual(S(dt)["vehicle"]["code"], "ANK-001")
        # kaba kuvvet kilidi
        for _ in range(5): L("05441112233", "999999")
        self.assertEqual(L("05441112233", inv["5441112233"]["code"]).status_code, 429)
        srv._FAILS.clear()


class InviteMigration(unittest.TestCase):
    def test_old_check_constraint_rebuilt(self):
        import tempfile, os
        path = os.path.join(tempfile.mkdtemp(), "old.db")
        con = srv.sqlite3.connect(path)
        con.executescript((srv.HERE / "schema.sql").read_text().replace("'driver','parent','admin')),\n  name", "'driver','parent')),\n  name", 1))
        con.execute("INSERT INTO vehicles (code, plate, driver_name, driver_phone, school_name, school_lat, school_lng) VALUES ('X','p','d','1','s',1,1)")
        con.execute("INSERT INTO invites (id, vehicle_id, phone, role, name, code, created) VALUES ('i1',1,'5441112233','driver','K','123456',1)")
        con.commit(); con.close()
        srv.init_db(path)
        con = srv.sqlite3.connect(path)
        con.execute("INSERT INTO invites (id, vehicle_id, phone, role, name, code, created) VALUES ('i2',1,'5449990011','admin','A','654321',1)")
        self.assertEqual(con.execute("SELECT COUNT(*) FROM invites").fetchone()[0], 2)  # eski kayıt korundu
        con.close()


class AccessRequests(unittest.TestCase):
    def test_request_approve(self):
        srv.init_db(); srv.seed(demo=True); srv._REQ_HITS.clear(); srv._FAILS.clear()
        c = srv.app.test_client()
        con = srv.sqlite3.connect(srv.DB_PATH); con.execute("DELETE FROM invites"); con.execute("DELETE FROM access_requests"); con.commit(); con.close()
        at = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000099"}).get_json()["token"]
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        S = lambda t: c.get("/api/state", query_string={"token": t}).get_json()
        R = lambda **b: c.post("/api/request", json=dict(code="ANK-001", **b))
        ST = lambda ph, key: c.post("/api/request_status", json={"code": "ANK-001", "phone": ph, "key": key}).get_json()
        self.assertEqual(R(phone="123", name="A", role="parent").status_code, 400)
        self.assertEqual(R(phone="05447778899", name="A", role="admin").status_code, 400)  # görev: yalnız şoför/veli
        self.assertEqual(R(phone="05447778899", name="", role="parent").status_code, 400)
        self.assertEqual(c.post("/api/request", json={"code": "XXX", "phone": "05447778899", "name": "A", "role": "parent"}).status_code, 400)
        r = R(phone="0544 777 88 99", name="Ayşe Veli", role="parent"); self.assertEqual(r.status_code, 200); key = r.get_json()["key"]
        self.assertEqual(R(phone="05447778899", name="Başka", role="driver").status_code, 409)  # bekleyen talep varken ikincisi yok
        self.assertEqual(ST("05447778899", key)["status"], "pending"); self.assertEqual(ST("05447778899", "yanlis")["status"], "none")
        # onaysız giriş yok
        L = lambda ph, k: c.post("/api/login", json={"code": "ANK-001", "phone": ph, "invite": k})
        self.assertEqual(L("05447778899", key).status_code, 401)
        req = S(at)["accessRequests"]; self.assertEqual((len(req), req[0]["name"], req[0]["role"]), (1, "Ayşe Veli", "parent"))
        pt = L("05320000011", "x")  # yetkisiz denemeler
        self.assertEqual(op(at, "approveAccess", id="yok").status_code, 404)
        # reddet → talep eden sebebi görür, yeniden talep edebilir
        op(at, "rejectAccess", id=req[0]["id"], reason="Tanımıyoruz")
        self.assertEqual(ST("05447778899", key), {"status": "rejected", "reason": "Tanımıyoruz"})
        self.assertEqual(S(at)["accessRequests"], [])
        r = R(phone="05447778899", name="Ayşe Veli", role="parent"); key = r.get_json()["key"]
        rid = S(at)["accessRequests"][0]["id"]
        # yönetici görevi değiştirerek onaylar (veli → şoför)
        self.assertEqual(op(at, "approveAccess", id=rid, role="driver").status_code, 200)
        self.assertEqual(ST("05447778899", key)["status"], "approved")
        lg = L("05447778899", key); self.assertEqual((lg.status_code, lg.get_json()["role"]), (200, "driver")); dt = lg.get_json()["token"]
        self.assertNotIn("accessRequests", S(dt)); self.assertEqual(op(dt, "approveAccess", id=rid).status_code, 403)
        inv = next(i for i in S(at)["invites"] if i["phone"] == "5447778899"); self.assertEqual(inv["code"], "")  # anahtar yöneticiye gösterilmez
        self.assertEqual(R(phone="05447778899", name="A", role="parent").status_code, 409)  # artık tanımlı
        # yönetici silerse erişim kapanır
        op(at, "removeInvite", id=inv["id"]); self.assertEqual(c.get("/api/state", query_string={"token": dt}).status_code, 401)
        self.assertEqual(ST("05447778899", key)["status"], "none")
        # istek sınırı
        for i in range(12): R(phone="05440000%03d" % i, name="X", role="parent")
        self.assertEqual(R(phone="05449990000", name="X", role="parent").status_code, 429)
        srv._REQ_HITS.clear()


class RouteMemory(unittest.TestCase):
    def test_order_saved_for_next_day(self):
        srv.init_db(); srv.seed(demo=True)
        c = srv.app.test_client()
        dt = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000001"}).get_json()["token"]
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        S = lambda t: c.get("/api/state", query_string={"token": t}).get_json()
        op(dt, "importStudents", replace=True, students=[{"name": "K%d" % i, "parentName": "V", "parentPhone": "0532111000%d" % i, "lat": 39.9 + i / 100, "lng": 32.8} for i in range(6)])
        ids = [s["id"] for s in S(dt)["students"]]; self.assertEqual(len(ids), 6)
        con = srv.sqlite3.connect(srv.DB_PATH); con.execute("DELETE FROM route_memory"); con.commit(); con.close()
        self.assertEqual(S(dt)["savedOrder"], {})
        op(dt, "startTrip", mode="morning"); op(dt, "pushLocation", lat=39.91, lng=32.82, speed=20, bearing=0)
        order = [ids[3], ids[0], ids[5]]  # sürücü kendi sırasıyla alır
        for i in order: op(dt, "stopAction", id=i, action="picked")
        op(dt, "dropAllAtSchool"); op(dt, "endTrip")
        so = S(dt)["savedOrder"]; self.assertEqual(so["morning"]["ids"], order); self.assertNotIn("evening", so)
        con = srv.sqlite3.connect(srv.DB_PATH); stops = __import__("json").loads(con.execute("SELECT stops FROM route_memory WHERE mode='morning'").fetchone()[0]); con.close()
        self.assertEqual((stops[0]["lat"], stops[0]["lng"]), (39.91, 32.82))  # aracın öğrenciyi aldığı gerçek konum kaydedilir
        # ikinci sefer: işlem yapılmadan biterse eski sıra korunur; yeni sıra eskisinin yerini alır
        op(dt, "startTrip", mode="morning"); op(dt, "endTrip"); self.assertEqual(S(dt)["savedOrder"]["morning"]["ids"], order)
        op(dt, "startTrip", mode="morning")
        for i in [ids[1], ids[2]]: op(dt, "stopAction", id=i, action="picked")
        op(dt, "endTrip"); self.assertEqual(S(dt)["savedOrder"]["morning"]["ids"], [ids[1], ids[2]])
        # akşam: teslim sırası ayrı tutulur
        op(dt, "startTrip", mode="evening")
        for i in [ids[4], ids[0]]: op(dt, "stopAction", id=i, action="dropped")
        op(dt, "endTrip"); so = S(dt)["savedOrder"]; self.assertEqual((so["evening"]["ids"], so["morning"]["ids"]), ([ids[4], ids[0]], [ids[1], ids[2]]))
        # veliye gönderilmez
        pt = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000011"}).get_json()["token"]
        self.assertNotIn("savedOrder", S(pt))
        # tümünü sil → kayıt temizlenir
        op(dt, "deleteAllStudents"); self.assertEqual(S(dt)["savedOrder"], {})


class DriverInfo(unittest.TestCase):
    def test_driver_fills_info_parents_see(self):
        srv.init_db(); srv.seed(demo=True)
        c = srv.app.test_client()
        dt = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000001"}).get_json()["token"]
        newp = c.post("/api/login", json={"code": "ANK-001", "phone": "05329990000"}).get_json()["token"]  # öğrencisiz veli
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        S = lambda t: c.get("/api/state", query_string={"token": t}).get_json()
        self.assertEqual(op(dt, "setDriverInfo", name="", phone="05445245062").status_code, 400)
        self.assertEqual(op(dt, "setDriverInfo", name="Kemal Usta", phone="123").status_code, 400)
        self.assertEqual(op(newp, "setDriverInfo", name="X", phone="05445245062").status_code, 403)  # veli değiştiremez
        self.assertEqual(op(dt, "setDriverInfo", name="Kemal Usta", phone="0544 524 50 62", plate="34 ABC 123").status_code, 200)
        for t in (newp, c.post("/api/login", json={"code": "ANK-001", "phone": "05320000011"}).get_json()["token"], dt):
            v = S(t)["vehicle"]; self.assertEqual((v["driverName"], v["driverPhone"], v["plate"]), ("Kemal Usta", "5445245062", "34 ABC 123"))
        self.assertIsNone(S(newp)["live"])


class Legal(unittest.TestCase):
    def test_consent_gate(self):
        srv.init_db(); srv.seed(demo=True); srv.LEGAL_REQUIRED = True
        try:
            c = srv.app.test_client()
            dt = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000001"}).get_json()["token"]
            S = lambda: c.get("/api/state", query_string={"token": dt}).get_json()
            op = lambda o, **a: c.post("/api/op", json={"token": dt, "op": o, "args": a})
            con = srv.sqlite3.connect(srv.DB_PATH); n = con.execute("SELECT COUNT(*) FROM students").fetchone()[0]; con.close()
            st = S(); self.assertFalse(st["legal"]["accepted"]); self.assertEqual(st["students"], [])  # onaydan önce veri yok
            self.assertEqual(op("startTrip", mode="morning").status_code, 403)
            self.assertEqual(op("acceptLegal", ver="0", accept=True).status_code, 400)
            self.assertEqual(op("acceptLegal", ver=srv.LEGAL_VERSION, accept=False).status_code, 400)
            self.assertEqual(op("acceptLegal", ver=srv.LEGAL_VERSION, accept=True).status_code, 200)
            st = S(); self.assertTrue(st["legal"]["accepted"]); self.assertEqual(len(st["students"]), n)
            self.assertEqual(op("startTrip", mode="morning").status_code, 200)
            # erişim talebi onaysız reddedilir, onayla kaydedilir
            r = c.post("/api/request", json={"code": "ANK-001", "phone": "05331112233", "role": "parent", "name": "Ali"})
            self.assertEqual(r.status_code, 400)
            r = c.post("/api/request", json={"code": "ANK-001", "phone": "05331112233", "role": "parent", "name": "Ali", "consent": True, "legalVer": srv.LEGAL_VERSION})
            self.assertEqual(r.status_code, 200)
            con = srv.sqlite3.connect(srv.DB_PATH)
            self.assertTrue(con.execute("SELECT 1 FROM consents WHERE who='5331112233'").fetchone()); con.close()
            srv.LEGAL_VERSION, old = "2", srv.LEGAL_VERSION  # metin sürümü değişince yeniden onay
            self.assertFalse(S()["legal"]["accepted"]); srv.LEGAL_VERSION = old
        finally:
            srv.LEGAL_REQUIRED = False


class SeedAndDeleteAll(unittest.TestCase):
    def test_empty_seed(self):
        import os, sqlite3, tempfile
        path = os.path.join(tempfile.mkdtemp(), "t.db")
        con = sqlite3.connect(path)
        con.executescript(open(os.path.join(os.path.dirname(srv.__file__), "schema.sql"), encoding="utf-8").read()); con.close()
        srv.seed(path)
        con = sqlite3.connect(path)
        self.assertEqual(con.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0], 1)
        self.assertEqual(con.execute("SELECT COUNT(*) FROM students").fetchone()[0], 0)
        con.close()

    def test_zz_delete_all(self):
        c = srv.app.test_client()
        dt = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000001"}).get_json()["token"]
        pt = c.post("/api/login", json={"code": "ANK-001", "phone": "05320000013"}).get_json()["token"]
        op = lambda t, o, **a: c.post("/api/op", json={"token": t, "op": o, "args": a})
        self.assertEqual(op(pt, "deleteAllStudents").status_code, 403)
        self.assertEqual(op(dt, "deleteAllStudents").status_code, 200)
        self.assertEqual(c.get("/api/state", query_string={"token": dt}).get_json()["students"], [])


if __name__ == "__main__":
    unittest.main(verbosity=1)


class FcmEnv(unittest.TestCase):
    def test_enabled_by_json_secret(self):
        import push, os
        old = {k: os.environ.pop(k, None) for k in ("FCM_SERVICE_ACCOUNT", "FCM_SERVICE_ACCOUNT_JSON")}
        try:
            self.assertFalse(push.enabled())
            os.environ["FCM_SERVICE_ACCOUNT_JSON"] = "{}"; self.assertTrue(push.enabled())
        finally:
            os.environ.pop("FCM_SERVICE_ACCOUNT_JSON", None)
            for k, v in old.items():
                if v is not None: os.environ[k] = v
