import { assertAccountFound } from "../domain/account.ts";
import type { AccountRepository } from "../domain/account-repository.ts";
import { assertCategoryFits } from "../domain/category.ts";
import type { CategoryRepository } from "../domain/category-repository.ts";
import type { NewTransaction } from "../domain/transaction.ts";

/**
 * Memastikan kategori dan akun yang dirujuk transaksi ada dan milik user ini. Dipakai CreateTransaction
 * dan UpdateTransaction. Bentuk transaksi (field mana yang wajib per jenis) sudah dicek lebih dulu oleh
 * assertValidTransaction, jadi di sini kategori pasti ada untuk pemasukan dan pengeluaran, dan akun tujuan
 * pasti ada untuk transfer.
 *
 * `checkAccount` false dipakai saat PATCH tidak mengganti akun asal: transaksi lama tanpa akun boleh tetap tanpa akun.
 */
export async function assertReferencesExist(
  userId: string,
  input: NewTransaction,
  repositories: { categories: CategoryRepository; accounts: AccountRepository },
  { checkAccount = true, checkToAccount = true } = {},
): Promise<void> {
  if (input.type !== "transfer" && input.categoryId) {
    // Kategori harus bawaan atau milik user ini, dan jenisnya harus sama dengan jenis transaksi.
    assertCategoryFits(await repositories.categories.findById(userId, input.categoryId), input.type);
  }
  if (checkAccount) {
    assertAccountFound(input.accountId ? await repositories.accounts.findById(userId, input.accountId) : null);
  }
  if (checkToAccount && input.toAccountId) {
    assertAccountFound(await repositories.accounts.findById(userId, input.toAccountId), "to_account_id");
  }
}
