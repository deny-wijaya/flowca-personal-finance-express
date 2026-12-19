import { randomUUID } from "node:crypto";
import type { UserRepository } from "../domain/user-repository.ts";
import { EmailAlreadyRegisteredError, type NewUser, type User } from "../domain/user.ts";

/** Repository user di memori. Dipakai oleh unit test dan test HTTP supaya tidak butuh Docker. */
export class InMemoryUserRepository implements UserRepository {
  readonly #rows = new Map<string, User>();

  async findByEmail(email: string): Promise<User | null> {
    return [...this.#rows.values()].find((user) => user.email === email) ?? null;
  }

  async findById(id: string): Promise<User | null> {
    return this.#rows.get(id) ?? null;
  }

  async findByGoogleId(googleId: string): Promise<User | null> {
    return [...this.#rows.values()].find((user) => user.googleId === googleId) ?? null;
  }

  async create(input: NewUser): Promise<User> {
    // Meniru unique constraint di Postgres.
    if (await this.findByEmail(input.email)) throw new EmailAlreadyRegisteredError();
    const user: User = { ...input, googleId: input.googleId ?? null, id: `usr_${randomUUID()}`, createdAt: new Date(), passwordChangedAt: null };
    this.#rows.set(user.id, user);
    return user;
  }

  async updateName(id: string, name: string): Promise<User | null> {
    const user = this.#rows.get(id);
    if (!user) return null;
    const updated = { ...user, name };
    this.#rows.set(id, updated);
    return updated;
  }

  async linkGoogle(id: string, googleId: string, linkedAt: Date): Promise<User | null> {
    const user = this.#rows.get(id);
    if (!user || user.googleId) return null;
    const updated = { ...user, googleId, passwordHash: null, passwordChangedAt: linkedAt };
    this.#rows.set(id, updated);
    return updated;
  }

  async updatePassword(id: string, passwordHash: string, changedAt: Date): Promise<void> {
    const user = this.#rows.get(id);
    if (user) this.#rows.set(id, { ...user, passwordHash, passwordChangedAt: changedAt });
  }
}
