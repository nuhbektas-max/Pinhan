#!/usr/bin/env bash
# Ubuntu (Oracle Cloud) için tek komutluk kurulum: Docker + uygulama + otomatik HTTPS.
#   curl -fsSL https://raw.githubusercontent.com/nuhbektas-max/Pinhan/main/deploy/oracle-setup.sh | bash -s -- pinhan.duckdns.org
# Yönetici şifresi sorulur (ekrana yazılmaz, repoya girmez). Yeniden çalıştırmak güvenlidir (güncelleme yapar).
set -euo pipefail
DOMAIN="${1:?Alan adı verin, örn: pinhan.duckdns.org}"
[ "$(id -u)" -eq 0 ] || exec sudo -E bash "$0" "$@"

if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi
command -v git >/dev/null || apt-get install -y git

# Ubuntu imajında iptables varsayılan olarak 80/443'ü kapatır; aç
if command -v iptables >/dev/null; then
  for p in 80 443; do iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 6 -p tcp --dport $p -j ACCEPT; done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || true
fi

DIR=/opt/pinhan
[ -d $DIR/.git ] && git -C $DIR pull -q --ff-only || git clone -q https://github.com/nuhbektas-max/Pinhan.git $DIR
cd $DIR/deploy
mkdir -p data

if [ ! -f .env ]; then
  read -rp "Yönetici kullanıcı adı: " AU </dev/tty
  read -rsp "Yönetici şifresi (en az 8 karakter): " AP </dev/tty; echo
  read -rp "Servis kodu [ANK-001]: " SC </dev/tty; SC=${SC:-ANK-001}
  umask 077
  printf 'ADMIN_USER=%s\nADMIN_PASSWORD=%s\nSERVICE_CODE=%s\nPINHAN_SECRET=%s\n' "$AU" "$AP" "$SC" "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > .env
fi
echo "DOMAIN=$DOMAIN" > .compose.env
docker compose --env-file .compose.env up -d --build
sleep 8
curl -fsS "https://$DOMAIN/api/health" && echo && echo "TAMAM: https://$DOMAIN çalışıyor" || echo "HTTPS henüz hazır değil; 1-2 dakika sonra tekrar deneyin: curl https://$DOMAIN/api/health"
