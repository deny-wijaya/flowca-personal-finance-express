import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, Mailer } from "../domain/mailer.ts";

/**
 * Mengirim email lewat SMTP dengan nodemailer. Di lokal SMTP-nya Mailpit (lihat compose.yaml),
 * jadi email tidak benar-benar keluar dan bisa dibaca di http://localhost:8025.
 */
export class SmtpMailer implements Mailer {
  readonly #transport: Transporter;
  readonly #from: string;
  readonly #onError: (error: unknown) => void;

  constructor(options: { url: string; from: string; onError: (error: unknown) => void }) {
    this.#transport = nodemailer.createTransport(options.url);
    this.#from = options.from;
    this.#onError = options.onError;
  }

  deliver(message: EmailMessage): void {
    // Tidak ditunggu (lihat Mailer). Kalau SMTP mati, request tetap dibalas 202 dan kegagalannya masuk log.
    this.#transport.sendMail({ from: this.#from, ...message }).catch(this.#onError);
  }
}
