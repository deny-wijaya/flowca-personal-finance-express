import type { EmailMessage, Mailer } from "../domain/mailer.ts";

/** Mailer untuk test: email tidak dikirim, hanya disimpan supaya test bisa membaca link di dalamnya. */
export class InMemoryMailer implements Mailer {
  readonly sent: EmailMessage[] = [];

  deliver(message: EmailMessage): void {
    this.sent.push(message);
  }

  /** Token dari link reset di email terakhir yang dikirim ke `to`. */
  lastResetToken(to: string): string | undefined {
    const message = this.sent.findLast((email) => email.to === to);
    const link = message?.text.match(/https?:\/\/\S+/)?.[0];
    return link ? (new URL(link).searchParams.get("token") ?? undefined) : undefined;
  }
}
