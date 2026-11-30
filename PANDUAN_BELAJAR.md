# Panduan Belajar: Proyek Load Balancer (Nginx + Docker)

Dokumen ini untuk anggota kelompok. Tempel seluruh isinya ke AI kamu (ChatGPT, Claude, dll.) bersama `README.md`, lalu minta AI menjelaskan dan menguji pemahamanmu. Nilai ditentukan oleh penjelasan proyek dan tanya jawab dengan dosen, jadi targetmu adalah **paham alasannya**, bukan menghafal perintah.

## Prompt yang bisa langsung dipakai

1. "Berdasarkan dokumen ini, jelaskan proyek load balancer kami seolah saya belum pernah belajar jaringan."
2. "Jadilah dosen penguji. Ajukan satu pertanyaan per giliran tentang proyek ini, nilai jawaban saya, lalu beri koreksi."
3. "Tanyakan pertanyaan yang paling sulit dan menjebak yang mungkin diajukan dosen."
4. "Jelaskan setiap baris nginx.conf dan apa yang terjadi jika baris itu dihapus."

## 1. Konsep dalam satu paragraf

Load balancer membagi request dari klien ke beberapa server supaya beban merata, tidak ada server yang kelebihan beban, dan aplikasi tetap tersedia walau ada server yang gagal. Analogi: 3 kasir dan satu petugas pintu yang mengarahkan pembeli ke kasir yang berbeda-beda.

## 2. Apa yang kami buat

- 3 backend Node.js, masing-masing membalas `Dilayani oleh: server-X` (nama diambil dari hostname container).
- 1 Nginx sebagai load balancer di `localhost:8080`.
- Semua dijalankan dengan Docker Compose (`docker compose up -d --build`).
- Tujuan tugas: membuktikan request berpindah-pindah antar server, dan layanan tetap jalan saat satu server mati.

Alur: klien -> Nginx -> salah satu dari server-1, server-2, server-3.

## 3. Penjelasan tiap file

| File | Fungsi |
|---|---|
| `app/server.js` | Backend. Membalas nama server. `/health` membalas `OK`. |
| `app/Dockerfile` | Resep container: Node 20 Alpine, salin server.js, jalankan. |
| `docker-compose.yml` | Mendefinisikan 4 container. Hostname dibedakan (server-1/2/3). Port 8080 laptop diteruskan ke port 80 Nginx. |
| `nginx/nginx.conf` | Konfigurasi load balancer. |

Inti `nginx.conf`:

- `upstream backend { ... }`: daftar server yang dibagi bebannya. Nama `app1:3000` bisa dipakai karena Docker membuat nama service dapat diakses antar container.
- `proxy_pass http://backend;`: teruskan semua request ke daftar itu.
- `max_fails=2 fail_timeout=10s`: server yang gagal 2 kali dianggap mati selama 10 detik.
- `proxy_next_upstream error timeout;`: kalau satu server error/timeout, request yang sama dicoba ke server lain.

## 4. Hasil eksperimen (angka asli kami)

| Eksperimen | Hasil 30 request |
|---|---|
| Round robin | 10 / 10 / 10 |
| Weighted (app1 weight=3) | 18 / 6 / 6 |
| ip_hash | semua ke server-1 |
| least_conn | 10 / 10 / 10 |

Failover: saat app2 dimatikan, hanya server-1 dan server-3 yang melayani, tanpa error. Setelah app2 dinyalakan, server-2 kembali menerima request.

Load test (`ab -n 1000 -c 50`, beban simulasi 10 ms per request):

| Metrik | 1 server | 3 server |
|---|---|---|
| Requests per second | 99,71 | 298,25 |
| Time per request (mean) | 501,5 ms | 167,6 ms |
| Request terlama | 10.017 ms | 1.347 ms |
| Failed requests | 0 | 0 |

## 5. Latihan tanya jawab (jawaban singkat)

**Apa itu load balancer dan kenapa perlu?**
Membagi request ke beberapa server agar beban merata dan layanan tetap tersedia. Tanpanya, satu server bisa kelebihan beban dan menjadi titik gagal.

**Bagaimana kalian membuktikan load balancing bekerja?**
Mengirim banyak request ke satu alamat (`localhost:8080`) dan melihat nama server di jawaban bergantian: server-1, 2, 3. Lalu menghitung distribusinya: 10/10/10 dari 30 request.

**Kenapa hasil tiap server tampil berbeda padahal kodenya sama?**
Kode sama, tetapi hostname tiap container diatur berbeda di `docker-compose.yml`, dan `server.js` mencetak `os.hostname()`.

**Apa itu round robin?**
Algoritma default Nginx: request dibagi bergantian berurutan, tanpa melihat kondisi server.

**Apa bedanya weighted dengan round robin?**
Weighted memberi porsi berbeda sesuai bobot. Dengan `weight=3` pada app1, server-1 menerima 3 dari tiap 5 request (hasil 18/6/6). Dipakai kalau spesifikasi server berbeda.

**Apa itu ip_hash dan kapan dipakai?**
Server dipilih berdasarkan IP klien, jadi klien yang sama selalu ke server yang sama (sticky session). Berguna kalau sesi login disimpan di memori server. Di uji kami semua request berasal dari satu laptop, jadi semuanya ke server-1. Kekurangannya: distribusi bisa tidak merata jika banyak klien berbagi satu IP.

**Kenapa least_conn hasilnya sama dengan round robin?**
Request kami dikirim satu per satu dan selesai dalam milidetik, jadi semua server selalu punya 0 koneksi aktif dan Nginx membagi bergantian. Perbedaan baru terlihat saat banyak request bersamaan dan kecepatan server tidak sama. Kami melaporkannya apa adanya.

**Bagaimana failover bekerja?**
Dengan `proxy_next_upstream`, request yang gagal dicoba ke server lain, jadi pengguna tidak melihat error. Dengan `max_fails=2` dan `fail_timeout=10s`, server yang gagal berulang ditandai mati 10 detik lalu dicoba lagi. Saat app2 dimatikan, hanya server-1 dan 3 yang melayani. Request pertama bisa terasa lebih lambat karena Nginx perlu mencoba app2 dulu.

**Kenapa pola saat failover tidak rapi bergantian (1, 3, 3, 1, ...)?**
Request yang seharusnya ke app2 gagal lalu dialihkan ke server lain, sehingga server yang sama kadang muncul dua kali berturut-turut.

**Kenapa harus ada beban simulasi 10 ms di load test?**
Aplikasi aslinya terlalu ringan, sehingga selisih 1 vs 3 server hampir tidak terlihat. Dengan 10 ms per request, satu server maksimal sekitar 100 request/detik (1000 ms / 10 ms), tiga server mendekati 300. Hasil kami 99,71 dan 298,25.

**Kenapa kenaikannya 2,99x, bukan tepat 3x?**
Ada overhead kecil dari Nginx dan semua container berbagi CPU satu laptop.

**Kenapa waktu respons turun dari 501 ms ke 168 ms?**
Dengan 50 request bersamaan, di 1 server semuanya antre di satu tempat. Di 3 server antreannya terbagi tiga. Request terlama juga turun dari 10 detik ke 1,3 detik, artinya pengalaman pengguna lebih konsisten.

**Apa kelemahan desain kalian?**
Nginx hanya satu, jadi ia sendiri menjadi titik gagal tunggal. Beban hanya simulasi dan semua container berjalan di satu laptop. Pengembangan: Nginx redundan (misalnya dengan keepalived), health check aktif, server di mesin terpisah.

**Kenapa memakai Docker?**
Satu perintah menyalakan 4 server dan hasilnya bisa diulang di laptop mana pun. Tanpa Docker kita harus memasang Node.js dan Nginx manual dan membuka banyak terminal.

**Apa arti `ports: "8080:80"`?**
Port 8080 di laptop diteruskan ke port 80 di dalam container Nginx. Backend tidak membuka port ke luar, jadi satu-satunya pintu masuk adalah Nginx.

**Selain Nginx, web server apa yang bisa dipakai?**
Apache, Tomcat, MS IIS, dan lainnya (disebut di soal tugas). HAProxy juga populer khusus untuk load balancing.

**Apa bedanya Layer 4 dan Layer 7 load balancing?**
Layer 4 membagi berdasarkan IP dan port (koneksi TCP). Layer 7 membaca isi request HTTP (URL, header). Konfigurasi kami berjalan di layer 7 karena Nginx memakai `proxy_pass` HTTP.

## 6. Perintah penting dan artinya

| Perintah | Fungsi |
|---|---|
| `docker compose up -d --build` | Bangun dan nyalakan semua container di latar belakang |
| `docker compose ps` | Lihat status container |
| `docker compose stop app2` / `start app2` | Matikan / nyalakan server-2 (uji failover) |
| `docker compose exec nginx nginx -t` | Cek sintaks konfigurasi |
| `docker compose exec nginx nginx -s reload` | Terapkan konfigurasi baru tanpa mematikan Nginx |
| `docker compose logs nginx` | Lihat log jika ada error |
| `docker compose down` | Hentikan dan hapus semua container |

## 7. Checklist sebelum presentasi

- Bisa menjelaskan alur klien -> Nginx -> 3 server tanpa melihat slide.
- Bisa menjelaskan tiap baris `nginx.conf`.
- Hafal angka kunci: 10/10/10, 18/6/6, 99,71 vs 298,25 req/detik, 501 ms vs 168 ms.
- Bisa menjelaskan kenapa least_conn hasilnya sama dengan round robin.
- Bisa menyebut batasan dan pengembangan.
- Siapkan Docker dalam keadaan running kalau diminta demo langsung (`docker compose ps` harus menampilkan 4 container Up).
