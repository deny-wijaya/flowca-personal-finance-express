# Kontrak API express-personal-finance

File ini satu-satunya sumber kebenaran untuk kontrak API antara `express-personal-finance` (backend) dan `next-personal-finance` (frontend). PRD kedua proyek hanya merujuk ke file ini dan tidak menyalin isinya.

**Cara mengubah kontrak:** ubah file ini lebih dulu, baru ubah kode. Di sisi backend, kontrak ini dijaga oleh schema zod di `src/modules/*/presentation/*.schemas.ts` dan test HTTP. Di sisi frontend, kontrak ini dijaga oleh schema di `next-personal-finance/src/modules/*/infrastructure/*-dto.ts`, yang menolak response yang tidak cocok dengan error `INVALID_RESPONSE`.

## 1. Aturan umum

- Base URL: `http://localhost:4000/api/v1`. Prefix diatur lewat `API_PREFIX`.
- Body request dan response memakai JSON dengan nama field `snake_case`.
- Tanggal memakai ISO 8601 dengan offset, contohnya `2026-11-14T08:00:00+07:00`. Response selalu dalam UTC (`2026-11-14T01:00:00.000Z`).
- Nominal dalam Rupiah, bilangan bulat tanpa desimal.

**Response sukses**

```json
{ "data": { } }
```

**Response error**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Nominal harus bilangan bulat lebih dari 0",
    "details": { "fieldErrors": { "amount": ["Nominal harus bilangan bulat lebih dari 0"] } }
  }
}
```

Pesan error 4xx ditulis dalam bahasa Indonesia karena frontend menampilkannya langsung ke pengguna. Pesan error 5xx selalu generik ("Terjadi kesalahan di server") supaya detail internal tidak bocor, dan detail aslinya hanya ditulis ke log.

**Pagination (wajib untuk setiap endpoint yang mengembalikan daftar)**

Tidak ada endpoint yang mengembalikan seluruh isi tabel sekaligus. Setiap endpoint daftar memakai cursor pagination dengan aturan yang sama:

- Query `limit` menentukan jumlah item per halaman. Bawaannya `20`, minimal `1`, maksimal `100`.
- Query `cursor` diisi dengan `next_cursor` dari response sebelumnya untuk mengambil halaman berikutnya. Halaman pertama dikirim tanpa `cursor`.
- Response membawa objek `page` di samping `data`. Kalau `next_cursor` bernilai `null`, berarti tidak ada halaman berikutnya.
- Isi `cursor` tidak boleh dibaca atau dibuat sendiri oleh frontend. Cukup kirim ulang apa adanya.
- Saat filter berubah (misalnya pengguna mengetik kata pencarian baru), frontend mulai lagi dari halaman pertama tanpa `cursor`.
- `limit` di luar batas atau `cursor` yang rusak dibalas `400 VALIDATION_ERROR` dengan pesan di `details.fieldErrors.limit` atau `details.fieldErrors.cursor`.

```json
{
  "data": [ ],
  "page": { "limit": 20, "next_cursor": "eyJvIjoiMjAyNi0xMS0wNlQwMjowMDowMC4wMDBaIiwiaSI6InRyeF8uLi4ifQ" }
}
```

Kita memakai cursor, bukan offset (`page=2`), karena data transaksi terus bertambah. Dengan offset, transaksi baru yang masuk saat pengguna sedang menggulir daftar membuat item bergeser, sehingga ada item yang muncul dua kali atau terlewat. Response tidak membawa jumlah total item, karena menghitung total butuh query `COUNT` tambahan di setiap halaman. Jumlah transaksi per periode diambil dari `GET /summary` (lihat 4.5).

## 2. Daftar kode error

| Status | `code` | Kapan terjadi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Bentuk request salah (field kurang, tipe salah) atau melanggar aturan bisnis |
| 400 | `INVALID_JSON` | Body bukan JSON yang valid |
| 400 | `NO_ACCOUNT` | Catat cepat dipanggil oleh pengguna yang belum punya akun (lihat 4.14) |
| 400 | `INVALID_RESET_TOKEN` | Token reset password tidak ada, sudah kedaluwarsa, atau sudah dipakai (lihat 4.13) |
| 400 | `GOOGLE_SIGN_IN_FAILED` | Kode dari Google tidak berlaku, atau email akun Google belum terverifikasi (lihat 4.16) |
| 401 | `INVALID_CREDENTIALS` | Login dengan email yang tidak terdaftar atau password yang salah (Fase 2) |
| 401 | `UNAUTHORIZED` | Token tidak ada atau tidak valid (Fase 2) |
| 404 | `NOT_FOUND` | Data dengan id tersebut tidak ada |
| 404 | `ROUTE_NOT_FOUND` | Endpoint tidak ada |
| 409 | `EMAIL_ALREADY_REGISTERED` | Register dengan email yang sudah dipakai akun lain (Fase 2) |
| 409 | `GOOGLE_ACCOUNT_MISMATCH` | Email sudah terhubung ke akun Google yang lain (lihat 4.16) |
| 409 | `ACCOUNT_ALREADY_EXISTS` | Membuat atau mengubah akun dengan nama yang sudah dipakai akun lain milik pengguna yang sama (lihat 4.8) |
| 409 | `CATEGORY_ALREADY_EXISTS` | Membuat atau mengganti nama kategori dengan nama yang sudah ada untuk jenis yang sama (lihat 4.6) |
| 409 | `ACCOUNT_IN_USE` | Menghapus akun yang masih dipakai transaksi (lihat 4.8) |
| 409 | `CATEGORY_IN_USE` | Menghapus kategori yang masih dipakai transaksi (lihat 4.6) |
| 413 | `PAYLOAD_TOO_LARGE` | Body lebih dari 100 KB, atau lebih dari 2 MB untuk `POST /quick-entries/receipt` |
| 422 | `DOMAIN_ERROR` | Aturan bisnis lain yang bukan validasi field |
| 429 | `TOO_MANY_REQUESTS` | Melewati rate limit (Fase 2) |
| 500 | `INTERNAL_ERROR` | Error yang tidak terduga |
| 503 | `AI_UNAVAILABLE` | Baca foto nota tidak bisa dipakai: Claude tidak dipasang atau error, atau kuota harian pengguna habis (lihat 4.15) |
| 503 | `GOOGLE_UNAVAILABLE` | Masuk dengan Google belum dikonfigurasi, atau Google tidak bisa dihubungi (lihat 4.16) |

## 3. Daftar endpoint

| Method | Path | Login | Query / Body | Response `data` |
|---|---|---|---|---|
| `GET` | `/health` (tanpa prefix) | Tidak | - | `{ status, uptime_seconds }` |
| `GET` | `/transactions` | Wajib | `from`, `to`, `type`, `category_id`, `account_id`, `q`, `limit`, `cursor`, semua opsional (lihat 4.4) | `TransactionDto[]` dengan `page` |
| `GET` | `/summary` | Wajib | `from`, `to` wajib (lihat 4.5) | `SummaryDto` |
| `GET` | `/transactions/:id` | Wajib | - | `TransactionDto` |
| `POST` | `/transactions` | Wajib | `{ type, amount, category_id, account_id, to_account_id?, note?, occurred_at }` (lihat 4.7, 4.9, dan 4.12) | `TransactionDto`, status `201` |
| `PATCH` | `/transactions/:id` | Wajib | Minimal satu field dari body `POST` | `TransactionDto` |
| `DELETE` | `/transactions/:id` | Wajib | - | Kosong, status `204` |
| `POST` | `/transactions/bulk-delete` | Wajib | `{ ids }` (lihat 4.11) | `{ deleted }` |
| `POST` | `/transactions/bulk-update` | Wajib | `{ ids, changes: { category_id?, account_id? } }` (lihat 4.11) | `{ updated }` |
| `GET` | `/accounts` | Wajib | `limit`, `cursor`, semua opsional (lihat 4.8) | `AccountDto[]` dengan `page` |
| `POST` | `/accounts` | Wajib | `{ name, kind, opening_balance }` (lihat 4.8) | `AccountDto`, status `201` |
| `PATCH` | `/accounts/:id` | Wajib | Minimal satu field dari body `POST` (lihat 4.8) | `AccountDto` |
| `DELETE` | `/accounts/:id` | Wajib | - | Kosong, status `204` |
| `GET` | `/budgets` | Wajib | `limit`, `cursor`, semua opsional (lihat 4.10) | `BudgetDto[]` dengan `page` |
| `PUT` | `/budgets/:category_id` | Wajib | `{ amount }` (lihat 4.10) | `BudgetDto` |
| `DELETE` | `/budgets/:category_id` | Wajib | - | Kosong, status `204` |
| `GET` | `/categories` | Wajib | `type`, `limit`, `cursor`, semua opsional (lihat 4.6) | `CategoryDto[]` dengan `page` |
| `POST` | `/categories` | Wajib | `{ name, type }` (lihat 4.6) | `CategoryDto`, status `201` |
| `PATCH` | `/categories/:id` | Wajib | `{ name }` (lihat 4.6) | `CategoryDto` |
| `DELETE` | `/categories/:id` | Wajib | - | Kosong, status `204` |
| `POST` | `/quick-entries/parse` | Wajib | `{ text }` (lihat 4.14) | `QuickEntryResultDto` |
| `POST` | `/quick-entries/receipt` | Wajib | `{ image_base64, media_type }` (lihat 4.15) | `ReceiptResultDto` |
| `POST` | `/auth/register` | Tidak | `{ name, email, password }` | `UserDto`, status `201` (lihat 4.1) |
| `POST` | `/auth/login` | Tidak | `{ email, password }` | `{ access_token, expires_in }` (lihat 4.2) |
| `POST` | `/auth/google/start` | Tidak | - | `{ authorization_url, state, code_verifier }` (lihat 4.16) |
| `POST` | `/auth/google` | Tidak | `{ code, code_verifier }` (lihat 4.16) | `{ access_token, expires_in, is_new_user }` |
| `GET` | `/auth/me` | Wajib | - | `UserDto` (lihat 4.3) |
| `PATCH` | `/auth/me` | Wajib | `{ name }` (lihat 4.3) | `UserDto` |
| `POST` | `/auth/password-reset/request` | Tidak | `{ email }` (lihat 4.13) | Kosong, status `202` |
| `POST` | `/auth/password-reset/verify` | Tidak | `{ token }` (lihat 4.13) | `{ email }` |
| `POST` | `/auth/password-reset/confirm` | Tidak | `{ token, password }` (lihat 4.13) | Kosong, status `204` |

**Endpoint yang wajib login** harus membawa header `Authorization: Bearer <access_token>`, dengan token dari `POST /auth/login`. Kalau header tidak ada, token-nya rusak, tanda tangannya tidak cocok, sudah kedaluwarsa, atau dibuat sebelum password terakhir diganti (lihat 4.13), API membalas `401 UNAUTHORIZED`:

```json
{ "error": { "code": "UNAUTHORIZED", "message": "Sesi kamu sudah habis. Silakan masuk lagi." } }
```

Kalau header `Authorization` tidak ada sama sekali, `message` berisi "Kamu perlu masuk dulu." Frontend cukup memeriksa `code`, bukan isi `message`.

Frontend sebaiknya menghapus token yang tersimpan dan mengarahkan pengguna ke layar Login setiap kali menerima `401 UNAUTHORIZED`.

**Transaksi bersifat per pengguna.** Setiap transaksi dimiliki oleh pengguna yang membuatnya (pemilik token saat `POST /transactions`). `GET /transactions` hanya mengembalikan transaksi milik pemilik token. Membuka, mengubah, atau menghapus transaksi milik pengguna lain dibalas `404 NOT_FOUND`, sama persis dengan transaksi yang memang tidak ada, supaya keberadaan data pengguna lain tidak bocor. `TransactionDto` tidak membawa id pemiliknya.

### `TransactionDto`

```json
{
  "id": "trx_44004a5d-3f88-4dc2-9fc4-7a28153ee761",
  "type": "expense",
  "amount": 64000,
  "category_id": "cat_expense_transportasi",
  "category": "Transportasi",
  "account_id": "acc_5d0f7c2e-8a41-4b6e-9c3d-2f1e0a9b8c7d",
  "account": "BCA",
  "to_account_id": null,
  "to_account": null,
  "note": "Gojek ke kantor",
  "occurred_at": "2026-11-06T02:00:00.000Z",
  "created_at": "2026-11-06T02:00:00.000Z",
  "updated_at": "2026-11-06T02:00:00.000Z"
}
```

`type` bernilai `income`, `expense`, atau `transfer`. Transfer adalah perpindahan uang antar akun milik pengguna yang sama (lihat 4.12). Contoh `TransactionDto` untuk transfer:

```json
{
  "id": "trx_7b2e9d10-4c3a-4f8e-a1b2-c3d4e5f60718",
  "type": "transfer",
  "amount": 2000000,
  "category_id": null,
  "category": null,
  "account_id": "acc_5d0f7c2e-8a41-4b6e-9c3d-2f1e0a9b8c7d",
  "account": "Mandiri",
  "to_account_id": "acc_0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  "to_account": "BCA",
  "note": "Pindah dana darurat",
  "occurred_at": "2026-11-28T03:00:00.000Z",
  "created_at": "2026-11-28T03:00:00.000Z",
  "updated_at": "2026-11-28T03:00:00.000Z"
}
```

`account_id` dan `account` (nama akun) bernilai `null` untuk transaksi lama yang dicatat sebelum fitur akun ada. Frontend menampilkannya sebagai "Tanpa akun". Untuk transfer, `account_id` adalah akun asal dan selalu terisi.

`to_account_id` dan `to_account` adalah akun tujuan transfer. Keduanya hanya terisi kalau `type` bernilai `transfer`, dan bernilai `null` untuk pemasukan dan pengeluaran.

`category_id` adalah id kategori yang disimpan di transaksi. `category` adalah nama kategori itu saat response dibuat, supaya frontend bisa langsung menampilkannya tanpa request tambahan ke `GET /categories`. Keduanya bernilai `null` untuk transfer, karena transfer tidak memakai kategori.

Field `created_at` dan `updated_at` belum dipakai frontend. Schema zod di frontend mengabaikan field tambahan, jadi kedua field ini aman ditambahkan.

## 4. Detail endpoint

### 4.1 Register (`POST /auth/register`)

Dipanggil oleh `registerAction` di frontend saat pengguna menekan tombol **Daftar** di layar Daftar (`/register`). Field `confirm` (ulangi password) hanya diperiksa di frontend dan tidak dikirim ke API. Centang "Saya setuju dengan Syarat Layanan dan Kebijakan Privasi" dikirim sebagai `terms_accepted: true`, dan backend mencatat waktu persetujuannya di kolom `users.terms_accepted_at` sebagai bukti kalau suatu saat dibutuhkan.

**Request**

```json
{ "name": "Rani Putri", "email": "rani@email.com", "password": "rahasia123", "terms_accepted": true }
```

**Aturan validasi** (dicek ulang oleh backend, sama dengan `password-policy.ts` di frontend)

| Field | Aturan |
|---|---|
| `name` | Wajib, setelah di-trim minimal 1 dan maksimal 100 karakter |
| `email` | Wajib, format email valid, maksimal 254 karakter. Disimpan dalam huruf kecil setelah di-trim, jadi `Rani@Email.com` dan `rani@email.com` dianggap email yang sama |
| `password` | Wajib, minimal 8 dan maksimal 72 karakter, mengandung huruf dan angka, dan tidak mengandung kata "flowca" |
| `terms_accepted` | Wajib bernilai `true`. Kalau tidak dikirim atau `false`, dibalas `400` dengan pesan "Kamu perlu menyetujui Syarat Layanan dan Kebijakan Privasi" di `details.fieldErrors.terms_accepted` |

**Sukses: `201`**

```json
{
  "data": {
    "id": "usr_6b1c2f0e-3a51-4d0c-9a8e-1f2b3c4d5e6f",
    "name": "Rani Putri",
    "email": "rani@email.com",
    "google_connected": false,
    "created_at": "2026-11-21T03:00:00.000Z"
  }
}
```

Response tidak membawa `access_token`. Setelah daftar, frontend mengarahkan pengguna ke layar Login, dan token baru diberikan oleh `POST /auth/login`. Field `password` dan `password_hash` tidak pernah dikirim di response mana pun.

**Gagal validasi: `400 VALIDATION_ERROR`**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Password harus mengandung huruf dan angka",
    "details": { "fieldErrors": { "password": ["Password harus mengandung huruf dan angka"] } }
  }
}
```

Kalau yang salah adalah bentuk request (field kosong atau format email salah), `message` berisi `"Data request tidak valid"` dan semua field yang salah ada di `details.fieldErrors` sekaligus. Kalau yang dilanggar aturan password, `message` berisi pesan aturan itu. Frontend cukup membaca `details.fieldErrors` untuk menampilkan pesan di bawah setiap field.

**Email sudah terdaftar: `409 EMAIL_ALREADY_REGISTERED`**

```json
{
  "error": {
    "code": "EMAIL_ALREADY_REGISTERED",
    "message": "Email sudah terdaftar. Silakan masuk.",
    "details": { "fieldErrors": { "email": ["Email sudah terdaftar. Silakan masuk."] } }
  }
}
```

`details.fieldErrors.email` disertakan supaya frontend bisa menampilkan pesan di bawah field email dengan cara yang sama seperti error validasi.

### 4.2 Login (`POST /auth/login`)

Dipanggil oleh `signInWithPasswordAction` di frontend saat pengguna menekan tombol **Masuk** di layar Login (`/login`).

**Request**

```json
{ "email": "rani@email.com", "password": "rahasia123" }
```

Email dinormalisasi sama seperti register (di-trim dan diubah ke huruf kecil), jadi `Rani@Email.com` bisa dipakai untuk login. Password tidak diperiksa aturannya di sini, hanya dicocokkan dengan hash yang tersimpan.

**Sukses: `200`**

```json
{
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c3JfNmIxYy4uLiIsImlhdCI6MTc2Mzc4NjAwMCwiZXhwIjoxNzYzODcyNDAwfQ.signature",
    "expires_in": 86400
  }
}
```

- `access_token` adalah JWT bertanda tangan HS256. Isinya hanya `sub` (id user, contohnya `usr_6b1c...`), `iat` (waktu dibuat), dan `exp` (waktu kedaluwarsa). Email dan nama tidak dimasukkan, karena isi JWT bisa dibaca siapa pun yang memegang token.
- `expires_in` adalah masa berlaku token dalam detik. Nilainya diatur lewat env `JWT_EXPIRES_IN` (bawaannya 86400, atau 1 hari). Belum ada refresh token, jadi setelah kedaluwarsa pengguna harus login lagi.
- Frontend menyimpan token di cookie `httpOnly` dan mengirimnya di header `Authorization: Bearer <token>` untuk endpoint yang butuh login.

**Gagal validasi: `400 VALIDATION_ERROR`**

Kalau `email` atau `password` kosong, atau format email salah. Bentuknya sama dengan bagian 4.1.

**Email atau password salah: `401 INVALID_CREDENTIALS`**

```json
{
  "error": {
    "code": "INVALID_CREDENTIALS",
    "message": "Email atau password salah."
  }
}
```

Pesan dan waktu respons sengaja dibuat sama untuk email yang tidak terdaftar dan password yang salah, supaya penyerang tidak bisa mengetahui email mana yang terdaftar (user enumeration). Karena itu response ini tidak membawa `details.fieldErrors`.

**Terlalu banyak percobaan gagal: `429 TOO_MANY_REQUESTS`**

Login yang gagal (400 atau 401) dibatasi **5 kali per menit per alamat IP pengguna**. Login yang berhasil tidak dihitung. Percobaan berikutnya di menit yang sama dibalas:

```json
{
  "error": {
    "code": "TOO_MANY_REQUESTS",
    "message": "Terlalu banyak percobaan masuk. Coba lagi dalam 1 menit."
  }
}
```

Response ini juga membawa header `Retry-After` (jumlah detik sampai jatah percobaan dipulihkan) dan header `RateLimit`/`RateLimit-Policy` standar.

**IP pengguna dikirim lewat `X-Forwarded-For`.** Request login ke API dikirim oleh server Next, bukan langsung oleh browser, jadi alamat IP yang dilihat API adalah IP server Next. Supaya batasnya berlaku per pengguna, frontend wajib meneruskan IP browser di header `X-Forwarded-For`. API hanya mempercayai header ini dari alamat yang diizinkan di env `TRUST_PROXY` (bawaannya `loopback`, yaitu server di mesin yang sama). Dari alamat lain, header ini diabaikan supaya tidak bisa dipalsukan.

**Saat deploy di Vercel, IP dikirim lewat `X-Client-Ip` dan `X-Proxy-Secret`.** Vercel selalu menimpa `X-Forwarded-For` dengan IP server Next, dan IP itu berubah-ubah, jadi `TRUST_PROXY` tidak bisa dipakai. Karena itu frontend juga mengirim IP browser di header `X-Client-Ip`, ditambah header `X-Proxy-Secret` berisi rahasia bersama (env `PROXY_SECRET` di API dan `API_PROXY_SECRET` di Next, nilainya harus sama). API memakai `X-Client-Ip` hanya kalau `X-Proxy-Secret` cocok dan isinya alamat IP yang valid. Kalau `PROXY_SECRET` kosong (lokal), kedua header ini diabaikan.

### 4.3 Profil pengguna yang sedang login (`GET` dan `PATCH /auth/me`)

Dipakai frontend untuk menampilkan nama dan email di kartu profil, dan untuk memastikan token di cookie masih berlaku. Wajib membawa header `Authorization: Bearer <access_token>`.

**Sukses: `200`**

```json
{
  "data": {
    "id": "usr_6b1c2f0e-3a51-4d0c-9a8e-1f2b3c4d5e6f",
    "name": "Rani Putri",
    "email": "rani@email.com",
    "google_connected": false,
    "created_at": "2026-11-21T03:00:00.000Z"
  }
}
```

Bentuknya sama dengan `UserDto` di bagian 4.1. `google_connected` bernilai `true` kalau akun sudah terhubung ke Google (4.16), dan dipakai untuk label "Masuk via Google" di kartu profil.

**Gagal: `401 UNAUTHORIZED`**

Kalau token tidak ada atau tidak valid, sama seperti endpoint lain yang wajib login (lihat bagian 3). Juga dibalas `401` kalau token-nya valid tapi akun pemiliknya sudah tidak ada.

**`PATCH /auth/me`: mengganti nama**

Dipanggil dari langkah pertama onboarding ("Nama tampilan"), saat pengguna menekan **Ke dashboard** di langkah terakhir. Nanti juga dipakai menu **Pengaturan**. Nama ini yang tampil di sapaan Dashboard ("Halo, Rani") dan di kartu profil, karena aplikasi hanya menyimpan satu nama per pengguna.

```json
{ "name": "Rani" }
```

Aturan `name` sama dengan saat register (bagian 4.1): wajib, 1-100 karakter setelah di-trim. Sukses dibalas `200` dengan `UserDto` yang sudah memakai nama baru. Nama kosong dibalas `400 VALIDATION_ERROR` dengan pesan di `details.fieldErrors.name`. Email dan password tidak bisa diubah lewat endpoint ini.

### 4.4 Daftar transaksi (`GET /transactions`)

Dipanggil saat pengguna membuka menu **Transaksi** (daftar transaksi bulan yang dipilih) dan menu **Dashboard** (kartu transaksi terakhir). Hanya mengembalikan transaksi milik pemilik token.

**Query** (semuanya opsional)

| Query | Aturan |
|---|---|
| `from`, `to` | ISO 8601 dengan offset. Batas waktu `occurred_at`, keduanya inklusif |
| `type` | `income`, `expense`, atau `transfer` |
| `category_id` | Id kategori, misalnya `cat_expense_transportasi`. Transfer tidak pernah cocok dengan filter ini, karena tidak punya kategori |
| `account_id` | Id akun, misalnya `acc_5d0f7c2e-8a41-4b6e-9c3d-2f1e0a9b8c7d`. Transfer ikut cocok kalau akun ini adalah akun asal maupun akun tujuannya |
| `q` | Kata pencarian, 1-100 karakter setelah di-trim. Mencari di `note` dan nama kategori tanpa membedakan huruf besar dan kecil. `q=gojek` cocok dengan catatan "Gojek ke kantor". Transfer hanya dicari di `note` |
| `limit`, `cursor` | Lihat aturan pagination di bagian 1 |

Urutannya selalu dari `occurred_at` terbaru. Kalau dua transaksi punya `occurred_at` yang sama, yang `id`-nya lebih besar ditaruh lebih dulu, supaya urutan antarhalaman tetap stabil.

**Sukses: `200`**

```json
{
  "data": [
    {
      "id": "trx_44004a5d-3f88-4dc2-9fc4-7a28153ee761",
      "type": "expense",
      "amount": 64000,
      "category_id": "cat_expense_transportasi",
      "category": "Transportasi",
      "account_id": "acc_5d0f7c2e-8a41-4b6e-9c3d-2f1e0a9b8c7d",
      "account": "BCA",
      "to_account_id": null,
      "to_account": null,
      "note": "Gojek ke kantor",
      "occurred_at": "2026-11-06T02:00:00.000Z",
      "created_at": "2026-11-06T02:00:00.000Z",
      "updated_at": "2026-11-06T02:00:00.000Z"
    }
  ],
  "page": { "limit": 20, "next_cursor": null }
}
```

### 4.5 Ringkasan periode (`GET /summary`)

Dipanggil saat pengguna membuka menu **Dashboard** (kartu pemasukan, pengeluaran, arus kas, dan pengeluaran per kategori) dan menu **Transaksi** (jumlah transaksi bulan ini). Hitungannya dilakukan oleh database dengan `SUM` dan `GROUP BY`, jadi tidak perlu mengambil semua transaksi ke frontend. Hanya menghitung transaksi milik pemilik token.

**Query**

| Query | Aturan |
|---|---|
| `from`, `to` | Wajib, ISO 8601 dengan offset, keduanya inklusif. Untuk satu bulan November 2026 di WIB: `from=2026-11-01T00:00:00+07:00` dan `to=2026-11-30T23:59:59.999+07:00` |

Batas bulan dikirim oleh frontend lengkap dengan offset zona waktunya, sama seperti `GET /transactions`. Dengan begitu backend tidak perlu menebak zona waktu pengguna.

**Sukses: `200`**

```json
{
  "data": {
    "total_income": 12500000,
    "total_expense": 3264000,
    "net_cashflow": 9236000,
    "transaction_count": 8,
    "income_count": 2,
    "expense_count": 6,
    "expense_by_category": [
      { "category_id": "cat_expense_tagihan", "category": "Tagihan", "amount": 1850000 },
      { "category_id": "cat_expense_makanan", "category": "Makanan", "amount": 1350000 },
      { "category_id": "cat_expense_transportasi", "category": "Transportasi", "amount": 64000 }
    ]
  }
}
```

`net_cashflow` adalah `total_income - total_expense` dan bisa negatif. `income_count` dan `expense_count` adalah jumlah transaksi per jenis, yang ditampilkan sebagai "N transaksi" di kartu Masuk dan Keluar menu Dashboard. `expense_by_category` diurutkan dari nominal terbesar (kalau nominalnya sama, urut nama kategori A-Z) dan hanya berisi kategori yang punya pengeluaran di periode itu. Kalau tidak ada transaksi, semua angka bernilai `0` dan `expense_by_category` berupa array kosong.

**Transfer tidak dihitung di ringkasan.** Transfer hanya memindahkan uang antar akun milik pengguna yang sama, jadi tidak menambah pemasukan atau pengeluaran. Semua angka di `SummaryDto`, termasuk `transaction_count`, hanya menghitung pemasukan dan pengeluaran. Akibatnya, `transaction_count` selalu sama dengan `income_count + expense_count`. Karena menu **Anggaran** memakai `expense_by_category`, transfer juga tidak memakai anggaran.

**Gagal validasi: `400 VALIDATION_ERROR`**

Kalau `from` atau `to` tidak dikirim, formatnya salah, atau `from` lebih besar dari `to`.

### 4.6 Kategori (`/categories`)

Kategori disimpan di tabel `categories`. Ada dua macam kategori:

- **Kategori bawaan** (`is_default: true`) dipakai semua pengguna, dan tidak bisa diganti namanya atau dihapus. Id-nya tetap, jadi frontend boleh memakainya langsung, misalnya untuk anggaran bawaan atau tebakan kategori di Catat cepat.
- **Kategori kustom** (`is_default: false`) dibuat pengguna lewat chip **+ Kategori baru** di form Tambah transaksi, atau di menu **Pengaturan**. Kategori ini hanya terlihat dan bisa dipakai oleh pembuatnya.

Setiap kategori punya satu jenis (`income` atau `expense`). Kategori kustom "Kos" yang dibuat untuk pengeluaran tidak muncul di pilihan pemasukan. Jenis kategori tidak bisa diubah setelah dibuat.

**Kategori bawaan**

| `type` | `id` dan `name` |
|---|---|
| `expense` | `cat_expense_makanan` Makanan, `cat_expense_transportasi` Transportasi, `cat_expense_belanja` Belanja, `cat_expense_tagihan` Tagihan, `cat_expense_hiburan` Hiburan, `cat_expense_kesehatan` Kesehatan, `cat_expense_pendidikan` Pendidikan, `cat_expense_lainnya` Lainnya |
| `income` | `cat_income_gaji` Gaji, `cat_income_freelance` Freelance, `cat_income_bonus` Bonus, `cat_income_hadiah` Hadiah, `cat_income_investasi` Investasi, `cat_income_lainnya` Lainnya |

### `CategoryDto`

```json
{ "id": "cat_9f1c2a7e-0b3d-4c5e-8f6a-1b2c3d4e5f60", "name": "Kos", "type": "expense", "is_default": false }
```

**`GET /categories`**

Dipanggil saat form **Tambah transaksi** dibuka (chip kategori sesuai jenis yang dipilih), dan saat menu **Transaksi** dibuka (pilihan filter Kategori). Mengembalikan kategori bawaan ditambah kategori kustom milik pemilik token.

| Query | Aturan |
|---|---|
| `type` | Opsional, `income` atau `expense`. Tanpa `type`, kedua jenis dikembalikan |
| `limit`, `cursor` | Lihat aturan pagination di bagian 1. Frontend memakai `limit=100` dan mengikuti `next_cursor` kalau ada |

Urutannya: kategori bawaan dalam urutan tabel di atas, lalu kategori kustom dari yang paling lama dibuat.

```json
{
  "data": [
    { "id": "cat_expense_makanan", "name": "Makanan", "type": "expense", "is_default": true },
    { "id": "cat_9f1c2a7e-0b3d-4c5e-8f6a-1b2c3d4e5f60", "name": "Kos", "type": "expense", "is_default": false }
  ],
  "page": { "limit": 100, "next_cursor": null }
}
```

**`POST /categories`**

Dipanggil saat pengguna mengetik nama di chip **+ Kategori baru** pada form Tambah transaksi lalu menekan Enter. `type` diambil dari jenis yang sedang dipilih di form.

```json
{ "name": "Kos", "type": "expense" }
```

| Field | Aturan |
|---|---|
| `name` | Wajib, 1-30 karakter setelah di-trim. Spasi berlebih di tengah dirapikan menjadi satu spasi |
| `type` | Wajib, `income` atau `expense` |

Sukses dibalas `201` dengan `CategoryDto`. Kalau nama yang sama sudah ada untuk jenis yang sama, baik kategori bawaan maupun kategori kustom milik pengguna itu, API membalas `409`. Perbandingannya tidak membedakan huruf besar dan kecil, jadi "kos" sama dengan "Kos".

```json
{
  "error": {
    "code": "CATEGORY_ALREADY_EXISTS",
    "message": "Kategori Kos sudah ada",
    "details": { "fieldErrors": { "name": ["Kategori Kos sudah ada"] } }
  }
}
```

**`PATCH /categories/:id`**

Dipanggil saat pengguna menyimpan nama baru untuk kategori kustom di menu **Pengaturan**. Transaksi dan anggaran menyimpan `category_id`, jadi semuanya otomatis menampilkan nama baru.

```json
{ "name": "Kos & listrik" }
```

| Kondisi | Response |
|---|---|
| Berhasil | `200` dengan `CategoryDto` |
| Nama kosong atau lebih dari 30 karakter | `400 VALIDATION_ERROR` di `details.fieldErrors.name` |
| Kategori bawaan | `400 VALIDATION_ERROR` dengan pesan "Kategori bawaan tidak bisa diubah" |
| Kategori tidak ada, atau milik pengguna lain | `404 NOT_FOUND` dengan pesan "Kategori tidak ditemukan" |
| Nama sudah dipakai kategori lain dengan jenis yang sama | `409 CATEGORY_ALREADY_EXISTS`. Mengubah huruf besar kecil nama kategori itu sendiri ("kos" menjadi "Kos") diperbolehkan |

**`DELETE /categories/:id`**

Dipanggil saat pengguna mengonfirmasi hapus kategori kustom di menu **Pengaturan**. Berhasil dibalas `204` tanpa body, dan anggaran untuk kategori itu ikut terhapus.

Kategori yang masih dipakai transaksi tidak dihapus dan dibalas `409`, supaya tidak ada transaksi yang kehilangan kategorinya. Pengguna perlu mengganti kategori transaksinya atau menghapus transaksinya dulu.

```json
{
  "error": {
    "code": "CATEGORY_IN_USE",
    "message": "Kategori ini masih dipakai transaksi. Ganti kategori transaksinya atau hapus transaksinya dulu, ya."
  }
}
```

Kategori bawaan dibalas `400` ("Kategori bawaan tidak bisa dihapus"). Kategori yang tidak ada atau milik pengguna lain dibalas `404`.

### 4.7 Kategori di transaksi (`POST` dan `PATCH /transactions`)

Body transaksi menyimpan kategori lewat `category_id`, bukan nama kategori. Contoh body `POST /transactions` dari form Tambah transaksi:

```json
{
  "type": "expense",
  "amount": 1500000,
  "category_id": "cat_9f1c2a7e-0b3d-4c5e-8f6a-1b2c3d4e5f60",
  "note": "Bayar kos Desember",
  "occurred_at": "2026-11-24T09:00:00+07:00"
}
```

`category_id` ditolak dengan `400 VALIDATION_ERROR` di `details.fieldErrors.category_id` pada dua kasus:

- Kategori tidak ada, atau kategori kustom milik pengguna lain: "Kategori tidak ditemukan". Pesannya sama untuk kedua kasus, supaya keberadaan kategori pengguna lain tidak bocor.
- Jenis kategori tidak cocok dengan jenis transaksi, misalnya `cat_income_gaji` untuk pengeluaran: "Kategori Gaji tidak bisa dipakai untuk pengeluaran".

Pada `PATCH`, aturan ini dicek terhadap gabungan data lama dan perubahan. Mengubah `type` menjadi `income` tanpa mengganti `category_id` pengeluaran akan ditolak.

### 4.8 Akun (`/accounts`)

Akun adalah tempat uang disimpan, misalnya Tunai, BCA, atau GoPay. Setiap akun milik satu pengguna dan hanya terlihat oleh pemiliknya.

### `AccountDto`

```json
{
  "id": "acc_5d0f7c2e-8a41-4b6e-9c3d-2f1e0a9b8c7d",
  "name": "BCA",
  "kind": "bank",
  "opening_balance": 2000000,
  "balance": 13000000,
  "created_at": "2026-11-24T03:00:00.000Z"
}
```

| Field | Arti |
|---|---|
| `kind` | `cash` (tunai), `bank` (rekening bank), `ewallet` (dompet digital), atau `credit` (kartu kredit) |
| `opening_balance` | Saldo saat akun mulai dicatat di aplikasi, diisi pengguna saat membuat akun dan bisa dikoreksi lewat `PATCH`. Tidak berubah oleh transaksi |
| `balance` | Saldo saat ini, dihitung ulang setiap request: `opening_balance` + semua pemasukan − semua pengeluaran + transfer masuk − transfer keluar di akun itu, tanpa batas tanggal. Tidak disimpan di database, supaya selalu cocok dengan daftar transaksi |

Kedua saldo boleh negatif, misalnya tagihan kartu kredit.

**`GET /accounts`**

Dipanggil saat pengguna membuka menu **Dashboard** (kartu Total saldo), menu **Akun** (daftar akun), form **Tambah transaksi** (pilihan Akun), dan menu **Transaksi** (kolom dan filter Akun). Mengembalikan akun milik pemilik token, urut dari yang paling lama dibuat, dengan standar pagination di bagian 1. Frontend memakai `limit=100` dan mengikuti `next_cursor` kalau ada.

**`POST /accounts`**

Dipanggil dari form tambah akun di menu **Akun**, dan dari langkah terakhir onboarding ("Uangmu ada di mana?") untuk setiap akun yang dipilih. Pada onboarding, isian "Total uang saat ini" dipakai sebagai `opening_balance` akun pertama yang dipilih, dan akun lainnya dibuat dengan `opening_balance` 0.

```json
{ "name": "BCA", "kind": "bank", "opening_balance": 2000000 }
```

| Field | Aturan |
|---|---|
| `name` | Wajib, 1-40 karakter setelah di-trim. Spasi berlebih di tengah dirapikan menjadi satu spasi |
| `kind` | Wajib, salah satu dari `cash`, `bank`, `ewallet`, `credit` |
| `opening_balance` | Wajib, bilangan bulat Rupiah, boleh 0 atau negatif, nilai mutlaknya maksimal Rp 1.000.000.000.000 |

Sukses dibalas `201` dengan `AccountDto` (saat baru dibuat, `balance` sama dengan `opening_balance`). Nama akun harus unik per pengguna tanpa membedakan huruf besar dan kecil. Nama yang sudah dipakai dibalas `409`:

```json
{
  "error": {
    "code": "ACCOUNT_ALREADY_EXISTS",
    "message": "Akun BCA sudah ada",
    "details": { "fieldErrors": { "name": ["Akun BCA sudah ada"] } }
  }
}
```

**`PATCH /accounts/:id`**

Dipanggil saat pengguna menyimpan perubahan akun di menu **Akun**. Body berisi minimal satu field dari body `POST`, dengan aturan yang sama. Field yang tidak dikirim tidak berubah.

```json
{ "name": "BCA Tabungan", "opening_balance": 2500000 }
```

Berhasil dibalas `200` dengan `AccountDto`. Kalau `opening_balance` diubah, `balance` ikut bergeser sebesar selisihnya, karena saldo dihitung dari saldo awal ditambah transaksi. Transaksi tidak berubah.

| Kondisi | Response |
|---|---|
| Body kosong, atau field melanggar aturan `POST` | `400 VALIDATION_ERROR` |
| Akun tidak ada, atau milik pengguna lain | `404 NOT_FOUND` dengan pesan "Akun tidak ditemukan" |
| Nama sudah dipakai akun lain milik pengguna itu | `409 ACCOUNT_ALREADY_EXISTS` |

**`DELETE /accounts/:id`**

Dipanggil saat pengguna mengonfirmasi hapus akun di menu **Akun**. Berhasil dibalas `204` tanpa body. Akun yang tidak ada atau milik pengguna lain dibalas `404 NOT_FOUND`.

Akun yang masih dipakai transaksi, termasuk sebagai akun asal atau tujuan transfer, tidak dihapus dan dibalas `409`, supaya riwayat transaksi tidak hilang:

```json
{
  "error": {
    "code": "ACCOUNT_IN_USE",
    "message": "Akun ini masih dipakai transaksi. Pindahkan atau hapus transaksinya dulu, ya."
  }
}
```

### 4.9 Akun di transaksi (`POST` dan `PATCH /transactions`)

`account_id` wajib dikirim di body `POST /transactions` dan boleh diubah lewat `PATCH`. Pemasukan menambah saldo akun itu, dan pengeluaran mengurangi saldonya.

Akun yang tidak ada atau milik pengguna lain ditolak dengan `400 VALIDATION_ERROR` di `details.fieldErrors.account_id` dengan pesan "Akun tidak ditemukan". Pesannya sama untuk kedua kasus, supaya keberadaan akun pengguna lain tidak bocor.

Transaksi lama yang belum punya akun tetap bisa dibaca. Kalau transaksi lama itu diubah lewat `PATCH` tanpa mengirim `account_id`, akunnya tetap kosong.

### 4.10 Anggaran (`/budgets`)

Anggaran adalah batas pengeluaran per kategori, misalnya Makanan Rp 1.500.000. Setiap pengguna punya paling banyak satu anggaran untuk satu kategori, dan hanya kategori pengeluaran yang bisa dianggarkan.

**Anggaran berlaku setiap bulan sampai diubah.** Batas yang diatur di November juga dipakai untuk Desember dan bulan-bulan berikutnya. Kalau batasnya diubah, tampilan bulan-bulan sebelumnya juga ikut memakai batas baru. Backend tidak menyimpan pengeluaran yang terpakai. Frontend menggabungkan `GET /budgets` dengan `expense_by_category` dari `GET /summary` (bagian 4.5) berdasarkan `category_id`.

### `BudgetDto`

```json
{ "category_id": "cat_expense_makanan", "category": "Makanan", "amount": 1500000 }
```

`category` adalah nama kategori saat response dibuat, supaya frontend bisa langsung menampilkannya.

**`GET /budgets`**

Dipanggil saat pengguna membuka menu **Anggaran** dan menu **Dashboard** (kartu Sisa anggaran). Mengembalikan anggaran milik pemilik token, urut dari yang paling lama dibuat, dengan standar pagination di bagian 1. Frontend memakai `limit=100` dan mengikuti `next_cursor` kalau ada.

**`PUT /budgets/:category_id`**

Dipanggil saat pengguna menyimpan nominal anggaran di menu **Anggaran**, baik dari **Tambah anggaran kategori** maupun saat mengubah nominal anggaran yang sudah ada. Kalau kategori itu belum punya anggaran, anggaran baru dibuat. Kalau sudah ada, nominalnya diganti. Mengirim request yang sama dua kali menghasilkan keadaan yang sama.

```json
{ "amount": 1500000 }
```

| Kondisi | Response |
|---|---|
| Berhasil | `200` dengan `BudgetDto` |
| `amount` bukan bilangan bulat, 0 atau kurang, atau lebih dari Rp 1.000.000.000.000 | `400 VALIDATION_ERROR` di `details.fieldErrors.amount`, misalnya "Nominal anggaran harus bilangan bulat lebih dari 0" |
| Kategori tidak ada, atau kategori kustom milik pengguna lain | `404 NOT_FOUND` dengan pesan "Kategori tidak ditemukan" |
| Kategori pemasukan, misalnya `cat_income_gaji` | `400 VALIDATION_ERROR` di `details.fieldErrors.category_id` dengan pesan "Anggaran hanya untuk kategori pengeluaran" |

**`DELETE /budgets/:category_id`**

Dipanggil saat pengguna menghapus anggaran satu kategori di menu **Anggaran**. Berhasil dibalas `204` tanpa body. Kalau kategori itu tidak punya anggaran, dibalas `404 NOT_FOUND`. Transaksi di kategori itu tidak ikut terhapus.

### 4.11 Aksi massal transaksi (`POST /transactions/bulk-delete` dan `/transactions/bulk-update`)

Dipanggil dari bar aksi di tabel menu **Transaksi** (desktop), setelah pengguna mencentang beberapa transaksi lalu menekan **Hapus**, **Ubah kategori**, atau **Pindah akun**.

**Berhasil semua atau tidak sama sekali.** Kedua endpoint dijalankan di dalam satu transaksi database. Kalau satu saja transaksi yang dipilih tidak bisa diproses, misalnya sudah dihapus dari perangkat lain atau milik pengguna lain, tidak ada satu pun yang berubah. Dengan begitu pengguna tidak pernah mendapat hasil setengah jadi.

Aturan `ids` untuk kedua endpoint:

| Aturan | Response kalau dilanggar |
|---|---|
| Array berisi 1-100 id transaksi. Id yang sama dua kali dihitung sekali | `400 VALIDATION_ERROR` di `details.fieldErrors.ids` |
| Semua id harus transaksi milik pemilik token | `404 NOT_FOUND` dengan pesan "Sebagian transaksi tidak ditemukan. Tidak ada yang diubah." |

**`POST /transactions/bulk-delete`**

```json
{ "ids": ["trx_1", "trx_2", "trx_3"] }
```

Sukses dibalas `200` dengan jumlah transaksi yang dihapus:

```json
{ "data": { "deleted": 3 } }
```

**`POST /transactions/bulk-update`**

Mengganti kategori, akun, atau keduanya untuk semua transaksi yang dipilih. Minimal satu dari `category_id` dan `account_id` harus dikirim. Transfer tidak bisa diubah lewat endpoint ini, karena transfer tidak punya kategori dan punya dua akun. Transfer tetap bisa dihapus lewat `bulk-delete`.

```json
{ "ids": ["trx_1", "trx_2"], "changes": { "category_id": "cat_expense_transportasi" } }
```

Sukses dibalas `200` dengan jumlah transaksi yang diubah:

```json
{ "data": { "updated": 2 } }
```

| Kondisi | Response |
|---|---|
| `changes` kosong | `400 VALIDATION_ERROR` di `details.fieldErrors.changes`: "Pilih kategori atau akun yang mau diubah" |
| Kategori tidak ditemukan, atau jenisnya tidak cocok dengan salah satu transaksi (misalnya kategori pengeluaran untuk pemasukan) | `400 VALIDATION_ERROR` di `details.fieldErrors.category_id`, dengan pesan yang sama seperti bagian 4.7 |
| Akun tidak ditemukan atau milik pengguna lain | `400 VALIDATION_ERROR` di `details.fieldErrors.account_id`: "Akun tidak ditemukan" |
| Salah satu transaksi yang dipilih adalah transfer | `400 VALIDATION_ERROR` di `details.fieldErrors.ids`: "Transfer tidak bisa diubah lewat aksi massal. Ubah satu per satu, ya." |

Karena kategori harus cocok dengan jenis transaksi, frontend sebaiknya hanya menawarkan **Ubah kategori** kalau semua transaksi yang dipilih berjenis sama.

### 4.12 Transfer antar akun (`POST` dan `PATCH /transactions`)

Dipanggil dari tab **Transfer** di form **Tambah transaksi** dan sheet **Ubah transaksi**, misalnya saat pengguna memindahkan Rp 2.000.000 dari Mandiri ke BCA, atau top up GoPay dari BCA. Transfer disimpan sebagai satu transaksi dengan `type` `transfer`, jadi muncul di menu **Transaksi**, bisa diubah, dan bisa dihapus seperti transaksi lain.

```json
{
  "type": "transfer",
  "amount": 2000000,
  "account_id": "acc_5d0f7c2e-8a41-4b6e-9c3d-2f1e0a9b8c7d",
  "to_account_id": "acc_0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  "note": "Pindah dana darurat",
  "occurred_at": "2026-11-28T10:00:00+07:00"
}
```

| Field | Aturan untuk transfer |
|---|---|
| `amount`, `note`, `occurred_at` | Sama seperti pemasukan dan pengeluaran |
| `account_id` | Wajib, akun asal. Saldonya berkurang sebesar `amount` |
| `to_account_id` | Wajib, akun tujuan. Saldonya bertambah sebesar `amount`. Harus berbeda dari `account_id` |
| `category_id` | Tidak boleh dikirim, atau dikirim `null` |

Semua kesalahan dibalas `400 VALIDATION_ERROR`:

| Kondisi | Field di `details.fieldErrors` | Pesan |
|---|---|---|
| `to_account_id` tidak dikirim pada transfer | `to_account_id` | "Pilih akun tujuan" |
| `to_account_id` sama dengan `account_id` | `to_account_id` | "Akun tujuan harus berbeda dari akun asal" |
| `to_account_id` tidak ada atau milik pengguna lain | `to_account_id` | "Akun tidak ditemukan" |
| `category_id` dikirim pada transfer | `category_id` | "Transfer tidak memakai kategori" |
| `to_account_id` dikirim pada pemasukan atau pengeluaran | `to_account_id` | "Akun tujuan hanya untuk transfer" |
| `category_id` tidak dikirim pada pemasukan atau pengeluaran | `category_id` | "Kategori wajib diisi" (sama seperti sebelumnya) |

Pada `PATCH`, aturan ini dicek terhadap gabungan data lama dan perubahan, sama seperti bagian 4.7. Untuk mengubah transfer menjadi pengeluaran, kirim `type`, `category_id`, dan `to_account_id: null` sekaligus. Untuk mengubah pengeluaran menjadi transfer, kirim `type`, `to_account_id`, dan `category_id: null` sekaligus.

Transfer tidak mengubah total saldo semua akun, karena yang berkurang di akun asal sama dengan yang bertambah di akun tujuan. Transfer juga tidak dihitung di `GET /summary` (bagian 4.5).

### 4.13 Lupa dan reset password (`/auth/password-reset/*`)

Dipakai oleh layar **Lupa password** (`/forgot-password`, dibuka dari link "Lupa password?" di layar Login) dan layar **Reset password** (`/reset-password?token=...`, dibuka dari link di email). Ketiga endpoint ini tidak butuh login, karena pengguna yang lupa password memang tidak bisa login.

Alurnya ada tiga langkah:

1. Pengguna mengisi email lalu menekan **Kirim link reset** (atau **Kirim ulang email**). Frontend memanggil `request`, dan backend mengirim email berisi link reset.
2. Pengguna membuka link dari email. Frontend memanggil `verify` untuk memastikan link masih berlaku dan menampilkan email pemiliknya di form.
3. Pengguna mengisi password baru lalu menekan **Simpan password**. Frontend memanggil `confirm`, lalu pengguna login dengan password baru.

**Token reset**

- Token dibuat acak (32 byte, ditulis base64url) dan hanya dikirim lewat email. Database hanya menyimpan hash SHA-256 token itu, jadi orang yang bisa membaca database tetap tidak bisa memakai token yang tersimpan.
- Token berlaku **30 menit** sejak dibuat dan hanya bisa dipakai **sekali**.
- Saat pengguna meminta link baru, semua token lama miliknya tidak berlaku lagi. Hanya link di email terakhir yang bisa dipakai.
- Link di email berbentuk `${APP_URL}/reset-password?token=<token>`. `APP_URL` adalah env backend berisi alamat frontend (di lokal `http://localhost:3200`).

**`POST /auth/password-reset/request`**

```json
{ "email": "rani@email.com" }
```

- `email` wajib dan formatnya harus valid. Kalau tidak, dibalas `400 VALIDATION_ERROR` dengan pesan di `details.fieldErrors.email`. Email dinormalisasi sama seperti login.
- Kalau bentuknya benar, response **selalu** `202` tanpa body, baik email itu terdaftar maupun tidak. Email reset hanya benar-benar dikirim kalau emailnya terdaftar. Dengan begitu penyerang tidak bisa memakai endpoint ini untuk mengetahui email mana yang terdaftar, sama seperti alasan di bagian 4.2.
- Kalau email yang sama sudah meminta link kurang dari 30 detik yang lalu, backend tetap membalas `202` tapi tidak mengirim email lagi. Angka 30 detik ini sama dengan jeda tombol **Kirim ulang email** di frontend.
- Endpoint ini dibatasi **5 request per 15 menit per alamat IP**, dihitung untuk semua request (bukan hanya yang gagal). Lebih dari itu dibalas `429 TOO_MANY_REQUESTS` dengan pesan "Terlalu banyak permintaan reset password. Coba lagi nanti." IP pengguna dikirim lewat `X-Forwarded-For` seperti di bagian 4.2.

**`POST /auth/password-reset/verify`**

```json
{ "token": "q3Vh0m1x9yZ..." }
```

Token dikirim di body, bukan di URL, supaya tidak tercatat di log request backend. Kalau token masih berlaku, dibalas `200`:

```json
{ "data": { "email": "rani@email.com" } }
```

Endpoint ini hanya memeriksa, jadi tokennya belum terpakai. Kalau token kosong, tidak dikenal, sudah kedaluwarsa, sudah dipakai, atau sudah digantikan token yang lebih baru, dibalas:

```json
{
  "error": {
    "code": "INVALID_RESET_TOKEN",
    "message": "Link reset sudah kedaluwarsa atau sudah dipakai. Minta link baru, ya."
  }
}
```

Status-nya `400`. Frontend menampilkan tampilan "link kedaluwarsa" di layar Reset password setiap kali menerima `code` ini.

**`POST /auth/password-reset/confirm`**

```json
{ "token": "q3Vh0m1x9yZ...", "password": "rahasiaBaru123" }
```

- `password` memakai aturan yang sama dengan register (bagian 4.1). Kalau melanggar, dibalas `400 VALIDATION_ERROR` dengan pesan di `details.fieldErrors.password`, dan tokennya belum terpakai sehingga pengguna bisa mencoba lagi.
- Token yang tidak berlaku dibalas `400 INVALID_RESET_TOKEN`, sama seperti `verify`.
- Kalau berhasil, password diganti, token ditandai sudah dipakai, dan response-nya `204` tanpa body. Frontend lalu menampilkan "Password berhasil diganti" dan tombol ke layar Login. Pengguna tidak otomatis login.

**Sesi lama dikeluarkan.** Saat password diganti, backend mencatat waktunya di kolom `users.password_changed_at`. Setiap endpoint yang wajib login menolak token yang dibuat (`iat`) sebelum waktu itu dengan `401 UNAUTHORIZED` dan pesan "Sesi kamu sudah habis. Silakan masuk lagi." Jadi kalau ada orang lain yang masih login dengan akun itu di perangkat lain, sesinya langsung berakhir. Pengguna sendiri juga perlu login lagi di semua perangkat, sesuai teks "Semua sesi lama sudah dikeluarkan" di layar Reset password.

### 4.14 Catat cepat (`POST /quick-entries/parse`)

Dipakai menu **Catat cepat** (rute `/quick-add`, atau panel kanan di desktop) saat pengguna mengirim kalimat bebas seperti "kopi susu 22 ribu pakai bca". Endpoint ini hanya membaca kalimat dan mengembalikan draf. Tidak ada transaksi yang tersimpan. Frontend menampilkan draf di DraftCard, lalu menyimpan draf yang dikonfirmasi pengguna lewat `POST /transactions` seperti biasa.

Request:

```json
{ "text": "kopi susu 22 ribu pakai bca, parkir 2rb" }
```

- `text` wajib, maksimal 200 karakter setelah spasi di awal dan akhir dibuang. Kalau kosong atau terlalu panjang, dibalas `400 VALIDATION_ERROR` dengan pesan di `details.fieldErrors.text`.
- Kalau pengguna belum punya akun sama sekali, dibalas `400 NO_ACCOUNT` dengan pesan "Kamu belum punya akun. Tambahkan dulu di menu Akun."

Response `200`:

```json
{
  "data": {
    "intent": "transaction",
    "source": "ai",
    "drafts": [
      { "name": "Kopi susu", "type": "expense", "amount": 22000, "category_id": "cat_expense_makanan", "account_id": "acc_8f1c...", "day": "today" },
      { "name": "Parkir", "type": "expense", "amount": 2000, "category_id": "cat_expense_transportasi", "account_id": "acc_8f1c...", "day": "today" }
    ]
  }
}
```

### `QuickEntryResultDto`

| Field | Tipe | Keterangan |
|---|---|---|
| `intent` | `"transaction"` \| `"need_amount"` \| `"off_topic"` | `transaction`: ada minimal satu draf. `need_amount`: kalimatnya tanpa nominal, `drafts` kosong. `off_topic`: kalimatnya bukan soal transaksi, `drafts` kosong |
| `source` | `"ai"` \| `"rule"` | `ai`: dibaca Claude. `rule`: dibaca parser regex, yaitu saat Claude tidak dipasang, error, kuota harian pengguna (100 panggilan) habis, atau kalimat tidak punya angka sama sekali |
| `drafts` | `QuickDraftDto[]` | Maksimal 10 |

### `QuickDraftDto`

| Field | Tipe | Keterangan |
|---|---|---|
| `name` | string | Nama singkat transaksi, maksimal 200 karakter. Frontend menyimpannya sebagai `note` |
| `type` | `"income"` \| `"expense"` | Catat cepat tidak membuat transfer |
| `amount` | integer | Rupiah, lebih dari 0 |
| `category_id` | string | Selalu kategori milik pengguna (bawaan atau kustom) dengan jenis yang sama dengan `type` |
| `account_id` | string | Selalu akun milik pengguna |
| `day` | `"today"` \| `"yesterday"` | Frontend mengubahnya menjadi `occurred_at` saat menyimpan |

Backend selalu memeriksa ulang hasil Claude sebelum membalas: id kategori atau akun yang tidak valid diganti kategori "Lainnya" dan akun tunai, draf dengan nominal tidak valid dibuang. Jadi frontend boleh langsung memakai `category_id` dan `account_id` untuk `POST /transactions`.

### 4.15 Baca foto nota (`POST /quick-entries/receipt`)

Dipakai menu **Catat cepat** saat pengguna memotret atau memilih foto nota (chip **Foto nota** di HP, atau kotak "Seret foto nota ke sini" di panel desktop). Claude membaca foto dan backend mengembalikan satu draf pengeluaran dengan total nota. Sama seperti 4.14, tidak ada transaksi yang tersimpan. Foto hanya diproses di memori dan tidak disimpan oleh backend.

Request:

```json
{ "image_base64": "/9j/4AAQSkZJRgABAQ...", "media_type": "image/jpeg" }
```

- `image_base64` wajib, berisi isi file gambar dalam base64 tanpa awalan `data:image/...;base64,`.
- `media_type` wajib, salah satu dari `image/jpeg`, `image/png`, atau `image/webp`.
- Gambar maksimal 1,5 MB setelah di-decode, dan body maksimal 2 MB. Frontend sebaiknya memperkecil foto dulu (sisi terpanjang sekitar 1600 px, JPEG). Gambar yang terlalu besar dibalas `400 VALIDATION_ERROR` dengan pesan di `details.fieldErrors.image_base64`. Body di atas 2 MB dibalas `413 PAYLOAD_TOO_LARGE`.
- Kalau pengguna belum punya akun, dibalas `400 NO_ACCOUNT` seperti di 4.14.
- Kalau Claude tidak dipasang, error, atau kuota harian pengguna (20 foto) habis, dibalas `503 AI_UNAVAILABLE`. Tidak ada cadangan tanpa AI untuk gambar, jadi frontend sebaiknya meminta pengguna mengetik totalnya.
- Maksimal 10 request per menit per alamat IP. Lebih dari itu dibalas `429 TOO_MANY_REQUESTS`.

Response `200`:

```json
{
  "data": {
    "intent": "receipt",
    "source": "ai",
    "draft": { "name": "Belanja di Indomaret", "type": "expense", "amount": 87500, "category_id": "cat_expense_belanja", "account_id": "acc_8f1c...", "day": "today" },
    "receipt_date": "2026-12-14",
    "note": "3 item terbaca: beras 5 kg, minyak goreng 2 L, sabun cuci. Dibayar dengan QRIS, jadi aku pilih BCA."
  }
}
```

### `ReceiptResultDto`

| Field | Tipe | Keterangan |
|---|---|---|
| `intent` | `"receipt"` \| `"not_receipt"` \| `"unreadable"` | `receipt`: nota terbaca dan `draft` terisi. `not_receipt`: foto bukan nota. `unreadable`: foto nota tapi totalnya tidak terbaca |
| `source` | `"ai"` | Selalu `ai`. Disediakan supaya bentuknya sama dengan `QuickEntryResultDto` |
| `draft` | `QuickDraftDto` \| `null` | Terisi hanya kalau `intent` bernilai `receipt`. `type` selalu `expense` |
| `receipt_date` | string \| `null` | Tanggal di nota (`YYYY-MM-DD`), untuk mengisi form saat pengguna menekan **Ubah**. `null` kalau tidak tertulis, tidak valid, atau di masa depan |
| `note` | string \| `null` | Ringkasan untuk ditampilkan di bawah draf: item yang terbaca, alasan akun dipilih, tanggal di nota kalau bukan hari ini atau kemarin, dan peringatan kalau jumlah harga item jauh berbeda dari total dan tidak bisa dijelaskan oleh diskon, pajak, atau biaya pelayanan |

Backend memeriksa ulang hasil Claude dengan aturan yang sama seperti 4.14, jadi `category_id` dan `account_id` di `draft` boleh langsung dipakai untuk `POST /transactions`.

### 4.16 Masuk dengan Google (`/auth/google/*`)

Dipakai oleh tombol **Lanjutkan dengan Google** di layar Login dan Daftar, serta layar `/auth/callback`. Kedua endpoint tidak butuh login dan hanya dipanggil oleh server Next, bukan oleh browser.

1. Tombol ditekan. Server Next memanggil `start`, menyimpan `state` dan `code_verifier` di cookie httpOnly, lalu mengarahkan browser ke `authorization_url`.
2. Pengguna menyetujui di halaman Google. Google mengarahkan browser ke `${APP_URL}/auth/callback?code=...&state=...`.
3. Server Next **wajib** memastikan `state` di URL sama dengan yang ada di cookie, lalu mengirim `code` dan `code_verifier` ke `POST /auth/google`.

**`POST /auth/google/start`** tanpa body, dibalas `200`:

```json
{
  "data": {
    "authorization_url": "https://accounts.google.com/o/oauth2/v2/auth?client_id=...",
    "state": "q3Vh0m1x9yZ...",
    "code_verifier": "Zk81bWcPq..."
  }
}
```

- `state` mencegah orang lain menyelipkan `code` miliknya ke browser pengguna (login CSRF).
- `code_verifier` adalah bagian dari PKCE. Google hanya menerima hash-nya di `authorization_url`, jadi `code` yang dicuri tidak bisa ditukar tanpa nilai ini.

**`POST /auth/google`**

```json
{ "code": "4/0Ab...", "code_verifier": "Zk81bWcPq..." }
```

Backend menukar `code` dengan ID token, lalu memeriksa tanda tangan, penerbit, penerima, dan masa berlakunya. Balasannya `200`:

```json
{ "data": { "access_token": "eyJ...", "expires_in": 86400, "is_new_user": true } }
```

`access_token` sama dengan token dari `POST /auth/login`. `is_new_user` bernilai `true` kalau akun baru saja dibuat, supaya frontend membuka onboarding.

Akun dicari dengan urutan ini:

1. **ID akun Google sudah dikenal:** pengguna masuk ke akun itu, walaupun email Google-nya sudah berganti.
2. **Email sudah terdaftar tapi belum terhubung ke Google:** akun dihubungkan, password lama dihapus, dan semua sesi lama dikeluarkan. Register tidak memverifikasi email, jadi password itu mungkin dibuat orang lain yang mendaftar memakai email pengguna. Untuk memakai password lagi, pengguna membuat yang baru lewat Lupa password (4.13).
3. **Email belum terdaftar:** akun baru dibuat tanpa password. Waktu persetujuan Syarat Layanan dicatat saat itu, karena teks persetujuan tampil di bawah tombol Google.

| Keadaan | Balasan |
|---|---|
| `code` salah, kedaluwarsa, atau sudah dipakai, atau email Google belum terverifikasi | `400 GOOGLE_SIGN_IN_FAILED` |
| Email sudah terhubung ke akun Google lain | `409 GOOGLE_ACCOUNT_MISMATCH` |
| 5 percobaan gagal per menit per IP, dihitung bersama login (4.2) | `429 TOO_MANY_REQUESTS` |
| `GOOGLE_CLIENT_ID` kosong, atau Google tidak bisa dihubungi | `503 GOOGLE_UNAVAILABLE` |

Login dengan password ke akun yang tidak punya password dibalas `401 INVALID_CREDENTIALS`, sama seperti password salah.
