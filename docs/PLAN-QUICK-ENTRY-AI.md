# Rencana Tahap 1: Catat cepat dengan AI

Status: disetujui 10 Des 2026. Ini Fase 4 di Roadmap Belajar (`PRD.md` bagian 10). Kode ditulis Claude, owner me-review.

## Tujuan

Kalimat yang user ketik di menu **Catat cepat** (rute `/quick-add`, atau panel kanan di desktop) diubah menjadi draf transaksi oleh Claude Haiku 5.5, bukan lagi oleh regex di frontend. Draf tetap tampil di `DraftCard` dan baru tersimpan setelah user menekan tombol simpan, jadi alur konfirmasinya tidak berubah.

Yang tidak termasuk tahap ini: foto struk, suara, dan tanya jawab keuangan.

## Alur request

```mermaid
sequenceDiagram
  participant U as User (Catat cepat)
  participant N as Next (Server Action)
  participant E as Express POST /quick-entries/parse
  participant H as Claude Haiku 5.5
  U->>N: "kopi susu 22 ribu pakai bca"
  N->>E: { text } + token login
  E->>E: Saringan: ada angka / kata bilangan?
  alt tidak ada
    E-->>N: intent need_amount (tanpa memanggil AI, Rp0)
  else ada
    E->>E: Ambil kategori + akun milik user
    E->>H: system prompt + daftar kategori/akun + kalimat
    H-->>E: JSON { intent, drafts }
    E->>E: Validasi id kategori/akun, nominal
    E-->>N: { intent, source, drafts }
  end
  N-->>U: Bubble balasan atau DraftCard
```

Kalau Haiku error (saldo habis, timeout, API down) atau `ANTHROPIC_API_KEY` belum diisi, backend memakai parser regex sebagai cadangan, dan `source` di response bernilai `"rule"`.

## Kontrak endpoint

`POST /api/v1/quick-entries/parse`, wajib login.

Request:

```json
{ "text": "kopi susu 22 ribu pakai bca, parkir 2rb" }
```

Response 200:

```json
{
  "data": {
    "intent": "transaction",
    "source": "ai",
    "drafts": [
      { "name": "Kopi susu", "type": "expense", "amount": 22000, "category_id": "cat_expense_makanan", "account_id": "acc_...", "day": "today" },
      { "name": "Parkir", "type": "expense", "amount": 2000, "category_id": "cat_expense_transportasi", "account_id": "acc_...", "day": "today" }
    ]
  }
}
```

| `intent` | Arti | Balasan di bubble chat Catat cepat |
|---|---|---|
| `transaction` | Ada minimal satu draf | `DraftCard` berisi draf |
| `need_amount` | Kalimat soal transaksi tapi tanpa nominal, atau tidak lolos saringan | "Berapa jumlahnya? Contoh: bensin 30 ribu tunai." |
| `off_topic` | Bukan soal transaksi (misalnya resep rendang) | "Aku cuma bisa bantu mencatat transaksi. Coba ketik seperti: bensin 30 ribu tunai." |

Error: `400 VALIDATION_ERROR` kalau `text` kosong atau lebih dari 200 karakter, `429 TOO_MANY_REQUESTS` kalau batas harian habis. Kontrak ini nanti ditambahkan ke `API-CONTRACT.md` sebagai bagian 4.14.

## Pengaman biaya

1. **Saringan gratis.** Haiku hanya dipanggil kalau kalimat berisi angka atau kata bilangan: `ribu`, `rb`, `juta`, `jt`, `ratus`, `puluh`, `belas`, `seribu`, `sejuta`, `setengah`, dan bahasa gaul `goceng`, `ceban`, `gocap`, `cepek`.
2. **Input pendek.** Maksimal 200 karakter.
3. **Output pendek.** Structured outputs memaksa balasan JSON sesuai skema, thinking dimatikan, dan `max_tokens` 1024.
4. **Batas per user.** Maksimal 100 panggilan per user per hari. Setelah itu backend langsung memakai regex sampai hari berikutnya, jadi user tidak melihat error.

## Struktur file backend

Modul baru `src/modules/quick-entry/`. Modul ini memakai repository kategori dan akun dari modul `transaction`, dan `transaction` tidak memakai `quick-entry`, jadi tidak ada dependency melingkar.

| Layer | File | Isi |
|---|---|---|
| domain | `quick-entry.ts` | Tipe `QuickDraft`, `QuickEntryResult`, port `QuickEntryInterpreter`, fungsi `hasAmountHint(text)` |
| application | `parse-quick-entry.ts` + test | Use case: saringan, ambil kategori/akun, panggil AI, cadangan regex, validasi id dan nominal |
| infrastructure | `claude-quick-entry-interpreter.ts` | Memanggil Haiku 5.5 lewat `@anthropic-ai/sdk` |
| infrastructure | `rule-based-quick-entry-interpreter.ts` + test | Parser regex yang dipindah dari frontend |
| presentation | `quick-entry.routes.ts`, `quick-entry.controller.ts`, `quick-entry.schemas.ts` + test supertest | Endpoint dan validasi request |

Perubahan lain: `src/config/env.ts` mendapat `ANTHROPIC_API_KEY` (opsional, kalau kosong backend memakai regex) dan `QUICK_ENTRY_MODEL` (default `claude-haiku-5-5`), lalu keduanya ditambahkan ke `.env.example` dengan nilai kosong.

## Validasi output AI

Output Haiku tidak dipercaya begitu saja. Setelah JSON diterima, use case mengecek:

- `category_id` harus kategori milik user dengan jenis yang cocok. Kalau tidak, diganti kategori "Lainnya" untuk jenis itu.
- `account_id` harus akun milik user. Kalau tidak, diganti akun pertama user.
- `amount` harus bilangan bulat positif dan tidak melebihi batas transaksi. Kalau tidak, draf itu dibuang.
- Maksimal 10 draf per kalimat.

## Prompt

System prompt dibuat tetap (tidak berubah antar request) supaya nanti bisa di-cache. Daftar kategori dan akun milik user ditaruh di pesan user, bukan di system prompt. Isinya kira-kira:

- Tugasmu hanya mengubah kalimat bahasa Indonesia menjadi draf transaksi. Jangan menjawab pertanyaan lain.
- Aturan nominal: "rb"/"ribu"/"k" berarti ×1.000, "jt"/"juta" berarti ×1.000.000, "goceng" = 5.000, "ceban" = 10.000.
- Aturan akun: pilih akun yang namanya disebut ("pakai bca", "gopay"). Kalau tidak disebut, pilih akun tunai.
- Aturan hari: "kemarin" berarti `yesterday`, selain itu `today`.
- Kalau ada beberapa transaksi dalam satu kalimat, pisahkan.
- Kalau bukan soal transaksi, isi `intent` dengan `off_topic` dan `drafts` kosong.

## Eval

File `src/modules/quick-entry/infrastructure/quick-entry.eval.json` berisi sekitar 30 kalimat nyata beserta jawaban yang benar, misalnya:

- "kopi susu 22 ribu pakai bca" menjadi satu pengeluaran Makanan Rp 22.000 di akun BCA.
- "gajian 6,5jt masuk bca" menjadi pemasukan Gaji Rp 6.500.000.
- "isi saldo gopay 50rb" menjadi pengeluaran di akun GoPay.
- "makan siang 85 ribu, parkir 5rb" menjadi dua draf.
- "tiket masuk gunung agung 50rb" menjadi pengeluaran Hiburan, bukan `off_topic`.
- "resep rendang 1 kg daging" menjadi `off_topic`.

Script `npm run eval:quick-entry` mengirim semua kalimat ke Haiku sungguhan, lalu mencetak jumlah yang benar dan total token. Satu kali jalan sekitar 30 × Rp5 = Rp150. Script ini sengaja tidak ikut `npm test`, supaya test otomatis tidak memakan saldo.

## Urutan pengerjaan

1. **Backend tanpa AI.** Modul `quick-entry`, endpoint, saringan, rate limit, dan parser regex sebagai satu-satunya interpreter. Semua test jalan tanpa API key.
2. **Interpreter Claude.** Pasang `@anthropic-ai/sdk`, buat `ClaudeQuickEntryInterpreter`, file eval, dan script eval. Di langkah ini kamu top up $5 dan membuat API key, lalu kita jalankan eval.
3. **Frontend.** `HttpQuickEntryParser` di Next memanggil endpoint baru. `QuickDraft` di Next ditambah `categoryId` supaya kategori kustom milik user ikut didukung, lalu balasan dibedakan menurut `intent`. Parser regex di Next tetap dipakai saat `DATA_SOURCE=mock`.

## Keputusan yang perlu kamu setujui

- Batas 100 panggilan AI per user per hari.
- Batas input 200 karakter.
- Thinking dimatikan dulu, lalu dinyalakan dengan effort `low` kalau hasil eval kurang akurat.

## Progres (10 Des 2026)

- Langkah 1, 2, dan 3 sudah ditulis. `npm run verify` lolos di backend dan frontend, dan alur Catat cepat sudah dicek di browser (lebar 390px dan 1280px) dengan backend tanpa API key, jadi semua draf berasal dari regex.
- Eval regex: 12 dari 27 kalimat benar (`npm run eval:quick-entry -- --rule`).
- Belum dilakukan: eval dengan Claude, karena `ANTHROPIC_API_KEY` belum diisi. Setelah top up dan key diisi di `.env`, jalankan `npm run eval:quick-entry`.
- Perubahan dari rencana: rate limit tidak membalas `429`. Setelah kuota harian habis, user tetap dilayani parser regex.
