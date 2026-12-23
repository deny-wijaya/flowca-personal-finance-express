/** Kode error Postgres untuk pelanggaran unique constraint. */
const UNIQUE_VIOLATION = "23505";
/** Kode error Postgres untuk pelanggaran foreign key, misalnya menghapus akun yang masih dipakai transaksi. */
const FOREIGN_KEY_VIOLATION = "23503";

/**
 * true kalau error berasal dari pelanggaran unique constraint (misalnya email atau nama kategori dobel).
 */
export function isUniqueViolation(error: unknown): boolean {
  return hasCode(error, UNIQUE_VIOLATION);
}

/** true kalau error berasal dari pelanggaran foreign key. */
export function isForeignKeyViolation(error: unknown): boolean {
  return hasCode(error, FOREIGN_KEY_VIOLATION);
}

/** Drizzle membungkus error dari driver pg, jadi kode aslinya bisa ada di `error.cause`. */
function hasCode(error: unknown, code: string): boolean {
  const codeOf = (value: unknown) =>
    typeof value === "object" && value !== null && "code" in value ? value.code : undefined;
  const cause = typeof error === "object" && error !== null && "cause" in error ? error.cause : undefined;
  return codeOf(error) === code || codeOf(cause) === code;
}
