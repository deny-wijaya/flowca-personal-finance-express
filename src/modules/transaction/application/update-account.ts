import { NotFoundError } from "../../../shared/domain/errors.ts";
import { assertValidNewAccount, normalizeAccountName, type AccountChanges, type AccountWithBalance } from "../domain/account.ts";
import type { AccountRepository } from "../domain/account-repository.ts";

/** Use case: mengubah nama, jenis, atau saldo awal akun dari menu Akun. */
export class UpdateAccount {
  readonly #repository: AccountRepository;

  constructor(repository: AccountRepository) {
    this.#repository = repository;
  }

  async execute(userId: string, id: string, changes: AccountChanges): Promise<AccountWithBalance> {
    const existing = await this.#repository.findById(userId, id);
    if (!existing) throw new NotFoundError("Akun tidak ditemukan");

    // Gabungkan data lama dengan perubahan, lalu periksa hasil akhirnya dengan aturan yang sama seperti akun baru.
    const merged = {
      name: changes.name !== undefined ? normalizeAccountName(changes.name) : existing.name,
      kind: changes.kind ?? existing.kind,
      openingBalance: changes.openingBalance ?? existing.openingBalance,
    };
    assertValidNewAccount(merged);

    const updated = await this.#repository.update(userId, id, merged);
    // Akunnya terhapus oleh request lain di antara findById dan update.
    if (!updated) throw new NotFoundError("Akun tidak ditemukan");
    return updated;
  }
}
