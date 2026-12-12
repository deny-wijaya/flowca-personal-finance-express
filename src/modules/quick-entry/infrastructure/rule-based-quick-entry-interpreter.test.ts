import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "../../transaction/domain/category.ts";
import type { QuickEntryContext } from "../domain/quick-entry.ts";
import { RuleBasedQuickEntryInterpreter } from "./rule-based-quick-entry-interpreter.ts";

const context: QuickEntryContext = {
  categories: [...DEFAULT_CATEGORIES, { id: "cat_custom_kos", name: "Kos", type: "expense" }],
  accounts: [
    { id: "acc_tunai", name: "Tunai", kind: "cash" },
    { id: "acc_bca", name: "BCA", kind: "bank" },
    { id: "acc_gopay", name: "GoPay", kind: "ewallet" },
  ],
};

const interpreter = new RuleBasedQuickEntryInterpreter();
const interpret = (text: string) => interpreter.interpret(text, context);

describe("RuleBasedQuickEntryInterpreter", () => {
  it("membaca satu pengeluaran dengan akun yang disebut namanya", async () => {
    expect(await interpret("kopi susu 22 ribu pakai bca")).toEqual({
      intent: "transaction",
      drafts: [{ name: "Kopi susu", type: "expense", amount: 22_000, categoryId: "cat_expense_makanan", accountId: "acc_bca", day: "today" }],
    });
  });

  it("memisahkan beberapa transaksi dalam satu kalimat", async () => {
    const { drafts } = await interpret("makan siang 85rb, parkir 5rb dan bensin 30rb");
    expect(drafts.map((draft) => [draft.amount, draft.categoryId])).toEqual([
      [85_000, "cat_expense_makanan"],
      [5_000, "cat_expense_transportasi"],
      [30_000, "cat_expense_transportasi"],
    ]);
  });

  it.each([
    ["satuan jt dengan koma desimal", "gajian 6,5jt", 6_500_000],
    ["titik ribuan", "bayar listrik 1.250.000", 1_250_000],
    ["satuan k", "snack 15k", 15_000],
  ])("menghitung nominal: %s", async (_label, text, amount) => {
    const { drafts } = await interpret(text);
    expect(drafts[0]?.amount).toBe(amount);
  });

  it("mengenali pemasukan dan memakai kategori pemasukan", async () => {
    const { drafts } = await interpret("gajian 6,5jt masuk bca");
    expect(drafts[0]).toMatchObject({ type: "income", categoryId: "cat_income_gaji", accountId: "acc_bca" });
  });

  it.each([
    ["kata qris berarti akun bank", "kopi 20rb qris", "acc_bca"],
    ["nama e-wallet berarti akun GoPay", "isi saldo gopay 50rb", "acc_gopay"],
    ["tanpa petunjuk berarti tunai", "bakso 15rb", "acc_tunai"],
  ])("memilih akun: %s", async (_label, text, accountId) => {
    const { drafts } = await interpret(text);
    expect(drafts[0]?.accountId).toBe(accountId);
  });

  it("memakai Lainnya kalau kata kunci kategori tidak dikenal", async () => {
    const { drafts } = await interpret("servis motor 150rb");
    expect(drafts[0]?.categoryId).toBe("cat_expense_lainnya");
  });

  it("mengenali kemarin", async () => {
    const { drafts } = await interpret("kemarin nonton 50rb");
    expect(drafts[0]?.day).toBe("yesterday");
  });

  it("membalas need_amount kalau tidak ada nominal", async () => {
    expect(await interpret("beli bensin tadi")).toEqual({ intent: "need_amount", drafts: [] });
  });

  it("tetap salah membaca kata bilangan (keterbatasan regex, ini alasan memakai AI)", async () => {
    expect(await interpret("dua puluh ribu buat parkir")).toEqual({ intent: "need_amount", drafts: [] });
  });
});
