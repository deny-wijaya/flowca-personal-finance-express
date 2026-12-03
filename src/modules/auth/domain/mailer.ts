/** Email yang dikirim aplikasi, misalnya link reset password. */
export type EmailMessage = {
  to: string;
  subject: string;
  /** Isi versi teks biasa, untuk aplikasi email yang tidak menampilkan HTML. */
  text: string;
  html: string;
};

/**
 * Port pengirim email. Implementasinya SMTP (Mailpit di lokal) atau in-memory di test.
 *
 * `deliver` sengaja tidak mengembalikan Promise: email dikirim di belakang dan request langsung dibalas.
 * Kalau use case menunggu SMTP selesai, request untuk email terdaftar jadi lebih lambat daripada email
 * yang tidak terdaftar, dan penyerang bisa menebak email mana yang terdaftar dari waktu responsnya.
 * Kegagalan kirim dicatat ke log oleh implementasinya.
 */
export interface Mailer {
  deliver(message: EmailMessage): void;
}
