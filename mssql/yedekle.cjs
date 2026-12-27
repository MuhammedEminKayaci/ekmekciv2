// MSSQL veri yedeği: bütün dbo kullanıcı tablolarını JSON olarak backups/mssql-<UTC zaman>/ altına döker.
// manifest.json: tablo başına satır sayısı ve kontrol toplamları (şema değişikliği sonrası karşılaştırma için).
//   node mssql/yedekle.cjs      (bilgiler .env.local; gerekli paket: mssql, NODE_PATH ile verilebilir)
// Yalnızca okur; veritabanında hiçbir şeyi değiştirmez.
const fs = require("fs");
const path = require("path");
const sql = require("mssql");

const root = path.join(__dirname, "..");
const env = Object.fromEntries(
  fs.readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/).filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);

(async () => {
  const pool = await sql.connect({
    server: env.MSSQL_SERVER, port: Number(env.MSSQL_PORT), database: env.MSSQL_DATABASE,
    user: env.MSSQL_USER, password: env.MSSQL_PASSWORD,
    options: { encrypt: true, trustServerCertificate: true }, connectionTimeout: 45000, requestTimeout: 300000,
  });
  const out = path.join(root, "backups", `mssql-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
  fs.mkdirSync(out, { recursive: true });
  const tables = (await pool.request().query(
    "SELECT t.name FROM sys.tables t WHERE t.is_ms_shipped = 0 AND SCHEMA_NAME(t.schema_id) = 'dbo' ORDER BY t.name")).recordset.map((r) => r.name);
  const manifest = { alindi: new Date().toISOString(), veritabani: env.MSSQL_DATABASE, tablolar: {} };
  for (const t of tables) {
    const rows = (await pool.request().query(`SELECT * FROM dbo.[${t.replace(/]/g, "]]")}]`)).recordset;
    fs.writeFileSync(path.join(out, `${t}.json`), JSON.stringify(rows));
    manifest.tablolar[t] = rows.length;
  }
  manifest.kontrol = (await pool.request().query(`SELECT
      SiparisFarki = (SELECT SUM(BalanceDelta) FROM dbo.Orders),
      SiparisNet = (SELECT SUM(NetAmount) FROM dbo.Orders),
      Tahsilat = (SELECT SUM(Collection) FROM dbo.Orders),
      Gider = (SELECT SUM(Amount) FROM dbo.Expenses),
      MusteriBakiyesi = (SELECT SUM(Balance) FROM dbo.vw_CustomerBalances),
      TezgahEkmekParasi = (SELECT SUM(SalesIncome) FROM dbo.CounterDays)`)).recordset[0];
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`Yedek: ${out}`);
  console.log(JSON.stringify(manifest.tablolar));
  console.log(JSON.stringify(manifest.kontrol));
  await pool.close();
})().catch((e) => {
  console.error("HATA:", e.message);
  process.exit(1);
});
