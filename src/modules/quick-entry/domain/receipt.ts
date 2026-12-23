import type { QuickDraft, QuickEntryContext } from "./quick-entry.ts";

/**
 * Baca foto nota (Tahap 2, PLAN-RECEIPT-AI.md): foto nota dari menu Catat cepat dibaca AI, lalu
 * dijadikan satu draf pengeluaran dengan total nota. Seperti Catat cepat teks, draf belum tersimpan.
 */

export const RECEIPT_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ReceiptMediaType = (typeof RECEIPT_MEDIA_TYPES)[number];

/** Batas gambar setelah di-decode. Frontend memperkecil foto ke sekitar 1600 px, hasilnya biasanya 200-400 KB. */
export const MAX_RECEIPT_IMAGE_BYTES = 1_500_000;
/** Batas baris item yang dibaca AI. Item hanya untuk ringkasan, jadi tidak perlu semuanya. */
export const MAX_RECEIPT_ITEMS = 20;

/** Gambar nota dalam base64, tanpa awalan "data:image/...;base64,". */
export type ReceiptImage = { base64: string; mediaType: ReceiptMediaType };

/**
 * - receipt: nota terbaca, ada draf.
 * - not_receipt: foto bukan nota, misalnya foto kucing.
 * - unreadable: foto nota, tapi totalnya tidak terbaca (buram, terpotong, gelap).
 */
export const RECEIPT_INTENTS = ["receipt", "not_receipt", "unreadable"] as const;
export type ReceiptIntent = (typeof RECEIPT_INTENTS)[number];

/** Isi nota menurut interpreter. Belum dipercaya: use case memvalidasi total, kategori, dan akun. */
export type ReceiptScan = {
  intent: ReceiptIntent;
  merchant: string | null;
  /** Total yang dibayar dalam rupiah, setelah diskon dan pajak. */
  total: number | null;
  /**
   * Diskon, pajak, dan biaya pelayanan yang tertulis di nota, null kalau tidak ada. Tidak disimpan dan tidak
   * mengubah total. Hanya dipakai untuk mengecek apakah selisih jumlah harga item dengan total itu wajar.
   */
  discount: number | null;
  tax: number | null;
  service: number | null;
  /** Tanggal di nota dalam format YYYY-MM-DD. */
  receiptDate: string | null;
  /** Metode bayar yang tertulis di nota, misalnya "QRIS" atau "Tunai". */
  paymentHint: string | null;
  categoryId: string;
  accountId: string;
  items: { name: string; amount: number }[];
};

export type ReceiptResult = {
  intent: ReceiptIntent;
  /** Selalu "ai": gambar tidak punya cadangan regex. Ada supaya bentuknya sama dengan hasil Catat cepat teks. */
  source: "ai";
  draft: QuickDraft | null;
  /** Tanggal di nota (YYYY-MM-DD), null kalau tidak terbaca atau tidak masuk akal. Dipakai frontend untuk mengisi form Ubah. */
  receiptDate: string | null;
  /** Ringkasan untuk ditampilkan di bawah draf. */
  note: string | null;
};

/** Port: membaca satu foto nota. Implementasinya ada di infrastructure (Claude). */
export interface ReceiptInterpreter {
  read(image: ReceiptImage, context: QuickEntryContext): Promise<ReceiptScan>;
}

/** Ukuran asli data base64 dalam byte, tanpa perlu men-decode seluruh gambar. */
export function base64ByteLength(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}
