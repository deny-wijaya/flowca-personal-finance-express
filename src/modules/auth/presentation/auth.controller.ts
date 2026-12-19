import type { RequestHandler } from "express";
import { authOf } from "../../../shared/http/middlewares/require-auth.ts";
import { parseRequest } from "../../../shared/http/validate.ts";
import type { GetCurrentUser } from "../application/get-current-user.ts";
import type { SignInWithGoogle, StartGoogleSignIn } from "../application/google-sign-in.ts";
import type { LoginUser } from "../application/login-user.ts";
import type { RequestPasswordReset, ResetPassword, VerifyResetToken } from "../application/password-reset.ts";
import type { RegisterUser } from "../application/register-user.ts";
import type { UpdateProfile } from "../application/update-profile.ts";
import {
  googleSignInBodySchema,
  loginBodySchema,
  passwordResetConfirmBodySchema,
  passwordResetRequestBodySchema,
  passwordResetVerifyBodySchema,
  registerBodySchema,
  toAccessTokenDto,
  toUserDto,
  updateProfileBodySchema,
} from "./auth.schemas.ts";

export type AuthUseCases = {
  registerUser: RegisterUser;
  loginUser: LoginUser;
  getCurrentUser: GetCurrentUser;
  updateProfile: UpdateProfile;
  requestPasswordReset: RequestPasswordReset;
  verifyResetToken: VerifyResetToken;
  resetPassword: ResetPassword;
  startGoogleSignIn: StartGoogleSignIn;
  signInWithGoogle: SignInWithGoogle;
};

/**
 * Controller tipis: validasi bentuk request, panggil use case, bentuk response.
 * Error (400 password lemah, 409 email terdaftar, 401 login gagal) dilempar oleh use case dan diubah
 * menjadi JSON oleh errorHandler, jadi tidak ada try/catch di sini.
 */
export function createAuthController(useCases: AuthUseCases) {
  const register: RequestHandler = async (req, res) => {
    const body = parseRequest(registerBodySchema, req.body);
    const user = await useCases.registerUser.execute(body);
    res.status(201).json({ data: toUserDto(user) });
  };

  const login: RequestHandler = async (req, res) => {
    const body = parseRequest(loginBodySchema, req.body);
    const accessToken = await useCases.loginUser.execute(body);
    res.json({ data: toAccessTokenDto(accessToken) });
  };

  /** Route ini dipasangi requireAuth, jadi `req.auth` sudah berisi id user dari token. */
  const me: RequestHandler = async (req, res) => {
    const user = await useCases.getCurrentUser.execute(authOf(req).userId);
    res.json({ data: toUserDto(user) });
  };

  /** PATCH /auth/me: mengganti nama dari onboarding. Dipasangi requireAuth seperti GET /me. */
  const updateMe: RequestHandler = async (req, res) => {
    const body = parseRequest(updateProfileBodySchema, req.body);
    const user = await useCases.updateProfile.execute(authOf(req).userId, body);
    res.json({ data: toUserDto(user) });
  };

  /** Selalu 202, baik email terdaftar maupun tidak (API-CONTRACT.md bagian 4.13). */
  const requestPasswordReset: RequestHandler = async (req, res) => {
    const body = parseRequest(passwordResetRequestBodySchema, req.body);
    await useCases.requestPasswordReset.execute(body.email);
    res.status(202).end();
  };

  const verifyResetToken: RequestHandler = async (req, res) => {
    const body = parseRequest(passwordResetVerifyBodySchema, req.body);
    const result = await useCases.verifyResetToken.execute(body.token);
    res.json({ data: { email: result.email } });
  };

  const confirmPasswordReset: RequestHandler = async (req, res) => {
    const body = parseRequest(passwordResetConfirmBodySchema, req.body);
    await useCases.resetPassword.execute(body);
    res.status(204).end();
  };

  /** Response berisi nilai sekali pakai, jadi tidak boleh disimpan cache mana pun. */
  const startGoogle: RequestHandler = (_req, res) => {
    const attempt = useCases.startGoogleSignIn.execute();
    res.set("Cache-Control", "no-store").json({
      data: { authorization_url: attempt.authorizationUrl, state: attempt.state, code_verifier: attempt.codeVerifier },
    });
  };

  const signInWithGoogle: RequestHandler = async (req, res) => {
    const body = parseRequest(googleSignInBodySchema, req.body);
    const result = await useCases.signInWithGoogle.execute({ code: body.code, codeVerifier: body.code_verifier });
    res.json({ data: { ...toAccessTokenDto(result), is_new_user: result.isNewUser } });
  };

  return { startGoogle, signInWithGoogle, register, login, me, updateMe, requestPasswordReset, verifyResetToken, confirmPasswordReset };
}

export type AuthController = ReturnType<typeof createAuthController>;
