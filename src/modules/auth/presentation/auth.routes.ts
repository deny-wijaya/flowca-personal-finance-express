import { Router, type RequestHandler } from "express";
import type { AuthController } from "./auth.controller.ts";

/** Middleware yang dipasang app.ts di route tertentu. */
export type AuthRouteGuards = {
  requireAuth: RequestHandler;
  /** Membatasi login gagal per IP (PRD C5), termasuk masuk dengan Google. */
  loginLimit: RequestHandler;
  /** Membatasi permintaan email reset password per IP (API-CONTRACT.md bagian 4.13). */
  passwordResetLimit: RequestHandler;
};

/**
 * Daftar endpoint auth. Router ini dipasang di `${API_PREFIX}/auth` oleh app.ts.
 * Register, login, Google, dan reset password terbuka (user belum punya token); `/me` wajib login.
 */
export function createAuthRouter(controller: AuthController, { requireAuth, loginLimit, passwordResetLimit }: AuthRouteGuards): Router {
  const router = Router();
  router.post("/register", controller.register);
  router.post("/login", loginLimit, controller.login);
  router.post("/google/start", controller.startGoogle);
  router.post("/google", loginLimit, controller.signInWithGoogle);
  router.get("/me", requireAuth, controller.me);
  router.patch("/me", requireAuth, controller.updateMe);
  router.post("/password-reset/request", passwordResetLimit, controller.requestPasswordReset);
  router.post("/password-reset/verify", controller.verifyResetToken);
  router.post("/password-reset/confirm", controller.confirmPasswordReset);
  return router;
}
