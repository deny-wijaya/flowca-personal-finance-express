import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./user.table.ts";

/**
 * Definisi tabel `password_reset_tokens` (API-CONTRACT.md bagian 4.13).
 * `user_id` dijadikan primary key, jadi setiap user paling banyak punya satu token. Meminta link baru
 * menimpa baris lama, sehingga link di email sebelumnya otomatis tidak berlaku.
 * `token_hash` unik dan otomatis ber-index, karena link reset dicari berdasarkan hash token-nya.
 * enableRLS() menutup akses Data API Supabase ke tabel ini (alasannya di transaction.table.ts).
 */
export const passwordResetTokens = pgTable("password_reset_tokens", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
}).enableRLS();
