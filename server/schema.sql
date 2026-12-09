-- Okul Servisi Takip — veritabanı şeması (SQLite)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS vehicles (            -- Araçlar
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,            -- Servis kodu (giriş için)
  plate         TEXT NOT NULL,
  driver_name   TEXT NOT NULL,
  driver_phone  TEXT NOT NULL,                   -- normalize: son 10 hane
  admin_name    TEXT NOT NULL DEFAULT '',        -- yönetici (okul/servis firması) — izleme ve öğrenci yönetimi
  admin_phone   TEXT NOT NULL DEFAULT '',
  admin_user    TEXT NOT NULL DEFAULT '',
  admin_hash    TEXT NOT NULL DEFAULT '',
  school_name   TEXT NOT NULL,
  school_lat    REAL NOT NULL,
  school_lng    REAL NOT NULL,
  geofence_m    INTEGER NOT NULL DEFAULT 500,    -- 250 / 500 / 1000
  speed_limit   INTEGER NOT NULL DEFAULT 50      -- km/s
);

CREATE TABLE IF NOT EXISTS parents (             -- Veliler
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id  INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,                     -- normalize: son 10 hane
  UNIQUE (vehicle_id, phone)
);

CREATE TABLE IF NOT EXISTS students (            -- Öğrenciler
  id              TEXT PRIMARY KEY,
  vehicle_id      INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  parent_id       INTEGER REFERENCES parents(id) ON DELETE SET NULL,
  name            TEXT NOT NULL,
  cls             TEXT DEFAULT '',
  school          TEXT DEFAULT '',
  address         TEXT DEFAULT '',
  photo           TEXT DEFAULT '',               -- veli yüklemesi, JPEG data-URL; yalnızca /api/photo ile yetkili kullanıcıya servis edilir
  photo_ver       INTEGER NOT NULL DEFAULT 0,
  lat             REAL, lng REAL,
  absent_morning  INTEGER NOT NULL DEFAULT 0,
  absent_evening  INTEGER NOT NULL DEFAULT 0,
  stop_state      TEXT NOT NULL DEFAULT 'waiting', -- waiting | arrived | picked | dropped
  notified        INTEGER NOT NULL DEFAULT 0,    -- yaklaşma alarmı gönderildi mi
  pending_lat     REAL, pending_lng REAL, pending_ts INTEGER  -- veli konum önerisi (onay bekler)
);

CREATE TABLE IF NOT EXISTS trips (               -- Günlük seferler
  id          TEXT PRIMARY KEY,
  vehicle_id  INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  mode        TEXT NOT NULL CHECK (mode IN ('morning','evening')),
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  route_polyline TEXT DEFAULT '',
  route_order    TEXT DEFAULT '[]',              -- JSON: öğrenci id sırası
  max_speed   REAL DEFAULT 0,
  last_speed_log INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS live_positions (      -- Aracın son canlı konumu (araç başına tek satır)
  vehicle_id INTEGER PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  lat REAL, lng REAL, speed REAL, bearing REAL, ts INTEGER,
  last_track INTEGER NOT NULL DEFAULT 0          -- son konum izi kaydının zamanı
);

CREATE TABLE IF NOT EXISTS trip_logs (           -- Sefer logları: konum izi + olaylar (biniş/iniş/yaklaşma/hız aşımı…)
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id  INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  trip_id     TEXT REFERENCES trips(id) ON DELETE SET NULL,
  ts          INTEGER NOT NULL,
  type        TEXT NOT NULL,                     -- track | approach | arrived | picked | dropped | trip | speed | absence | locreq
  student_id  TEXT,
  message     TEXT DEFAULT '',
  lat REAL, lng REAL, speed REAL
);
CREATE INDEX IF NOT EXISTS ix_logs_vehicle ON trip_logs(vehicle_id, id);
CREATE INDEX IF NOT EXISTS ix_students_vehicle ON students(vehicle_id);

CREATE TABLE IF NOT EXISTS push_tokens (         -- FCM cihaz kayıtları (şoför/veli)
  token       TEXT PRIMARY KEY,
  vehicle_id  INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  phone       TEXT NOT NULL,
  role        TEXT NOT NULL,                     -- driver | admin | parent
  updated     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_push_vehicle ON push_tokens(vehicle_id, role);

CREATE TABLE IF NOT EXISTS student_requests (      -- Velinin eklediği, şoför/yönetici onayı bekleyen öğrenci kayıtları
  id TEXT PRIMARY KEY,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  parent_name TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  cls TEXT NOT NULL DEFAULT '',
  school TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  lat REAL, lng REAL,
  status TEXT NOT NULL DEFAULT 'pending',          -- pending | rejected
  reason TEXT NOT NULL DEFAULT '',
  ts INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invites (               -- Yöneticinin tanımladığı şoför/veli hesapları + giriş (davet) kodu
  id TEXT PRIMARY KEY,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,                             -- normalize: son 10 hane
  role TEXT NOT NULL CHECK (role IN ('driver','parent','admin')),
  name TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL,                              -- 6 haneli davet kodu
  created INTEGER NOT NULL,
  last_login INTEGER NOT NULL DEFAULT 0,
  UNIQUE (vehicle_id, phone)
);

CREATE TABLE IF NOT EXISTS access_requests (       -- Kullanıcının uygulamadan yaptığı erişim (lisans) talebi; yönetici onaylar/reddeder
  id TEXT PRIMARY KEY,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('driver','parent')),   -- talep edilen görev (yönetici değiştirebilir)
  key TEXT NOT NULL,                               -- talep edenin cihazında saklanan gizli anahtar; onayda giriş kodu olur
  status TEXT NOT NULL DEFAULT 'pending',          -- pending | rejected
  reason TEXT NOT NULL DEFAULT '',
  ts INTEGER NOT NULL,
  UNIQUE (vehicle_id, phone)
);

CREATE TABLE IF NOT EXISTS route_memory (         -- Son tamamlanan seferdeki öğrenci sırası (sabah: alış sırası, akşam: teslim sırası) + durak konumları
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('morning','evening')),
  stops TEXT NOT NULL,                             -- JSON: [{"id","lat","lng"}] (lat/lng: aracın o öğrenciyi aldığı/bıraktığı gerçek konum)
  ts INTEGER NOT NULL,
  PRIMARY KEY (vehicle_id, mode)
);

CREATE TABLE IF NOT EXISTS consents (              -- KVKK aydınlatma / açık rıza / sorumluluk beyanı onay kaydı (kim, hangi sürüm, ne zaman)
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  who TEXT NOT NULL,                               -- telefon (10 hane) veya 'admin'
  ver TEXT NOT NULL,
  ts INTEGER NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (vehicle_id, who)
);
