# Günlük kayıt (hamur + ekmek sayımı), Borçlar, Giderler düzeni — tasarım

Tarih: 2026-12-27 · Proje: Ekmekçi paneli (Next.js 16 + MSSQL, `panel.bizimfirin.com`)

## Amaç ve neden

Sahip panelin, işi bilmeyen birinin bile ilk bakışta anlayacağı kadar sade olmasını istiyor ("mal bir insan kullanacak bile olsa anlaması lazım"). Somut olarak:

1. Her gün **kaç kilo hamur yoğurulduğu** kaydedilsin.
2. Akşam **o gün kaç ekmek satıldığı ve kaç ekmek kaldığı** görülsün; o gün satılan toplam ekmek **ana sayfada** net görünsün.
3. **Carilere olan borçlar** ve onlara yapılan **ödemeler** ayrı bir yerde (Borçlar) olsun; aynı işlem **müşteri kartından** da yapılabilsin.
4. **Giderler** sayfası profesyonelleşsin: o ayki türe göre toplamlar (bu ay mazot ne kadar gibi) net ve doğru olsun.
5. Hepsinden sonra arayüz **unslop** ile yeniden taransın ve bulgular kapatılsın.

## Hedefler

- Günün kaydı tek ekranda (Tezgah): hamur → ekmek sayımı → para.
- "Bugün satılan ekmek" sayısı doğru: dağıtımda satılan (verilen − iade, **yalnız ekmek türü ürünler**) + tezgahta satılan (gelen − kalan).
- Borçlar sayfası: kime ne kadar borçluyuz, son hareketler, tek dokunuşla ödeme / borç yazma.
- Giderler yalnızca gider gösterir; özetler doğru ve anlaşılır.

## Hedef dışı

- Hamurdan çıkması gereken ekmek / verim / fire hesabı (sahip istemedi).
- Müşterinin bize olan borcunun (alacak) tahsilatı için ayrı ekran — bugünkü gibi Siparişler'deki "Alınan para"dan devam eder.
- Yeni rol/yetki, yeni rapor sayfası.

## Anti-hedefler (çalışsa bile başarısızlık sayılır)

- Menünün kalabalıklaşması ya da telefonda alt çubuğa sığmaması.
- Mevcut bakiyelerin, gider toplamlarının ya da geçmiş kayıtların değişmesi (bir kuruş bile).
- Aynı bilginin iki farklı yerde iki farklı sonuç vermesi (ör. Borçlar ile müşteri kartında farklı bakiye).

## Kısıtlar

- Veritabanı kuralları: int / varchar / nvarchar / smalldatetime / decimal; int FK; yazma yalnız procedure ile; geçmiş hafta kilidi; değişiklik kaydı tetikleyicileri; Change Tracking (anlık güncelleme) yeni tabloları da kapsamalı.
- Her şema değişikliğinden önce yedek; değişiklik tek transaction, kuru deneme sonra kalıcı.
- Mevcut tasarım sistemi: yazı ölçeği tokenları (`text-small`…), `neu` yüzeyleri, `shadow-pop`, açılış animasyonu yok.
- Telefon kullanımı birinci sınıf (tezgahta telefondan girilecek).

## Yaklaşımlar

- **A — Yeni menü öğeleri** ("Gün sonu" + "Borçlar", menü 9 öğe): her şeyin kendi sayfası olur ama menü kalabalıklaşır, telefonda "Diğer" menüsü gerekir.
- **B — Mevcut sayfaları güçlendir (SEÇİLDİ):** hamur ve ekmek sayımı Tezgah sayfasına girer; menüye yalnız "Borçlar" eklenir (8 öğe); cari ödemeler Giderler'den Borçlar'a taşınır.
- Sahip B'yi seçti. Neden: menü az büyür, akşam tezgahta zaten açık olan sayfa günün tamamını gösterir.

## Tasarım

### 1. Veri

- `dbo.CounterDays` günün kaydıdır; yeni kolon **`DoughKg decimal(8,2) NULL`** (yoğurulan hamur, kg; `CHECK DoughKg >= 0 AND DoughKg < 100000`). *Benim kararım: ayrı tablo yerine mevcut gün kaydına kolon — gün başına tek sayı, aynı kilit/kayıt/anlık güncelleme düzeni zaten orada.*
- Mevcut `BreadsIn` (tezgaha gelen ekmek) ve `BreadsLeft` (akşam kalan) kolonları kullanılır; ekranda ilk kez gösterilir. Tezgahta satılan = `BreadsIn − BreadsLeft` (negatifse 0 ve uyarı).
- Yeni procedure **`sp_CounterDay_SaveCounts(@UserId, @Date, @DoughKg, @BreadsIn, @BreadsLeft)`**: gün kaydı yoksa açar, varsa yalnız bu üç alanı günceller (ekmek parasına dokunmaz), kilit ve yetki denetimi aynı. `BreadsLeft > BreadsIn` ise hata: "Kalan ekmek gelenden fazla olamaz."
- Yeni procedure **`sp_Day_Summary(@Date)`**: tek satır — `RouteBreadSold` (o gün, `IsBread` türündeki ürünlerin verilen − iade toplamı), `CounterBreadsIn`, `CounterBreadsLeft`, `CounterBreadSold`, `TotalBreadSold`, `DoughKg`. Ana sayfa ve Tezgah aynı kaynaktan okur.
- Borçlar için yeni view **`vw_CustomerPayables`**: bakiyesi negatif (biz borçluyuz) **ve** carisi olan müşteriler — `BuysProducts = 0` olanlar ya da en az bir cari hareketi (Gider+Cariye veya Cari ödeme) olanlar. Borç tutarı (pozitif), son cari hareket tarihi. Mevcut `vw_CustomerBalances` üstüne kurulur (tek kaynak). **Sahibin kararı (2026-12-27):** ekmek parasını peşin/fazla ödemiş müşteriler (ör. bugün PAZARCI ÜMİT −945 ₺, Floraya Et Lokantası −300 ₺; ikisinin de cari hareketi yok) Borçlar'da görünmez, "Toplam borcumuz"a girmez; Müşteriler'de "Alacaklı" olarak kalır. Müşteri kartındaki "Ödeme yap" düğmesi de aynı kuralla (view'dan) görünür — iki ekran hep aynı sonucu verir.
- Cari hareketler için yeni procedure yok: mevcut `sp_Expense_Add` (Gider + Cariye = borç yazma; Cari ödeme = ödeme) kullanılır.

### 2. Tezgah sayfası (`/tezgah`)

Yukarıdan aşağı üç bölüm, her biri tek bakışta anlaşılır:

```
Tezgah · Cuma 27 Aralık                         [‹ gün ›]
┌ Hamur ───────────┐  ┌ Ekmek ─────────────────────────────┐
│ Yoğurulan [ 180 ] kg│  │ Tezgaha gelen [ 400 ]  Kalan [ 35 ] │
└──────────────────┘  │ Tezgahta satılan 365               │
                      │ Dağıtımda satılan 1.240             │
                      │ Bugün toplam satılan  1.605 ekmek  │
                      └────────────────────────────────────┘
┌ Para ───────────────────────────────────────────────────┐
│ Ekmek parası [ ₺ ]   Ek ürünler (mevcut fiş)   Toplam ₺  │
└─────────────────────────────────────────────────────────┘
```

- Kutular yazdıkça değil, kutudan çıkınca kaydeder (mevcut kayıt güvenilirliği kuralları: kendi değeri, sıra, başarısızsa kırmızı ve yeniden dene, başkası değiştirince kutuda değilken güncellenir).
- Mevcut ek ürün fişi ve "Gün sonu çıktısı (A4)" aynen kalır; A4 çıktısına hamur ve ekmek sayımı eklenir.

### 3. Ana sayfa

- "Bugün satılan ekmek" kartı yeni hesapla: **toplam** büyük; altında "Dağıtım 1.240 · Tezgah 365 · Kalan 35 · Hamur 180 kg". Kart Tezgah'a götürür.
- Diğer kartlar değişmez.

### 4. Borçlar sayfası (`/borclar`, yeni menü öğesi)

```
Borçlar                                   Toplam borcumuz 18.400 ₺
┌──────────────────────────────────────────────────────────┐
│ Oduncu            12.000 ₺   son: 20 Ara   [Ödeme yap]   │
│ Un deposu          6.400 ₺   son: 24 Ara   [Ödeme yap]   │
└──────────────────────────────────────────────────────────┘
[ + Borç yaz ]   (kimden ne aldık, veresiye)
Son hareketler: tarih · cari · borç yazıldı / ödendi · tutar
```

- "Ödeme yap": tutar (varsayılan tüm borç) + açıklama → `sp_Expense_Add` (Cari ödeme).
- "Borç yaz": cari seç + tür + tutar + açıklama → `sp_Expense_Add` (Gider + Cariye). Bu bir gider olduğu için Giderler'de de görünür (doğrusu bu: mal/hizmet alındı).
- **Müşteri kartı:** "Güncel hesap" kutusuna bakiye negatifse "Ödeme yap", her zaman "Borç yaz" düğmeleri; aynı pencereler.
- Menü: "Borçlar" Giderler'in hemen altına. Telefonda alt çubuk 8 öğe; sığması için etiketler kısa ("Borç"), gerekirse ikon boyu küçülür. *Benim kararım; telefonda denenecek.*

### 5. Giderler sayfası (`/giderler`)

- Yalnız **gider**: cari ödemeleri buradan çıkar (Borçlar'a). "Kasadan çıkan" ve "Carilere ödenen" kartları kalkar.
- Üstte dönem seçimi (Gün / Hafta / **Ay** varsayılan) ve tek büyük sayı: dönemin toplam gideri, yanında önceki döneme göre fark.
- **Türe göre toplamlar** tablosu: tür · bu dönem · önceki dönem · fark (ör. Mazot 8.400 ₺ · 7.900 ₺ · +500 ₺), en büyük üstte; satıra dokununca hareketler o türe süzülür.
- **Yere göre** küçük özet (Genel / Tezgah / dağıtıcılar).
- Kayıt formu sade: tutar → tür → nereye ait → açıklama; "cariye yaz" yalnız isteğe bağlı bir seçenek (seçilirse cari sorulur). Ödeme yapma butonu yok (Borçlar'da).
- Hareket listesi: tarih · tür · yer/cari · açıklama · tutar; "cariye yazıldı" etiketi.
- Özet hesapları sayfada değil procedure'da: yeni **`sp_Report_Expenses(@From, @To)`** — türe göre, yere göre ve önceki dönem karşılaştırmasıyla (doğruluk tek yerde).

### 6. Unslop

Bütün değişiklikten sonra unslop yeniden çalıştırılır; bulgular `plans/` altına yeni planlar olarak yazılır ve kapatılır (önceki turun kuralları geçerli).

### Doğrulama

- Şema değişikliği önce kuru denemede; bakiye ve gider toplamları değişmeden aynı (karşılaştırma betiği).
- Senaryo testi (geri alınan transaction): hamur/sayım kaydı, kalan > gelen hatası, gün özeti sayıları, borç yaz → bakiye −, ödeme → bakiye +, Borçlar ile müşteri kartı aynı tutar, gider özetinde ödemelerin olmaması.
- Canlıda her sayfa 200; anlık güncelleme yeni alanlarda çalışıyor.

## Kurucu denetiminden sonra verilen kararlar

- **Düzeltme (benim kararım):** Borçlar'daki "Son hareketler" listesinde her satırda sil (onaylı; geçmiş hafta kilidi aynen geçerli, mevcut `sp_Expense_Delete`). Cariye yazılmış gider ayrıca Giderler'den de silinebilir.
- **Ekmek sayısı (benim kararım):** ekmek türündeki bütün ürünlerin birimi bugün "adet" (Ekmek, Ekmek 400 gr, EKMEK 1 KG) → bir birim bir ekmek. Tezgah ek ürün satışları (`CounterSales`) ekmek sayısına katılmaz; tezgah ekmeği yalnız `BreadsIn − BreadsLeft`.
- **Borçtan fazla ödeme (benim kararım):** engellenmez; pencerede borç tutarı hazır gelir, aşılırsa "Borçtan fazla; fark cariye alacak olarak yazılır" uyarısı.
- **Önceki dönem (benim kararım):** bitmemiş dönemde önceki dönemin aynı gün sayısıyla karşılaştırılır (1–27 Aralık ↔ 1–27 Kasım; hafta için pazartesi–bugün ↔ geçen hafta aynı günler); bitmiş dönemde tam dönemle.
- **Araç notu:** sunucuya bu bilgisayardan bağlantı bazen 7+ sn sürüyor; kurulum/aktarım betiklerinde bağlantı bekleme süresi 45 sn.

## Kurucuya bırakılanlar

Bileşen bölünmesi, dosya adları, ikonlar, metinlerin son hali (sade Türkçe, cümle düzeni), A4 çıktısındaki yerleşim.
