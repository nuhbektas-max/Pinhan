"""Okul Servisi Takip — Flask + SQLite arka ucu.

Çalıştırma:  pip install -r server/requirements.txt && python3 server/app.py
Ortam değişkenleri: PINHAN_DB (varsayılan server/pinhan.db), PINHAN_SECRET, PORT.
Kimlik bilgileri (repoya yazılmaz): DRIVER_PHONE (şoför telefonu), ADMIN_USER + ADMIN_PASSWORD (yönetici kullanıcı adı/şifre; yalnız karması saklanır), SERVICE_CODE (varsayılan ilk servis).
İş kuralları www/js/core.js ile aynıdır (yaklaşma alarmı, hız logu, izinli öğrenci vb.).
"""
import base64
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime
from pathlib import Path

from flask import Flask, g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

import push

HERE = Path(__file__).parent
DB_PATH = os.environ.get("PINHAN_DB", str(HERE / "pinhan.db"))
ROAD_FACTOR = 1.3
MAX_EVENTS = 150


def _secret():
    s = os.environ.get("PINHAN_SECRET")
    if s:
        return s.encode()
    f = HERE / ".secret"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
    return f.read_text().strip().encode()


SECRET = _secret()
app = Flask(__name__)


# ---------------------------------------------------------------- yardımcılar
def norm_phone(p):
    d = "".join(c for c in str(p or "") if c.isdigit())
    return d[-10:] if len(d) > 10 else d


def haversine(a, b):
    r = 6371000
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1, math.sqrt(h)))


def eta_sec(dist_m, speed_kmh):
    v = min(60, max(20, speed_kmh or 0)) / 3.6
    return dist_m / v


def now_ms():
    return int(time.time() * 1000)


def hhmm(ts=None):
    return datetime.fromtimestamp((ts or now_ms()) / 1000).strftime("%H:%M")


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(_):
    d = g.pop("db", None)
    if d:
        d.close()


def init_db(path=None):
    con = sqlite3.connect(path or DB_PATH)
    con.executescript((HERE / "schema.sql").read_text())
    vcols = [r[1] for r in con.execute("PRAGMA table_info(vehicles)")]
    for col in ("admin_name", "admin_phone", "admin_user", "admin_hash"):  # eski veritabanı geçişi: yönetici alanları
        if col not in vcols:
            con.execute(f"ALTER TABLE vehicles ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")
    row = con.execute("SELECT sql FROM sqlite_master WHERE name='push_tokens'").fetchone()
    if row and "'driver','parent'" in row[0]:  # CHECK kısıtı 'admin' rolüne izin vermiyordu → tabloyu yeniden kur
        con.executescript("ALTER TABLE push_tokens RENAME TO push_tokens_old;")
        con.executescript((HERE / "schema.sql").read_text())
        con.execute("INSERT INTO push_tokens SELECT * FROM push_tokens_old")
        con.execute("DROP TABLE push_tokens_old")
    row = con.execute("SELECT sql FROM sqlite_master WHERE name='invites'").fetchone()
    if row and "'driver','parent')" in row[0]:  # CHECK kısıtı 'admin' (ikinci yönetici) rolüne izin vermiyordu → tabloyu yeniden kur
        con.executescript("ALTER TABLE invites RENAME TO invites_old;")
        con.executescript((HERE / "schema.sql").read_text())
        con.execute("INSERT INTO invites SELECT * FROM invites_old")
        con.execute("DROP TABLE invites_old")
    if "photo_ver" not in [r[1] for r in con.execute("PRAGMA table_info(students)")]:  # eski veritabanı geçişi
        con.execute("ALTER TABLE students ADD COLUMN photo_ver INTEGER NOT NULL DEFAULT 0")
    con.commit()
    con.close()


class ApiError(Exception):
    def __init__(self, msg, code=400):
        self.msg, self.code = msg, code


@app.errorhandler(ApiError)
def on_api_error(e):
    return jsonify(error=e.msg), e.code


@app.after_request
def cors(resp):  # Capacitor WebView (https://localhost) → sunucu
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Token"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return resp


@app.route("/api/<path:_>", methods=["OPTIONS"])
def options(_):
    return ("", 204)


def sign(code, phone, role):
    mac = hmac.new(SECRET, f"{code}|{phone}|{role}".encode(), hashlib.sha256).hexdigest()[:32]
    return f"{code}|{phone}|{role}|{mac}"


def auth(token):
    try:
        code, phone, role, mac = (token or "").split("|")
    except ValueError:
        raise ApiError("Oturum geçersiz", 401)
    good = sign(code, phone, role).rsplit("|", 1)[1]
    if not hmac.compare_digest(mac, good):
        raise ApiError("Oturum geçersiz", 401)
    v = db().execute("SELECT * FROM vehicles WHERE code=?", (code,)).fetchone()
    if not v:
        raise ApiError("Servis bulunamadı", 404)
    if (role in ("driver", "parent") or (role == "admin" and phone != "admin")) and not db().execute(
            "SELECT 1 FROM invites WHERE vehicle_id=? AND phone=? AND role=?", (v["id"], phone, role)).fetchone():
        raise ApiError("Hesabınız yönetici tarafından kaldırıldı.", 401)  # davet silinince açık oturum da düşer
    return v, {"role": role, "phone": phone}


# ---------------------------------------------------------------- görünüm
def bool_(x):
    return bool(x)


def student_dict(r):
    return {
        "id": r["id"], "name": r["name"], "cls": r["cls"], "school": r["school"], "address": r["address"],
        "hasPhoto": bool(r["photo"]), "photoVer": r["photo_ver"], "lat": r["lat"], "lng": r["lng"],
        "parentName": r["parent_name"], "parentPhone": r["parent_phone"],
        "absentMorning": bool_(r["absent_morning"]), "absentEvening": bool_(r["absent_evening"]),
        "stopState": r["stop_state"], "notified": bool_(r["notified"]),
        "pendingLoc": {"lat": r["pending_lat"], "lng": r["pending_lng"], "ts": r["pending_ts"]} if r["pending_lat"] is not None else None,
    }


STUDENT_SQL = """SELECT s.*, COALESCE(p.name,'') AS parent_name, COALESCE(p.phone,'') AS parent_phone
                 FROM students s LEFT JOIN parents p ON p.id = s.parent_id WHERE s.vehicle_id=?"""


def active_trip(vid):
    return db().execute("SELECT * FROM trips WHERE vehicle_id=? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1", (vid,)).fetchone()


def request_dict(r):
    return {"id": r["id"], "name": r["name"], "cls": r["cls"], "school": r["school"], "address": r["address"], "lat": r["lat"], "lng": r["lng"],
            "parentName": r["parent_name"], "parentPhone": r["phone"], "status": r["status"], "reason": r["reason"], "ts": r["ts"]}


LEGAL_VERSION = "1"        # KVKK / sorumluluk metni değişince artır → herkesten yeniden onay istenir
LEGAL_REQUIRED = True


def _record_consent(vid, who, ip=""):
    d = db()
    d.execute("INSERT INTO consents (vehicle_id, who, ver, ts, ip) VALUES (?,?,?,?,?) "
              "ON CONFLICT(vehicle_id, who) DO UPDATE SET ver=excluded.ver, ts=excluded.ts, ip=excluded.ip", (vid, who, LEGAL_VERSION, now_ms(), ip or ""))


def legal_ok(v, a):
    if not LEGAL_REQUIRED:
        return True
    r = db().execute("SELECT ver FROM consents WHERE vehicle_id=? AND who=?", (v["id"], a["phone"])).fetchone()
    return bool(r and r["ver"] == LEGAL_VERSION)


def build_state(v, a):
    d = db()
    students = [student_dict(r) for r in d.execute(STUDENT_SQL, (v["id"],))]
    if a["role"] == "parent":
        students = [s for s in students if norm_phone(s["parentPhone"]) == a["phone"]]
    ids = {s["id"] for s in students}
    reqs = [request_dict(r) for r in d.execute("SELECT * FROM student_requests WHERE vehicle_id=? ORDER BY ts", (v["id"],))]
    if a["role"] == "parent":
        reqs = [x for x in reqs if x["parentPhone"] == a["phone"]]
    t = active_trip(v["id"])
    trip = None
    if t:
        order = json.loads(t["route_order"] or "[]")
        if a["role"] == "parent":
            order = [i for i in order if i in ids]
        trip = {"id": t["id"], "mode": t["mode"], "startedAt": t["started_at"], "routePolyline": t["route_polyline"], "order": order, "maxSpeed": t["max_speed"]}
    lp = d.execute("SELECT * FROM live_positions WHERE vehicle_id=?", (v["id"],)).fetchone()
    live = {"lat": lp["lat"], "lng": lp["lng"], "speed": lp["speed"], "bearing": lp["bearing"], "ts": lp["ts"]} if lp and t else None
    events = []
    for r in d.execute("SELECT * FROM trip_logs WHERE vehicle_id=? AND type != 'track' ORDER BY id DESC LIMIT ?", (v["id"], MAX_EVENTS)):
        if a["role"] == "parent" and not ((r["student_id"] and r["student_id"] in ids) or r["type"] == "trip"):
            continue
        events.append({"id": r["id"], "ts": r["ts"], "type": r["type"], "studentId": r["student_id"], "message": r["message"]})
    events.reverse()
    out = {
        "vehicle": {"code": v["code"], "plate": v["plate"], "driverName": v["driver_name"], "driverPhone": v["driver_phone"],
                    "school": {"name": v["school_name"], "lat": v["school_lat"], "lng": v["school_lng"]},
                    "geofenceM": v["geofence_m"], "speedLimit": v["speed_limit"]},
        "students": students, "requests": reqs, "trip": trip, "live": live, "events": events,
    }
    if a["role"] == "parent" and not students:  # onaylı çocuğu olmayan veli canlı konumu görmez (şoför adı/telefonu tüm velilere açık)
        out["live"] = None
    if a["role"] == "admin":
        out["invites"] = [{"id": r["id"], "phone": r["phone"], "role": r["role"], "name": r["name"], "code": r["code"], "lastLogin": r["last_login"]}
                          for r in d.execute("SELECT * FROM invites WHERE vehicle_id=? ORDER BY role, name, created", (v["id"],))]
        for i in out["invites"]:
            if len(i["code"]) != 6:  # talep onayıyla açılanların anahtarı cihazdadır; yöneticiye gösterilmez
                i["code"] = ""
        out["accessRequests"] = [{"id": r["id"], "phone": r["phone"], "name": r["name"], "role": r["role"], "ts": r["ts"]}
                                 for r in d.execute("SELECT * FROM access_requests WHERE vehicle_id=? AND status='pending' ORDER BY ts", (v["id"],))]
    if a["role"] != "parent":  # kayıtlı sıra yalnız şoför/yönetici içindir
        out["savedOrder"] = {r["mode"]: {"ids": [x["id"] for x in json.loads(r["stops"])], "ts": r["ts"]}
                             for r in d.execute("SELECT * FROM route_memory WHERE vehicle_id=?", (v["id"],))}
    if a["role"] != "parent":  # yönetici bilgisi veliye gitmez
        out["vehicle"]["adminName"], out["vehicle"]["adminPhone"] = v["admin_name"], v["admin_phone"]
    return out


# ---------------------------------------------------------------- olaylar / işlemler
PUSH_TITLES = {"approach": "🚌 Servis yaklaşıyor", "arrived": "🔔 Servis kapıda", "picked": "✅ Servise bindi",
               "dropped": "🏠 Teslim edildi", "trip": "🚌 Sefer", "absence": "🚫 Servis değişikliği",
               "speed": "⚠️ Hız uyarısı", "locreq": "📍 Konum isteği",
               "childreq": "🧒 Yeni öğrenci kaydı", "childlog": "🧒 Kayıt kararı", "childok": "✅ Kaydınız onaylandı"}
ROLE_TR = {"driver": "şoför", "admin": "yönetici"}
DRIVER_EVENTS = {"absence", "speed", "locreq", "childreq", "childlog"}


def push_recipients(v, typ, student_id):
    """Olayın hedef cihaz token'ları: veli olayları ilgili velilere (sefer: tüm velilere), şoför olayları şoföre."""
    d = db()
    if typ in DRIVER_EVENTS:
        rows = d.execute("SELECT token FROM push_tokens WHERE vehicle_id=? AND role IN ('driver','admin')", (v["id"],))
    elif student_id:
        rows = d.execute("""SELECT pt.token FROM push_tokens pt JOIN parents p ON p.phone = pt.phone AND p.vehicle_id = pt.vehicle_id
                            JOIN students s ON s.parent_id = p.id WHERE pt.vehicle_id=? AND pt.role='parent' AND s.id=?""", (v["id"], student_id))
    elif typ == "trip":
        rows = d.execute("SELECT token FROM push_tokens WHERE vehicle_id=? AND role='parent'", (v["id"],))
    else:
        return []
    return [r["token"] for r in rows]


def drop_token(token):
    con = sqlite3.connect(DB_PATH)
    con.execute("DELETE FROM push_tokens WHERE token=?", (token,))
    con.commit()
    con.close()


def add_event(v, typ, msg, student_id=None, **kw):
    t = active_trip(v["id"])
    db().execute("INSERT INTO trip_logs (vehicle_id, trip_id, ts, type, student_id, message, lat, lng, speed) VALUES (?,?,?,?,?,?,?,?,?)",
                 (v["id"], t["id"] if t else None, now_ms(), typ, student_id, msg, kw.get("lat"), kw.get("lng"), kw.get("speed")))
    if typ in PUSH_TITLES:
        push.dispatch(push_recipients(v, typ, student_id), PUSH_TITLES[typ], msg,
                      {"type": typ, "studentId": student_id or "", "code": v["code"]}, on_invalid=drop_token)


def manage(a):
    """Yönetim yetkisi: şoför ve yönetici (sefer/GPS işlemleri yalnızca şoförde)."""
    return a["role"] in ("driver", "admin")


def need(cond, msg="Yetki yok"):
    if not cond:
        raise ApiError(msg, 403)


def get_student(v, sid):
    r = db().execute(STUDENT_SQL + " AND s.id=?", (v["id"], sid)).fetchone()
    if not r:
        raise ApiError("Öğrenci bulunamadı", 404)
    return r


def is_absent(s, mode):
    return bool(s["absent_evening"] if mode == "evening" else s["absent_morning"])


def upsert_parent(vid, name, phone):
    phone = norm_phone(phone)
    if not phone:
        return None
    d = db()
    r = d.execute("SELECT id FROM parents WHERE vehicle_id=? AND phone=?", (vid, phone)).fetchone()
    if r:
        if name:
            d.execute("UPDATE parents SET name=? WHERE id=?", (name, r["id"]))
        return r["id"]
    return d.execute("INSERT INTO parents (vehicle_id, name, phone) VALUES (?,?,?)", (vid, name or "", phone)).lastrowid


def op_pushLocation(v, a, args):
    need(a["role"] == "driver")
    lat, lng = float(args["lat"]), float(args["lng"])
    speed, bearing, ts = float(args.get("speed") or 0), float(args.get("bearing") or 0), now_ms()
    d = db()
    prev = d.execute("SELECT last_track FROM live_positions WHERE vehicle_id=?", (v["id"],)).fetchone()
    last_track = prev["last_track"] if prev else 0
    track = ts - last_track >= 15000
    d.execute("""INSERT INTO live_positions (vehicle_id, lat, lng, speed, bearing, ts, last_track) VALUES (?,?,?,?,?,?,?)
                 ON CONFLICT(vehicle_id) DO UPDATE SET lat=excluded.lat, lng=excluded.lng, speed=excluded.speed, bearing=excluded.bearing,
                 ts=excluded.ts, last_track=excluded.last_track""", (v["id"], lat, lng, speed, bearing, ts, ts if track else last_track))
    t = active_trip(v["id"])
    if not t:
        return
    if track:
        add_event(v, "track", "", None, lat=lat, lng=lng, speed=speed)
    d.execute("UPDATE trips SET max_speed = MAX(max_speed, ?) WHERE id=?", (speed, t["id"]))
    mode = t["mode"]
    for s in d.execute(STUDENT_SQL, (v["id"],)).fetchall():
        if s["lat"] is None or is_absent(s, mode) or s["notified"]:
            continue
        waiting = s["stop_state"] == ("waiting" if mode == "morning" else "picked")
        if not waiting:
            continue
        dist = haversine((lat, lng), (s["lat"], s["lng"]))
        if dist <= v["geofence_m"]:
            d.execute("UPDATE students SET notified=1 WHERE id=?", (s["id"],))
            minutes = max(1, round(eta_sec(dist * ROAD_FACTOR, speed) / 60))
            msg = (f"Servis aracınız yaklaşmaktadır, tahmini varış {minutes} dakika." if mode == "morning"
                   else f"Servis aracı eve yaklaşmaktadır, tahmini varış {minutes} dakika.")
            add_event(v, "approach", msg, s["id"])
    if speed > v["speed_limit"] and ts - (t["last_speed_log"] or 0) > 60000:
        d.execute("UPDATE trips SET last_speed_log=? WHERE id=?", (ts, t["id"]))
        add_event(v, "speed", f"Hız aşımı: {round(speed)} km/s (limit {v['speed_limit']})", None, lat=lat, lng=lng, speed=speed)


def op_startTrip(v, a, args):
    need(a["role"] == "driver")
    mode = args.get("mode")
    if mode not in ("morning", "evening"):
        raise ApiError("Geçersiz sefer türü")
    d = db()
    d.execute("UPDATE trips SET ended_at=? WHERE vehicle_id=? AND ended_at IS NULL", (now_ms(), v["id"]))
    d.execute("INSERT INTO trips (id, vehicle_id, mode, started_at) VALUES (?,?,?,?)", ("t" + secrets.token_hex(5), v["id"], mode, now_ms()))
    d.execute("UPDATE students SET notified=0, stop_state = CASE WHEN ?='evening' AND absent_evening=0 THEN 'picked' ELSE 'waiting' END WHERE vehicle_id=?", (mode, v["id"]))
    add_event(v, "trip", "Sabah seferi başladı." if mode == "morning" else "Akşam seferi başladı, servis okuldan çıktı.")


def op_setRoute(v, a, args):
    need(a["role"] == "driver")
    t = active_trip(v["id"])
    if t:
        db().execute("UPDATE trips SET route_polyline=?, route_order=? WHERE id=?",
                     (args.get("routePolyline", ""), json.dumps(args.get("order") or []), t["id"]))


def remember_order(v, t):
    """Biten seferdeki gerçek sırayı kaydeder: sabah → 'alındı', akşam → 'teslim edildi' olaylarının sırası. Hiç işlem yoksa eski kayıt korunur."""
    d, typ = db(), "picked" if t["mode"] == "morning" else "dropped"
    seen, stops = set(), []
    live = {r["id"] for r in d.execute("SELECT id FROM students WHERE vehicle_id=?", (v["id"],))}
    for r in d.execute("SELECT student_id, lat, lng FROM trip_logs WHERE trip_id=? AND type=? AND student_id IS NOT NULL ORDER BY id", (t["id"], typ)):
        if r["student_id"] in live and r["student_id"] not in seen:
            seen.add(r["student_id"]); stops.append({"id": r["student_id"], "lat": r["lat"], "lng": r["lng"]})
    if stops:
        d.execute("INSERT INTO route_memory (vehicle_id, mode, stops, ts) VALUES (?,?,?,?) ON CONFLICT(vehicle_id, mode) DO UPDATE SET stops=excluded.stops, ts=excluded.ts",
                  (v["id"], t["mode"], json.dumps(stops), now_ms()))


def op_endTrip(v, a, args):
    need(a["role"] == "driver")
    t = active_trip(v["id"])
    if not t:
        return
    add_event(v, "trip", "Sefer sona erdi.")
    d = db()
    remember_order(v, t)
    d.execute("UPDATE trips SET ended_at=? WHERE id=?", (now_ms(), t["id"]))
    d.execute("UPDATE students SET stop_state='waiting', notified=0 WHERE vehicle_id=?", (v["id"],))
    d.execute("DELETE FROM live_positions WHERE vehicle_id=?", (v["id"],))


def op_stopAction(v, a, args):
    need(a["role"] == "driver")
    t = active_trip(v["id"])
    if not t:
        raise ApiError("Aktif sefer yok")
    s, hm, act = get_student(v, args.get("id")), hhmm(), args.get("action")
    state, typ, msg = {
        "arrived": ("arrived", "arrived", f"Servis kapınızda bekliyor ({hm}). Lütfen çocuğunuzu gönderin."),
        "picked": ("picked", "picked", f"{s['name']} servise bindi ({hm})."),
        "dropped": ("dropped", "dropped", f"{s['name']} " + ("okula" if t["mode"] == "morning" else "eve") + f" teslim edildi ({hm})."),
    }.get(act, (None, None, None))
    if not state:
        raise ApiError("Geçersiz işlem")
    db().execute("UPDATE students SET stop_state=? WHERE id=?", (state, s["id"]))
    lp = db().execute("SELECT lat, lng FROM live_positions WHERE vehicle_id=?", (v["id"],)).fetchone()
    add_event(v, typ, msg, s["id"], lat=lp["lat"] if lp else None, lng=lp["lng"] if lp else None)  # araç konumu: sonraki gün sırası için


def op_dropAllAtSchool(v, a, args):
    need(a["role"] == "driver")
    for r in db().execute("SELECT id FROM students WHERE vehicle_id=? AND stop_state='picked'", (v["id"],)).fetchall():
        op_stopAction(v, a, {"id": r["id"], "action": "dropped"})


def op_setAbsence(v, a, args):
    s = get_student(v, args.get("id"))
    need(manage(a) or norm_phone(s["parent_phone"]) == a["phone"])
    m, e = bool(args.get("morning")), bool(args.get("evening"))
    db().execute("UPDATE students SET absent_morning=?, absent_evening=? WHERE id=?", (int(m), int(e), s["id"]))
    label = "bugün hiç binmeyecek" if m and e else "sabah binmeyecek" if m else "akşam binmeyecek" if e else "servisi kullanacak"
    add_event(v, "absence", f"{s['name']} {label}.", s["id"])


def op_proposeLocation(v, a, args):
    s = get_student(v, args.get("id"))
    need(manage(a) or norm_phone(s["parent_phone"]) == a["phone"])
    db().execute("UPDATE students SET pending_lat=?, pending_lng=?, pending_ts=? WHERE id=?", (float(args["lat"]), float(args["lng"]), now_ms(), s["id"]))
    add_event(v, "locreq", f"{s['name']} için yeni ev konumu onay bekliyor.", s["id"])


def op_setHome(v, a, args):
    s = get_student(v, args.get("id"))
    need(manage(a) or norm_phone(s["parent_phone"]) == a["phone"])
    try:
        lat, lng = float(args["lat"]), float(args["lng"])
    except (KeyError, TypeError, ValueError):
        raise ApiError("Geçersiz konum")
    if not (abs(lat) <= 90 and abs(lng) <= 180):
        raise ApiError("Geçersiz konum")
    db().execute("UPDATE students SET lat=?, lng=?, address=?, pending_lat=NULL, pending_lng=NULL, pending_ts=NULL WHERE id=?",
                 (lat, lng, str(args.get("address") or s["address"] or "")[:300], s["id"]))
    add_event(v, "locreq", f"{s['name']} için ev konumu veli tarafından güncellendi.", s["id"])


def op_resolveLocation(v, a, args):
    need(manage(a))
    s = get_student(v, args.get("id"))
    if args.get("approve") and s["pending_lat"] is not None:
        db().execute("UPDATE students SET lat=pending_lat, lng=pending_lng, address=? WHERE id=?", (args.get("address") or s["address"], s["id"]))
    db().execute("UPDATE students SET pending_lat=NULL, pending_lng=NULL, pending_ts=NULL WHERE id=?", (s["id"],))


def _write_student(v, p, sid=None):
    if not (p.get("name") or "").strip():
        raise ApiError("Öğrenci adı gerekli")
    pid = upsert_parent(v["id"], p.get("parentName"), p.get("parentPhone"))
    num = lambda x: None if x in (None, "") else float(x)  # noqa: E731
    vals = (pid, p["name"].strip(), p.get("cls", ""), p.get("school", ""), p.get("address", ""),
            num(p.get("lat")), num(p.get("lng")), int(bool(p.get("absentMorning"))), int(bool(p.get("absentEvening"))))
    d = db()
    if sid and d.execute("SELECT 1 FROM students WHERE id=? AND vehicle_id=?", (sid, v["id"])).fetchone():
        d.execute("""UPDATE students SET parent_id=?, name=?, cls=?, school=?, address=?, lat=?, lng=?, absent_morning=?, absent_evening=? WHERE id=?""", vals + (sid,))
        return sid
    new_id = "s" + secrets.token_hex(5)
    d.execute("""INSERT INTO students (id, vehicle_id, parent_id, name, cls, school, address, lat, lng, absent_morning, absent_evening)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?)""", (new_id, v["id"]) + vals)
    return new_id


def op_upsertStudent(v, a, args):
    need(manage(a))
    p = args.get("student") or {}
    _write_student(v, p, p.get("id"))


PHOTO_RE = re.compile(r"^data:image/jpeg;base64,([A-Za-z0-9+/=]+)$")
MAX_PHOTO_BYTES = 250_000


def op_setPhoto(v, a, args):
    """Fotoğrafı yalnızca çocuğun velisi ekleyebilir/silebilir (şoför görüntüler)."""
    s = get_student(v, args.get("id"))
    need(a["role"] == "parent" and norm_phone(s["parent_phone"]) == a["phone"], "Fotoğrafı yalnızca veli ekleyebilir")
    photo = args.get("photo") or ""
    if photo:
        m = PHOTO_RE.match(photo)
        try:
            raw = base64.b64decode(m.group(1), validate=True) if m else b""
        except ValueError:
            raw = b""
        if not raw.startswith(b"\xff\xd8") or len(raw) > MAX_PHOTO_BYTES:
            raise ApiError("Geçersiz veya çok büyük fotoğraf (JPEG, en fazla 250 KB)")
    db().execute("UPDATE students SET photo=?, photo_ver=? WHERE id=?", (photo, now_ms() if photo else 0, s["id"]))


def _num(x):
    return None if x in (None, "") else float(x)


def op_addChildRequest(v, a, args):
    need(a["role"] == "parent", "Yalnızca veli çocuk ekleyebilir")
    d = db()
    name = str(args.get("name") or "").strip()[:80]
    if not name:
        raise ApiError("Öğrenci adı gerekli")
    address = str(args.get("address") or "").strip()[:300]
    try:
        lat, lng = _num(args.get("lat")), _num(args.get("lng"))
    except (TypeError, ValueError):
        raise ApiError("Geçersiz konum")
    if not address and (lat is None or lng is None):
        raise ApiError("Ev adresi veya konum gerekli")
    if lat is not None and not (lng is not None and abs(lat) <= 90 and abs(lng) <= 180):
        raise ApiError("Geçersiz konum")
    vals = (str(args.get("parentName") or "").strip()[:80], name, str(args.get("cls") or "").strip()[:20],
            str(args.get("school") or v["school_name"])[:120], address, lat, lng, now_ms())
    rid = args.get("id")
    if rid:
        if not d.execute("SELECT 1 FROM student_requests WHERE id=? AND vehicle_id=? AND phone=?", (rid, v["id"], a["phone"])).fetchone():
            raise ApiError("Kayıt bulunamadı", 404)
        d.execute("UPDATE student_requests SET parent_name=?, name=?, cls=?, school=?, address=?, lat=?, lng=?, ts=?, status='pending', reason='' WHERE id=?", vals + (rid,))
    else:
        if d.execute("SELECT COUNT(*) FROM student_requests WHERE vehicle_id=? AND phone=?", (v["id"], a["phone"])).fetchone()[0] >= 5:
            raise ApiError("En fazla 5 bekleyen kayıt olabilir")
        d.execute("INSERT INTO student_requests (id, vehicle_id, phone, parent_name, name, cls, school, address, lat, lng, ts) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                  ("r" + secrets.token_hex(5), v["id"], a["phone"]) + vals)
    add_event(v, "childreq", f"{name} için yeni öğrenci kaydı onay bekliyor (veli: {vals[0] or a['phone']}).")


def op_cancelRequest(v, a, args):
    r = db().execute("SELECT * FROM student_requests WHERE id=? AND vehicle_id=?", (args.get("id"), v["id"])).fetchone()
    if not r:
        raise ApiError("Kayıt bulunamadı", 404)
    need(manage(a) or r["phone"] == a["phone"])
    db().execute("DELETE FROM student_requests WHERE id=?", (r["id"],))


def op_resolveRequest(v, a, args):
    need(manage(a))
    r = db().execute("SELECT * FROM student_requests WHERE id=? AND vehicle_id=?", (args.get("id"), v["id"])).fetchone()
    if not r:
        raise ApiError("Kayıt bulunamadı", 404)
    if args.get("approve"):
        o = args.get("edit") or {}
        sid = _write_student(v, {
            "name": o.get("name") or r["name"], "cls": o["cls"] if o.get("cls") is not None else r["cls"], "school": r["school"],
            "address": o["address"] if o.get("address") is not None else r["address"],
            "lat": o["lat"] if o.get("lat") is not None else r["lat"], "lng": o["lng"] if o.get("lng") is not None else r["lng"],
            "parentName": r["parent_name"], "parentPhone": r["phone"]})
        db().execute("DELETE FROM student_requests WHERE id=?", (r["id"],))
        nm = o.get("name") or r["name"]
        add_event(v, "childok", f"{nm} kaydı onaylandı; artık servis takibinde.", sid)
        add_event(v, "childlog", f"✅ {nm} kaydını {ROLE_TR[a['role']]} onayladı.")
    else:
        reason = str(args.get("reason") or "")[:200]
        db().execute("UPDATE student_requests SET status='rejected', reason=? WHERE id=?", (reason, r["id"]))
        add_event(v, "childlog", f"✖ {r['name']} kaydını {ROLE_TR[a['role']]} reddetti" + (f" ({reason})." if reason else "."))


def op_deleteAllStudents(v, a, args):
    need(manage(a))
    d = db()
    d.execute("DELETE FROM students WHERE vehicle_id=?", (v["id"],))
    d.execute("DELETE FROM parents WHERE vehicle_id=?", (v["id"],))
    d.execute("DELETE FROM route_memory WHERE vehicle_id=?", (v["id"],))


def op_deleteStudent(v, a, args):
    need(manage(a))
    db().execute("DELETE FROM students WHERE id=? AND vehicle_id=?", (args.get("id"), v["id"]))


def op_importStudents(v, a, args):
    need(manage(a))
    if args.get("replace"):
        db().execute("DELETE FROM students WHERE vehicle_id=?", (v["id"],))
    for p in args.get("students") or []:
        if p and p.get("name"):
            _write_student(v, p)


def op_setSettings(v, a, args):
    need(manage(a))
    d = db()
    if args.get("geofenceM"):
        d.execute("UPDATE vehicles SET geofence_m=? WHERE id=?", (int(args["geofenceM"]), v["id"]))
    if args.get("speedLimit"):
        d.execute("UPDATE vehicles SET speed_limit=? WHERE id=?", (int(args["speedLimit"]), v["id"]))
    sc = args.get("school")
    if sc:
        d.execute("UPDATE vehicles SET school_name=?, school_lat=?, school_lng=? WHERE id=?",
                  (sc.get("name") or v["school_name"], float(sc["lat"]), float(sc["lng"]), v["id"]))


def _new_invite(v, phone, role, name, code):
    d = db()
    d.execute("INSERT INTO invites (id, vehicle_id, phone, role, name, code, created) VALUES (?,?,?,?,?,?,?)",
              ("i" + secrets.token_hex(5), v["id"], phone, role, name, code, now_ms()))
    if role == "driver":  # veliler şoför adını/telefonunu görür
        d.execute("UPDATE vehicles SET driver_phone=?, driver_name=? WHERE id=?", (phone, name or v["driver_name"], v["id"]))


def op_addInvite(v, a, args):
    """Yönetici bir şoför/veli/yönetici tanımlar; 6 haneli davet kodu üretilir (kullanıcıya yönetici iletir)."""
    need(a["role"] == "admin", "Yalnızca yönetici kullanıcı tanımlayabilir")
    phone, role, name = norm_phone(args.get("phone")), args.get("role"), str(args.get("name") or "").strip()[:80]
    if len(phone) < 10:
        raise ApiError("Geçerli bir telefon numarası girin.")
    if role not in ("driver", "parent", "admin"):
        raise ApiError("Görev şoför, veli veya yönetici olmalı.")
    d = db()
    if d.execute("SELECT 1 FROM invites WHERE vehicle_id=? AND phone=?", (v["id"], phone)).fetchone():
        raise ApiError("Bu numara zaten tanımlı. Önce eski kaydı silin.")
    d.execute("DELETE FROM access_requests WHERE vehicle_id=? AND phone=?", (v["id"], phone))  # aynı numaranın bekleyen talebi varsa yerini alır
    _new_invite(v, phone, role, name, f"{secrets.randbelow(10**6):06d}")


def op_approveAccess(v, a, args):
    """Yönetici erişim talebini onaylar; görevi (şoför/veli) yönetici belirler."""
    need(a["role"] == "admin", "Yalnızca yönetici onaylayabilir")
    d = db()
    r = d.execute("SELECT * FROM access_requests WHERE id=? AND vehicle_id=?", (args.get("id"), v["id"])).fetchone()
    if not r:
        raise ApiError("Talep bulunamadı.", 404)
    role = args.get("role") or r["role"]
    if role not in ("driver", "parent", "admin"):
        raise ApiError("Görev şoför, veli veya yönetici olmalı.")
    if d.execute("SELECT 1 FROM invites WHERE vehicle_id=? AND phone=?", (v["id"], r["phone"])).fetchone():
        raise ApiError("Bu numara zaten tanımlı.")
    d.execute("DELETE FROM access_requests WHERE id=?", (r["id"],))
    _new_invite(v, r["phone"], role, r["name"], r["key"])  # giriş kodu = talep edenin cihazındaki anahtar


def op_rejectAccess(v, a, args):
    need(a["role"] == "admin", "Yalnızca yönetici reddedebilir")
    db().execute("UPDATE access_requests SET status='rejected', reason=? WHERE id=? AND vehicle_id=?",
                 (str(args.get("reason") or "").strip()[:200], args.get("id"), v["id"]))


def op_removeInvite(v, a, args):
    need(a["role"] == "admin", "Yalnızca yönetici kullanıcı silebilir")
    d = db()
    r = d.execute("SELECT * FROM invites WHERE id=? AND vehicle_id=?", (args.get("id"), v["id"])).fetchone()
    if r:
        d.execute("DELETE FROM invites WHERE id=?", (r["id"],))
        d.execute("DELETE FROM push_tokens WHERE vehicle_id=? AND phone=? AND role=?", (v["id"], r["phone"], r["role"]))


def op_setDriverInfo(v, a, args):
    """Şoför (veya yönetici) şoför adı/telefonu/plakayı girer; tüm veliler görür."""
    need(manage(a))
    name, phone, plate = str(args.get("name") or "").strip()[:80], norm_phone(args.get("phone")), str(args.get("plate") or "").strip()[:20]
    if not name:
        raise ApiError("Şoför adını girin.")
    if len(phone) < 10:
        raise ApiError("Geçerli bir telefon numarası girin.")
    db().execute("UPDATE vehicles SET driver_name=?, driver_phone=?, plate=? WHERE id=?", (name, phone, plate or v["plate"], v["id"]))


def op_registerPush(v, a, args):
    token = str(args.get("token") or "")
    if len(token) < 20:
        raise ApiError("Geçersiz push token")
    db().execute("""INSERT INTO push_tokens (token, vehicle_id, phone, role, updated) VALUES (?,?,?,?,?)
                    ON CONFLICT(token) DO UPDATE SET vehicle_id=excluded.vehicle_id, phone=excluded.phone, role=excluded.role, updated=excluded.updated""",
                 (token, v["id"], a["phone"], a["role"], now_ms()))


def op_unregisterPush(v, a, args):
    db().execute("DELETE FROM push_tokens WHERE token=? AND vehicle_id=? AND phone=?", (str(args.get("token") or ""), v["id"], a["phone"]))


def op_acceptLegal(v, a, args):
    """KVKK aydınlatma + açık rıza + sorumluluk beyanı onayı (sürümlü; metin değişince yeniden istenir)."""
    if str(args.get("ver")) != LEGAL_VERSION or args.get("accept") is not True:
        raise ApiError("Metinleri onaylamanız gerekir.")
    _record_consent(v["id"], a["phone"], request.remote_addr)


OPS = {k[3:]: f for k, f in list(globals().items()) if k.startswith("op_")}


# ---------------------------------------------------------------- rotalar
_FAILS = {}  # (ip, kullanıcı) -> (hatalı sayısı, kilit bitişi)


def admin_login(body):
    """Yönetici: kullanıcı adı + şifre. Hatalı denemede 5 başarısızlıktan sonra 60 sn kilit."""
    code, user, pw = str(body.get("code", "")).strip().upper(), str(body.get("username", "")).strip(), str(body.get("password", ""))
    key = (request.remote_addr, user.lower())
    n, until = _FAILS.get(key, (0, 0))
    if until > time.time():
        raise ApiError("Çok fazla hatalı deneme; biraz sonra tekrar deneyin.", 429)
    v = db().execute("SELECT * FROM vehicles WHERE code=?", (code,)).fetchone()
    ok = bool(v and v["admin_user"] and v["admin_hash"] and hmac.compare_digest(v["admin_user"].lower(), user.lower())
              and check_password_hash(v["admin_hash"], pw))
    if not ok:
        n += 1
        _FAILS[key] = (n, time.time() + 60 if n >= 5 else 0)
        raise ApiError("Servis kodu, kullanıcı adı veya şifre hatalı.", 401)
    _FAILS.pop(key, None)
    return jsonify(code=code, phone="admin", role="admin", token=sign(code, "admin", "admin"))


@app.post("/api/login")
def login():
    body = request.get_json(silent=True) or {}
    if body.get("username") is not None:
        return admin_login(body)
    code, phone, inv = str(body.get("code", "")).strip().upper(), norm_phone(body.get("phone")), str(body.get("invite", "")).strip()
    key = (request.remote_addr, phone)
    n, until = _FAILS.get(key, (0, 0))
    if until > time.time():
        raise ApiError("Çok fazla hatalı deneme; biraz sonra tekrar deneyin.", 429)
    v = db().execute("SELECT * FROM vehicles WHERE code=?", (code,)).fetchone()
    r = db().execute("SELECT * FROM invites WHERE vehicle_id=? AND phone=?", (v["id"], phone)).fetchone() if v and len(phone) >= 10 else None
    if not r or not inv or not hmac.compare_digest(r["code"], inv):
        n += 1
        _FAILS[key] = (n, time.time() + 60 if n >= 5 else 0)
        raise ApiError("Servis kodu, telefon veya davet kodu hatalı. Yöneticiniz sizi tanımlamış olmalı.", 401)
    _FAILS.pop(key, None)
    db().execute("UPDATE invites SET last_login=? WHERE id=?", (now_ms(), r["id"]))
    db().commit()
    return jsonify(code=code, phone=phone, role=r["role"], token=sign(code, phone, r["role"]))


_REQ_HITS = {}  # ip -> [zaman damgaları]  (talep sel baskınına karşı)


@app.post("/api/request")
def request_access():
    """Kimliksiz: kullanıcı uygulamadan erişim ister. Yanıttaki anahtar yalnızca talep edenin cihazında saklanır."""
    b = request.get_json(silent=True) or {}
    code, phone, role = str(b.get("code", "")).strip().upper(), norm_phone(b.get("phone")), b.get("role")
    name = str(b.get("name") or "").strip()[:80]
    if LEGAL_REQUIRED and not (b.get("consent") is True and str(b.get("legalVer")) == LEGAL_VERSION):
        raise ApiError("KVKK aydınlatma metni ve sorumluluk beyanını onaylamanız gerekir.", 400)
    hits = [t for t in _REQ_HITS.get(request.remote_addr, []) if t > time.time() - 3600]
    if len(hits) >= 10:
        raise ApiError("Çok fazla talep; biraz sonra tekrar deneyin.", 429)
    d = db()
    v = d.execute("SELECT * FROM vehicles WHERE code=?", (code,)).fetchone()
    if not v or len(phone) < 10 or role not in ("driver", "parent") or not name:
        raise ApiError("Servis kodu, ad, telefon ve görevi eksiksiz girin.", 400)
    if d.execute("SELECT 1 FROM invites WHERE vehicle_id=? AND phone=?", (v["id"], phone)).fetchone():
        raise ApiError("Bu numara zaten tanımlı. Yöneticiden davet kodunu isteyin veya kaydın silinmesini isteyin.", 409)
    old = d.execute("SELECT * FROM access_requests WHERE vehicle_id=? AND phone=?", (v["id"], phone)).fetchone()
    if old and old["status"] == "pending":
        raise ApiError("Bu numara için talep zaten bekliyor. Yöneticinin onayını bekleyin.", 409)
    if d.execute("SELECT COUNT(*) FROM access_requests WHERE vehicle_id=? AND status='pending'", (v["id"],)).fetchone()[0] >= 100:
        raise ApiError("Bekleyen talep sayısı sınırda; yöneticiye ulaşın.", 429)
    _REQ_HITS[request.remote_addr] = hits + [time.time()]
    key = secrets.token_hex(16)
    d.execute("DELETE FROM access_requests WHERE vehicle_id=? AND phone=?", (v["id"], phone))
    d.execute("INSERT INTO access_requests (id, vehicle_id, phone, name, role, key, ts) VALUES (?,?,?,?,?,?,?)",
              ("q" + secrets.token_hex(5), v["id"], phone, name, role, key, now_ms()))
    _record_consent(v["id"], phone, request.remote_addr)
    d.commit()
    return jsonify(status="pending", key=key)


@app.post("/api/request_status")
def request_status():
    b = request.get_json(silent=True) or {}
    code, phone, key = str(b.get("code", "")).strip().upper(), norm_phone(b.get("phone")), str(b.get("key", ""))
    d = db()
    v = d.execute("SELECT * FROM vehicles WHERE code=?", (code,)).fetchone()
    if not v or not key:
        return jsonify(status="none")
    if d.execute("SELECT 1 FROM invites WHERE vehicle_id=? AND phone=? AND code=?", (v["id"], phone, key)).fetchone():
        return jsonify(status="approved")
    r = d.execute("SELECT * FROM access_requests WHERE vehicle_id=? AND phone=?", (v["id"], phone)).fetchone()
    if r and hmac.compare_digest(r["key"], key):
        return jsonify(status=r["status"], reason=r["reason"])
    return jsonify(status="none")


@app.get("/api/state")
def state():
    v, a = auth(request.args.get("token"))
    st = build_state(v, a)
    ok = legal_ok(v, a)
    st["legal"] = {"ver": LEGAL_VERSION, "accepted": ok}
    if not ok:  # onaydan önce hiçbir kişisel veri gönderilmez
        for k in ("students", "requests", "events"):
            st[k] = []
        st["trip"] = st["live"] = None
        st.pop("invites", None); st.pop("accessRequests", None); st.pop("savedOrder", None)
    return jsonify(st)


@app.post("/api/op")
def op():
    body = request.get_json(silent=True) or {}
    v, a = auth(body.get("token"))
    fn = OPS.get(body.get("op"))
    if not fn:
        raise ApiError("Bilinmeyen işlem")
    if body.get("op") not in ("acceptLegal", "registerPush", "unregisterPush") and not legal_ok(v, a):
        raise ApiError("Önce KVKK aydınlatma metni ve sorumluluk beyanını onaylayın.", 403)
    try:
        fn(v, a, body.get("args") or {})
    except (KeyError, ValueError, TypeError) as e:
        raise ApiError(f"Geçersiz veri: {e}")
    db().commit()
    return jsonify(ok=True)


@app.get("/api/photo/<sid>")
def photo(sid):
    """Fotoğraf yalnızca yetkili oturuma (aynı servisin şoförü / çocuğun velisi) ve önbelleğe alınmadan verilir."""
    v, a = auth(request.headers.get("X-Token"))
    s = get_student(v, sid)
    if not (manage(a) or norm_phone(s["parent_phone"]) == a["phone"]) or not s["photo"]:
        raise ApiError("Fotoğraf yok", 404)
    raw = base64.b64decode(PHOTO_RE.match(s["photo"]).group(1))
    return app.response_class(raw, mimetype="image/jpeg", headers={
        "Cache-Control": "no-store, private", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline", "Cross-Origin-Resource-Policy": "cross-origin"})


@app.get("/api/health")
def health():
    return jsonify(ok=True)


def apply_credentials(path=None):
    """Ortam değişkenlerinden şoför telefonu ve yönetici kullanıcı adı/şifresini uygular (şifre yalnız karma olarak saklanır)."""
    drv, user, pw = norm_phone(os.environ.get("DRIVER_PHONE")), os.environ.get("ADMIN_USER", "").strip(), os.environ.get("ADMIN_PASSWORD", "")
    if not (drv or (user and pw)):
        return
    con = sqlite3.connect(path or DB_PATH)
    code = os.environ.get("SERVICE_CODE", "").strip().upper()
    row = con.execute("SELECT id FROM vehicles WHERE code=?", (code,)).fetchone() if code else con.execute("SELECT id FROM vehicles ORDER BY id LIMIT 1").fetchone()
    if row:
        if drv and not con.execute("SELECT 1 FROM invites WHERE vehicle_id=? AND role='driver'", (row[0],)).fetchone():
            con.execute("UPDATE vehicles SET driver_phone=? WHERE id=?", (drv, row[0]))  # yalnız görüntü; giriş için davet gerekir
        if user and pw:
            con.execute("UPDATE vehicles SET admin_user=?, admin_hash=? WHERE id=?", (user, generate_password_hash(pw), row[0]))
        con.commit()
    con.close()


def seed(path=None, demo=False):
    """Boş servis kaydı (ANK-001). demo=True veya SEED_DEMO=1 → örnek Ankara öğrencileri de eklenir."""
    demo = demo or os.environ.get("SEED_DEMO") == "1"
    con = sqlite3.connect(path or DB_PATH)
    con.row_factory = sqlite3.Row
    if con.execute("SELECT 1 FROM vehicles LIMIT 1").fetchone():
        con.close()
        return
    con.execute("INSERT INTO vehicles (code, plate, driver_name, driver_phone, admin_name, admin_phone, school_name, school_lat, school_lng) VALUES (?,?,?,?,?,?,?,?,?)",
                ("ANK-001", "06 SRV 001", "Mehmet Yılmaz", "5320000001", "Ayşe Kara (Müdür Yrd.)", "5320000099", "Çankaya Atatürk İlkokulu", 39.9068, 32.8541))
    students = [
        ("Elif Demir", "2-A", "Ayşe Demir", "5320000011", "Bahçelievler 7. Cd., Çankaya", 39.9238, 32.8187),
        ("Ahmet Kaya", "3-B", "Hasan Kaya", "5320000012", "Emek Mah., Çankaya", 39.9302, 32.8236),
        ("Zeynep Çelik", "1-C", "Fatma Çelik", "5320000013", "Kavaklıdere, Tunalı Hilmi Cd.", 39.9045, 32.8625),
        ("Mustafa Arslan", "4-A", "Ali Arslan", "5320000014", "Oran Mah., Çankaya", 39.8860, 32.8570),
        ("Defne Şahin", "2-B", "Emine Şahin", "5320000015", "Çukurambar, Çankaya", 39.9020, 32.8105),
        ("Can Öztürk", "3-A", "Murat Öztürk", "5320000016", "Balgat, Çankaya", 39.9068, 32.8290),
    ]
    for n, c, pn, ph, ad, la, ln in (students if demo else []):
        pid = con.execute("INSERT INTO parents (vehicle_id, name, phone) VALUES (1,?,?)", (pn, ph)).lastrowid
        con.execute("INSERT INTO students (id, vehicle_id, parent_id, name, cls, school, address, lat, lng) VALUES (?,?,?,?,?,?,?,?,?)",
                    ("s" + secrets.token_hex(5), 1, pid, n, c, "Çankaya Atatürk İlkokulu", ad, la, ln))
    con.commit()
    con.close()


if __name__ == "__main__":
    init_db()
    seed()
    apply_credentials()
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), threaded=True)
