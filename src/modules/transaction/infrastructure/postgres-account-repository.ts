import { randomUUID } from "node:crypto";
import { and, asc, eq, getTableColumns, or, sql, type SQL } from "drizzle-orm";
import type { Database } from "../../../shared/database/database.ts";
import { isForeignKeyViolation, isUniqueViolation } from "../../../shared/database/errors.ts";
import { toPage, type PageRequest } from "../../../shared/domain/pagination.ts";
import { AccountAlreadyExistsError, AccountInUseError, type Account, type AccountWithBalance, type NewAccount } from "../domain/account.ts";
import type { AccountCursor, AccountPage, AccountRepository } from "../domain/account-repository.ts";
import { accounts, transactions } from "./transaction.table.ts";

/**
 * Akun di Postgres. Saldo saat ini dihitung dengan satu query:
 *
 *   SELECT accounts.*, opening_balance + COALESCE(SUM(CASE ... END), 0) AS balance
 *   FROM accounts LEFT JOIN transactions
 *     ON transactions.account_id = accounts.id OR transactions.to_account_id = accounts.id
 *   GROUP BY accounts.id
 *
 * LEFT JOIN supaya akun yang belum punya transaksi tetap muncul (SUM-nya NULL, lalu diganti 0).
 * Kondisi OR membuat satu baris transfer ikut tergabung ke DUA akun: sekali ke akun asal dan sekali ke
 * akun tujuan. CASE lalu menentukan tandanya: minus untuk akun asal, plus untuk akun tujuan.
 */
export class PostgresAccountRepository implements AccountRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  async list(userId: string, page: PageRequest<AccountCursor>): Promise<AccountPage> {
    const { after } = page;
    const rows = await this.#selectWithBalance(
      and(
        eq(accounts.userId, userId),
        after ? sql`(${accounts.createdAt}, ${accounts.id}) > (${after.createdAt.toISOString()}::timestamptz, ${after.id})` : undefined,
      ),
    )
      .orderBy(asc(accounts.createdAt), asc(accounts.id))
      .limit(page.limit + 1);
    return toPage(rows, page.limit, (account) => ({ createdAt: account.createdAt, id: account.id }));
  }

  async findById(userId: string, id: string): Promise<Account | null> {
    const [row] = await this.#db.select().from(accounts).where(ownedBy(userId, id));
    return row ?? null;
  }

  async create(userId: string, input: NewAccount): Promise<AccountWithBalance> {
    try {
      const [row] = await this.#db
        .insert(accounts)
        .values({ ...input, userId, id: `acc_${randomUUID()}` })
        .returning();
      if (!row) throw new Error("Insert akun tidak mengembalikan baris");
      // Akun baru belum punya transaksi, jadi saldonya sama dengan saldo awal.
      return { ...row, balance: row.openingBalance };
    } catch (error) {
      // Nama dobel ditolak unique index (user_id, lower(name)), termasuk saat dua request datang bersamaan.
      if (isUniqueViolation(error)) throw new AccountAlreadyExistsError(input.name);
      throw error;
    }
  }

  async update(userId: string, id: string, data: NewAccount): Promise<AccountWithBalance | null> {
    try {
      const { name, kind, openingBalance } = data;
      await this.#db.update(accounts).set({ name, kind, openingBalance }).where(ownedBy(userId, id));
    } catch (error) {
      if (isUniqueViolation(error)) throw new AccountAlreadyExistsError(data.name);
      throw error;
    }
    // Saldo dihitung ulang, karena saldo awal mungkin berubah. Kosong kalau akunnya tidak ada atau milik user lain.
    const [row] = await this.#selectWithBalance(ownedBy(userId, id));
    return row ?? null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    try {
      const deleted = await this.#db.delete(accounts).where(ownedBy(userId, id)).returning({ id: accounts.id });
      return deleted.length > 0;
    } catch (error) {
      // transactions.account_id dan to_account_id memakai ON DELETE NO ACTION, jadi Postgres menolak
      // penghapusan akun yang masih dirujuk transaksi.
      if (isForeignKeyViolation(error)) throw new AccountInUseError();
      throw error;
    }
  }

  /** SELECT akun beserta saldonya (query di komentar class). Pemanggil menambahkan ORDER BY dan LIMIT kalau perlu. */
  #selectWithBalance(where: SQL | undefined) {
    // Pemasukan dan transfer masuk dihitung positif, pengeluaran dan transfer keluar negatif.
    // SUM bigint menghasilkan numeric (string di driver pg), jadi diubah ke number.
    const balance = sql<number>`${accounts.openingBalance} + coalesce(sum(
      case
        when ${transactions.type} = 'income' then ${transactions.amount}
        when ${transactions.type} = 'expense' then -${transactions.amount}
        when ${transactions.toAccountId} = ${accounts.id} then ${transactions.amount}
        else -${transactions.amount}
      end), 0)`.mapWith(Number);

    return (
      this.#db
        .select({ ...getTableColumns(accounts), balance })
        .from(accounts)
        .leftJoin(transactions, or(eq(transactions.accountId, accounts.id), eq(transactions.toAccountId, accounts.id)))
        .where(where)
        // GROUP BY primary key: Postgres mengizinkan kolom lain dari tabel accounts ikut di-SELECT.
        .groupBy(accounts.id)
    );
  }
}

function ownedBy(userId: string, id: string) {
  return and(eq(accounts.id, id), eq(accounts.userId, userId));
}
