import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase } from "../../../shared/database/database.ts";
import { EmailAlreadyRegisteredError, type NewUser } from "../domain/user.ts";
import { PostgresUserRepository } from "./postgres-user-repository.ts";
import { users } from "./user.table.ts";

/**
 * Test repository user ke database personal_finance_test. Jalankan dengan `npm run test:db`.
 * Tanpa TEST_DATABASE_URL, file ini di-skip sehingga `npm test` tetap lolos tanpa Docker.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("PostgresUserRepository", () => {
  const { db, close } = createDatabase(url!);
  const repository = new PostgresUserRepository(db);

  const rani: NewUser = {
    name: "Rani Putri",
    email: "rani@email.com",
    passwordHash: "$argon2id$contoh",
    termsAcceptedAt: new Date("2026-11-25T03:00:00.000Z"),
  };

  beforeEach(async () => {
    await db.delete(users);
  });

  afterAll(async () => {
    await close();
  });

  it("create lalu findByEmail mengembalikan user yang sama", async () => {
    const created = await repository.create(rani);
    expect(created.id).toMatch(/^usr_/);
    expect(created).toMatchObject(rani);
    expect(created.createdAt).toBeInstanceOf(Date);

    expect(await repository.findByEmail("rani@email.com")).toEqual(created);
  });

  it("findById mengembalikan user, atau null untuk id yang tidak ada", async () => {
    const created = await repository.create(rani);
    expect(await repository.findById(created.id)).toEqual(created);
    expect(await repository.findById("usr_tidak_ada")).toBeNull();
  });

  it("updateName mengganti nama dan mengembalikan user terbaru, atau null untuk id yang tidak ada", async () => {
    const created = await repository.create(rani);
    const updated = await repository.updateName(created.id, "Rani");
    expect(updated).toEqual({ ...created, name: "Rani" });
    expect(await repository.findById(created.id)).toEqual(updated);
    expect(await repository.updateName("usr_tidak_ada", "Siapa")).toBeNull();
  });

  it("user baru belum pernah ganti password, lalu updatePassword mengganti hash dan mencatat waktunya", async () => {
    const created = await repository.create(rani);
    expect(created.passwordChangedAt).toBeNull();

    const changedAt = new Date("2026-12-03T10:00:00.123Z");
    await repository.updatePassword(created.id, "$argon2id$baru", changedAt);
    expect(await repository.findById(created.id)).toEqual({ ...created, passwordHash: "$argon2id$baru", passwordChangedAt: changedAt });
  });

  it("linkGoogle menghubungkan akun, menghapus password, dan hanya berhasil sekali", async () => {
    const created = await repository.create(rani);
    expect(created.googleId).toBeNull();
    const linkedAt = new Date("2026-12-19T10:00:00.123Z");

    const linked = await repository.linkGoogle(created.id, "google-1", linkedAt);
    expect(linked).toEqual({ ...created, googleId: "google-1", passwordHash: null, passwordChangedAt: linkedAt });
    expect(await repository.findByGoogleId("google-1")).toEqual(linked);
    expect(await repository.linkGoogle(created.id, "google-2", linkedAt)).toBeNull();
    expect(await repository.findByGoogleId("google-2")).toBeNull();
  });

  it("create menerima user Google tanpa password, dan beberapa user tanpa Google tidak saling bentrok", async () => {
    const google = await repository.create({ ...rani, passwordHash: null, googleId: "google-1" });
    expect(google).toMatchObject({ passwordHash: null, googleId: "google-1" });
    await repository.create({ ...rani, email: "budi@email.com" });
    await repository.create({ ...rani, email: "sari@email.com" });
  });

  it("findByEmail mengembalikan null untuk email yang tidak terdaftar", async () => {
    expect(await repository.findByEmail("tidak.ada@email.com")).toBeNull();
  });

  it("unique constraint menolak email kembar dengan EmailAlreadyRegisteredError", async () => {
    await repository.create(rani);
    await expect(repository.create({ ...rani, name: "Rani Kedua" })).rejects.toThrow(EmailAlreadyRegisteredError);
  });

  it("dua register bersamaan dengan email sama: hanya satu yang tersimpan", async () => {
    const results = await Promise.allSettled([repository.create(rani), repository.create(rani)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });
});
