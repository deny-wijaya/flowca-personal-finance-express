import { NotFoundError } from "../../../shared/domain/errors.ts";
import type { AccountRepository } from "../domain/account-repository.ts";

/** Use case: menghapus akun dari menu Akun. Akun yang masih dipakai transaksi ditolak oleh repository. */
export class DeleteAccount {
  readonly #repository: AccountRepository;

  constructor(repository: AccountRepository) {
    this.#repository = repository;
  }

  async execute(userId: string, id: string): Promise<void> {
    // Tidak mengecek pemakaian di sini: transaksi baru bisa masuk di antara pengecekan dan penghapusan.
    // Foreign key di Postgres yang menjamin aturannya, lalu repository menerjemahkan error-nya.
    if (!(await this.#repository.delete(userId, id))) throw new NotFoundError("Akun tidak ditemukan");
  }
}
