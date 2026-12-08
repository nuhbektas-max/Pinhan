# Okul servisi sunucusu (Flask + SQLite). Veri /data altında tutulur (kalıcı disk bağlayın).
FROM python:3.12-slim
WORKDIR /srv
COPY server/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server/ .
ENV PINHAN_DB=/data/pinhan.db PORT=8080 PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8080
# SQLite için tek işçi + iş parçacıkları (canlı konum yazan şoför + yoklayan veliler)
CMD ["sh", "-c", "mkdir -p /data && exec gunicorn -w 1 --threads 8 -b 0.0.0.0:${PORT} --timeout 60 wsgi:app"]
