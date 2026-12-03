import type { EmailMessage } from "../domain/mailer.ts";
import type { User } from "../domain/user.ts";

/** Isi email "Lupa password" yang dikirim RequestPasswordReset. */
export function passwordResetEmail(user: Pick<User, "name" | "email">, link: string): EmailMessage {
  const firstName = user.name.split(" ")[0] ?? user.name;
  const text = [
    `Halo ${firstName},`,
    "",
    `Ada permintaan untuk mengganti password akun Flowca dengan email ${user.email}. Buka link berikut untuk membuat password baru:`,
    "",
    link,
    "",
    "Link ini berlaku 30 menit dan hanya bisa dipakai sekali.",
    "Kalau kamu tidak meminta reset password, abaikan saja email ini. Password kamu tidak berubah.",
    "",
    "Salam,",
    "Flowca",
  ].join("\n");

  const html = `<p>Halo ${escapeHtml(firstName)},</p>
<p>Ada permintaan untuk mengganti password akun Flowca dengan email <strong>${escapeHtml(user.email)}</strong>. Tekan tombol di bawah untuk membuat password baru.</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#FF9EC7;color:#1a1a1a;border:2px solid #1a1a1a;border-radius:12px;font-weight:bold;text-decoration:none">Buat password baru</a></p>
<p>Kalau tombolnya tidak bisa ditekan, salin link ini ke browser:<br><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>
<p>Link ini berlaku 30 menit dan hanya bisa dipakai sekali. Kalau kamu tidak meminta reset password, abaikan saja email ini. Password kamu tidak berubah.</p>
<p>Salam,<br>Flowca</p>`;

  return { to: user.email, subject: "Link untuk membuat password baru Flowca", text, html };
}

/** Nama pengguna diketik sendiri saat Daftar, jadi harus di-escape sebelum masuk ke HTML. */
function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
