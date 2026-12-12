import type { Account } from "../../transaction/domain/account.ts";
import type { Category, CategoryType } from "../../transaction/domain/category.ts";

/**
 * Catat cepat: kalimat bebas dari user ("kopi 22rb pakai bca") diubah menjadi draf transaksi.
 * Draf belum tersimpan. User harus mengonfirmasinya di DraftCard (frontend), lalu frontend
 * menyimpannya lewat POST /transactions seperti transaksi biasa.
 */

/** Satu draf transaksi. Catat cepat tidak membuat transfer, jadi jenisnya hanya pemasukan atau pengeluaran. */
export type QuickDraft = {
  name: string;
  type: CategoryType;
  amount: number;
  categoryId: string;
  accountId: string;
  day: "today" | "yesterday";
};

/**
 * - transaction: ada minimal satu draf.
 * - need_amount: kalimatnya soal transaksi tapi nominalnya tidak ada.
 * - off_topic: bukan soal transaksi, misalnya "resep rendang gimana?".
 */
export const QUICK_ENTRY_INTENTS = ["transaction", "need_amount", "off_topic"] as const;
export type QuickEntryIntent = (typeof QUICK_ENTRY_INTENTS)[number];

/** Siapa yang membaca kalimat: Claude ("ai") atau parser regex cadangan ("rule"). */
export type QuickEntrySource = "ai" | "rule";

export type QuickEntryResult = {
  intent: QuickEntryIntent;
  source: QuickEntrySource;
  drafts: QuickDraft[];
};

/** Data milik user yang boleh dipilih interpreter. Hanya field yang dibutuhkan, supaya prompt ke AI tetap pendek. */
export type QuickEntryContext = {
  categories: Pick<Category, "id" | "name" | "type">[];
  accounts: Pick<Account, "id" | "name" | "kind">[];
};

/**
 * Port: mengubah satu kalimat menjadi intent dan draf.
 * Implementasinya ada dua di infrastructure (Claude dan regex), dan di/container.ts memilih yang dipakai.
 * Hasil interpreter belum dipercaya: use case tetap memvalidasi id kategori, id akun, dan nominal.
 */
export interface QuickEntryInterpreter {
  interpret(text: string, context: QuickEntryContext): Promise<{ intent: QuickEntryIntent; drafts: QuickDraft[] }>;
}

/**
 * Port: kuota panggilan AI per user per hari, supaya satu user tidak bisa menghabiskan saldo API.
 * `tryConsume` mengembalikan true dan mengurangi kuota kalau masih ada, atau false kalau sudah habis.
 */
export interface AiUsageLimiter {
  tryConsume(userId: string, now: Date): Promise<boolean>;
}

/** Kalimat Catat cepat dibatasi pendek supaya token yang dikirim ke AI tetap sedikit. */
export const MAX_QUICK_ENTRY_LENGTH = 200;
/** Batas draf dari satu kalimat. Lebih dari ini hampir pasti salah baca, dan DraftCard jadi terlalu panjang. */
export const MAX_QUICK_DRAFTS = 10;

const DIGIT = /\d/;
// `\b` adalah batas kata, jadi "ribu" tidak cocok di dalam "seribu". Karena itu bentuk "se-" ditulis sendiri.
const NUMBER_WORD =
  /\b(ribu|rb|juta|jt|ratus|puluh|belas|seribu|sejuta|seratus|sepuluh|sebelas|setengah|goceng|ceban|gocap|cepek)\b/i;

/**
 * Saringan gratis sebelum memanggil AI: setiap transaksi pasti punya nominal, jadi kalimat tanpa
 * angka atau kata bilangan tidak perlu dikirim ke AI. Contoh: "resep rendang gimana?" langsung ditolak.
 */
export function hasAmountHint(text: string): boolean {
  return DIGIT.test(text) || NUMBER_WORD.test(text);
}
