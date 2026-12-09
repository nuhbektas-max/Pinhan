"""FCM (HTTP v1) push gönderimi.

Etkinleştirme: Firebase konsolu → Proje ayarları → Hizmet hesapları → "Yeni özel anahtar" JSON'unu indirin ve
  export FCM_SERVICE_ACCOUNT=/yol/service-account.json
ayarlayın (ya da Fly gibi dosya koyamadığınız yerde JSON'un TÜM içeriğini FCM_SERVICE_ACCOUNT_JSON gizli değişkenine yazın); pip install google-auth requests. Ayar yoksa push sessizce devre dışı kalır.
"""
import json
import os
import threading
import urllib.error
import urllib.request

_state = {"creds": None, "project": None}
_lock = threading.Lock()


def enabled():
    return bool(os.environ.get("FCM_SERVICE_ACCOUNT") or os.environ.get("FCM_SERVICE_ACCOUNT_JSON"))


def _access_token():
    from google.oauth2 import service_account  # noqa: WPS433 (isteğe bağlı bağımlılık)
    from google.auth.transport.requests import Request

    with _lock:
        if _state["creds"] is None:
            scopes = ["https://www.googleapis.com/auth/firebase.messaging"]
            raw = os.environ.get("FCM_SERVICE_ACCOUNT_JSON")
            if raw:  # gizli değişkenden (dosya yok): JSON içeriği
                info = json.loads(raw)
                _state["creds"] = service_account.Credentials.from_service_account_info(info, scopes=scopes)
                _state["project"] = info["project_id"]
            else:
                path = os.environ["FCM_SERVICE_ACCOUNT"]
                _state["creds"] = service_account.Credentials.from_service_account_file(path, scopes=scopes)
                _state["project"] = json.load(open(path))["project_id"]
        if not _state["creds"].valid:
            _state["creds"].refresh(Request())
        return _state["creds"].token, _state["project"]


def send_fcm(token, title, body, data):
    """Tek cihaza gönderir. Döner: 'ok' | 'invalid' (token ölü) | 'error'."""
    try:
        access, project = _access_token()
        msg = {"message": {
            "token": token,
            "notification": {"title": title, "body": body},
            "data": {k: str(v) for k, v in (data or {}).items()},
            "android": {"priority": "HIGH", "notification": {"channel_id": "servis", "sound": "default"}},
        }}
        req = urllib.request.Request(
            f"https://fcm.googleapis.com/v1/projects/{project}/messages:send", json.dumps(msg).encode(),
            {"Authorization": f"Bearer {access}", "Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=10).read()
        return "ok"
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "ignore")
        return "invalid" if e.code == 404 or "UNREGISTERED" in raw or "INVALID_ARGUMENT" in raw else "error"
    except Exception:  # ağ / kimlik hatası: bildirim kaybı olabilir, istek akışını bozma
        return "error"


# Testlerde değiştirilebilir: sender(token, title, body, data) -> 'ok'|'invalid'|'error'
sender = send_fcm


def dispatch(tokens, title, body, data, on_invalid=None):
    """Arka plan iş parçacığında gönderir (istek süresini uzatmaz)."""
    if not tokens or (sender is send_fcm and not enabled()):
        return None

    def run():
        for t in tokens:
            if sender(t, title, body, data) == "invalid" and on_invalid:
                on_invalid(t)

    th = threading.Thread(target=run, daemon=True)
    th.start()
    return th
