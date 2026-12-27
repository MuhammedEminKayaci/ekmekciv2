-- beklenen-hata: 50010 Geçmiş haftaların
-- Geçmiş hafta kilitliyken hamur/sayım değiştirilemez.
UPDATE dbo.Settings SET LockPastWeeks = 1 WHERE SettingsId = 1;
DECLARE @D smalldatetime = DATEADD(day, -14, dbo.fn_Today());
EXEC dbo.sp_CounterDay_SaveCounts @UserId = 1, @Date = @D, @DoughKg = 100, @BreadsIn = 10, @BreadsLeft = 1;
