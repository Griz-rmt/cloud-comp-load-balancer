# Load Balancing dengan Nginx dan Docker

Proyek tugas akhir: membagi request ke 3 web service memakai Nginx sebagai load balancer, lalu membuktikan bahwa request berpindah-pindah antar server, menguji beberapa algoritma, menguji failover, dan mengukur performa.

## Ringkasan

- 3 backend sederhana (Node.js), masing-masing menjawab `Dilayani oleh: server-X`.
- 1 Nginx sebagai load balancer, satu-satunya pintu masuk di `localhost:8080`.
- Semua dijalankan lewat Docker Compose, jadi cukup satu perintah.

```
Klien --> Nginx (localhost:8080) --> server-1 (app1:3000)
                                 --> server-2 (app2:3000)
                                 --> server-3 (app3:3000)
```

## Struktur folder

```
lb-project/
├── docker-compose.yml
├── app/
│   ├── Dockerfile
│   └── server.js
└── nginx/
    └── nginx.conf
```

## Prasyarat

- Docker Desktop (Windows: mode WSL 2) dalam keadaan running.
- Cek: `docker --version` dan `docker compose version`.

## Cara menjalankan

```
docker compose up -d --build
docker compose ps
```

Harus ada 4 container berstatus Up (app1, app2, app3, nginx).

Uji (PowerShell):

```
1..9 | % { curl.exe -s localhost:8080 }
```

Di Linux/macOS/Git Bash: `for i in {1..9}; do curl -s localhost:8080; done`

Hasil yang benar: nama server bergantian `server-1`, `server-2`, `server-3`.

Hentikan dan hapus container: `docker compose down`

## Isi file

### app/server.js

```js
const http = require('http');
const os = require('os');
http.createServer((req, res) => {
  if (req.url === '/health') return res.end('OK');
  res.end(`Dilayani oleh: ${os.hostname()}\n`);
}).listen(3000);
```

Membalas nama host container. Karena hostname tiap container berbeda, kita bisa melihat request masuk ke server mana. Alamat `/health` dipakai untuk pengecekan hidup/mati.

### app/Dockerfile

```
FROM node:20-alpine
COPY server.js /server.js
CMD ["node", "/server.js"]
```

### docker-compose.yml

```yaml
services:
  app1:
    build: ./app
    hostname: server-1
  app2:
    build: ./app
    hostname: server-2
  app3:
    build: ./app
    hostname: server-3
  nginx:
    image: nginx:alpine
    ports:
      - "8080:80"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on:
      - app1
      - app2
      - app3
```

Backend tidak membuka port ke luar. Satu-satunya pintu masuk adalah Nginx (port 8080).

### nginx/nginx.conf

```
events {}
http {
  upstream backend {
    server app1:3000 max_fails=2 fail_timeout=10s;
    server app2:3000 max_fails=2 fail_timeout=10s;
    server app3:3000 max_fails=2 fail_timeout=10s;
  }
  server {
    listen 80;
    location / {
      proxy_pass http://backend;
      proxy_next_upstream error timeout;
    }
  }
}
```

- `upstream backend`: daftar server yang dibagi bebannya (algoritma default: round robin).
- `proxy_pass`: teruskan request ke daftar tersebut.
- `max_fails=2 fail_timeout=10s`: setelah gagal 2 kali, server dilewati selama 10 detik.
- `proxy_next_upstream`: jika satu server gagal, request yang sama dicoba ke server lain.

Setelah mengubah `nginx.conf`: simpan file, lalu
`docker compose exec nginx nginx -t` (cek sintaks) dan `docker compose exec nginx nginx -s reload`.

## Eksperimen dan hasil

Semua hitungan memakai:

```
1..30 | % { curl.exe -s localhost:8080 } | Group-Object | Sort-Object Name | Select-Object Count, Name
```

| Eksperimen | Perubahan di nginx.conf | Hasil (30 request) |
|---|---|---|
| Round robin | default | 10 / 10 / 10 |
| Weighted | `server app1:3000 weight=3 ...` | 18 / 6 / 6 |
| ip_hash | tambah `ip_hash;` di dalam upstream | semua ke server-1 (satu IP klien) |
| least_conn | tambah `least_conn;` di dalam upstream | 10 / 10 / 10 (request cepat, seri) |

### Failover

1. `docker compose stop app2`
2. `1..9 | % { curl.exe -s localhost:8080 }` menghasilkan hanya server-1 dan server-3, tanpa error.
3. `docker compose start app2`, tunggu 10-15 detik, server-2 muncul lagi.

Jangan restart atau reload Nginx saat ada server yang mati, karena Nginx gagal start jika tidak menemukan salah satu server di upstream.

### Load test: 1 server vs 3 server

Agar perbedaan terlihat, `server.js` diberi simulasi proses 10 ms per request:

```js
const end = Date.now() + 10;
while (Date.now() < end) {}
```

Perintah uji (jaringan Compose bernama `lb-project_default`, sesuai nama folder):

```
docker run --rm --network lb-project_default httpd:alpine ab -n 1000 -c 50 http://nginx/
```

| Metrik | 1 server | 3 server |
|---|---|---|
| Requests per second | 99,71 | 298,25 |
| Time per request (mean) | 501,5 ms | 167,6 ms |
| Request terlama | 10.017 ms | 1.347 ms |
| Failed requests | 0 | 0 |

Throughput naik sekitar 2,99 kali. Satu server dengan proses 10 ms maksimal sekitar 100 request/detik, tiga server mendekati 300.

## Batasan

- Beban 10 ms adalah simulasi, bukan aplikasi nyata.
- Semua container berjalan di satu laptop dan berbagi CPU.
- Nginx hanya satu, sehingga menjadi titik gagal tunggal. Pengembangan: Nginx redundan, health check aktif.
- ip_hash tidak merata jika banyak klien berasal dari satu IP (misalnya satu jaringan kampus).

## Troubleshooting

- `port is already allocated`: ganti `"8080:80"` menjadi `"8081:80"` dan akses `localhost:8081`.
- Container nginx Exited: `docker compose logs nginx`, biasanya salah ketik di `nginx.conf`.
- Hasil tetap 10/10/10 setelah ubah weight: file belum disimpan atau belum di-reload.
- Konfigurasi nginx ditulis di file `nginx.conf` (editor), bukan diketik di terminal.
