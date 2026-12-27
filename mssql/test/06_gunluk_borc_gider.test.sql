-- 06 testleri: hamur + ekmek sayımı, gün özeti, borç listesi, gider raporu.
-- node mssql/test/kos.cjs [mssql/06_gunluk_borc_gider.sql] mssql/test/06_gunluk_borc_gider.test.sql
-- Test verisi 2030 tarihlerine yazılır; transaction her durumda geri alınır.
SET NOCOUNT ON; SET XACT_ABORT ON; -- her hata testi durdurur
DECLARE @U int = 1, @D smalldatetime = '20300107';
DECLARE @Base decimal(14, 2) = (SELECT SUM(BalanceDelta) FROM dbo.Orders WHERE EntryDate < '20300101');

-- SayimKaydi -----------------------------------------------------------------
EXEC dbo.sp_CounterDay_SaveBread @UserId = @U, @Date = @D, @SalesIncome = 500;
EXEC dbo.sp_CounterDay_SaveCounts @UserId = @U, @Date = @D, @DoughKg = 180.5, @BreadsIn = 400, @BreadsLeft = 35;
DECLARE @s TABLE (RouteBreadSold int, CounterBreadsIn int, CounterBreadsLeft int, CounterBreadSold int, TotalBreadSold int, DoughKg decimal(8, 2));
INSERT @s EXEC dbo.sp_Day_Summary @Date = @D;
IF NOT EXISTS (SELECT 1 FROM @s WHERE CounterBreadsIn = 400 AND CounterBreadsLeft = 35 AND CounterBreadSold = 365 AND DoughKg = 180.50)
    THROW 50090, N'SayimKaydi: tezgah sayımı/hamur beklenen değil', 1;
IF (SELECT SalesIncome FROM dbo.CounterDays WHERE EntryDate = @D) <> 500
    THROW 50090, N'SayimKaydi: ekmek parası korunmadı', 1;

-- BosGunOzeti ----------------------------------------------------------------
DELETE @s;
INSERT @s EXEC dbo.sp_Day_Summary @Date = '20300101';
IF NOT EXISTS (SELECT 1 FROM @s WHERE TotalBreadSold = 0 AND CounterBreadSold = 0 AND RouteBreadSold = 0 AND DoughKg IS NULL)
    THROW 50090, N'BosGunOzeti: kayıtsız gün sıfır değil', 1;

-- DagitimEkmekSayisi ---------------------------------------------------------
DECLARE @C int, @Ids nvarchar(50), @O int, @L1 int, @L2 int;
EXEC dbo.sp_Customer_Create @UserId = @U, @CustomerTypeId = 1, @Name = N'ZZ Test Musteri 06',
     @Products = N'[{"productId":1,"price":40},{"productId":2,"price":1500}]', @CustomerId = @C OUTPUT;
SET @Ids = N'[' + CONVERT(nvarchar(20), @C) + N']';
EXEC dbo.sp_Order_AddCustomers @UserId = @U, @Date = @D, @CustomerIds = @Ids;
SELECT @O = OrderId FROM dbo.Orders WHERE CustomerId = @C AND EntryDate = @D;
SELECT @L1 = OrderLineId FROM dbo.OrderLines WHERE OrderId = @O AND ProductId = 1;
SELECT @L2 = OrderLineId FROM dbo.OrderLines WHERE OrderId = @O AND ProductId = 2;
DECLARE @x TABLE (a int, b int, c int, d decimal(10,2), e decimal(14,2), f int, g int, h decimal(14,2), i decimal(12,2), j decimal(14,2));
INSERT @x EXEC dbo.sp_OrderLine_Save @U, @L1, 50, 5;
INSERT @x EXEC dbo.sp_OrderLine_Save @U, @L2, 3, 0;
DELETE @s;
INSERT @s EXEC dbo.sp_Day_Summary @Date = @D;
IF NOT EXISTS (SELECT 1 FROM @s WHERE RouteBreadSold = 45 AND TotalBreadSold = 410)
    THROW 50090, N'DagitimEkmekSayisi: yalnız ekmek türü sayılmalı (45) ve toplam 410 olmalı', 1;

-- BorcListesi ----------------------------------------------------------------
-- (a) ekmek müşterisi fazla ödemiş: bakiye eksi ama cari hareketi yok → listede yok
DECLARE @cl TABLE (DeliveredQty int, ReturnedQty int, NetAmount decimal(14,2), Collection decimal(12,2), BalanceDelta decimal(14,2));
INSERT @cl EXEC dbo.sp_Order_SetCollection @U, @O, 99999;
IF EXISTS (SELECT 1 FROM dbo.vw_CustomerPayables WHERE CustomerId = @C)
    THROW 50090, N'BorcListesi: fazla ödemiş ekmek müşterisi borç listesinde olmamalı', 1;
-- (b) cari (ürün almaz): borç yaz 1000, öde 400 → borç 600
DECLARE @Cari int, @E int;
EXEC dbo.sp_Customer_Create @UserId = @U, @CustomerTypeId = 2, @Name = N'ZZ Test Cari 06', @BuysProducts = 0, @Products = N'[]', @CustomerId = @Cari OUTPUT;
EXEC dbo.sp_Expense_Add @UserId = @U, @Date = @D, @ExpensePlaceId = 1, @CustomerId = @Cari, @ExpenseKindId = 1, @PaymentMethodId = 2,
     @ExpenseCategoryId = 9, @Amount = 1000, @ExpenseId = @E OUTPUT;
IF NOT EXISTS (SELECT 1 FROM dbo.vw_CustomerPayables WHERE CustomerId = @Cari AND Debt = 1000)
    THROW 50090, N'BorcListesi: borç yazınca borç 1000 olmalı', 1;
EXEC dbo.sp_Expense_Add @UserId = @U, @Date = @D, @ExpensePlaceId = 1, @CustomerId = @Cari, @ExpenseKindId = 2, @Amount = 400, @ExpenseId = @E OUTPUT;
IF NOT EXISTS (SELECT 1 FROM dbo.vw_CustomerPayables p JOIN dbo.vw_CustomerBalances b ON b.CustomerId = p.CustomerId
               WHERE p.CustomerId = @Cari AND p.Debt = 600 AND b.Balance = -600 AND p.LastMoveDate = @D)
    THROW 50090, N'BorcListesi: ödeme sonrası borç 600 ve bakiye -600 olmalı', 1;

-- GiderRaporu (bitmiş/gelecek dönem: önceki dönem tam ay) ------------------------
EXEC dbo.sp_Expense_Add @UserId = @U, @Date = '20301110', @ExpensePlaceId = 1, @ExpenseCategoryId = 1, @Amount = 7900, @ExpenseId = @E OUTPUT;
EXEC dbo.sp_Expense_Add @UserId = @U, @Date = '20301205', @ExpensePlaceId = 1, @ExpenseCategoryId = 1, @Amount = 8400, @ExpenseId = @E OUTPUT;
EXEC dbo.sp_Expense_Add @UserId = @U, @Date = '20301206', @ExpensePlaceId = 1, @CustomerId = @Cari, @ExpenseKindId = 2, @Amount = 5000, @ExpenseId = @E OUTPUT;
DECLARE @t1 TABLE (Total decimal(14,2), PrevTotal decimal(14,2), PrevFrom smalldatetime, PrevTo smalldatetime);
DECLARE @t2 TABLE (ExpenseCategoryId int, CategoryName nvarchar(40), Amount decimal(14,2), PrevAmount decimal(14,2));
DECLARE @t3 TABLE (PlaceCode varchar(20), PlaceName nvarchar(60), Amount decimal(14,2));
-- Üç sonuç kümesi ayrı ayrı alınır: Part ile seçilir (1, 2, 3)
INSERT @t1 EXEC dbo.sp_Report_Expenses @From = '20301201', @To = '20301231', @Part = 1;
INSERT @t2 EXEC dbo.sp_Report_Expenses @From = '20301201', @To = '20301231', @Part = 2;
INSERT @t3 EXEC dbo.sp_Report_Expenses @From = '20301201', @To = '20301231', @Part = 3;
IF NOT EXISTS (SELECT 1 FROM @t1 WHERE Total = 8400 AND PrevTotal = 7900 AND PrevFrom = '20301101' AND PrevTo = '20301130')
    THROW 50090, N'GiderRaporu: toplam 8400 (cari ödeme hariç), önceki 7900, önceki dönem 1-30 Kasım olmalı', 1;
IF NOT EXISTS (SELECT 1 FROM @t2 WHERE ExpenseCategoryId = 1 AND Amount = 8400 AND PrevAmount = 7900)
    THROW 50090, N'GiderRaporu: Mazot 8400 / önceki 7900 olmalı', 1;
IF NOT EXISTS (SELECT 1 FROM @t3 WHERE PlaceCode = 'general' AND Amount = 8400)
    THROW 50090, N'GiderRaporu: yere göre Genel 8400 olmalı', 1;

-- GiderRaporuOncekiBos -------------------------------------------------------
DELETE @t1;
INSERT @t1 EXEC dbo.sp_Report_Expenses @From = '20310301', @To = '20310331', @Part = 1;
IF NOT EXISTS (SELECT 1 FROM @t1 WHERE Total = 0 AND PrevTotal = 0)
    THROW 50090, N'GiderRaporuOncekiBos: boş dönemde 0/0 olmalı', 1;

-- GiderRaporuBuAy (bitmemiş dönem: önceki ayın aynı gün sayısı) --------------------
DECLARE @Today smalldatetime = dbo.fn_Today();
DECLARE @MS smalldatetime = CONVERT(smalldatetime, DATEFROMPARTS(YEAR(@Today), MONTH(@Today), 1));
DECLARE @ME smalldatetime = DATEADD(day, -1, DATEADD(month, 1, @MS));
DECLARE @PF smalldatetime = DATEADD(month, -1, @MS);
DECLARE @PT smalldatetime = DATEADD(day, DATEDIFF(day, @MS, @Today), @PF);
DELETE @t1;
INSERT @t1 EXEC dbo.sp_Report_Expenses @From = @MS, @To = @ME, @Part = 1;
IF NOT EXISTS (SELECT 1 FROM @t1 WHERE PrevFrom = @PF AND PrevTo = @PT)
    THROW 50090, N'GiderRaporuBuAy: önceki dönem önceki ayın aynı günleri olmalı', 1;
IF (SELECT Total FROM @t1) <> ISNULL((SELECT SUM(Amount) FROM dbo.Expenses WHERE ExpenseKindId = 1 AND EntryDate BETWEEN @MS AND @ME), 0)
    THROW 50090, N'GiderRaporuBuAy: toplam yalnız giderlerin toplamı olmalı', 1;

-- DegismeyenToplamlar --------------------------------------------------------
IF (SELECT SUM(BalanceDelta) FROM dbo.Orders WHERE EntryDate < '20300101') <> @Base
    THROW 50090, N'DegismeyenToplamlar: gerçek veri değişti', 1;
SELECT Sonuc = N'06 testleri: hepsi geçti';
