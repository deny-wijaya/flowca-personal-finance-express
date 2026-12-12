import { sql } from "drizzle-orm";
import { bigint, check, index, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { ACCOUNT_KINDS, MAX_ACCOUNT_NAME_LENGTH } from "../domain/account.ts";
import { CATEGORY_TYPES, MAX_CATEGORY_NAME_LENGTH } from "../domain/category.ts";
import { MAX_NOTE_LENGTH, TRANSACTION_TYPES } from "../domain/transaction.ts";

/**
 * Definisi tabel `transactions` dalam TypeScript.
 * File ini sumber kebenaran untuk dua hal: migration SQL (dibuat drizzle-kit)
 * dan tipe hasil query. Kiri = nama properti di TypeScript, argumen pertama = nama kolom di database.
 *
 * Semua tabel memakai enableRLS() tanpa policy. Di Supabase, role `anon` dan `authenticated` (dipakai
 * Data API) otomatis diberi akses ke tabel baru. RLS tanpa policy membuat kedua role itu tidak bisa membaca
 * atau mengubah satu baris pun. Express login sebagai pemilik tabel, dan pemilik tabel tidak terkena RLS,
 * jadi query aplikasi tetap jalan. Tabel baru WAJIB ikut memakai enableRLS().
 */
export const transactionType = pgEnum("transaction_type", TRANSACTION_TYPES);

/** Jenis kategori dipisah dari jenis transaksi, supaya database tidak mengizinkan kategori berjenis transfer. */
export const categoryType = pgEnum("category_type", CATEGORY_TYPES);

export const accountKind = pgEnum("account_kind", ACCOUNT_KINDS);

/**
 * Akun (dompet) milik satu user. Saldo saat ini tidak disimpan: dihitung dari opening_balance dan
 * transaksi di akun itu (lihat PostgresAccountRepository.list).
 * Foreign key user_id ke users.id (ON DELETE CASCADE) ditulis langsung di migration 0006,
 * karena aturan arsitektur melarang file ini meng-import tabel users dari modul auth.
 */
export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: varchar("name", { length: MAX_ACCOUNT_NAME_LENGTH }).notNull(),
    kind: accountKind("kind").notNull(),
    // Boleh negatif (utang kartu kredit). mode "number" sama seperti amount di transactions.
    openingBalance: bigint("opening_balance", { mode: "number" }).notNull(),
    // precision 3 (milidetik), sama dengan Date di JavaScript. created_at dipakai di cursor pagination;
    // dengan presisi bawaan (mikrodetik), cursor yang terpotong ke milidetik membuat akun muncul dua kali.
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  // Nama akun unik per user tanpa membedakan huruf besar kecil ("BCA" sama dengan "bca").
  (table) => [uniqueIndex("accounts_user_id_name_idx").on(table.userId, sql`lower(${table.name})`)],
).enableRLS();

/**
 * Kategori bawaan (user_id NULL, diisi oleh migration 0004) dan kategori kustom milik satu user.
 * Ditulis di file yang sama dengan tabel transactions karena keduanya bagian dari modul transaction,
 * dan transactions.category_id punya foreign key ke tabel ini.
 * Foreign key user_id ke users.id (ON DELETE CASCADE) ditulis langsung di migration 0004,
 * karena aturan arsitektur melarang file ini meng-import tabel users dari modul auth.
 */
export const categories = pgTable(
  "categories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id"),
    name: varchar("name", { length: MAX_CATEGORY_NAME_LENGTH }).notNull(),
    type: categoryType("type").notNull(),
    // precision 3 (milidetik) karena dipakai di cursor pagination, sama seperti accounts.created_at.
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  // Satu user tidak boleh punya dua kategori kustom dengan nama sama (tanpa beda huruf besar kecil)
  // untuk jenis yang sama. Index ini menjaga aturan itu walaupun dua request datang bersamaan.
  (table) => [uniqueIndex("categories_user_id_type_name_idx").on(table.userId, table.type, sql`lower(${table.name})`)],
).enableRLS();

export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    // Pemilik transaksi. Foreign key ke users.id (ON DELETE CASCADE) ditulis langsung di
    // drizzle/0002_transactions_user_id.sql, karena aturan arsitektur melarang file ini meng-import
    // tabel users dari modul auth.
    userId: text("user_id").notNull(),
    type: transactionType("type").notNull(),
    // mode "number": tanpa ini driver pg mengembalikan bigint sebagai string.
    // Aman karena MAX_TRANSACTION_AMOUNT (Rp1 triliun) jauh di bawah Number.MAX_SAFE_INTEGER.
    amount: bigint("amount", { mode: "number" }).notNull(),
    // Diisi dari tabel categories. ON DELETE NO ACTION (bawaan Postgres): kategori yang masih dipakai
    // transaksi tidak bisa dihapus. Dipilih NO ACTION, bukan RESTRICT, karena NO ACTION dicek di akhir
    // statement, jadi saat user dihapus, kategori dan transaksinya bisa ikut terhapus bersamaan (cascade).
    // Kosong untuk transfer, wajib untuk pemasukan dan pengeluaran (dijaga CHECK di bawah).
    categoryId: text("category_id").references(() => categories.id),
    // Boleh kosong untuk transaksi lama yang dicatat sebelum fitur akun ada. Transaksi baru wajib
    // punya akun, dan aturan itu dicek di use case CreateTransaction. ON DELETE NO ACTION seperti kategori.
    accountId: text("account_id").references(() => accounts.id),
    // Akun tujuan transfer. Kosong untuk pemasukan dan pengeluaran.
    toAccountId: text("to_account_id").references(() => accounts.id),
    note: varchar("note", { length: MAX_NOTE_LENGTH }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Dashboard dan menu Transaksi selalu memfilter berdasarkan pemilik, rentang occurred_at, lalu
  // mengurutkan per halaman dengan (occurred_at, id). Index gabungan dengan urutan kolom yang sama
  // membuat Postgres bisa langsung melompat ke posisi cursor tanpa membaca baris sebelumnya.
  // Index kedua dan ketiga dipakai saat menghitung saldo akun (transaksi per account_id dan transfer
  // masuk per to_account_id).
  (table) => [
    index("transactions_user_id_occurred_at_id_idx").on(table.userId, table.occurredAt, table.id),
    index("transactions_account_id_idx").on(table.accountId),
    index("transactions_to_account_id_idx").on(table.toAccountId),
    // Aturan bentuk transaksi dijaga juga oleh database, bukan hanya oleh domain (API-CONTRACT.md 4.12).
    // type dibandingkan sebagai text: nilai enum 'transfer' baru ditambahkan di migration yang sama, dan
    // Postgres tidak mengizinkan nilai enum baru dipakai sebelum transaksi yang menambahkannya di-commit.
    check(
      "transactions_shape_check",
      sql`(${table.type}::text = 'transfer' and ${table.categoryId} is null and ${table.accountId} is not null and ${table.toAccountId} is not null and ${table.toAccountId} <> ${table.accountId})
        or (${table.type}::text <> 'transfer' and ${table.categoryId} is not null and ${table.toAccountId} is null)`,
    ),
  ],
).enableRLS();

/**
 * Anggaran per kategori pengeluaran, berlaku setiap bulan sampai diubah (API-CONTRACT.md bagian 4.10).
 * Primary key gabungan (user_id, category_id) menjamin satu user hanya punya satu anggaran per kategori,
 * jadi tabel ini tidak butuh kolom id sendiri.
 * Foreign key user_id ke users.id (ON DELETE CASCADE) ditulis langsung di migration 0008.
 */
export const budgets = pgTable(
  "budgets",
  {
    userId: text("user_id").notNull(),
    // Anggaran tidak berarti tanpa kategorinya, jadi ikut terhapus kalau kategorinya dihapus.
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    amount: bigint("amount", { mode: "number" }).notNull(),
    // precision 3 (milidetik) karena dipakai di cursor pagination, sama seperti accounts.created_at.
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.categoryId] })],
).enableRLS();

