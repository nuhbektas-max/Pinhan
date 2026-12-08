"""Üretim girişi (gunicorn): veritabanını hazırlar, kimlik bilgilerini uygular, Flask uygulamasını sunar.
Çalıştırma:  gunicorn -w 1 --threads 8 -b 0.0.0.0:$PORT wsgi:app   (SQLite tek yazıcı → tek işçi)"""
import app as _srv

_srv.init_db()
_srv.seed()
_srv.apply_credentials()
app = _srv.app
