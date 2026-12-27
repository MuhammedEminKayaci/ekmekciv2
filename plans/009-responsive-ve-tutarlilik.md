# 009 — Responsive hatalar ve tutarlılık (2026-12-27 turu)

Kanon: `public-2026.11.06-1` (checksum `2ff9cedd…`). Kanıt: headless Edge, her sayfa 375 / 768 / 1024 / 1280 px, ekran görüntüsü + ölçüm (yatay taşma, pencereden taşan öğe, kesilen metin, kırılan düğme, 40 px altı dokunma hedefi).

## Bulgular ve düzeltmeler (hepsi uygulandı)

| Sayfa · genişlik | Sorun (kanıt) | Kural | Düzeltme |
|---|---|---|---|
| Siparişler · 1280 | Sayfa +100 px taşıyor; sil düğmesi panel dışında; "Alınan para" ile "Tutar" başlığı üst üste | ST-3 / ST-4 | Masaüstü tabloda "Bugünkü sonuç" ve ürün başına tutar 1536 px'ten (2xl) itibaren; 1280'de 6 sütun |
| Ürünler · 768 | Tablo +80 px taşıyor (1024'te kenar menüsüyle daha da dar) | ST-3 | Tablo düzeni xl (1280); altında kart |
| Hafta raporu · 1024 | Müşteri tablosu +176 px | ST-3 | Tablo düzeni xl |
| Müşteri kartı · 1024 | Hesap dökümü +112 px; "Fiyat / ürün" iki satır | ST-3 | Döküm tablosu xl; düğme `whitespace-nowrap` |
| Müşteriler · 1024 | +2 px | ST-3 | Sütun en küçük genişlikleri daraltıldı |
| Giderler · 375 | Türe göre tabloda tür adları "T…", fark iki satıra kırılıyor | ST-4 | Telefonda iki satır (ad + tutar / önceki + fark), sm ve üstünde tablo |
| Ana sayfa · 375 | Kart başlıkları ve 8 hafta özeti kesiliyor | KR-7 | Başlıklar kırılabilir, özet değerleri küçük ve tek satır |
| Alt menü · 375 | 8 öğede etiketler "Sipar…", "Müşt…" | KR-3 | Kenar boşlukları daraltıldı; 8 etiket tam |
| Telefon dokunma hedefleri | Şoför gider türü, tezgah hızlı seçim, "Hafta raporu", "Tümü", destek rozeti, "Fiyat / ürün", ürün kaldır: 26–36 px | KR-3 | En az 40 px |
| Siparişler · 375 | "Geçen haftayı getir" iki satır | KR-7 | Telefonda "Geçen hafta" |
| Tezgah · 375 | "0adet" birim rakama yapışık | ST-3 | Kutu sağ boşluğu |
| Siparişler şoför gideri | Sabit 4 tür (Mazot/Yemek/Tamir/Diğer), Giderler'deki 14 türden farklı | US-008 (tutarsız davranış) | Türler veritabanından, Giderler ile aynı liste |
| Başlık harf aralığı | `tracking-[-0.02em]`, `-0.025em`, `-0.03em` (13 yer), `leading-[1.05]` (3) | B-3 / US-004 | `--tracking-display`, `--leading-display` tokenları (TOUCHES-DS: `globals.css` `@theme`) |
| Onay kutusu | `accent-[var(--brand)]` | B-3 | `accent-brand` |

## Elenenler (doğrulamada)
- Ölçümde "taşan" görünen süs daireleri `overflow-hidden` kap içinde (kaydırma yok).
- "Kesilen" etiketler ekran okuyucuya özel (`sr-only`) etiketler.
- Kart bağlantılarının çok satırlı olması tasarım gereği.
- Kalan B-3 (ızgara şablonları, `max-h-[…]`): sayfaya özgü yerleşim ölçüleri, token karşılığı yok.

## Doğrulama
Son ölçüm: 10 sayfa × 4 genişlik, yatay taşma 0, kesilen metin 0, 40 px altı hedef 0. `tsc`, `eslint` temiz.
