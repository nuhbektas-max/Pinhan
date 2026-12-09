# Oracle Cloud (Always Free) kurulumu

1. Oracle'da Ubuntu 22.04/24.04 makine aç (ARM `VM.Standard.A1.Flex` veya AMD `E2.1.Micro`), 80 ve 443 portlarını ağ kurallarına ekle.
2. Ücretsiz alan adı al (ör. DuckDNS) ve makinenin genel IP'sine yönlendir.
3. Makinede (SSH ya da Cloud Shell → ssh):
   ```bash
   curl -fsSL https://raw.githubusercontent.com/nuhbektas-max/Pinhan/main/deploy/oracle-setup.sh | bash -s -- ALAN.ADINIZ
   ```
   Yönetici kullanıcı adı/şifre sorulur; HTTPS sertifikası Caddy ile otomatik alınır.
4. Fly'daki veriyi taşıma (isteğe bağlı): kendi bilgisayarında `fly ssh sftp get /data/pinhan.db` ile dosyayı indirip makinede `/opt/pinhan/deploy/data/pinhan.db` olarak koy, `docker compose --env-file .compose.env restart app` çalıştır.
5. Güncelleme: aynı komutu yeniden çalıştırmak yeterli (`git pull` + yeniden derleme).
6. Yedek (bir kez kur): `sudo bash /opt/pinhan/deploy/backup.sh --install` — her gece 03:30'da `pinhan.db` yedeklenir, son 14 yedek `/opt/pinhan/backups` altında kalır. Elle yedek: `sudo bash /opt/pinhan/deploy/backup.sh`. Yedekleri ayrıca kendi bilgisayarına da indirmeniz önerilir (makine silinirse yedekler de gider).
