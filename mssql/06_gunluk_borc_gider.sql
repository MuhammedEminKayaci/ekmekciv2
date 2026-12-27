/* =============================================================================
   Ekmekçi — 06 · Günlük kayıt (hamur + ekmek sayımı), gün özeti, borçlar, gider raporu
   Tasarım: docs/superpowers/specs/2026-12-27-gunluk-kayit-borclar-giderler-design.md
   Tekrar çalıştırılabilir (CREATE OR ALTER, kolon yoksa eklenir). Veri değiştirmez.
============================================================================= */
SET NOCOUNT ON;
GO

/* -----------------------------------------------------------------------------
   Hamur: günün kaydında yoğurulan hamur (kg)
----------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.CounterDays', 'DoughKg') IS NULL
    ALTER TABLE dbo.CounterDays ADD DoughKg decimal(8, 2) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_CounterDays_Dough')
    ALTER TABLE dbo.CounterDays ADD CONSTRAINT CK_CounterDays_Dough CHECK (DoughKg IS NULL OR (DoughKg >= 0 AND DoughKg < 100000));
GO

/* -----------------------------------------------------------------------------
   Hamur ve tezgah ekmek sayımı (gelen / akşam kalan). Ekmek parasına dokunmaz.
----------------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_CounterDay_SaveCounts
    @UserId int,
    @Date smalldatetime,
    @DoughKg decimal(8, 2) = NULL,
    @BreadsIn int,
    @BreadsLeft int
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    EXEC dbo.sp_Auth_Begin @UserId;
    SET @Date = CONVERT(smalldatetime, CONVERT(date, @Date));
    EXEC dbo.sp_Lock_Assert @Date;
    IF @BreadsIn IS NULL OR @BreadsLeft IS NULL OR @BreadsIn NOT BETWEEN 0 AND 100000 OR @BreadsLeft NOT BETWEEN 0 AND 100000
       OR (@DoughKg IS NOT NULL AND (@DoughKg < 0 OR @DoughKg >= 100000))
        THROW 50001, N'Girilen değer izin verilen aralığın dışında.', 1;
    IF @BreadsLeft > @BreadsIn
        THROW 50001, N'Kalan ekmek gelenden fazla olamaz.', 1;

    BEGIN TRAN;
    UPDATE dbo.CounterDays WITH (UPDLOCK, HOLDLOCK)
       SET DoughKg = @DoughKg, BreadsIn = @BreadsIn, BreadsLeft = @BreadsLeft, UpdatedAt = dbo.fn_Now(), UpdatedBy = @UserId
     WHERE EntryDate = @Date;
    IF @@ROWCOUNT = 0
        INSERT dbo.CounterDays (EntryDate, SalesIncome, DoughKg, BreadsIn, BreadsLeft, BreadPrice, UpdatedBy)
        VALUES (@Date, 0, @DoughKg, @BreadsIn, @BreadsLeft, (SELECT CounterBreadPrice FROM dbo.Settings WHERE SettingsId = 1), @UserId);
    COMMIT;
END;
GO

/* -----------------------------------------------------------------------------
   Gün özeti: o gün satılan ekmek = dağıtım (yalnız ekmek türü, verilen − iade)
   + tezgah (gelen − kalan). Tezgah ek ürünleri sayılmaz. Kayıt yoksa sıfır.
----------------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Day_Summary
    @Date smalldatetime
AS
BEGIN
    SET NOCOUNT ON;
    SET @Date = CONVERT(smalldatetime, CONVERT(date, @Date));
    DECLARE @Route int = ISNULL((
        SELECT SUM(l.DeliveredQty - l.ReturnedQty)
        FROM dbo.OrderLines l
        JOIN dbo.Orders o ON o.OrderId = l.OrderId
        JOIN dbo.Products p ON p.ProductId = l.ProductId
        JOIN dbo.ProductCategories c ON c.CategoryId = p.CategoryId
        WHERE o.EntryDate = @Date AND c.IsBread = 1), 0);
    DECLARE @In int = 0, @Left int = 0, @Dough decimal(8, 2) = NULL;
    SELECT @In = BreadsIn, @Left = BreadsLeft, @Dough = DoughKg FROM dbo.CounterDays WHERE EntryDate = @Date;
    DECLARE @Counter int = CASE WHEN @In > @Left THEN @In - @Left ELSE 0 END;
    SELECT RouteBreadSold = @Route, CounterBreadsIn = @In, CounterBreadsLeft = @Left,
           CounterBreadSold = @Counter, TotalBreadSold = @Route + @Counter, DoughKg = @Dough;
END;
GO

/* -----------------------------------------------------------------------------
   Borçlar: bizim borçlu olduğumuz cariler. Bakiyesi eksi OLAN ve carisi olan
   (ürün almaz ya da en az bir cari hareketi var) müşteriler. Ekmek parasını peşin
   ödemiş müşteriler burada görünmez (sahibin kararı, 2026-12-27).
----------------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.vw_CustomerPayables
AS
SELECT c.CustomerId, c.Name,
       Debt = CONVERT(decimal(14, 2), -b.Balance),
       LastMoveDate = mv.LastMove
FROM dbo.Customers c
JOIN dbo.vw_CustomerBalances b ON b.CustomerId = c.CustomerId
OUTER APPLY (
    SELECT LastMove = MAX(e.EntryDate), Moves = COUNT(*)
    FROM dbo.Expenses e
    WHERE e.CustomerId = c.CustomerId AND (e.ExpenseKindId = 2 OR e.PaymentMethodId = 2)
) mv
WHERE b.Balance < 0 AND (c.BuysProducts = 0 OR mv.Moves > 0);
GO

/* -----------------------------------------------------------------------------
   Gider raporu (yalnız gider; cari ödemeler hariç) ve önceki dönemle karşılaştırma.
   Önceki dönem: ay seçiliyse önceki ay, değilse aynı uzunlukta önceki aralık.
   Dönem bugünü içeriyorsa (bitmemiş) önceki dönemden yalnız aynı gün sayısı alınır.
   @Part NULL: üç sonuç kümesi · 1: toplam · 2: türe göre · 3: yere göre
----------------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Report_Expenses
    @From smalldatetime,
    @To smalldatetime,
    @Part int = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET @From = CONVERT(smalldatetime, CONVERT(date, @From));
    SET @To = CONVERT(smalldatetime, CONVERT(date, @To));
    IF @To < @From THROW 50001, N'Geçersiz tarih aralığı.', 1;

    DECLARE @Today smalldatetime = dbo.fn_Today();
    DECLARE @IsMonth bit = CASE WHEN DAY(@From) = 1 AND CONVERT(date, @To) = EOMONTH(@From) THEN 1 ELSE 0 END;
    DECLARE @PrevFrom smalldatetime = CASE WHEN @IsMonth = 1 THEN DATEADD(month, -1, @From)
                                           ELSE DATEADD(day, -(DATEDIFF(day, @From, @To) + 1), @From) END;
    DECLARE @PrevTo smalldatetime = DATEADD(day, -1, @From);
    IF @Today BETWEEN @From AND @To
    BEGIN
        SET @PrevTo = DATEADD(day, DATEDIFF(day, @From, @Today), @PrevFrom);
        IF @IsMonth = 1 AND CONVERT(date, @PrevTo) > EOMONTH(@PrevFrom)
            SET @PrevTo = CONVERT(smalldatetime, EOMONTH(@PrevFrom));
    END;

    IF @Part IS NULL OR @Part = 1
        SELECT Total = CONVERT(decimal(14, 2), ISNULL((SELECT SUM(Amount) FROM dbo.Expenses WHERE ExpenseKindId = 1 AND EntryDate BETWEEN @From AND @To), 0)),
               PrevTotal = CONVERT(decimal(14, 2), ISNULL((SELECT SUM(Amount) FROM dbo.Expenses WHERE ExpenseKindId = 1 AND EntryDate BETWEEN @PrevFrom AND @PrevTo), 0)),
               PrevFrom = @PrevFrom, PrevTo = @PrevTo;

    IF @Part IS NULL OR @Part = 2
        SELECT x.ExpenseCategoryId, CategoryName = ec.Name,
               Amount = CONVERT(decimal(14, 2), SUM(x.Cur)), PrevAmount = CONVERT(decimal(14, 2), SUM(x.Prev))
        FROM (
            SELECT ExpenseCategoryId, Cur = Amount, Prev = CONVERT(decimal(12, 2), 0)
            FROM dbo.Expenses WHERE ExpenseKindId = 1 AND EntryDate BETWEEN @From AND @To
            UNION ALL
            SELECT ExpenseCategoryId, 0, Amount
            FROM dbo.Expenses WHERE ExpenseKindId = 1 AND EntryDate BETWEEN @PrevFrom AND @PrevTo
        ) x
        LEFT JOIN dbo.ExpenseCategories ec ON ec.ExpenseCategoryId = x.ExpenseCategoryId
        GROUP BY x.ExpenseCategoryId, ec.Name
        ORDER BY SUM(x.Cur) DESC, SUM(x.Prev) DESC;

    IF @Part IS NULL OR @Part = 3
        SELECT PlaceCode = CASE WHEN e.ExpensePlaceId = 3 THEN 'driver:' + CONVERT(varchar(10), e.DriverId) ELSE pl.Code END,
               PlaceName = CASE WHEN e.ExpensePlaceId = 3 THEN d.Name ELSE pl.Name END,
               Amount = CONVERT(decimal(14, 2), SUM(e.Amount))
        FROM dbo.Expenses e
        JOIN dbo.ExpensePlaces pl ON pl.ExpensePlaceId = e.ExpensePlaceId
        LEFT JOIN dbo.Drivers d ON d.DriverId = e.DriverId
        WHERE e.ExpenseKindId = 1 AND e.EntryDate BETWEEN @From AND @To
        GROUP BY CASE WHEN e.ExpensePlaceId = 3 THEN 'driver:' + CONVERT(varchar(10), e.DriverId) ELSE pl.Code END,
                 CASE WHEN e.ExpensePlaceId = 3 THEN d.Name ELSE pl.Name END
        ORDER BY SUM(e.Amount) DESC;
END;
GO

-- Değişiklik kaydı tetikleyicileri yeni kolonu da yazsın.
EXEC dbo.sp_Admin_BuildAuditTriggers;
GO
