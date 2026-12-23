import { NotFoundError } from "../../../shared/domain/errors.ts";
import { assertCustomCategory } from "../domain/category.ts";
import type { CategoryRepository } from "../domain/category-repository.ts";

/** Use case: menghapus kategori kustom dari menu Pengaturan. Yang masih dipakai transaksi ditolak oleh repository. */
export class DeleteCategory {
  readonly #repository: CategoryRepository;

  constructor(repository: CategoryRepository) {
    this.#repository = repository;
  }

  async execute(userId: string, id: string): Promise<void> {
    assertCustomCategory(await this.#repository.findById(userId, id), "dihapus");
    if (!(await this.#repository.delete(userId, id))) throw new NotFoundError("Kategori tidak ditemukan");
  }
}
