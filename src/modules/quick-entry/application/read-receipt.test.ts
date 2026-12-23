import { beforeEach, describe, expect, it } from "vitest";
import { ServiceUnavailableError, ValidationError } from "../../../shared/domain/errors.ts";
import type { Clock } from "../../transaction/application/clock.ts";
import { InMemoryAccountRepository } from "../../transaction/infrastructure/in-memory-account-repository.ts";
import { InMemoryCategoryRepository } from "../../transaction/infrastructure/in-memory-category-repository.ts";
import type { ReceiptImage, ReceiptInterpreter, ReceiptScan } from "../domain/receipt.ts";
import { InMemoryAiUsageLimiter } from "../infrastructure/in-memory-ai-usage-limiter.ts";
import { ReadReceipt } from "./read-receipt.ts";

const RANI = "usr_rani";
const clock: Clock = { now: () => new Date("2026-12-14T10:00:00+07:00") };
const image: ReceiptImage = { base64: "/9j/4AAQSkZJRg==", mediaType: "image/jpeg" };

/** Interpreter AI palsu: membalas hasil yang sudah ditentukan dan mencatat berapa kali dipanggil. */
class FakeReceiptAi implements ReceiptInterpreter {
  calls = 0;
  result: ReceiptScan | Error = indomaret();

  async read() {
    this.calls += 1;
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
}

function indomaret(overrides: Partial<ReceiptScan> = {}): ReceiptScan {
  return {
    intent: "receipt",
    merchant: "Indomaret",
    total: 87_500,
    discount: null,
    tax: null,
    service: null,
    receiptDate: "2026-12-14",
    paymentHint: "QRIS",
    categoryId: "cat_expense_belanja",
    accountId: "acc_bca",
    items: [
      { name: "Beras 5 kg", amount: 68_000 },
      { name: "Minyak goreng 2 L", amount: 14_500 },
      { name: "Sabun cuci", amount: 5_000 },
    ],
    ...overrides,
  };
}

describe("ReadReceipt", () => {
  let ai: FakeReceiptAi;
  let accounts: InMemoryAccountRepository;
  let aiErrors: unknown[];
  let useCase: (options?: { withAi?: boolean; limit?: number }) => ReadReceipt;

  beforeEach(() => {
    ai = new FakeReceiptAi();
    aiErrors = [];
    accounts = new InMemoryAccountRepository(() => [], [
      { id: "acc_tunai", userId: RANI, name: "Tunai", kind: "cash", openingBalance: 0, createdAt: new Date("2026-12-01T00:00:00Z") },
      { id: "acc_bca", userId: RANI, name: "BCA", kind: "bank", openingBalance: 0, createdAt: new Date("2026-12-02T00:00:00Z") },
    ]);
    useCase = ({ withAi = true, limit = 20 } = {}) =>
      new ReadReceipt({
        ai: withAi ? ai : null,
        limiter: new InMemoryAiUsageLimiter(limit),
        categories: new InMemoryCategoryRepository(),
        accounts,
        clock,
        onAiError: (error) => aiErrors.push(error),
      });
  });

  it("membuat satu draf pengeluaran dari total nota beserta ringkasannya", async () => {
    expect(await useCase().execute(RANI, image)).toEqual({
      intent: "receipt",
      source: "ai",
      draft: { name: "Belanja di Indomaret", type: "expense", amount: 87_500, categoryId: "cat_expense_belanja", accountId: "acc_bca", day: "today" },
      receiptDate: "2026-12-14",
      note: "3 item terbaca: Beras 5 kg, Minyak goreng 2 L, Sabun cuci. Dibayar dengan QRIS, jadi aku pilih BCA.",
    });
  });

  it("meneruskan not_receipt dan unreadable tanpa draf", async () => {
    ai.result = indomaret({ intent: "not_receipt" });
    expect(await useCase().execute(RANI, image)).toEqual({ intent: "not_receipt", source: "ai", draft: null, receiptDate: null, note: null });

    ai.result = indomaret({ intent: "unreadable", total: null });
    expect(await useCase().execute(RANI, image)).toMatchObject({ intent: "unreadable", draft: null });
  });

  it("menganggap unreadable kalau total kosong atau tidak masuk akal", async () => {
    for (const total of [null, 0, -5_000, 12.5]) {
      ai.result = indomaret({ total });
      expect((await useCase().execute(RANI, image)).intent).toBe("unreadable");
    }
  });

  it("mengganti akun dan kategori yang tidak valid, lalu menyebut metode bayar yang tidak tertulis", async () => {
    ai.result = indomaret({ accountId: "acc_orang_lain", categoryId: "cat_income_gaji", paymentHint: null, items: [] });
    const result = await useCase().execute(RANI, image);
    expect(result.draft).toMatchObject({ accountId: "acc_tunai", categoryId: "cat_expense_lainnya" });
    expect(result.note).toBe("Metode bayar tidak tertulis, jadi aku pilih Tunai.");
  });

  it("memakai 'kemarin' untuk nota kemarin, dan menyebut tanggal nota yang lebih lama di ringkasan", async () => {
    ai.result = indomaret({ receiptDate: "2026-12-13" });
    expect((await useCase().execute(RANI, image)).draft?.day).toBe("yesterday");

    ai.result = indomaret({ receiptDate: "2026-12-08" });
    const older = await useCase().execute(RANI, image);
    expect(older.draft?.day).toBe("today");
    expect(older.note).toContain("Tanggal di nota 8 Des 2026");
    expect(older.receiptDate).toBe("2026-12-08");
  });

  it.each([null, "14-12-2026", "2026-02-30", "2026-13-01", "2026-12-15"])("mengabaikan tanggal nota yang tidak masuk akal: %s", async (receiptDate) => {
    ai.result = indomaret({ receiptDate });
    const result = await useCase().execute(RANI, image);
    expect(result.receiptDate).toBeNull();
    expect(result.draft?.day).toBe("today");
    expect(result.note).not.toContain("Tanggal di nota");
  });

  it("memperingatkan kalau jumlah harga item jauh berbeda dari total, dan menyingkat item lebih dari 3", async () => {
    ai.result = indomaret({
      total: 150_000,
      items: ["Teh", "Roti", "Susu", "Telur", "Gula"].map((name) => ({ name, amount: 10_000 })),
    });
    const { note } = await useCase().execute(RANI, image);
    expect(note).toContain("5 item terbaca: Teh, Roti, Susu, dan 2 lainnya.");
    expect(note).toContain("Jumlah harga item (Rp 50.000) berbeda dari total nota (Rp 150.000)");
  });

  // Angka dari struk asli di eval-data/receipts/.
  it.each<[string, Partial<ReceiptScan>, number[]]>([
    ["pajak dan service ditambahkan (Paya)", { total: 36_800, service: 1_600, tax: 3_200 }, [32_000]],
    ["diskon dikurangi, PPN sudah termasuk (Alfamart)", { total: 23_900, discount: 5_000, tax: 2_814 }, [28_900]],
    ["diskon ditulis negatif", { total: 23_900, discount: -5_000 }, [28_900]],
    ["harga sebelum diskon (Natalia)", { total: 149_100, discount: 28_900 }, [150_500, 27_500]],
    ["harga sesudah diskon (Natalia)", { total: 149_100, discount: 28_900 }, [127_925, 21_175]],
    ["pajak sudah termasuk (Fore)", { total: 23_000, tax: 2_091 }, [23_000]],
  ])("tidak memperingatkan selisih yang wajar: %s", async (_label, overrides, amounts) => {
    ai.result = indomaret({ ...overrides, items: amounts.map((amount, index) => ({ name: `Item ${index + 1}`, amount })) });
    const { draft, note } = await useCase().execute(RANI, image);
    expect(note).not.toContain("berbeda dari total nota");
    expect(draft?.amount).toBe(overrides.total);
  });

  it("tetap memperingatkan kalau diskon, pajak, dan service tidak menjelaskan selisihnya", async () => {
    // Struk Paya dengan total 36.800 yang salah terbaca menjadi 86.800.
    ai.result = indomaret({ total: 86_800, service: 1_600, tax: 3_200, items: [{ name: "Americano", amount: 32_000 }] });
    const { note } = await useCase().execute(RANI, image);
    expect(note).toContain("Jumlah harga item (Rp 32.000) berbeda dari total nota (Rp 86.800)");
  });

  it("membalas AI_UNAVAILABLE kalau AI tidak dipasang, error, atau kuota harian habis", async () => {
    await expect(useCase({ withAi: false }).execute(RANI, image)).rejects.toBeInstanceOf(ServiceUnavailableError);

    ai.result = new Error("credit balance too low");
    await expect(useCase().execute(RANI, image)).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(aiErrors).toHaveLength(1);

    ai.result = indomaret();
    const limited = useCase({ limit: 1 });
    await limited.execute(RANI, image);
    await expect(limited.execute(RANI, image)).rejects.toMatchObject({ code: "AI_UNAVAILABLE", message: expect.stringContaining("Batas baca nota") });
  });

  it("menolak gambar terlalu besar dan user tanpa akun sebelum memanggil AI", async () => {
    const big: ReceiptImage = { base64: "A".repeat(2_100_000), mediaType: "image/jpeg" };
    await expect(useCase().execute(RANI, big)).rejects.toMatchObject({ field: "image_base64" });

    await expect(useCase().execute("usr_tanpa_akun", image)).rejects.toMatchObject({ code: "NO_ACCOUNT" });
    await expect(useCase().execute("usr_tanpa_akun", image)).rejects.toBeInstanceOf(ValidationError);
    expect(ai.calls).toBe(0);
  });
});
