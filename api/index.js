// Entry point di Vercel. Vercel menjalankan file di folder api/ sebagai function, dan aplikasi Express
// (sebuah fungsi (req, res)) yang di-export default menerima semua request lewat rewrite di vercel.json.
// File ini JavaScript biasa dan meng-import hasil build (dist/), karena `npm run build` (tsc) dijalankan
// Vercel lebih dulu. Dengan begitu Vercel tidak perlu memahami import berekstensi .ts di src/.
import { loadEnv } from "../dist/config/env.js";
import { bootstrap } from "../dist/di/bootstrap.js";

const { app } = bootstrap(loadEnv());

export default app;
