// SQL test koşucusu: verilen dosyaları TEK transaction içinde sırayla çalıştırır ve HER DURUMDA geri alır.
// Veritabanında kalıcı hiçbir değişiklik bırakmaz.
//   node mssql/test/kos.cjs <dosya.sql> [<dosya2.sql> …]
//   * Dosyalardaki THROW → TEST KALDI (çıkış kodu 1).
//   * Son dosyanın ilk satırı "-- beklenen-hata: <numara> <mesaj başı>" ise: o hata gelirse TEST GEÇTİ,
//     gelmezse ya da başka hata gelirse TEST KALDI. (Procedure'lar XACT_ABORT ile çalışır; hata bekleyen
//     her durum bu yüzden ayrı dosyadır.)
// Bilgiler .env.local'dan. Gerekli paket: mssql (NODE_PATH ile verilebilir).
const fs = require("fs");
const path = require("path");
const sql = require("mssql");

const root = path.join(__dirname, "..", "..");
const files = process.argv.slice(2);
if (!files.length) {
  console.log("Kullanım: node mssql/test/kos.cjs <dosya.sql> [...]");
  process.exit(2);
}
const env = Object.fromEntries(
  fs.readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/).filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const read = (f) => fs.readFileSync(path.resolve(f), "utf8").replace(/^﻿/, "");
const batches = (text) =>
  text.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter((b) => b && !/^(--.*|\/\*[\s\S]*?\*\/|\s)*$/.test(b));

const last = read(files[files.length - 1]);
const m = last.match(/^--\s*beklenen-hata:\s*(\d+)\s*(.*)$/m);
const expected = m && last.trimStart().startsWith("--") ? { number: Number(m[1]), text: m[2].trim() } : null;

(async () => {
  const pool = await sql.connect({
    server: env.MSSQL_SERVER, port: Number(env.MSSQL_PORT), database: env.MSSQL_DATABASE,
    user: env.MSSQL_USER, password: env.MSSQL_PASSWORD,
    options: { encrypt: true, trustServerCertificate: true }, connectionTimeout: 45000, requestTimeout: 120000,
  });
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let failure = null;
  try {
    for (const f of files) {
      for (const b of batches(read(f))) {
        const r = await new sql.Request(tx).batch(b);
        for (const rs of r.recordsets ?? []) if (rs.length) console.log(JSON.stringify(rs));
      }
    }
  } catch (e) {
    failure = e;
  } finally {
    try { await tx.rollback(); } catch { /* bozulmuş transaction zaten geri alındı */ }
  }
  await pool.close();

  if (expected) {
    if (failure && failure.number === expected.number && String(failure.message).startsWith(expected.text)) {
      console.log(`TEST GEÇTİ (beklenen hata geldi: ${failure.number} ${failure.message})`);
      return;
    }
    console.log(failure ? `TEST KALDI: beklenen ${expected.number} "${expected.text}", gelen ${failure.number} ${failure.message}`
                        : `TEST KALDI: beklenen hata ${expected.number} gelmedi`);
    process.exitCode = 1;
    return;
  }
  if (failure) {
    console.log(`TEST KALDI: ${failure.message}`);
    process.exitCode = 1;
  } else {
    console.log("TEST GEÇTİ");
  }
})();
