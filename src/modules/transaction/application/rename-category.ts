import { NotFoundError } from "../../../shared/domain/errors.ts";
import { assertCustomCategory, assertValidCategoryName, normalizeCategoryName, type Category } from "../domain/category.ts";
import type { CategoryRepository } from "../domain/category-repository.ts";

/** Use case: mengganti nama kategori kustom dari menu Pengaturan. */
export class RenameCategory {
  readonly #repository: CategoryRepository;

  constructor(repository: CategoryRepository) {
    this.#repository = repository;
  }

  async execute(userId: string, id: string, newName: string): Promise<Category> {
    assertCustomCategory(await this.#repository.findById(userId, id), "diubah");
    const name = normalizeCategoryName(newName);
    assertValidCategoryName(name);

    const renamed = await this.#repository.rename(userId, id, name);
    // Kategorinya terhapus oleh request lain di antara findById dan rename.
    if (!renamed) throw new NotFoundError("Kategori tidak ditemukan");
    return renamed;
  }
}
