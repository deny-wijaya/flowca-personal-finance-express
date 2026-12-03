import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase } from "../../../shared/database/database.ts";
import { PostgresPasswordResetTokenRepository } from "./postgres-password-reset-token-repository.ts";
import { PostgresUserRepository } from "./postgres-user-repository.ts";
import { users } from "./user.table.ts";

/** Test repository token reset ke database personal_finance_test. Jalankan dengan `npm run test:db`. */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("PostgresPasswordResetTokenRepository", () => {
  const { db, close } = createDatabase(url!);
  const repository = new PostgresPasswordResetTokenRepository(db);
  const userRepository = new PostgresUserRepository(db);
  let userId: string;

  const createdAt = new Date("2026-12-03T10:00:00.000Z");
  const expiresAt = new Date("2026-12-03T10:30:00.000Z");

  beforeEach(async () => {
    // Menghapus users ikut menghapus token-nya (ON DELETE CASCADE).
    await db.delete(users);
    const rani = await userRepository.create({ name: "Rani", email: "rani@email.com", passwordHash: "$argon2id$contoh", termsAcceptedAt: createdAt });
    userId = rani.id;
  });

  afterAll(async () => {
    await close();
  });

  it("save lalu findByUserId dan findByTokenHash mengembalikan token yang sama", async () => {
    await repository.save({ userId, tokenHash: "hash-1", createdAt, expiresAt });
    const expected = { userId, tokenHash: "hash-1", createdAt, expiresAt, usedAt: null };
    expect(await repository.findByUserId(userId)).toEqual(expected);
    expect(await repository.findByTokenHash("hash-1")).toEqual(expected);
    expect(await repository.findByTokenHash("hash-lain")).toBeNull();
  });

  it("save kedua untuk user yang sama menimpa token lama", async () => {
    await repository.save({ userId, tokenHash: "hash-1", createdAt, expiresAt });
    await repository.consume("hash-1", new Date("2026-12-03T10:01:00.000Z"));
    await repository.save({ userId, tokenHash: "hash-2", createdAt: expiresAt, expiresAt: new Date("2026-12-03T11:00:00.000Z") });

    expect(await repository.findByTokenHash("hash-1")).toBeNull();
    expect(await repository.findByUserId(userId)).toMatchObject({ tokenHash: "hash-2", usedAt: null });
  });

  it("consume menandai token terpakai dan hanya berhasil sekali", async () => {
    await repository.save({ userId, tokenHash: "hash-1", createdAt, expiresAt });
    const now = new Date("2026-12-03T10:10:00.000Z");
    expect(await repository.consume("hash-1", now)).toBe(userId);
    expect(await repository.consume("hash-1", now)).toBeNull();
    expect((await repository.findByUserId(userId))?.usedAt).toEqual(now);
  });

  it("consume menolak token yang sudah kedaluwarsa atau tidak dikenal", async () => {
    await repository.save({ userId, tokenHash: "hash-1", createdAt, expiresAt });
    expect(await repository.consume("hash-1", expiresAt)).toBeNull();
    expect(await repository.consume("hash-lain", createdAt)).toBeNull();
  });

  it("dua consume bersamaan dengan token yang sama: hanya satu yang berhasil", async () => {
    await repository.save({ userId, tokenHash: "hash-1", createdAt, expiresAt });
    const now = new Date("2026-12-03T10:10:00.000Z");
    const results = await Promise.all([repository.consume("hash-1", now), repository.consume("hash-1", now)]);
    expect(results.filter((result) => result === userId)).toHaveLength(1);
  });
});
