import { ServiceUnavailableError, ValidationError } from "../../../shared/domain/errors.ts";
import type { Clock } from "../../transaction/application/clock.ts";
import type { AccountRepository } from "../../transaction/domain/account-repository.ts";
import type { CategoryRepository } from "../../transaction/domain/category-repository.ts";
import type { AiUsageLimiter, QuickEntryContext } from "../domain/quick-entry.ts";
import {
  base64ByteLength,
  MAX_RECEIPT_IMAGE_BYTES,
  MAX_RECEIPT_ITEMS,
  RECEIPT_MEDIA_TYPES,
  type ReceiptImage,
  type ReceiptInterpreter,
  type ReceiptResult,
  type ReceiptScan,
} from "../domain/receipt.ts";
import { loadQuickEntryContext } from "./load-quick-entry-context.ts";
import { sanitizeDraft } from "./parse-quick-entry.ts";

export type ReadReceiptDeps = {
  /** Interpreter AI (Claude). null kalau ANTHROPIC_API_KEY kosong, jadi endpoint membalas 503. */
  ai: ReceiptInterpreter | null;
  /** Kuota foto nota per user per hari, terpisah dari kuota Catat cepat teks. */
  limiter: AiUsageLimiter;
  categories: CategoryRepository;
  accounts: AccountRepository;
  clock: Clock;
  /** Dipanggil saat interpreter AI error, supaya error tetap tercatat di log. */
  onAiError?: (error: unknown) => void;
};

const UNAVAILABLE_MESSAGE = "Fitur baca nota sedang tidak tersedia. Ketik totalnya saja, misalnya: belanja indomaret 87500.";
const QUOTA_MESSAGE = "Batas baca nota hari ini sudah habis. Ketik totalnya saja, misalnya: belanja indomaret 87500.";

/**
 * Use case baca foto nota (POST /quick-entries/receipt): foto nota menjadi satu draf pengeluaran.
 * Urutan: cek gambar -> ambil kategori dan akun user -> cek AI dan kuota -> AI membaca foto -> validasi hasilnya.
 * Tidak ada cadangan regex untuk gambar, jadi kalau AI tidak bisa dipakai, user diminta mengetik totalnya.
 */
export class ReadReceipt {
  readonly #deps: ReadReceiptDeps;

  constructor(deps: ReadReceiptDeps) {
    this.#deps = deps;
  }

  async execute(userId: string, image: ReceiptImage): Promise<ReceiptResult> {
    if (!RECEIPT_MEDIA_TYPES.includes(image.mediaType)) {
      throw new ValidationError("Format foto harus JPEG, PNG, atau WebP", "media_type");
    }
    if (base64ByteLength(image.base64) > MAX_RECEIPT_IMAGE_BYTES) {
      throw new ValidationError("Ukuran foto maksimal 1,5 MB. Perkecil fotonya dulu.", "image_base64");
    }

    const context = await loadQuickEntryContext(this.#deps, userId);
    if (context.accounts.length === 0) {
      throw new ValidationError("Kamu belum punya akun. Tambahkan dulu di menu Akun.", "image_base64", "NO_ACCOUNT");
    }

    const { ai, limiter, clock, onAiError } = this.#deps;
    if (!ai) throw new ServiceUnavailableError(UNAVAILABLE_MESSAGE, "AI_UNAVAILABLE");
    if (!(await limiter.tryConsume(userId, clock.now()))) throw new ServiceUnavailableError(QUOTA_MESSAGE, "AI_UNAVAILABLE");

    let scan: ReceiptScan;
    try {
      scan = await ai.read(image, context);
    } catch (error) {
      onAiError?.(error);
      throw new ServiceUnavailableError(UNAVAILABLE_MESSAGE, "AI_UNAVAILABLE");
    }
    return buildReceiptResult(scan, context, clock.now());
  }
}

/**
 * Hasil interpreter menjadi draf dan ringkasan. Hasil AI tidak dipercaya begitu saja:
 * - Total yang bukan bilangan bulat positif atau melebihi batas: dianggap `unreadable`.
 * - Kategori dan akun divalidasi dengan `sanitizeDraft`, sama seperti Catat cepat teks.
 * - Tanggal nota hari ini atau kemarin dipakai langsung. Tanggal lain hanya disebut di ringkasan,
 *   karena draf belum mendukung tanggal lengkap (keputusan 3 di PLAN-RECEIPT-AI.md).
 */
export function buildReceiptResult(scan: ReceiptScan, context: QuickEntryContext, now: Date): ReceiptResult {
  if (scan.intent !== "receipt") return { intent: scan.intent, source: "ai", draft: null, receiptDate: null, note: null };
  if (scan.total === null) return { intent: "unreadable", source: "ai", draft: null, receiptDate: null, note: null };

  const merchant = scan.merchant?.trim();
  const today = jakartaDay(now);
  const yesterday = jakartaDay(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const receiptDate = validReceiptDate(scan.receiptDate, today);

  const draft = sanitizeDraft(
    {
      name: merchant ? `Belanja di ${merchant}` : "Belanja",
      type: "expense",
      amount: scan.total,
      categoryId: scan.categoryId,
      accountId: scan.accountId,
      day: receiptDate === yesterday ? "yesterday" : "today",
    },
    context,
  );
  if (!draft) return { intent: "unreadable", source: "ai", draft: null, receiptDate: null, note: null };

  const items = scan.items
    .map((item) => ({ name: item.name.trim(), amount: item.amount }))
    .filter((item) => item.name.length > 0)
    .slice(0, MAX_RECEIPT_ITEMS);
  const accountName = context.accounts.find((account) => account.id === draft.accountId)?.name ?? "akun pertama";
  const payment = scan.paymentHint?.trim();

  const sentences = [
    itemsSentence(items.map((item) => item.name)),
    mismatchSentence(items, scan, draft.amount),
    receiptDate && receiptDate !== today && receiptDate !== yesterday
      ? `Tanggal di nota ${formatDate(receiptDate)}, jadi ubah tanggalnya lewat Ubah kalau perlu.`
      : undefined,
    payment ? `Dibayar dengan ${payment}, jadi aku pilih ${accountName}.` : `Metode bayar tidak tertulis, jadi aku pilih ${accountName}.`,
  ];
  return { intent: "receipt", source: "ai", draft, receiptDate, note: sentences.filter(Boolean).join(" ") };
}

/** "3 item terbaca: beras 5 kg, minyak goreng 2 L, sabun cuci." Lebih dari 3 item disingkat. */
function itemsSentence(names: string[]): string | undefined {
  if (names.length === 0) return undefined;
  const shown = names.slice(0, 3).join(", ");
  const rest = names.length > 3 ? `, dan ${names.length - 3} lainnya` : "";
  return `${names.length} item terbaca: ${shown}${rest}.`;
}

/**
 * Peringatan kalau jumlah harga item tidak cocok dengan total, supaya user mengecek ulang sebelum menyimpan.
 * Pajak dan service kadang sudah termasuk di harga item, dan harga item kadang sudah dipotong diskon. Nota jarang
 * menjelaskannya, jadi semua kemungkinan dicoba dan peringatan hanya muncul kalau tidak ada yang cocok.
 * Toleransi 10% untuk pembulatan atau item yang tidak terbaca.
 */
function mismatchSentence(
  items: { amount: number }[],
  { discount, tax, service }: Pick<ReceiptScan, "discount" | "tax" | "service">,
  total: number,
): string | undefined {
  const amounts = items.map((item) => item.amount).filter((amount) => Number.isInteger(amount) && amount > 0);
  if (amounts.length === 0) return undefined;
  const sum = amounts.reduce((acc, amount) => acc + amount, 0);
  // Diskon bisa tertulis "-5.000" atau "5.000", jadi tandanya diabaikan.
  const adjustments = [-Math.abs(discount ?? 0), Math.abs(tax ?? 0), Math.abs(service ?? 0)];
  const candidates = adjustments.reduce((sums, value) => [...sums, ...sums.map((candidate) => candidate + value)], [sum]);
  if (candidates.some((candidate) => Math.abs(candidate - total) <= total * 0.1)) return undefined;
  return `Jumlah harga item (${formatRupiah(sum)}) berbeda dari total nota (${formatRupiah(total)}), jadi cek lagi sebelum menyimpan.`;
}

/** Tanggal yang tidak ada di kalender (30 Feb) atau di masa depan pasti salah baca, jadi dianggap tidak terbaca. */
function validReceiptDate(value: string | null, today: string): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return value > today ? null : value;
}

/** Tanggal YYYY-MM-DD di zona Asia/Jakarta. "en-CA" menghasilkan format itu. */
function jakartaDay(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

/** "2026-12-08" -> "8 Des 2026". */
function formatDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString("id-ID")}`;
}
