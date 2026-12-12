import type { AccountKind } from "../../transaction/domain/account.ts";
import type { CategoryType } from "../../transaction/domain/category.ts";
import type { QuickDraft, QuickEntryContext, QuickEntryIntent, QuickEntryInterpreter } from "../domain/quick-entry.ts";

/**
 * Interpreter cadangan berbasis regex, dipindah dari frontend (next-personal-finance, parser Catat cepat).
 * Dipakai saat ANTHROPIC_API_KEY kosong, saat Claude error, atau saat batas harian user habis.
 * Gratis, tapi hanya mengenali pola kata yang tertulis di bawah. Regex tidak bisa membedakan kalimat
 * di luar topik, jadi kalimat tanpa nominal selalu dianggap need_amount.
 */

/** Kata kunci -> nama kategori bawaan (DEFAULT_CATEGORIES). Dicek dari atas ke bawah. */
const CATEGORY_RULES: [RegExp, string][] = [
  [/gaji/, "Gaji"],
  [/freelance|proyek/, "Freelance"],
  [/bonus/, "Bonus"],
  [/hadiah|kado/, "Hadiah"],
  [/makan|kopi|minum|jajan|sarapan|bakso|nasi|snack/, "Makanan"],
  [/ojek|bensin|parkir|tol|bus|kereta|taksi|angkot/, "Transportasi"],
  [/listrik|token|pulsa|internet|wifi|kuota|pdam/, "Tagihan"],
  [/belanja|baju|sabun|beras|sayur|minyak/, "Belanja"],
  [/nonton|game|film|konser|langganan/, "Hiburan"],
  [/obat|dokter|apotek/, "Kesehatan"],
  [/buku|kursus|kelas/, "Pendidikan"],
];

const INCOME_HINT = /gaji|terima|dapat|masuk|bonus|dibayar|freelance|proyek|cair|hadiah/;
const KIND_HINTS: [RegExp, AccountKind][] = [
  [/gopay|ovo|dana|shopeepay|e-?wallet/, "ewallet"],
  [/kartu kredit|paylater|cc\b/, "credit"],
  [/bank|debit|qris|transfer|rekening/, "bank"],
];
const FILLER_WORDS = /\b(pakai|pake|via|dengan|dari|ke|tunai|cash|bank|rekening|debit|qris|tadi|kemarin|hari ini|aku|saya|beli|bayar|sebesar|udah|sudah)\b/gi;
const AMOUNT_PATTERN = /(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)?\b/i;
// Koma di antara angka ("6,5jt") adalah desimal, bukan pemisah transaksi.
const SPLIT_PATTERN = /(?<!\d),|,(?!\d)|;|\sdan\s|\sterus\s|\slalu\s/i;

function parseAmount(phrase: string): { amount: number; matched: string } | undefined {
  const match = phrase.match(AMOUNT_PATTERN);
  const [matched, raw, rawUnit] = match ?? [];
  if (matched === undefined || raw === undefined) return undefined;
  // "1.500.000" berarti titik ribuan. "1.5" atau "6,5" berarti desimal.
  let amount = /^\d{1,3}(\.\d{3})+$/.test(raw) ? parseInt(raw.replace(/\./g, ""), 10) : parseFloat(raw.replace(",", "."));
  const unit = (rawUnit ?? "").toLowerCase();
  if (unit === "rb" || unit === "ribu" || unit === "k") amount *= 1_000;
  else if (unit === "jt" || unit === "juta") amount *= 1_000_000;
  amount = Math.round(amount);
  return amount > 0 ? { amount, matched } : undefined;
}

/** Kategori user dengan nama hasil tebakan, lalu "Lainnya", lalu kategori pertama dengan jenis yang sama. */
function pickCategoryId(lower: string, type: CategoryType, context: QuickEntryContext): string {
  const sameType = context.categories.filter((category) => category.type === type);
  const guess = CATEGORY_RULES.find(([pattern]) => pattern.test(lower))?.[1];
  const byName = (name: string) => sameType.find((category) => category.name.toLowerCase() === name.toLowerCase());
  return (guess ? byName(guess) : undefined)?.id ?? byName("Lainnya")?.id ?? sameType[0]?.id ?? "";
}

/**
 * Akun yang namanya disebut di kalimat ("pakai bca"), lalu akun dengan jenis yang cocok dari kata kunci
 * ("qris" berarti bank), lalu akun tunai, lalu akun pertama. Use case menjamin user punya minimal satu akun.
 */
function pickAccountId(lower: string, context: QuickEntryContext): string {
  const { accounts } = context;
  const named = accounts.find((account) => lower.includes(account.name.toLowerCase()));
  if (named) return named.id;
  const kind = KIND_HINTS.find(([pattern]) => pattern.test(lower))?.[1] ?? "cash";
  return (accounts.find((account) => account.kind === kind) ?? accounts.find((account) => account.kind === "cash") ?? accounts[0])?.id ?? "";
}

export function parsePhrase(phrase: string, context: QuickEntryContext): QuickDraft | undefined {
  const parsed = parseAmount(phrase);
  if (!parsed) return undefined;

  const lower = phrase.toLowerCase();
  const type: CategoryType = INCOME_HINT.test(lower) ? "income" : "expense";
  const categoryId = pickCategoryId(lower, type, context);
  const accountId = pickAccountId(lower, context);
  const fallbackName = context.categories.find((category) => category.id === categoryId)?.name ?? "Transaksi";
  // Nama akun yang disebut ("pakai bca") ikut dibuang supaya nama transaksinya "Kopi susu", bukan "Kopi susu bca".
  const accountNames = context.accounts.map((account) => account.name.toLowerCase()).filter((accountName) => lower.includes(accountName));
  let name = accountNames
    .reduce((rest, accountName) => rest.replace(new RegExp(accountName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " "), phrase.replace(parsed.matched, " "))
    .replace(FILLER_WORDS, " ")
    .replace(/\s+/g, " ")
    .trim() || fallbackName;
  name = name.charAt(0).toUpperCase() + name.slice(1);

  return {
    name,
    type,
    amount: parsed.amount,
    categoryId,
    accountId,
    day: /kemarin/.test(lower) ? "yesterday" : "today",
  };
}

export class RuleBasedQuickEntryInterpreter implements QuickEntryInterpreter {
  async interpret(text: string, context: QuickEntryContext): Promise<{ intent: QuickEntryIntent; drafts: QuickDraft[] }> {
    const drafts = text
      .split(SPLIT_PATTERN)
      .map((part) => parsePhrase(part.trim(), context))
      .filter((draft): draft is QuickDraft => draft !== undefined);
    return { intent: drafts.length > 0 ? "transaction" : "need_amount", drafts };
  }
}
