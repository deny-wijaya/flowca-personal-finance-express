import { beforeEach, describe, expect, it } from "vitest";
import { ValidationError } from "../../../shared/domain/errors.ts";
import type { Clock } from "../../transaction/application/clock.ts";
import { InMemoryAccountRepository } from "../../transaction/infrastructure/in-memory-account-repository.ts";
import { InMemoryCategoryRepository } from "../../transaction/infrastructure/in-memory-category-repository.ts";
import type { QuickDraft, QuickEntryIntent, QuickEntryInterpreter } from "../domain/quick-entry.ts";
import { InMemoryAiUsageLimiter } from "../infrastructure/in-memory-ai-usage-limiter.ts";
import { RuleBasedQuickEntryInterpreter } from "../infrastructure/rule-based-quick-entry-interpreter.ts";
import { ParseQuickEntry } from "./parse-quick-entry.ts";

const RANI = "usr_rani";
const clock: Clock = { now: () => new Date("2026-12-14T10:00:00+07:00") };

/** Interpreter AI palsu: membalas hasil yang sudah ditentukan dan mencatat berapa kali dipanggil. */
class FakeAi implements QuickEntryInterpreter {
  calls = 0;
  result: { intent: QuickEntryIntent; drafts: QuickDraft[] } | Error = { intent: "transaction", drafts: [] };

  async interpret() {
    this.calls += 1;
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
}

const kopi: QuickDraft = {
  name: "Kopi susu",
  type: "expense",
  amount: 22_000,
  categoryId: "cat_expense_makanan",
  accountId: "acc_bca",
  day: "today",
};

describe("ParseQuickEntry", () => {
  let ai: FakeAi;
  let accounts: InMemoryAccountRepository;
  let aiErrors: unknown[];
  let useCase: (options?: { withAi?: boolean; limit?: number }) => ParseQuickEntry;

  beforeEach(() => {
    ai = new FakeAi();
    aiErrors = [];
    accounts = new InMemoryAccountRepository(() => [], [
      { id: "acc_tunai", userId: RANI, name: "Tunai", kind: "cash", openingBalance: 0, createdAt: new Date("2026-12-01T00:00:00Z") },
      { id: "acc_bca", userId: RANI, name: "BCA", kind: "bank", openingBalance: 0, createdAt: new Date("2026-12-02T00:00:00Z") },
      { id: "acc_budi", userId: "usr_budi", name: "Mandiri", kind: "bank", openingBalance: 0, createdAt: new Date("2026-12-02T00:00:00Z") },
    ]);
    useCase = ({ withAi = true, limit = 100 } = {}) =>
      new ParseQuickEntry({
        ai: withAi ? ai : null,
        rule: new RuleBasedQuickEntryInterpreter(),
        limiter: new InMemoryAiUsageLimiter(limit),
        categories: new InMemoryCategoryRepository(),
        accounts,
        clock,
        onAiError: (error) => aiErrors.push(error),
      });
  });

  it("memakai hasil AI kalau AI tersedia", async () => {
    ai.result = { intent: "transaction", drafts: [kopi] };
    expect(await useCase().execute(RANI, "kopi susu 22 ribu pakai bca")).toEqual({ intent: "transaction", source: "ai", drafts: [kopi] });
  });

  it("tidak memanggil AI kalau kalimat tidak punya angka atau kata bilangan", async () => {
    const result = await useCase().execute(RANI, "resep rendang gimana?");
    expect(result).toEqual({ intent: "need_amount", source: "rule", drafts: [] });
    expect(ai.calls).toBe(0);
  });

  it("memakai regex kalau AI tidak dipasang (ANTHROPIC_API_KEY kosong)", async () => {
    const result = await useCase({ withAi: false }).execute(RANI, "kopi susu 22 ribu pakai bca");
    expect(result).toEqual({ intent: "transaction", source: "rule", drafts: [{ ...kopi, accountId: "acc_bca" }] });
  });

  it("memakai regex dan mencatat error kalau AI gagal", async () => {
    ai.result = new Error("credit balance too low");
    const result = await useCase().execute(RANI, "bakso 15rb");
    expect(result.source).toBe("rule");
    expect(result.drafts[0]?.amount).toBe(15_000);
    expect(aiErrors).toHaveLength(1);
  });

  it("memakai regex setelah kuota AI harian user habis", async () => {
    ai.result = { intent: "transaction", drafts: [kopi] };
    const parse = useCase({ limit: 1 });
    expect((await parse.execute(RANI, "kopi 22rb")).source).toBe("ai");
    expect((await parse.execute(RANI, "kopi 22rb")).source).toBe("rule");
    expect(ai.calls).toBe(1);
  });

  it("meneruskan off_topic dari AI tanpa draf", async () => {
    ai.result = { intent: "off_topic", drafts: [kopi] };
    expect(await useCase().execute(RANI, "resep rendang 1 kg daging")).toEqual({ intent: "off_topic", source: "ai", drafts: [] });
  });

  it("memperbaiki id kategori dan akun yang tidak valid dari AI", async () => {
    ai.result = {
      intent: "transaction",
      drafts: [
        // Kategori pemasukan untuk pengeluaran, dan akun milik user lain.
        { ...kopi, categoryId: "cat_income_gaji", accountId: "acc_budi" },
      ],
    };
    const { drafts } = await useCase().execute(RANI, "kopi 22rb");
    expect(drafts[0]).toMatchObject({ categoryId: "cat_expense_lainnya", accountId: "acc_tunai" });
  });

  it("membuang draf dengan nominal tidak valid, dan menjadi need_amount kalau tidak ada yang tersisa", async () => {
    ai.result = { intent: "transaction", drafts: [{ ...kopi, amount: 0 }, { ...kopi, amount: 1500.5 }] };
    expect(await useCase().execute(RANI, "kopi 22rb")).toEqual({ intent: "need_amount", source: "ai", drafts: [] });
  });

  it("membatasi maksimal 10 draf", async () => {
    ai.result = { intent: "transaction", drafts: Array.from({ length: 15 }, () => kopi) };
    expect((await useCase().execute(RANI, "kopi 22rb")).drafts).toHaveLength(10);
  });

  it("menolak user yang belum punya akun dengan kode NO_ACCOUNT", async () => {
    const act = useCase().execute("usr_baru", "kopi 22rb");
    await expect(act).rejects.toBeInstanceOf(ValidationError);
    await expect(act).rejects.toMatchObject({ code: "NO_ACCOUNT" });
  });

  it.each([
    ["kosong", "   "],
    ["lebih dari 200 karakter", `kopi 22rb ${"a".repeat(200)}`],
  ])("menolak kalimat %s", async (_label, text) => {
    await expect(useCase().execute(RANI, text)).rejects.toMatchObject({ field: "text" });
  });
});
