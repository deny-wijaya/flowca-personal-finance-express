import { describe, expect, it } from "vitest";
import { ValidationError } from "../../../shared/domain/errors.ts";
import { assertAccountFound, assertValidNewAccount, normalizeAccountName } from "./account.ts";
import { assertCategoryFits, assertValidCategoryName, normalizeCategoryName, type Category } from "./category.ts";
import { assertValidTransaction, type NewTransaction } from "./transaction.ts";

const now = new Date("2026-11-14T10:00:00+07:00");
const valid: NewTransaction = {
  type: "expense",
  amount: 64_000,
  categoryId: "cat_expense_transportasi",
  accountId: "acc_bca",
  toAccountId: null,
  note: "Gojek ke kantor",
  occurredAt: new Date("2026-11-14T08:00:00+07:00"),
};

describe("assertValidTransaction", () => {
  it("menerima transaksi yang valid", () => {
    expect(() => assertValidTransaction(valid, now)).not.toThrow();
  });

  it.each([
    ["nominal 0", { amount: 0 }, "amount"],
    ["nominal desimal", { amount: 1500.5 }, "amount"],
    ["nominal di atas batas", { amount: 1_000_000_000_001 }, "amount"],
    ["catatan lebih dari 200 karakter", { note: "a".repeat(201) }, "note"],
    ["tanggal di masa depan", { occurredAt: new Date("2026-11-15T00:00:00+07:00") }, "occurred_at"],
  ])("menolak %s", (_label, override, field) => {
    const act = () => assertValidTransaction({ ...valid, ...override }, now);
    expect(act).toThrow(ValidationError);
    try {
      act();
    } catch (error) {
      expect((error as ValidationError).field).toBe(field);
    }
  });
});

describe("bentuk transaksi per jenis (API-CONTRACT.md 4.12)", () => {
  const transfer: NewTransaction = { ...valid, type: "transfer", categoryId: null, accountId: "acc_mandiri", toAccountId: "acc_bca" };

  it("menerima transfer dengan akun asal dan akun tujuan yang berbeda, tanpa kategori", () => {
    expect(() => assertValidTransaction(transfer, now)).not.toThrow();
  });

  it.each([
    ["transfer dengan kategori", { ...transfer, categoryId: "cat_expense_lainnya" }, "category_id", "Transfer tidak memakai kategori"],
    ["transfer tanpa akun asal", { ...transfer, accountId: null }, "account_id", "Akun wajib diisi"],
    ["transfer tanpa akun tujuan", { ...transfer, toAccountId: null }, "to_account_id", "Pilih akun tujuan"],
    ["transfer ke akun yang sama", { ...transfer, toAccountId: "acc_mandiri" }, "to_account_id", "Akun tujuan harus berbeda dari akun asal"],
    ["pengeluaran dengan akun tujuan", { ...valid, toAccountId: "acc_bca" }, "to_account_id", "Akun tujuan hanya untuk transfer"],
    ["pengeluaran tanpa kategori", { ...valid, categoryId: null }, "category_id", "Kategori wajib diisi"],
  ])("menolak %s", (_label, input, field, message) => {
    expect(() => assertValidTransaction(input, now)).toThrow(message);
    expect(() => assertValidTransaction(input, now)).toThrow(expect.objectContaining({ field }));
  });
});

describe("aturan kategori", () => {
  const gaji: Category = { id: "cat_income_gaji", userId: null, name: "Gaji", type: "income", createdAt: new Date() };

  it("assertCategoryFits menolak kategori yang tidak ada atau milik user lain", () => {
    expect(() => assertCategoryFits(null, "expense")).toThrow("Kategori tidak ditemukan");
  });

  it("assertCategoryFits menolak kategori pemasukan untuk pengeluaran", () => {
    expect(() => assertCategoryFits(gaji, "expense")).toThrow("Kategori Gaji tidak bisa dipakai untuk pengeluaran");
    expect(() => assertCategoryFits(gaji, "income")).not.toThrow();
  });

  it("nama kategori dirapikan, lalu wajib 1-30 karakter", () => {
    expect(normalizeCategoryName("  Bayar   kos ")).toBe("Bayar kos");
    expect(() => assertValidCategoryName("")).toThrow("Nama kategori wajib diisi");
    expect(() => assertValidCategoryName("a".repeat(31))).toThrow("Nama kategori maksimal 30 karakter");
    expect(() => assertValidCategoryName("a".repeat(30))).not.toThrow();
  });
});

describe("aturan akun", () => {
  it("nama dirapikan, wajib 1-40 karakter, saldo awal bilangan bulat dan boleh negatif", () => {
    expect(normalizeAccountName("  Bank   BCA ")).toBe("Bank BCA");
    const valid = { name: "BCA", kind: "bank" as const, openingBalance: -250_000 };
    expect(() => assertValidNewAccount(valid)).not.toThrow();
    expect(() => assertValidNewAccount({ ...valid, name: "" })).toThrow("Nama akun wajib diisi");
    expect(() => assertValidNewAccount({ ...valid, name: "a".repeat(41) })).toThrow("Nama akun maksimal 40 karakter");
    expect(() => assertValidNewAccount({ ...valid, openingBalance: 10.5 })).toThrow("Saldo awal harus bilangan bulat");
    expect(() => assertValidNewAccount({ ...valid, openingBalance: -1_000_000_000_001 })).toThrow("Saldo awal melebihi batas");
  });

  it("assertAccountFound menolak akun yang tidak ada atau milik user lain di field account_id", () => {
    expect(() => assertAccountFound(null)).toThrow("Akun tidak ditemukan");
  });
});
