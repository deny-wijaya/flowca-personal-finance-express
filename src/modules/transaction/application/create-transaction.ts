import type { AccountRepository } from "../domain/account-repository.ts";
import type { CategoryRepository } from "../domain/category-repository.ts";
import { assertValidTransaction, type NewTransaction, type Transaction } from "../domain/transaction.ts";
import type { TransactionRepository } from "../domain/transaction-repository.ts";
import type { Clock } from "./clock.ts";
import { assertReferencesExist } from "./transaction-references.ts";

/** Use case: mencatat transaksi baru atau transfer (form "Tambah transaksi" di menu Transaksi). */
export class CreateTransaction {
  readonly #repository: TransactionRepository;
  readonly #categories: CategoryRepository;
  readonly #accounts: AccountRepository;
  readonly #clock: Clock;

  constructor(repository: TransactionRepository, categories: CategoryRepository, accounts: AccountRepository, clock: Clock) {
    this.#repository = repository;
    this.#categories = categories;
    this.#accounts = accounts;
    this.#clock = clock;
  }

  async execute(userId: string, input: NewTransaction): Promise<Transaction> {
    assertValidTransaction(input, this.#clock.now());
    // Transaksi baru wajib punya akun milik user ini (API-CONTRACT.md bagian 4.9 dan 4.12).
    await assertReferencesExist(userId, input, { categories: this.#categories, accounts: this.#accounts });
    return this.#repository.create(userId, input);
  }
}
