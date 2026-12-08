"""python3 tests/test_server.py — Flask API uçtan uca testi (geçici SQLite)."""
import os, sys, tempfile, unittest
tmp = tempfile.mkdtemp()
os.environ["PINHAN_DB"] = os.path.join(tmp, "t.db")
os.environ["PINHAN_SECRET"] = "test"
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
import app as srv  # noqa: E402


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        srv.init_db(); srv.seed(); cls.c = srv.app.test_client()

    def login(self, phone, code="ank-001"):
        r = self.c.post("/api/login", json={"code": code, "phone": phone}); return r, r.get_json()

    def op(self, tok, op, **args):
        return self.c.post("/api/op", json={"token": tok, "op": op, "args": args})

    def state(self, tok):
        return self.c.get("/api/state", query_string={"token": tok}).get_json()

    def test_flow(self):
        r, d = self.login("0532 000 00 01"); self.assertEqual(d["role"], "driver"); dt = d["token"]
        _, p = self.login("05320000013"); self.assertEqual(p["role"], "parent"); pt = p["token"]
        self.assertEqual(self.login("05329999999")[0].status_code, 401)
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
        self.op(pt, "proposeLocation", id=kid["id"], lat=39.9, lng=32.8)
        self.assertIsNotNone(self.state(dt)["students"][2]["pendingLoc"])
        self.op(dt, "resolveLocation", id=kid["id"], approve=True)
        self.assertEqual(self.state(pt)["students"][0]["lat"], 39.9)
        # içe aktarma + sefer bitişi
        self.op(dt, "importStudents", replace=True, students=[{"name": "Test Öğrenci", "parentName": "V", "parentPhone": "05321112233", "lat": 39.9, "lng": 32.8}])
        self.assertEqual(len(self.state(dt)["students"]), 1)
        self.op(dt, "endTrip"); self.assertIsNone(self.state(dt)["trip"]); self.assertIsNone(self.state(dt)["live"])
        self.assertEqual(self.login("05321112233")[1]["role"], "parent")


if __name__ == "__main__":
    unittest.main(verbosity=1)
