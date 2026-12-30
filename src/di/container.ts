import { AuthenticateToken } from "../modules/auth/application/authenticate-token.ts";
import { RequestPasswordReset, ResetPassword, VerifyResetToken } from "../modules/auth/application/password-reset.ts";
import { SignInWithGoogle, StartGoogleSignIn } from "../modules/auth/application/google-sign-in.ts";
import type { GoogleIdentityProvider } from "../modules/auth/domain/google-sign-in.ts";
import type { Mailer } from "../modules/auth/domain/mailer.ts";
import type { PasswordResetTokenRepository } from "../modules/auth/domain/password-reset-token-repository.ts";
import { GetCurrentUser } from "../modules/auth/application/get-current-user.ts";
import { LoginUser } from "../modules/auth/application/login-user.ts";
import { RegisterUser } from "../modules/auth/application/register-user.ts";
import { UpdateProfile } from "../modules/auth/application/update-profile.ts";
import type { PasswordHasher } from "../modules/auth/domain/password-hasher.ts";
import type { TokenIssuer } from "../modules/auth/domain/token-issuer.ts";
import type { TokenVerifier } from "../modules/auth/domain/token-verifier.ts";
import type { UserRepository } from "../modules/auth/domain/user-repository.ts";
import { Argon2PasswordHasher } from "../modules/auth/infrastructure/argon2-password-hasher.ts";
import { GoogleOAuthClient } from "../modules/auth/infrastructure/google-oauth-client.ts";
import { JoseTokenIssuer } from "../modules/auth/infrastructure/jose-token-issuer.ts";
import { JoseTokenVerifier } from "../modules/auth/infrastructure/jose-token-verifier.ts";
import { PostgresPasswordResetTokenRepository } from "../modules/auth/infrastructure/postgres-password-reset-token-repository.ts";
import { PostgresUserRepository } from "../modules/auth/infrastructure/postgres-user-repository.ts";
import { SmtpMailer } from "../modules/auth/infrastructure/smtp-mailer.ts";
import { createAuthController } from "../modules/auth/presentation/auth.controller.ts";
import { systemClock, type Clock } from "../modules/transaction/application/clock.ts";
import { BulkDeleteTransactions, BulkUpdateTransactions } from "../modules/transaction/application/bulk-transactions.ts";
import { CreateAccount } from "../modules/transaction/application/create-account.ts";
import { DeleteAccount } from "../modules/transaction/application/delete-account.ts";
import { DeleteBudget } from "../modules/transaction/application/delete-budget.ts";
import { DeleteCategory } from "../modules/transaction/application/delete-category.ts";
import { RenameCategory } from "../modules/transaction/application/rename-category.ts";
import { UpdateAccount } from "../modules/transaction/application/update-account.ts";
import { ListBudgets } from "../modules/transaction/application/list-budgets.ts";
import { SetBudget } from "../modules/transaction/application/set-budget.ts";
import { CreateCategory } from "../modules/transaction/application/create-category.ts";
import { CreateTransaction } from "../modules/transaction/application/create-transaction.ts";
import { DeleteTransaction } from "../modules/transaction/application/delete-transaction.ts";
import { ListAccounts } from "../modules/transaction/application/list-accounts.ts";
import { ListCategories } from "../modules/transaction/application/list-categories.ts";
import { GetSummary } from "../modules/transaction/application/get-summary.ts";
import { GetTransaction } from "../modules/transaction/application/get-transaction.ts";
import { ListTransactions } from "../modules/transaction/application/list-transactions.ts";
import { UpdateTransaction } from "../modules/transaction/application/update-transaction.ts";
import type { AccountRepository } from "../modules/transaction/domain/account-repository.ts";
import type { BudgetRepository } from "../modules/transaction/domain/budget-repository.ts";
import type { CategoryRepository } from "../modules/transaction/domain/category-repository.ts";
import type { TransactionRepository } from "../modules/transaction/domain/transaction-repository.ts";
import { PostgresAccountRepository } from "../modules/transaction/infrastructure/postgres-account-repository.ts";
import { PostgresBudgetRepository } from "../modules/transaction/infrastructure/postgres-budget-repository.ts";
import { PostgresCategoryRepository } from "../modules/transaction/infrastructure/postgres-category-repository.ts";
import { PostgresTransactionRepository } from "../modules/transaction/infrastructure/postgres-transaction-repository.ts";
import { createAccountController } from "../modules/transaction/presentation/account.controller.ts";
import { createBudgetController } from "../modules/transaction/presentation/budget.controller.ts";
import { createCategoryController } from "../modules/transaction/presentation/category.controller.ts";
import { createTransactionController } from "../modules/transaction/presentation/transaction.controller.ts";
import { createDatabase } from "../shared/database/database.ts";
import Anthropic from "@anthropic-ai/sdk";
import { ParseQuickEntry } from "../modules/quick-entry/application/parse-quick-entry.ts";
import { ReadReceipt } from "../modules/quick-entry/application/read-receipt.ts";
import type { AiUsageLimiter, QuickEntryInterpreter } from "../modules/quick-entry/domain/quick-entry.ts";
import type { ReceiptInterpreter } from "../modules/quick-entry/domain/receipt.ts";
import { ClaudeQuickEntryInterpreter } from "../modules/quick-entry/infrastructure/claude-quick-entry-interpreter.ts";
import { ClaudeReceiptInterpreter } from "../modules/quick-entry/infrastructure/claude-receipt-interpreter.ts";
import { InMemoryAiUsageLimiter } from "../modules/quick-entry/infrastructure/in-memory-ai-usage-limiter.ts";
import { RuleBasedQuickEntryInterpreter } from "../modules/quick-entry/infrastructure/rule-based-quick-entry-interpreter.ts";
import { createQuickEntryController } from "../modules/quick-entry/presentation/quick-entry.controller.ts";

/**
 * Composition root: satu-satunya tempat yang merakit object konkret
 * (repository -> use case -> controller). Layer lain hanya menerima dependency lewat constructor.
 * Test bisa memberi repository, hasher, dan clock sendiri lewat `overrides`. Kalau semua repository
 * diberikan, container tidak membuka koneksi database sama sekali, jadi test HTTP tidak butuh Docker.
 */
export type ContainerOverrides = {
  /** Wajib diisi kalau ada repository yang tidak diberikan lewat overrides. */
  databaseUrl?: string;
  /** Dipanggil saat koneksi idle di pool diputus Postgres (lihat createDatabase). main.ts mengisinya dengan logger. */
  onDatabaseError?: (error: Error) => void;
  transactionRepository?: TransactionRepository;
  categoryRepository?: CategoryRepository;
  accountRepository?: AccountRepository;
  budgetRepository?: BudgetRepository;
  userRepository?: UserRepository;
  passwordResetTokenRepository?: PasswordResetTokenRepository;
  passwordHasher?: PasswordHasher;
  /** Wajib diisi kalau `tokenIssuer` atau `tokenVerifier` tidak diberikan. */
  jwtSecret?: string;
  /** Masa berlaku access token dalam detik. Bawaannya 1 hari. */
  jwtExpiresIn?: number;
  tokenIssuer?: TokenIssuer;
  tokenVerifier?: TokenVerifier;
  clock?: Clock;
  /** Pengirim email. Kalau tidak diberikan, dibuat SmtpMailer dari `smtpUrl`. */
  mailer?: Mailer;
  /** Wajib diisi kalau `mailer` tidak diberikan, contohnya smtp://localhost:1025 (Mailpit). */
  smtpUrl?: string;
  /** Pengirim email, contohnya "Flowca <no-reply@flowca.local>". */
  mailFrom?: string;
  /** Dipanggil saat email gagal dikirim. main.ts mengisinya dengan logger. */
  onMailError?: (error: unknown) => void;
  /** Alamat frontend untuk link di email reset password. Bawaannya http://localhost:3200. */
  appUrl?: string;
  /**
   * Masuk dengan Google. Kalau tidak diberikan, dibuat GoogleOAuthClient dari `googleClientId` dan
   * `googleClientSecret`. Kalau keduanya kosong, nilainya null dan endpoint-nya membalas 503 GOOGLE_UNAVAILABLE.
   */
  google?: GoogleIdentityProvider | null;
  googleClientId?: string;
  googleClientSecret?: string;
  /** Dipanggil saat Google tidak bisa dihubungi atau kredensialnya salah. main.ts mengisinya dengan logger. */
  onGoogleError?: (error: unknown) => void;
  /**
   * Interpreter AI Catat cepat. Kalau tidak diberikan, dibuat ClaudeQuickEntryInterpreter dari
   * `anthropicApiKey`. Kalau key-nya juga kosong, Catat cepat hanya memakai regex (null).
   */
  quickEntryAi?: QuickEntryInterpreter | null;
  /** Key Claude API. Kosong berarti Catat cepat memakai regex saja, tanpa biaya. */
  anthropicApiKey?: string;
  /** Model untuk Catat cepat. Bawaannya claude-haiku-5-5. */
  quickEntryModel?: string;
  /** Batas panggilan AI per user per hari. Bawaannya 100. */
  quickEntryDailyLimit?: number;
  aiUsageLimiter?: AiUsageLimiter;
  /**
   * Interpreter AI foto nota. Kalau tidak diberikan, dibuat ClaudeReceiptInterpreter dari `anthropicApiKey`.
   * Kalau key-nya juga kosong, nilainya null dan POST /quick-entries/receipt membalas 503 AI_UNAVAILABLE.
   */
  receiptAi?: ReceiptInterpreter | null;
  /** Batas foto nota per user per hari. Bawaannya 20. */
  receiptDailyLimit?: number;
  receiptUsageLimiter?: AiUsageLimiter;
  /** Dipanggil saat Claude error dan Catat cepat memakai regex. main.ts mengisinya dengan logger. */
  onAiError?: (error: unknown) => void;
};

export function createContainer(overrides: ContainerOverrides = {}) {
  const clock = overrides.clock ?? systemClock;
  const needsDatabase =
    !overrides.transactionRepository ||
    !overrides.categoryRepository ||
    !overrides.accountRepository ||
    !overrides.budgetRepository ||
    !overrides.userRepository ||
    !overrides.passwordResetTokenRepository;
  const database = needsDatabase ? openDatabase(overrides.databaseUrl, overrides.onDatabaseError) : undefined;
  const transactionRepository =
    overrides.transactionRepository ?? new PostgresTransactionRepository(database!.db);
  const categoryRepository = overrides.categoryRepository ?? new PostgresCategoryRepository(database!.db);
  const accountRepository = overrides.accountRepository ?? new PostgresAccountRepository(database!.db);
  const budgetRepository = overrides.budgetRepository ?? new PostgresBudgetRepository(database!.db);
  const userRepository = overrides.userRepository ?? new PostgresUserRepository(database!.db);
  const passwordResetTokenRepository =
    overrides.passwordResetTokenRepository ?? new PostgresPasswordResetTokenRepository(database!.db);
  const passwordHasher = overrides.passwordHasher ?? new Argon2PasswordHasher();
  const mailer = overrides.mailer ?? createMailer(overrides);
  const appUrl = overrides.appUrl ?? "http://localhost:3200";
  const tokenIssuer = overrides.tokenIssuer ?? createTokenIssuer(overrides);
  const tokenVerifier = overrides.tokenVerifier ?? new JoseTokenVerifier({ secret: requireJwtSecret(overrides) });

  const google = overrides.google !== undefined ? overrides.google : createGoogle(overrides, appUrl);

  const transactionController = createTransactionController({
    listTransactions: new ListTransactions(transactionRepository),
    createTransaction: new CreateTransaction(transactionRepository, categoryRepository, accountRepository, clock),
    updateTransaction: new UpdateTransaction(transactionRepository, categoryRepository, accountRepository, clock),
    deleteTransaction: new DeleteTransaction(transactionRepository),
    getTransaction: new GetTransaction(transactionRepository),
    getSummary: new GetSummary(transactionRepository),
    bulkDeleteTransactions: new BulkDeleteTransactions(transactionRepository),
    bulkUpdateTransactions: new BulkUpdateTransactions(transactionRepository, categoryRepository, accountRepository),
  });

  const categoryController = createCategoryController({
    listCategories: new ListCategories(categoryRepository),
    createCategory: new CreateCategory(categoryRepository),
    renameCategory: new RenameCategory(categoryRepository),
    deleteCategory: new DeleteCategory(categoryRepository),
  });

  const accountController = createAccountController({
    listAccounts: new ListAccounts(accountRepository),
    createAccount: new CreateAccount(accountRepository),
    updateAccount: new UpdateAccount(accountRepository),
    deleteAccount: new DeleteAccount(accountRepository),
  });

  const budgetController = createBudgetController({
    listBudgets: new ListBudgets(budgetRepository),
    setBudget: new SetBudget(budgetRepository, categoryRepository),
    deleteBudget: new DeleteBudget(budgetRepository),
  });

  const authController = createAuthController({
    registerUser: new RegisterUser(userRepository, passwordHasher),
    loginUser: new LoginUser(userRepository, passwordHasher, tokenIssuer),
    getCurrentUser: new GetCurrentUser(userRepository),
    updateProfile: new UpdateProfile(userRepository),
    requestPasswordReset: new RequestPasswordReset(userRepository, passwordResetTokenRepository, mailer, clock, appUrl),
    verifyResetToken: new VerifyResetToken(userRepository, passwordResetTokenRepository, clock),
    resetPassword: new ResetPassword(userRepository, passwordResetTokenRepository, passwordHasher, clock),
    startGoogleSignIn: new StartGoogleSignIn(google),
    signInWithGoogle: new SignInWithGoogle(google, userRepository, tokenIssuer, clock),
  });
  const authenticateToken = new AuthenticateToken(tokenVerifier, userRepository);

  const quickEntryController = createQuickEntryController({
    parseQuickEntry: new ParseQuickEntry({
      ai: overrides.quickEntryAi !== undefined ? overrides.quickEntryAi : createQuickEntryAi(overrides),
      rule: new RuleBasedQuickEntryInterpreter(),
      limiter: overrides.aiUsageLimiter ?? new InMemoryAiUsageLimiter(overrides.quickEntryDailyLimit ?? 100),
      categories: categoryRepository,
      accounts: accountRepository,
      clock,
      onAiError: overrides.onAiError ?? ((error) => console.error("Claude gagal, Catat cepat memakai regex", error)),
    }),
    readReceipt: new ReadReceipt({
      ai: overrides.receiptAi !== undefined ? overrides.receiptAi : createReceiptAi(overrides),
      limiter: overrides.receiptUsageLimiter ?? new InMemoryAiUsageLimiter(overrides.receiptDailyLimit ?? 20),
      categories: categoryRepository,
      accounts: accountRepository,
      clock,
      onAiError: overrides.onAiError ?? ((error) => console.error("Claude gagal membaca foto nota", error)),
    }),
  });

  // Satu pool dipakai bersama oleh semua repository Postgres, dan ditutup sekali saat shutdown.
  const close = database ? database.close : async () => {};

  // authenticateToken dipakai app.ts untuk membuat middleware requireAuth.
  return {
    transactionController,
    categoryController,
    accountController,
    budgetController,
    authController,
    quickEntryController,
    authenticateToken,
    close,
  };
}

function createQuickEntryAi({ anthropicApiKey, quickEntryModel }: ContainerOverrides): QuickEntryInterpreter | null {
  if (!anthropicApiKey) return null;
  // Timeout 10 detik dan 1 kali retry: user sedang menunggu di layar Catat cepat, jadi lebih baik
  // cepat jatuh ke regex daripada menunggu lama.
  const client = new Anthropic({ apiKey: anthropicApiKey, timeout: 10_000, maxRetries: 1 });
  return new ClaudeQuickEntryInterpreter({ client, model: quickEntryModel ?? "claude-haiku-5-5" });
}

function createReceiptAi({ anthropicApiKey, quickEntryModel }: ContainerOverrides): ReceiptInterpreter | null {
  if (!anthropicApiKey) return null;
  // Timeout lebih longgar dari Catat cepat teks (20 detik): upload dan pembacaan gambar lebih lama,
  // dan user memang sedang menunggu bubble "Membaca nota…".
  const client = new Anthropic({ apiKey: anthropicApiKey, timeout: 20_000, maxRetries: 1 });
  return new ClaudeReceiptInterpreter({ client, model: quickEntryModel ?? "claude-haiku-5-5" });
}

function createGoogle({ googleClientId, googleClientSecret, onGoogleError }: ContainerOverrides, appUrl: string): GoogleIdentityProvider | null {
  if (!googleClientId || !googleClientSecret) return null;
  return new GoogleOAuthClient({
    clientId: googleClientId,
    clientSecret: googleClientSecret,
    redirectUri: new URL("/auth/callback", appUrl).toString(),
    onError: onGoogleError ?? ((error) => console.error("Masuk dengan Google gagal", error)),
  });
}

function createTokenIssuer(overrides: ContainerOverrides): TokenIssuer {
  return new JoseTokenIssuer({ secret: requireJwtSecret(overrides), expiresIn: overrides.jwtExpiresIn ?? 86_400 });
}

function createMailer({ smtpUrl, mailFrom, onMailError }: ContainerOverrides): Mailer {
  if (!smtpUrl) throw new Error("createContainer butuh smtpUrl kalau mailer tidak diberikan");
  return new SmtpMailer({
    url: smtpUrl,
    from: mailFrom ?? "Flowca <no-reply@flowca.local>",
    onError: onMailError ?? ((error) => console.error("Email gagal dikirim", error)),
  });
}

function requireJwtSecret({ jwtSecret }: ContainerOverrides): string {
  if (!jwtSecret) throw new Error("createContainer butuh jwtSecret kalau tokenIssuer atau tokenVerifier tidak diberikan");
  return jwtSecret;
}

function openDatabase(databaseUrl: string | undefined, onError: ((error: Error) => void) | undefined) {
  if (!databaseUrl) {
    throw new Error("createContainer butuh databaseUrl kalau ada repository yang tidak diberikan lewat overrides");
  }
  return createDatabase(databaseUrl, onError);
}

export type Container = ReturnType<typeof createContainer>;
