# PRD: Express Personal Finance (Backend API)

| | |
|---|---|
| **Produk** | Express Personal Finance, backend REST API untuk `next-personal-finance` |
| **Status** | Draft |
| **Pemilik** | Deny Wijaya |
| **Dibuat** | 2026-11-14 |
| **Versi** | 1.0 |
| **Repo** | `express-personal-finance` (Node 24+, Express 5, TypeScript) |
| **Frontend** | `next-personal-finance`, lihat `docs/PRD.md` di repo itu |

---

## 1. Ringkasan

Express Personal Finance adalah backend REST API yang menyimpan dan mengolah data transaksi keuangan pribadi. Konsumennya adalah server Next.js di `next-personal-finance`: Server Component dan Server Action di sana memanggil API ini lewat `API_BASE_URL=http://localhost:4000/api/v1`. Browser tidak memanggil API ini secara langsung.

Project ini punya dua tujuan sekaligus. Tujuan pertama adalah menyediakan API sesuai kontrak di [`API-CONTRACT.md`](API-CONTRACT.md). Tujuan kedua adalah menjadi bahan belajar backend Express, sehingga pekerjaan dibagi per fase dan setiap fase punya topik belajar yang jelas (lihat bagian 10).

**Fakta singkat**

- **Konsumen API:** server Next.js `next-personal-finance` di port 3200.
- **Base URL lokal:** `http://localhost:4000/api/v1`.
- **Status sekarang:** boilerplate Fase 0 selesai. CRUD transaksi berjalan dengan data in-memory, 19 test lolos, dan frontend sudah terhubung (`DATA_SOURCE=api`).

---

## 2. Tujuan

### 2.1 Tujuan produk

1. Frontend bisa membaca, membuat, mengubah, dan menghapus transaksi lewat API tanpa mengubah kode UI.
2. Data tersimpan permanen di database dan hanya bisa diakses oleh pemiliknya.
3. Setiap error punya format JSON yang sama, sehingga frontend cukup punya satu cara untuk menanganinya.

### 2.2 Tujuan belajar

1. Memahami alur request di Express: middleware, router, controller, dan error handler.
2. Memahami clean architecture di backend: kenapa use case tidak boleh tahu Express atau database.
3. Bisa menambah database (PostgreSQL), migration, autentikasi JWT, dan test tanpa merusak struktur.
4. Bisa men-deploy API dan membaca log-nya saat ada masalah.

### 2.3 Bukan tujuan

- Microservice, message queue, atau GraphQL. Satu service REST sudah cukup untuk skala aplikasi pribadi.
- Integrasi rekening bank atau e-wallet.
- Admin panel.

---

## 3. Konsumen dan Alur Integrasi

```
Browser ──► Next.js server (port 3200) ──HTTP──► Express API (port 4000) ──► Database
            Server Component / Action             /api/v1/*                   (Fase 1)
```

- Next memanggil API dari server, jadi `API_BASE_URL` dan token tidak pernah sampai ke browser.
- Karena pemanggilnya server, CORS sebenarnya belum dibutuhkan. CORS tetap dipasang dengan allowlist `CORS_ORIGINS` untuk berjaga-jaga kalau nanti ada client browser atau mobile.
- Header `X-Request-Id` dikembalikan di setiap response. Kalau Next mengirim header yang sama, log frontend dan backend bisa dicocokkan per request.

---

## 4. Kebutuhan Fungsional

Kolom **Status** menunjukkan apa yang sudah ada di boilerplate.

### Epic A: Transaksi (P0)

| ID | Endpoint | Dipakai di frontend | Status |
|---|---|---|---|
| A1 | `GET /transactions` | Menu **Transaksi** kartu **Transaksi bulan ini**, dan menu **Dashboard** saat halaman dibuka | Selesai |
| A2 | `POST /transactions` | Form **Tambah transaksi** di menu **Transaksi**, saat tombol simpan ditekan | Selesai |
| A3 | `PATCH /transactions/:id`, `POST /transactions/bulk-update` | Sheet **Ubah transaksi** (ketuk baris transaksi), dan aksi massal **Ubah kategori** / **Pindah akun** di tabel desktop | Selesai |
| A4 | `DELETE /transactions/:id`, `POST /transactions/bulk-delete` | Tombol **Hapus transaksi** di sheet ubah, dan aksi massal **Hapus** di tabel desktop | Selesai |
| A5 | Cursor pagination, filter kategori, dan pencarian `q` di `GET /transactions` (`API-CONTRACT.md` bagian 4.4). Pagination wajib untuk semua endpoint daftar | Daftar dan pencarian di menu **Transaksi** | Selesai (Fase 3) |
| A6 | Kategori di tabel `categories`, `GET` dan `POST /categories`, transaksi menyimpan `category_id` (`API-CONTRACT.md` bagian 4.6 dan 4.7) | Chip kategori dan **+ Kategori baru** di form **Tambah transaksi**, filter Kategori di menu **Transaksi** | Belum |

**Kriteria penerimaan A1-A4**

- [x] Nominal harus bilangan bulat lebih dari 0 dan maksimal Rp 1.000.000.000.000.
- [x] Kategori harus sesuai jenis. Daftar kategori bawaan dan aturan kategori kustom ada di `API-CONTRACT.md` bagian 4.6.
- [x] Tanggal transaksi tidak boleh di masa depan. Catatan opsional, maksimal 200 karakter.
- [x] `PATCH` menggabungkan data lama dengan perubahan, lalu memvalidasi hasil akhirnya. Contohnya, mengubah jenis menjadi `income` tanpa mengganti kategori `Transportasi` akan ditolak.
- [x] `GET` mengurutkan transaksi dari `occurred_at` terbaru dan mendukung filter `from`, `to`, `type`.
- [x] `PATCH` dan `DELETE` untuk id yang tidak ada membalas `404 NOT_FOUND`.

### Epic B: Ringkasan (P1)

- **B1. `GET /summary?from=...&to=...`** mengembalikan jumlah transaksi, total pemasukan, total pengeluaran, arus kas bersih, dan pengeluaran per kategori. Saat ini frontend menghitungnya sendiri dari daftar transaksi. Memindahkannya ke backend membuat hitungan bisa dilakukan oleh database (`GROUP BY`) dan tetap cepat walaupun data bertambah. Batas periode dikirim frontend lengkap dengan offset zona waktu, jadi pertanyaan terbuka soal zona waktu tetap dijawab di frontend. Kontraknya ada di `API-CONTRACT.md` bagian 4.5. Status: Selesai (Fase 3).

### Epic C: Autentikasi (P1)

- **C1. `POST /auth/register`** dengan `{ name, email, password }` dari layar **Daftar** di frontend. Password disimpan sebagai hash argon2 atau bcrypt. Kontraknya ada di `API-CONTRACT.md` bagian 4.1.
- **C2. `POST /auth/login`** mengembalikan `{ access_token, expires_in }` sesuai PRD frontend.
- **C3.** Semua endpoint `/transactions` wajib header `Authorization: Bearer <token>`. Tanpa token yang valid, API membalas `401 UNAUTHORIZED`.
- **C4.** Setiap transaksi punya `user_id`. Pengguna hanya bisa melihat dan mengubah transaksinya sendiri. Mengakses transaksi milik orang lain membalas `404`, bukan `403`, supaya keberadaan data orang lain tidak bocor.
- **C5.** Endpoint login dibatasi 5 percobaan per menit per IP (rate limit).

Status: Selesai (Fase 2). Register, login, middleware auth dan `GET /auth/me`, transaksi per pengguna, dan rate limit login (5 gagal per menit per IP).

### Epic D: Fase 2 produk (P2)

- **D1. Anggaran per kategori.** Tabel `budgets` berisi satu batas per kategori pengeluaran per pengguna, berlaku setiap bulan sampai diubah. Pengeluaran yang terpakai diambil dari `GET /summary`. Dipakai menu Anggaran dan kartu Sisa anggaran di Dashboard. Kontraknya ada di `API-CONTRACT.md` bagian 4.10. Status: Belum.
- **D2. Akun (dompet).** Tabel `accounts` dengan saldo awal, transaksi menyimpan `account_id`, dan saldo saat ini dihitung database. Dipakai kartu Total saldo di Dashboard, menu Akun, pilihan Akun di form Tambah transaksi, dan onboarding. Kontraknya ada di `API-CONTRACT.md` bagian 4.8 dan 4.9. Status: Selesai.

Export CSV mengikuti Epic D di PRD frontend. Endpoint-nya dirancang setelah Fase 3 selesai.

---

## 5. Kontrak API

Kontrak API (aturan umum, kode error, daftar endpoint, dan detail request/response) ada di file tersendiri: [`API-CONTRACT.md`](API-CONTRACT.md). File itu menjadi acuan bersama backend dan frontend.

---

## 6. Arsitektur

### 6.1 Layer

Kode dikelompokkan per fitur (module), lalu tiap module dibagi menjadi 4 layer, sama seperti di frontend. Arah dependency hanya boleh ke dalam, dan ESLint (`no-restricted-imports` di `eslint.config.js`) membuat `npm run lint` gagal kalau aturan ini dilanggar.

```
presentation  ──►  application  ──►  domain  ◄──  infrastructure
(route,            (use case)        (entity,      (repository
 controller,                          aturan,       in-memory / Postgres)
 schema zod)                          interface)
            ▲                                            │
            └──────────── di/container.ts ◄──────────────┘
                     (merakit semua object konkret)
```

| Layer | Folder | Boleh import | Isi sekarang |
|---|---|---|---|
| Domain | `modules/<fitur>/domain`, `shared/domain` | tidak ada (TypeScript murni) | Entity `Transaction`, `assertValidTransaction`, interface `TransactionRepository`, `DomainError` |
| Application | `modules/<fitur>/application` | domain | `ListTransactions`, `CreateTransaction`, `UpdateTransaction`, `DeleteTransaction`, `Clock` |
| Infrastructure | `modules/<fitur>/infrastructure` | domain | `InMemoryTransactionRepository` |
| Presentation | `modules/<fitur>/presentation`, `shared/http` | application, domain | Router, controller, schema zod, mapper DTO, middleware error |
| Composition root | `di/container.ts`, `app.ts`, `main.ts` | semua | Merakit dependency, memasang middleware, menjalankan server |

### 6.2 Alur satu request

Contoh `POST /api/v1/transactions` saat pengguna menekan tombol simpan di form **Tambah transaksi**:

1. `pino-http` memberi request id dan mencatat log.
2. `helmet` memasang security header, `cors` mengecek origin, `express.json()` membaca body.
3. Router di `transaction.routes.ts` memanggil `controller.create`.
4. Controller memvalidasi bentuk body dengan zod (`createTransactionBodySchema`), lalu mengubah `occurred_at` menjadi `Date`.
5. Use case `CreateTransaction` memanggil aturan domain `assertValidTransaction`, lalu `repository.create`.
6. Controller mengubah entity menjadi DTO `snake_case` dan membalas `201 { data }`.
7. Kalau ada error di langkah mana pun, Express 5 meneruskannya ke `errorHandler`, yang mengubahnya menjadi format error di `API-CONTRACT.md` bagian 1.

### 6.3 Keputusan teknis

| Bagian | Pilihan | Alasan |
|---|---|---|
| Runtime | Node 24+ menjalankan `.ts` langsung (type stripping) | Tidak perlu `ts-node` atau `tsx` di development. Konsekuensinya, `enum`, `namespace`, dan parameter property di constructor tidak boleh dipakai (`erasableSyntaxOnly`) |
| Framework | Express 5 | Error dari handler `async` otomatis diteruskan ke error handler, jadi tidak perlu `try/catch` atau library `express-async-errors` |
| Validasi | Zod 4 | Sama dengan frontend, dan bisa menghasilkan pesan error per field |
| Logging | Pino + pino-http | Log JSON terstruktur dan cepat. Header `authorization`, `cookie`, dan field `password` di-redact |
| Security | Helmet, CORS allowlist, batas body 100 KB | Default aman yang murah |
| Test | Vitest + Supertest | Unit test untuk domain dan use case, test HTTP untuk route tanpa membuka port |
| Build | `tsc` ke folder `dist` | Production menjalankan JavaScript hasil build |

---

## 7. Kebutuhan Non-Fungsional

- **Performa:** `GET /transactions` untuk 1 bulan data (di bawah 300 baris) merespons di bawah 200 ms di server lokal.
- **Keamanan:** semua input divalidasi dua kali (bentuk oleh zod, aturan bisnis oleh domain). Password tidak pernah ditulis ke log. Token disimpan oleh frontend di cookie `httpOnly`.
- **Observability:** setiap request tercatat dengan method, URL, status, durasi, dan request id.
- **Graceful shutdown:** saat menerima `SIGINT` atau `SIGTERM`, server berhenti menerima koneksi baru dan menyelesaikan request yang sedang berjalan, dengan batas 10 detik.
- **Kualitas:** `npm run typecheck`, `npm run lint`, `npm test`, dan `npm run build` wajib lolos sebelum merge. Setiap use case dan setiap endpoint punya test.

---

## 8. Konfigurasi Env

Env dibaca dan divalidasi hanya di `src/config/env.ts`. Konfigurasi yang salah menghentikan server saat start dengan pesan yang jelas.

| Variabel | Default | Keterangan |
|---|---|---|
| `NODE_ENV` | `development` | `development` menyalakan log berwarna (pino-pretty) |
| `PORT` | `4000` | Harus sama dengan port di `API_BASE_URL` frontend |
| `API_PREFIX` | `/api/v1` | Harus sama dengan path di `API_BASE_URL` frontend |
| `CORS_ORIGINS` | `http://localhost:3200` | Daftar origin dipisah koma |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent` |
| `DATABASE_URL` | - | Ditambahkan di Fase 1 |
| `JWT_SECRET` | - | Wajib, minimal 32 karakter. Kunci tanda tangan JWT. Buat dengan `openssl rand -base64 48`, jangan di-commit |
| `JWT_EXPIRES_IN` | `86400` | Masa berlaku access token dalam detik (1 hari) |
| `TRUST_PROXY` | `loopback` | Alamat yang boleh mengirim `X-Forwarded-For` (IP asli user dari server Next). Dipakai rate limit login |

---

## 9. Ruang Lingkup MVP

**Termasuk:** Epic A (transaksi), Epic C (autentikasi), database PostgreSQL, deploy.

**Tidak termasuk:** Epic D, multi-mata uang, upload file, notifikasi.

---

## 10. Roadmap Belajar

Setiap fase menghasilkan fitur yang berguna untuk frontend dan sekaligus satu topik backend yang dipelajari. Mulai Fase 1, kamu yang menulis kodenya, dan aku berperan sebagai mentor: menjelaskan konsep, memberi petunjuk ketika kamu buntu, dan me-review hasilnya.

| Fase | Periode | Yang dibangun | Yang dipelajari | Status |
|---|---|---|---|---|
| 0. Boilerplate | 14 Nov 2026 | Struktur clean architecture, CRUD transaksi in-memory, error handler, logging, test | Middleware, router, alur request, dependency injection | Selesai |
| 1. Database | 16-22 Nov 2026 | `PostgresTransactionRepository`, migration tabel `transactions`, Docker Compose untuk Postgres | SQL dasar, migration, ORM atau query builder, index | Selesai |
| 2. Autentikasi | 23 Nov - 6 Des 2026 | Register, login, middleware auth, `user_id` di transaksi, rate limit login | Hash password, JWT, middleware dengan `req` yang membawa user, otorisasi per data | Selesai |
| 3. Query lanjutan | 7-13 Des 2026 | Cursor pagination, pencarian `q`, `GET /summary` | Agregasi SQL (`SUM`, `GROUP BY`), pagination cursor vs offset | Selesai |
| 4. Integrasi AI | 14-20 Des 2026 | `POST /quick-entries/parse`: kalimat Catat cepat diubah jadi draf transaksi oleh Claude Haiku 5.5, dengan parser regex sebagai cadangan (rencana: [`PLAN-QUICK-ENTRY-AI.md`](PLAN-QUICK-ENTRY-AI.md)) | Memanggil API eksternal dari backend, structured outputs, validasi output AI, fallback, rate limit per user, eval | Belum |
| 5. Production | 21-31 Des 2026 | Dockerfile, deploy, OpenAPI docs, monitoring error | Build image, env production, membaca log, dokumentasi API | Belum |

**Definisi selesai setiap fase**

1. Semua test lolos, termasuk test baru untuk fitur di fase itu.
2. Frontend tetap berjalan tanpa perubahan kode, kecuali fase yang memang menambah fitur di frontend.
3. Kamu bisa menjelaskan dengan kata-katamu sendiri alur request dari route sampai database untuk fitur di fase itu.

**Latihan pertama sebelum Fase 1 (pemanasan)**

Tambahkan endpoint `GET /transactions/:id` yang membalas satu transaksi atau `404 NOT_FOUND`. Use case-nya bernama `GetTransaction`. Petunjuk: lihat cara `DeleteTransaction` mengecek data dengan `findById`, lalu tulis test di `transaction.routes.test.ts` sebelum menulis kodenya.

---

## 11. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Kontrak API berubah tanpa memberi tahu frontend | Halaman frontend error dengan kode `INVALID_RESPONSE` | `API-CONTRACT.md` menjadi satu-satunya acuan. Setiap perubahan kontrak ditulis di file itu lebih dulu |
| Data in-memory hilang saat server restart | Data uji hilang | Hanya untuk Fase 0. Fase 1 menambah PostgreSQL |
| Zona waktu: transaksi jam 00.00-07.00 WIB tersimpan di tanggal UTC sebelumnya | Ringkasan bulanan bisa salah di tanggal 1 | Simpan selalu dalam UTC. Hitungan per bulan memakai zona `Asia/Jakarta` (lihat pertanyaan terbuka 1) |
| Node type stripping masih baru | Beberapa syntax TypeScript tidak didukung | `erasableSyntaxOnly` di `tsconfig.json` membuat error muncul saat typecheck, bukan saat runtime |

---

## 12. Pertanyaan Terbuka

1. Apakah perhitungan per bulan memakai zona waktu `Asia/Jakarta` tetap, atau mengikuti zona waktu yang dikirim frontend?
2. ~~Untuk Fase 1, mau memakai Prisma atau Drizzle?~~ **Diputuskan 15 Nov 2026: Drizzle** (drizzle-orm + drizzle-kit, driver `pg`), karena query-nya dekat dengan SQL sehingga sekalian belajar SQL.
3. ~~Kategori tetap disimpan sebagai teks, atau dibuat tabel `categories`?~~ **Diputuskan 24 Nov 2026: tabel `categories`**. Transaksi menyimpan `category_id` dengan foreign key `ON DELETE NO ACTION` (kategori yang masih dipakai tidak bisa dihapus), dan pengguna bisa menambah kategori kustom per jenis langsung dari form Tambah transaksi (A6).
4. Target deploy: VPS (belajar lebih banyak soal server) atau platform seperti Railway atau Fly.io (lebih cepat)?
