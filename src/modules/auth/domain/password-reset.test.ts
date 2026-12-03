import { describe, expect, it } from "vitest";
import { createResetToken, hashResetToken, isInResendCooldown, isResetTokenUsable, type PasswordResetToken } from "./password-reset.ts";
import { isSessionRevoked } from "./user.ts";

const createdAt = new Date("2026-12-03T10:00:00.000Z");
const stored: PasswordResetToken = {
  userId: "usr_rani",
  tokenHash: "hash",
  createdAt,
  expiresAt: new Date("2026-12-03T10:30:00.000Z"),
  usedAt: null,
};
const at = (iso: string) => new Date(iso);

describe("token reset password", () => {
  it("token acak 43 karakter base64url, dan hash-nya bukan token itu sendiri", () => {
    const first = createResetToken();
    const second = createResetToken();
    expect(first.token).toMatch(/^[\w-]{43}$/);
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toBe(hashResetToken(first.token));
    expect(first.tokenHash).not.toContain(first.token);
  });

  it("bisa dipakai sampai sebelum 30 menit, dan tidak bisa setelah dipakai", () => {
    expect(isResetTokenUsable(stored, at("2026-12-03T10:29:59.000Z"))).toBe(true);
    expect(isResetTokenUsable(stored, at("2026-12-03T10:30:00.000Z"))).toBe(false);
    expect(isResetTokenUsable({ ...stored, usedAt: at("2026-12-03T10:05:00.000Z") }, at("2026-12-03T10:06:00.000Z"))).toBe(false);
  });

  it("jeda kirim ulang 30 detik", () => {
    expect(isInResendCooldown(stored, at("2026-12-03T10:00:29.999Z"))).toBe(true);
    expect(isInResendCooldown(stored, at("2026-12-03T10:00:30.000Z"))).toBe(false);
  });
});

describe("isSessionRevoked", () => {
  const changed = { passwordChangedAt: at("2026-12-03T10:00:05.700Z") };

  it("tidak pernah ganti password: token tidak pernah dicabut", () => {
    expect(isSessionRevoked({ passwordChangedAt: null }, at("2020-01-01T00:00:00.000Z"))).toBe(false);
  });

  it("token yang dibuat di detik sebelum password diganti dicabut", () => {
    expect(isSessionRevoked(changed, at("2026-12-03T10:00:04.000Z"))).toBe(true);
  });

  it("token yang dibuat di detik yang sama atau sesudahnya diterima", () => {
    expect(isSessionRevoked(changed, at("2026-12-03T10:00:05.000Z"))).toBe(false);
    expect(isSessionRevoked(changed, at("2026-12-03T10:01:00.000Z"))).toBe(false);
  });
});
