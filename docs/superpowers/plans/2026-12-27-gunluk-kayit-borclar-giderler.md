# Günlük kayıt, Borçlar, Giderler düzeni — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tezgaha hamur (kg) ve ekmek sayımı, ana sayfaya doğru "bugün satılan ekmek", yeni Borçlar sayfası (ve müşteri kartından ödeme/borç), yeniden düzenlenmiş Giderler, ardından unslop taraması — canlıda.

**Architecture:** Veri ve hesaplar MSSQL'de (yeni kolon + procedure + view, `mssql/06_*.sql`); uygulama bunları `src/lib/reports.ts` (okuma) ve `src/lib/actions.ts` (yazma) üzerinden kullanır; sayfalar mevcut bileşen ve token dilini (yazı ölçeği `text-*`, `neu`, `shadow-pop`) kullanır. Test: SQL senaryoları geri alınan transaction içinde (`mssql/test/`), uygulama için tür denetimi + canlı/yerel HTTP duman testi.

**Tech Stack:** Next.js 16.4 (App Router, Server Actions, cacheComponents), React 19, Tailwind 4, MSSQL 2017 (`mssql` paketi), IIS + iisnode yayını (`deploy/`).

**Spec:** `docs/superpowers/specs/2026-12-27-gunluk-kayit-borclar-giderler-design.md`

## Global Constraints

- Tipler yalnız: int, varchar, nvarchar, smalldatetime, decimal (bayrak: bit). İlişkiler int FK. Yazma yalnız procedure ile; her yazan procedure `@UserId` alır ve `EXEC dbo.sp_Auth_Begin @UserId` + gerekiyorsa `EXEC dbo.sp_Lock_Assert @Date` çalıştırır; hatalar `THROW 5000x, N'Türkçe mesaj', 1`.
- Her şema değişikliğinden önce yedek (Task 1 aracı); şema dosyası önce kuru denemede, sonra kalıcı.
- Bakiyeler, gider toplamları, geçmiş kayıtlar **bir kuruş bile değişmez** (Task 2 doğrulaması).
- Borçlar listesi = bakiyesi negatif **ve** (`BuysProducts = 0` **veya** en az bir cari hareketi olan) müşteriler. Peşin ödemiş ekmek müşterileri girmez (bugün: PAZARCI ÜMİT −945, Floraya Et Lokantası −300 → listede YOK).
- Ekmek sayısı: dağıtım = o gün `IsBread` türündeki ürünlerin `DeliveredQty − ReturnedQty`; tezgah = `BreadsIn − BreadsLeft`; `CounterSales` sayılmaz.
- Önceki dönem: bitmemiş dönemde aynı gün sayısı (1–27 Ara ↔ 1–27 Kas), bitmişte tam dönem.
- Arayüz: yazı ölçeği tokenları (`text-caption` … `text-hero`), keyfi `text-[..]` yok; açılış animasyonu yok; cümle düzeni; telefonda alt menü 8 öğe sığmalı.
- Kayıt kutuları: kendi metninden kaydet, istekleri sırayla gönder, başarısızsa kırmızı + yeniden dene, kutudayken sunucu değeri üstüne yazmaz (Siparişler'deki `LineRow` deseni).
- Yeni tabloya/kolona dokunulursa `EXEC dbo.sp_Admin_BuildAuditTriggers` yeniden çalıştırılır (değişiklik kaydı yeni kolonu da yazsın).

## Review Focus

- **Kalan > gelen ekmek** girilirse: kayıt reddedilir, kutu kırmızı kalır, anlaşılır mesaj. → Task 2 `06_kalan_fazla.test.sql`, Task 4 istemci kontrolü.
- **Gün kaydı hiç yokken** (sabah ilk açılış) Tezgah ve ana sayfa sıfırları gösterir, hata vermez. → Task 2 testi `BosGunOzeti`.
- **Virgüllü giriş** ("180,5" kg; "1.250" ekmek değil adet tamsayı) doğru okunur. → Task 4'te `parseAmount` ile; kg ondalık, adet tamsayı.
- **Önceki dönemde hiç gider yokken** fark sütunu "—" gösterir, sıfıra bölme/NaN yok. → Task 2 testi `GiderRaporuOncekiBos`.
- **Geçmiş (kilitli) haftada** hamur/sayım, ödeme silme reddedilir. → Task 2 `06_kilit.test.sql`; Task 6 kilitli satırda sil düğmesi göstermez.

---

### Task 1: Test koşucusu ve MSSQL yedek aracı

**Files:**
- Create: `mssql/test/kos.cjs` — bir SQL test dosyasını TEK transaction içinde çalıştırır, sonuç kümelerini basar, **her durumda geri alır**; dosyadaki `THROW` = test başarısız (çıkış kodu 1).
- Create: `mssql/yedekle.cjs` — bütün `dbo` kullanıcı tablolarını `backups/mssql-<UTC zaman>/<Tablo>.json` olarak döker + `manifest.json` (satır sayıları, `SUM(BalanceDelta)`, `SUM(Amount)` Expenses, `vw_CustomerBalances` toplamı).
- Modify: `mssql/test/senaryo.sql` — yalnız `kos.cjs` ile çalışacak şekilde başa not.

**Interfaces:**
- Produces: `node mssql/test/kos.cjs <dosya.sql> [<dosya2.sql> …]` → dosyaları aynı transaction içinde sırayla çalıştırır (`GO` ile batch'lere böler); çıktı `TEST GEÇTİ` / `TEST KALDI: <mesaj>`. Son dosyanın ilk satırı `-- beklenen-hata: <numara> <mesaj başı>` ise o hata gelirse GEÇTİ, gelmezse KALDI (procedure'lar `XACT_ABORT` ile çalıştığından hata bekleyen her durum ayrı dosyadır); `node mssql/yedekle.cjs` → `Yedek: backups/mssql-…` + manifest.
- Her ikisi `.env.local` okur, `connectionTimeout: 45000`, `requestTimeout: 120000`; paketler `NODE_PATH` ile (scratchpad `pgtest/node_modules`) — betik başındaki yorumda yazılı.

- [ ] **Step 1:** `mssql/test/ornek-kaldi.sql` yaz: `THROW 50099, N'bilerek kaldı', 1;`, `ornek-gecti.sql`: `SELECT 1 AS ok;`, `ornek-beklenen.sql`: ilk satır `-- beklenen-hata: 50099 bilerek`, sonra aynı THROW.
- [ ] **Step 2:** `kos.cjs` olmadan çalıştır → "Cannot find module" (beklenen).
- [ ] **Step 3:** `kos.cjs`'i yaz (transaction aç, dosyayı tek batch çalıştır, hata → `TEST KALDI`, her durumda `rollback`, doomed transaction'da rollback hatasını yut).
- [ ] **Step 4:** Üçünü çalıştır → `ornek-gecti` → `TEST GEÇTİ`; `ornek-kaldi` → `TEST KALDI: bilerek kaldı` (exit 1); `ornek-beklenen` → `TEST GEÇTİ`. Sonra örnek dosyaları sil.
- [ ] **Step 5:** `yedekle.cjs`'i yaz ve çalıştır → `backups/mssql-…` oluşur, manifest'te Orders/OrderLines/Expenses/Customers satır sayıları > 0.
- [ ] **Step 6:** Commit: `git add mssql/test/kos.cjs mssql/yedekle.cjs mssql/test/senaryo.sql && git commit -m "Test koşucusu ve MSSQL yedek aracı"`

### Task 2: Şema 06 — hamur, gün özeti, borçlar, gider raporu

**Files:**
- Create: `mssql/06_gunluk_borc_gider.sql`
- Create: `mssql/test/06_gunluk_borc_gider.test.sql`, `mssql/test/06_kalan_fazla.test.sql`, `mssql/test/06_kilit.test.sql`
- Modify: `mssql/kur.cjs` — dosya listesine `06_gunluk_borc_gider.sql` (yeni kurulumlar için).

**Interfaces:**
- Produces (SQL):
  - `dbo.CounterDays.DoughKg decimal(8,2) NULL`, `CONSTRAINT CK_CounterDays_Dough CHECK (DoughKg IS NULL OR (DoughKg >= 0 AND DoughKg < 100000))`
  - `dbo.sp_CounterDay_SaveCounts @UserId int, @Date smalldatetime, @DoughKg decimal(8,2) = NULL, @BreadsIn int, @BreadsLeft int` — yoksa satır açar (`SalesIncome` 0, `BreadPrice` ayardan), varsa yalnız bu üç alanı + `UpdatedAt/By` günceller. `@BreadsLeft > @BreadsIn` → `THROW 50001, N'Kalan ekmek gelenden fazla olamaz.'`; negatif → `THROW 50001, N'Girilen değer izin verilen aralığın dışında.'`.
  - `dbo.sp_Day_Summary @Date smalldatetime` → tek satır: `RouteBreadSold int, CounterBreadsIn int, CounterBreadsLeft int, CounterBreadSold int, TotalBreadSold int, DoughKg decimal(8,2) NULL` (gün kaydı yoksa sayaçlar 0, DoughKg NULL).
  - `dbo.vw_CustomerPayables` → `CustomerId, Name, Debt decimal(14,2)` (pozitif), `LastMoveDate smalldatetime NULL` — Global Constraints'teki kural.
  - `dbo.sp_Report_Expenses @From smalldatetime, @To smalldatetime` → 3 sonuç kümesi, **yalnız `ExpenseKindId = 1`**:
    1. `Total decimal(14,2), PrevTotal decimal(14,2), PrevFrom smalldatetime, PrevTo smalldatetime`
    2. türe göre: `ExpenseCategoryId int NULL, CategoryName nvarchar(40) NULL, Amount, PrevAmount` (Amount desc)
    3. yere göre: `PlaceCode varchar(20), PlaceName nvarchar(60)` (dağıtıcı adı ya da Genel/Tezgah), `Amount`
    Önceki dönem: `@To < bugün` ise `[@From − (gün sayısı), @From − 1]` tam dönem; dönem bugünü içeriyorsa önceki dönemin başından aynı gün sayısı. Ay dönemleri ay başına hizalı (`DATEADD(month, -1, @From)`).
  - Dosya sonunda `EXEC dbo.sp_Admin_BuildAuditTriggers;`

- [ ] **Step 1: Failing test yaz** — `06_gunluk_borc_gider.test.sql`, kendi test verisini kurar (`Settings LockPastWeeks=0` yalnız test içinde değil! — kilit testinde `1`): her assertion `IF <koşul değil> THROW 50090, N'<TestAdı>: beklenen …', 1;`
  - `SayimKaydi`: bugün için `sp_CounterDay_SaveCounts @DoughKg=180.5, @BreadsIn=400, @BreadsLeft=35` → `sp_Day_Summary` `CounterBreadSold = 365`, `DoughKg = 180.50`; aynı gün `SalesIncome` önceki değerini korur.
  - `KalanGelendenFazla` → ayrı dosya `mssql/test/06_kalan_fazla.test.sql`, ilk satır `-- beklenen-hata: 50001 Kalan ekmek gelenden fazla`; içinde test kullanıcısı + `sp_CounterDay_SaveCounts @BreadsIn=10, @BreadsLeft=11`.
  - `BosGunOzeti`: kayıt olmayan bir gün (`'20300101'`) → `TotalBreadSold = 0`, `DoughKg IS NULL`.
  - `DagitimEkmekSayisi`: test günü için bir ekmek ürünü (IsBread=1) satırı 50 verilen/5 iade + bir yağ ürünü (IsBread=0) 3 verilen → `RouteBreadSold = 45`.
  - `BorcListesi`: (a) `BuysProducts=1`, cari hareketi yok, bakiye −300 → listede YOK; (b) `BuysProducts=0`, `sp_Expense_Add` Gider+Cariye 1000 → `Debt = 1000`; ödeme 400 → `Debt = 600`; `vw_CustomerBalances` ile `−Debt` eşit.
  - `GiderRaporu`: Kasım'da Mazot 7900, Aralık 1–(bugün) Mazot 8400 + bir Cari ödeme 5000 → küme 1 `Total` 5000'i İÇERMEZ; küme 2'de Mazot `Amount 8400, PrevAmount 7900`.
  - `GiderRaporuOncekiBos`: önceki dönemi boş bir aralık → `PrevTotal = 0`, hata yok.
  - `KilitliHaftaSayim` → ayrı dosya `mssql/test/06_kilit.test.sql`, ilk satır `-- beklenen-hata: 50010 Geçmiş haftaların`; `LockPastWeeks=1`, 14 gün önceki bir gün için `sp_CounterDay_SaveCounts`.
  - `DegismeyenToplamlar`: test başında ve sonunda (test verisi hariç tutulup) `SUM(BalanceDelta)` gerçek veride aynı — şemanın veriyi değiştirmediğini gösterir.
- [ ] **Step 2:** `node mssql/test/kos.cjs mssql/test/06_gunluk_borc_gider.test.sql` → `TEST KALDI` (procedure'lar yok).
- [ ] **Step 3:** `06_gunluk_borc_gider.sql`'i yaz (Interfaces'teki imzalar; `CREATE OR ALTER`; kolon `IF COL_LENGTH(...) IS NULL ALTER TABLE ... ADD`).
- [ ] **Step 4:** Şema + test birlikte geri alınan transaction'da: `kos.cjs mssql/06_gunluk_borc_gider.sql mssql/test/06_gunluk_borc_gider.test.sql`, aynı şekilde `06_kalan_fazla.test.sql` ve `06_kilit.test.sql` → üçü de `TEST GEÇTİ`.
- [ ] **Step 5:** `node mssql/yedekle.cjs` (gerçek yedek), sonra `node mssql/calistir.cjs mssql/06_gunluk_borc_gider.sql` (kalıcı), sonra testi tek başına yeniden koştur → `TEST GEÇTİ`; yedek manifest toplamları ile canlı toplamlar aynı.
- [ ] **Step 6:** Commit.

### Task 3: Sunucu katmanı — okuma ve yazma fonksiyonları

**Files:**
- Modify: `src/lib/reports.ts`, `src/lib/actions.ts`

**Interfaces:**
- Consumes: Task 2 procedure/view adları.
- Produces:
  - `getDaySummary(date: string): Promise<DaySummary>`; `type DaySummary = { routeBreadSold: number; counterBreadsIn: number; counterBreadsLeft: number; counterBreadSold: number; totalBreadSold: number; doughKg: number | null }`
  - `getPayables(): Promise<Payable[]>`; `type Payable = { customerId: number; name: string; debt: number; lastMoveDate: string | null }`
  - `getPayableMoves(limit = 50): Promise<PayableMove[]>`; `type PayableMove = { expenseId: number; date: string; customerId: number; customerName: string; kind: "borc" | "odeme"; amount: number; description: string | null; locked: boolean }` (kaynak `vw_ExpenseDetails`, cari hareketleri, yeni üstte; `locked` = `dbo.fn_IsLocked(EntryDate)`)
  - `getExpenseReport(from: string, to: string): Promise<ExpenseReport>`; `type ExpenseReport = { total: number; prevTotal: number; prevFrom: string; prevTo: string; byCategory: Array<{ categoryId: number | null; name: string; amount: number; prevAmount: number }>; byPlace: Array<{ code: string; name: string; amount: number }> }`
  - `saveCounterCounts(date: string, input: { doughKg: number | null; breadsIn: number; breadsLeft: number }): Promise<ActionResult>` — doğrulama: `isISODate`, doughKg `null` ya da 0–99999.99 (kuruşa yuvarla), adetler tamsayı 0–100000; sonra `refresh()`.
  - `payCustomer(customerId: number, amount: number, description: string | null, date: string): Promise<ActionResult>` → `sp_Expense_Add` (`ExpensePlaceId 1`, `ExpenseKindId 2`, `PaymentMethodId 1`).
  - `writeCustomerDebt(customerId: number, amount: number, category: string | null, description: string | null, date: string): Promise<ActionResult>` → `sp_Expense_Add` (`ExpensePlaceId 1`, `ExpenseKindId 1`, `PaymentMethodId 2`, kategori adı → id, `addExpense`'teki aynı çözümleme).
- [ ] **Step 1:** Fonksiyonları yaz (mevcut `run()` / `proc()` / `query()` desenleri).
- [ ] **Step 2:** `npx tsc --noEmit` ve `npx eslint src` → temiz.
- [ ] **Step 3:** Commit.

### Task 4: Tezgah sayfası — Hamur · Ekmek · Para

**Files:**
- Modify: `src/app/(app)/tezgah/page.tsx` (özet + gün kaydını oku, `getDaySummary`), `src/app/(app)/tezgah/counter-view.tsx`, `src/app/(app)/tezgah/counter-export.ts`
- Create: `src/app/(app)/tezgah/day-counts.tsx` — "Hamur" ve "Ekmek" kartları (istemci bileşeni).

**Interfaces:**
- Consumes: `getDaySummary`, `saveCounterCounts`.
- Produces: `<DayCounts day locked summary={DaySummary} />`; `CounterReport` tipine `doughKg: number | null; breadsIn: number; breadsLeft: number; routeBreadSold: number` eklenir.
- Yerleşim spec §2: üstte iki kart yan yana (telefonda alt alta): **Hamur** (tek kutu, birim "kg", ondalık); **Ekmek** (Tezgaha gelen, Kalan — tamsayı kutular; altında "Tezgahta satılan N", "Dağıtımda satılan N", büyük satır "Bugün toplam satılan N ekmek"); altta mevcut para bölümü (ekmek parası + ek ürün fişi) "Para" başlığıyla.
- Kutular: Global Constraints'teki kayıt kuralı; üç kutu tek `saveCounterCounts` çağrısıyla kaydedilir (kutudan çıkınca, değer değiştiyse). Kalan > gelen: kayıt göndermeden kutu kırmızı + "Kalan ekmek gelenden fazla olamaz".
- A4 çıktısına "Hamur: 180,5 kg" ve "Tezgaha gelen / Kalan / Satılan" satırları.
- [ ] **Step 1:** Bileşeni ve sayfayı yaz.
- [ ] **Step 2:** `tsc`, `eslint` temiz; yerel `next dev` ile `/tezgah` 200 ve HTML'de "Hamur", "Tezgaha gelen", "Bugün toplam satılan" metinleri (duman komutu: `curl -b ekmekci_oturum=<test> http://localhost:3100/tezgah | grep -c "Tezgaha gelen"` → ≥1).
- [ ] **Step 3:** Commit.

### Task 5: Ana sayfa — bugün satılan ekmek kartı

**Files:**
- Modify: `src/app/(app)/page.tsx`

**Interfaces:**
- Consumes: `getDaySummary(today)`.
- İlk kart ("Bugün satılan ekmek"): büyük sayı `totalBreadSold`; alt satır `Dağıtım N · Tezgah N · Kalan N · Hamur N kg` (hamur yoksa o parça gizli); kart `/tezgah`'a gider. Eski `delivered − returned` (bütün ürünler) hesabı kaldırılır.
- [ ] **Step 1:** Değiştir. **Step 2:** `tsc`/`eslint`; yerelde `/` 200, HTML'de "Dağıtım" ve "Tezgah" alt satırı. **Step 3:** Commit.

### Task 6: Borçlar sayfası, menü ve müşteri kartı

**Files:**
- Create: `src/app/(app)/borclar/page.tsx`, `src/app/(app)/borclar/payables-view.tsx`
- Create: `src/components/debt-sheets.tsx` — `PayDebtSheet` ve `WriteDebtSheet` (Borçlar ve müşteri kartı aynı pencereleri kullanır).
- Modify: `src/app/(app)/nav.tsx` (öğe ekle, `grid-cols-7` → `grid-cols-8`), `src/app/(app)/musteriler/[id]/page.tsx` ve `customer-actions.tsx` ("Güncel hesap" kutusuna düğmeler).

**Interfaces:**
- Consumes: `getPayables`, `getPayableMoves`, `payCustomer`, `writeCustomerDebt`, `deleteExpense`, mevcut `expense_categories` listesi.
- Produces: `PayDebtSheet({ customer: { id; name; debt }, open, onClose })`, `WriteDebtSheet({ customers: Array<{ id; name }>, preset?: { id; name }, categories: Array<{ id; name }>, open, onClose })`.
- Menü öğesi: `{ href: "/borclar", label: "Borçlar", short: "Borç", hint: "Carilere borç ve ödemeler", icon: <lucide HandCoins> }`, Giderler'in hemen altında.
- Sayfa (spec §4): başlıkta "Toplam borcumuz N ₺"; borçlu cariler listesi (ad · borç · son hareket · [Ödeme yap]); [+ Borç yaz]; "Son hareketler" (tarih · cari · "Borç yazıldı"/"Ödendi" · tutar · sil — kilitli satırda sil yok, silme onaylı). Liste boşsa: "Şu an hiçbir cariye borcunuz yok."
- Ödeme penceresi: tutar varsayılan = borç; borçtan fazlaysa uyarı satırı "Borçtan fazla; fark cariye alacak olarak yazılır" (engellemez); tarih bugün.
- Müşteri kartı: müşteri `vw_CustomerPayables`'ta ise "Ödeme yap"; her zaman "Borç yaz" (preset bu müşteri).
- [ ] **Step 1:** Yaz. **Step 2:** `tsc`/`eslint`; yerelde `/borclar` 200; HTML'de "Şu an hiçbir cariye borcunuz yok." (bugünkü veride borçlu cari yok) ve PAZARCI ÜMİT **yok**. **Step 3:** Telefon genişliğinde (375 px) alt menü 8 öğenin taşmadığını kontrol (etiket `truncate`, öğe en az 44 px). **Step 4:** Commit.

### Task 7: Giderler sayfası yeniden düzen

**Files:**
- Modify: `src/app/(app)/giderler/page.tsx` (`getExpenseReport`, varsayılan dönem **ay**), `src/app/(app)/giderler/expenses-view.tsx`

**Interfaces:**
- Consumes: `getExpenseReport`, mevcut `addExpense`, `deleteExpense`, tür ekle/kaldır.
- Spec §5: üstte dönem seçimi (Gün/Hafta/Ay, varsayılan Ay) + tek büyük sayı "Bu ayın gideri N ₺" + "Geçen ayın aynı günlerine göre ±N ₺" (önceki 0 ise "—"); **Türe göre** tablo (tür · bu dönem · önceki dönem · fark; dokununca hareketler o türe süzülür, tekrar dokununca süzme kalkar); **Yere göre** küçük özet; **Kayıt** formu: tutar → tür → nereye ait → açıklama → isteğe bağlı "Cariye yaz" (seçilince cari seçici); hareket listesi yalnız gider (cari ödemeler yok), "cariye yazıldı" etiketi.
- Kaldırılanlar: "Carilere ödenen", "Kasadan çıkan" kartları, form içindeki "Ödeme yap" yolu, `kind: "payment"` seçeneği bu sayfadan.
- [ ] **Step 1:** Yaz. **Step 2:** `tsc`/`eslint`; yerelde `/giderler` (varsayılan ay) 200; `/giderler?donem=gun` 200; HTML'de "Türe göre" ve "Kasadan çıkan" **yok**. **Step 3:** Rapor toplamı ile `SELECT SUM(Amount) FROM Expenses WHERE ExpenseKindId=1 AND EntryDate BETWEEN ay başı AND bugün` aynı (duman: ekrandaki sayı ↔ SQL). **Step 4:** Commit.

### Task 8: Unslop taraması ve düzeltmeler

**Files:**
- Modify: `plans/README.md` (yeni bölüm "2026-12-27 turu"), yeni plan dosyaları `plans/009-…`.
- [ ] **Step 1:** Unslop'u `skills/audit` talimatına göre çalıştır (kanonu sabitle, dedektör `src`, judgement); bu turda değişen dosyalara odak.
- [ ] **Step 2:** Doğrulanan bulguları planlara yaz ve uygula (önceki turun elenen gerekçeleri geçerli).
- [ ] **Step 3:** Dedektör yeniden: yeni dosyalarda G-5/G-6/E-8/B-3 (yazı boyutu) 0. `tsc`/`eslint` temiz. Commit.

### Task 9: Yayın ve canlı doğrulama

**Files:** — (`deploy/` araçları)
- [ ] **Step 1:** `npx next build` → başarılı; `node deploy/hazirla.cjs`; `NODE_PATH=<scratchpad>/pgtest/node_modules node deploy/yukle.cjs --yalniz-eksik`.
- [ ] **Step 2:** Canlı duman (test oturumu ile): `/`, `/tezgah`, `/borclar`, `/giderler`, `/musteriler/<id>` → 200; `/api/saglik` → `ok`; anlık güncelleme testi (`sse-test.cjs` deseni) olay < 2 sn.
- [ ] **Step 3:** `node mssql/son-kontrol.cjs` → bütünlük boş; bakiye toplamı yedek manifest'iyle aynı.
- [ ] **Step 4:** Commit + `git push` (`mssql-gecis` → `v2/main`).
