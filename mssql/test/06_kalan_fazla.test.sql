-- beklenen-hata: 50001 Kalan ekmek gelenden fazla
-- Kalan ekmek gelenden fazla girilirse kayıt reddedilir.
EXEC dbo.sp_CounterDay_SaveCounts @UserId = 1, @Date = '20300107', @DoughKg = NULL, @BreadsIn = 10, @BreadsLeft = 11;
