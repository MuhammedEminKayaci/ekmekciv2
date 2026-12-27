-- Canlı veride bütünlük: sipariş toplamları satırlarla, satır fiyatları fiyat geçmişiyle tutmalı.
-- node mssql/test/kos.cjs mssql/test/butunluk.test.sql   (yalnızca okur; transaction geri alınır)
SET NOCOUNT ON;
DECLARE @p TABLE (Problem nvarchar(200), RecordId int);
INSERT @p EXEC dbo.sp_Admin_CheckIntegrity;
IF EXISTS (SELECT 1 FROM @p)
BEGIN
    DECLARE @m nvarchar(400) = (SELECT TOP (1) Problem + N' #' + CONVERT(nvarchar(20), RecordId) FROM @p);
    THROW 50090, @m, 1;
END;
IF (SELECT SUM(BalanceDelta) FROM dbo.Orders) + ISNULL((SELECT SUM(CASE WHEN ExpenseKindId = 2 THEN Amount ELSE -Amount END) FROM dbo.Expenses WHERE CustomerId IS NOT NULL AND (ExpenseKindId = 2 OR PaymentMethodId = 2)), 0)
   <> (SELECT SUM(Balance) FROM dbo.vw_CustomerBalances)
    THROW 50090, N'Müşteri bakiyeleri hareketlerle tutmuyor', 1;
