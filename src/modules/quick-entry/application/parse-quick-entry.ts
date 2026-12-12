import { MAX_PAGE_LIMIT } from "../../../shared/domain/pagination.ts";
import { ValidationError } from "../../../shared/domain/errors.ts";
import type { Clock } from "../../transaction/application/clock.ts";
import type { AccountRepository } from "../../transaction/domain/account-repository.ts";
import type { CategoryRepository } from "../../transaction/domain/category-repository.ts";
import { MAX_NOTE_LENGTH, MAX_TRANSACTION_AMOUNT } from "../../transaction/domain/transaction.ts";
import {
  hasAmountHint,
  MAX_QUICK_DRAFTS,
  MAX_QUICK_ENTRY_LENGTH,
  type AiUsageLimiter,
  type QuickDraft,
  type QuickEntryContext,
  type QuickEntryInterpreter,
  type QuickEntryResult,
} from "../domain/quick-entry.ts";

export type ParseQuickEntryDeps = {
  /** Interpreter AI (Claude). null kalau ANTHROPIC_API_KEY kosong, jadi selalu memakai `rule`. */
  ai: QuickEntryInterpreter | null;
  /** Interpreter regex: gratis, dipakai saat AI tidak tersedia, error, atau kuota user habis. */
  rule: QuickEntryInterpreter;
  limiter: AiUsageLimiter;
  categories: CategoryRepository;
  accounts: AccountRepository;
  clock: Clock;
  /** Dipanggil saat interpreter AI error, supaya error tetap tercatat di log walaupun user dilayani regex. */
  onAiError?: (error: unknown) => void;
};

/**
 * Use case Catat cepat (POST /quick-entries/parse): kalimat bebas menjadi draf transaksi.
 * Draf tidak disimpan di sini. Frontend menampilkannya di DraftCard, lalu menyimpannya lewat POST /transactions.
 *
 * Urutan: saringan gratis -> ambil kategori dan akun user -> AI (kalau ada dan kuota masih ada)
 * atau regex -> validasi hasil interpreter.
 */
export class ParseQuickEntry {
  readonly #deps: ParseQuickEntryDeps;

  constructor(deps: ParseQuickEntryDeps) {
    this.#deps = deps;
  }

  async execute(userId: string, rawText: string): Promise<QuickEntryResult> {
    const text = rawText.trim();
    if (text.length === 0) throw new ValidationError("Kalimat wajib diisi", "text");
    if (text.length > MAX_QUICK_ENTRY_LENGTH) {
      throw new ValidationError(`Kalimat maksimal ${MAX_QUICK_ENTRY_LENGTH} karakter`, "text");
    }

    // Saringan gratis: tanpa angka atau kata bilangan, AI tidak dipanggil sama sekali.
    if (!hasAmountHint(text)) return { intent: "need_amount", source: "rule", drafts: [] };

    const context = await this.#loadContext(userId);
    if (context.accounts.length === 0) {
      throw new ValidationError("Kamu belum punya akun. Tambahkan dulu di menu Akun.", "text", "NO_ACCOUNT");
    }

    const { interpreted, source } = await this.#interpret(userId, text, context);
    const drafts = interpreted.drafts
      .map((draft) => sanitizeDraft(draft, context))
      .filter((draft): draft is QuickDraft => draft !== undefined)
      .slice(0, MAX_QUICK_DRAFTS);

    if (interpreted.intent !== "transaction") return { intent: interpreted.intent, source, drafts: [] };
    // AI bilang "transaction" tapi semua drafnya tidak valid: minta user mengulang dengan nominal yang jelas.
    return drafts.length > 0 ? { intent: "transaction", source, drafts } : { intent: "need_amount", source, drafts: [] };
  }

  async #interpret(userId: string, text: string, context: QuickEntryContext) {
    const { ai, rule, limiter, clock, onAiError } = this.#deps;
    if (ai && (await limiter.tryConsume(userId, clock.now()))) {
      try {
        return { interpreted: await ai.interpret(text, context), source: "ai" as const };
      } catch (error) {
        // Saldo habis, timeout, atau API down: user tetap dilayani regex, error-nya dicatat.
        onAiError?.(error);
      }
    }
    return { interpreted: await rule.interpret(text, context), source: "rule" as const };
  }

  /**
   * Satu halaman maksimal (100) sudah cukup: kategori bawaan hanya 14 dan akun jarang lebih dari 10.
   * Kalau user punya lebih dari 100 kategori kustom, sisanya tidak ditawarkan ke interpreter.
   */
  async #loadContext(userId: string): Promise<QuickEntryContext> {
    const [categoryPage, accountPage] = await Promise.all([
      this.#deps.categories.list(userId, {}, { limit: MAX_PAGE_LIMIT }),
      this.#deps.accounts.list(userId, { limit: MAX_PAGE_LIMIT }),
    ]);
    return {
      categories: categoryPage.items.map(({ id, name, type }) => ({ id, name, type })),
      accounts: accountPage.items.map(({ id, name, kind }) => ({ id, name, kind })),
    };
  }
}

/**
 * Output interpreter (terutama AI) tidak dipercaya begitu saja.
 * - Nominal yang bukan bilangan bulat positif atau melebihi batas: draf dibuang.
 * - Kategori yang bukan milik user atau jenisnya tidak cocok: diganti "Lainnya" untuk jenis itu.
 * - Akun yang bukan milik user: diganti akun tunai, atau akun pertama.
 */
export function sanitizeDraft(draft: QuickDraft, context: QuickEntryContext): QuickDraft | undefined {
  if (draft.type !== "income" && draft.type !== "expense") return undefined;
  if (!Number.isInteger(draft.amount) || draft.amount <= 0 || draft.amount > MAX_TRANSACTION_AMOUNT) return undefined;

  const sameType = context.categories.filter((category) => category.type === draft.type);
  const category =
    sameType.find((item) => item.id === draft.categoryId) ??
    sameType.find((item) => item.name.toLowerCase() === "lainnya") ??
    sameType[0];
  if (!category) return undefined;

  const account =
    context.accounts.find((item) => item.id === draft.accountId) ??
    context.accounts.find((item) => item.kind === "cash") ??
    context.accounts[0];
  if (!account) return undefined;

  const name = draft.name.trim().replace(/\s+/g, " ").slice(0, MAX_NOTE_LENGTH) || category.name;
  return {
    name,
    type: draft.type,
    amount: draft.amount,
    categoryId: category.id,
    accountId: account.id,
    day: draft.day === "yesterday" ? "yesterday" : "today",
  };
}
