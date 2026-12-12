import { MAX_PAGE_LIMIT } from "../../../shared/domain/pagination.ts";
import type { AccountRepository } from "../../transaction/domain/account-repository.ts";
import type { CategoryRepository } from "../../transaction/domain/category-repository.ts";
import type { QuickEntryContext } from "../domain/quick-entry.ts";

/**
 * Kategori dan akun milik user yang boleh dipilih interpreter, dipakai Catat cepat teks dan foto nota.
 * Satu halaman maksimal (100) sudah cukup: kategori bawaan hanya 14 dan akun jarang lebih dari 10.
 * Kalau user punya lebih dari 100 kategori kustom, sisanya tidak ditawarkan ke interpreter.
 */
export async function loadQuickEntryContext(
  repositories: { categories: CategoryRepository; accounts: AccountRepository },
  userId: string,
): Promise<QuickEntryContext> {
  const [categoryPage, accountPage] = await Promise.all([
    repositories.categories.list(userId, {}, { limit: MAX_PAGE_LIMIT }),
    repositories.accounts.list(userId, { limit: MAX_PAGE_LIMIT }),
  ]);
  return {
    categories: categoryPage.items.map(({ id, name, type }) => ({ id, name, type })),
    accounts: accountPage.items.map(({ id, name, kind }) => ({ id, name, kind })),
  };
}
