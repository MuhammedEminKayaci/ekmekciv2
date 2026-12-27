"use client";

import { useState, useTransition } from "react";
import { HandCoins, NotebookPen } from "lucide-react";
import { Combobox } from "@/components/combobox";
import { Sheet } from "@/components/sheet";
import { toast } from "@/components/toast";
import { Button, Field, buttonClass, cx, inputClass } from "@/components/ui";
import { payCustomer, writeCustomerDebt } from "@/lib/actions";
import { money, parseAmount, todayTR } from "@/lib/format";

/** Sayfa gece yarısından önce açıldıysa da tarih bugünü göstersin. */
const freshToday = (today: string) => (typeof window === "undefined" ? today : [today, todayTR()].sort()[1]);

export type DebtCustomer = { id: number; name: string };
export type DebtCategory = { id: number; name: string };

const moneyText = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(".", ","));

/** Cariye ödeme: tutar borçla hazır gelir; borçtan fazlaysa uyarır ama engellemez. */
export function PayDebtSheet({
  customer,
  today,
  open,
  onClose,
}: {
  customer: DebtCustomer & { debt: number };
  today: string;
  open: boolean;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(moneyText(customer.debt));
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(() => freshToday(today));
  const [pending, start] = useTransition();
  const value = parseAmount(amount) ?? 0;
  const over = value > customer.debt + 0.004;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(value > 0)) return toast("Ödeme tutarını girin.", "error");
    start(async () => {
      const res = await payCustomer(customer.id, value, description, date);
      if (res.ok) {
        toast(`${customer.name}: ${money(value)} ödeme kaydedildi.`);
        onClose();
      } else toast(res.error, "error");
    });
  }

  return (
    <Sheet open={open} onClose={onClose} title={`${customer.name} · ödeme`}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="rounded-xl bg-bg-deep/60 px-3.5 py-3 text-small text-ink-2">
          Borcumuz <b className="tnum text-ink">{money(customer.debt)}</b>. Ödeme borçtan düşülür; gider sayılmaz.
        </p>
        <Field label="Ödenen tutar (₺)">
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
            inputMode="decimal"
            autoComplete="off"
            className={cx(inputClass, "text-right font-semibold")}
          />
        </Field>
        {over && (
          <p className="rounded-xl bg-amber-soft px-3.5 py-2.5 text-small">
            Borçtan fazla; fark ({money(value - customer.debt)}) cariye alacak olarak yazılır.
          </p>
        )}
        <Field label="Açıklama (isteğe bağlı)">
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Örn. Kasım odun ödemesi" className={inputClass} />
        </Field>
        <Field label="Tarih">
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required className={inputClass} />
        </Field>
        <button type="submit" disabled={pending} className={buttonClass("primary", "min-h-14 w-full")}>
          <HandCoins size={18} /> {pending ? "Kaydediliyor…" : "Ödemeyi kaydet"}
        </button>
      </form>
    </Sheet>
  );
}

/** Cariye borç yazma (veresiye alış): gider olarak da sayılır. */
export function WriteDebtSheet({
  customers,
  preset,
  categories,
  today,
  open,
  onClose,
}: {
  customers: DebtCustomer[];
  preset?: DebtCustomer;
  categories: DebtCategory[];
  today: string;
  open: boolean;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<DebtCustomer | null>(preset ?? null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(() => freshToday(today));
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = parseAmount(amount) ?? 0;
    if (!picked) return toast("Kime borç yazılacağını seçin.", "error");
    if (!(value > 0)) return toast("Borç tutarını girin.", "error");
    start(async () => {
      const res = await writeCustomerDebt(picked.id, value, category, description, date);
      if (res.ok) {
        toast(`${picked.name} hesabına ${money(value)} borç yazıldı.`);
        setAmount("");
        setDescription("");
        onClose();
      } else toast(res.error, "error");
    });
  }

  return (
    <Sheet open={open} onClose={onClose} title="Borç yaz">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-small text-ink-2">Bir cariden veresiye mal ya da hizmet aldığınızda yazın. Gider olarak da sayılır.</p>
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-semibold text-ink-2">Kimden alındı</span>
          {picked ? (
            <div className="flex min-h-12 items-center gap-3 rounded-control bg-brand-soft/60 px-3.5 ring-1 ring-brand/30">
              <span className="min-w-0 flex-1 truncate font-semibold">{picked.name}</span>
              {!preset && (
                <button type="button" onClick={() => setPicked(null)} className="rounded-lg px-2 py-1 text-label font-semibold text-ink-3 hover:text-ink">
                  Değiştir
                </button>
              )}
            </div>
          ) : (
            <Combobox
              value={search}
              onChange={setSearch}
              options={customers.map((c) => ({ key: String(c.id), label: c.name }))}
              onPick={(o) => {
                setPicked(customers.find((c) => String(c.id) === o.key) ?? null);
                setSearch("");
              }}
              placeholder="Cari ara"
              ariaLabel="Cari ara"
              emptyText="Bu isimde cari yok. Önce Müşteriler'den ekleyin (ürün almaz seçerek)."
            />
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-semibold text-ink-2">Ne alındı</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Gider türü">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={category === c.name}
                onClick={() => setCategory(category === c.name ? null : c.name)}
                className={cx(
                  "inline-flex min-h-10 items-center rounded-full px-3.5 text-small font-semibold transition-colors",
                  category === c.name ? "brand-fill" : "bg-bg-deep text-ink-2 hover:text-ink",
                )}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-2.5">
          <Field label="Tutar (₺)">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
              inputMode="decimal"
              autoComplete="off"
              className={cx(inputClass, "text-right font-semibold")}
            />
          </Field>
          <Field label="Açıklama (isteğe bağlı)">
            <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Örn. 2 ton odun" className={inputClass} />
          </Field>
        </div>
        <Field label="Tarih">
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required className={inputClass} />
        </Field>
        <button type="submit" disabled={pending} className={buttonClass("primary", "min-h-14 w-full")}>
          <NotebookPen size={18} /> {pending ? "Kaydediliyor…" : "Borcu yaz"}
        </button>
      </form>
    </Sheet>
  );
}

/** Müşteri kartı için: "Ödeme yap" (yalnız borçlu olduğumuz caride) ve "Borç yaz". */
export function CustomerDebtActions({
  customer,
  debt,
  categories,
  today,
}: {
  customer: DebtCustomer;
  debt: number | null;
  categories: DebtCategory[];
  today: string;
}) {
  const [paying, setPaying] = useState(false);
  const [writing, setWriting] = useState(false);
  // Her açılışta form sıfırdan başlasın (önceki cari, tür, tarih kalmasın).
  const [opens, setOpens] = useState(0);
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {debt != null && (
        <Button variant="primary" onClick={() => { setOpens((n) => n + 1); setPaying(true); }} className="min-h-11 flex-1">
          <HandCoins size={17} /> Ödeme yap
        </Button>
      )}
      <Button onClick={() => { setOpens((n) => n + 1); setWriting(true); }} className="min-h-11 flex-1">
        <NotebookPen size={17} /> Borç yaz
      </Button>
      {debt != null && (
        <PayDebtSheet key={`pay-${debt}-${opens}`} customer={{ ...customer, debt }} today={today} open={paying} onClose={() => setPaying(false)} />
      )}
      <WriteDebtSheet key={`write-${opens}`} customers={[customer]} preset={customer} categories={categories} today={today} open={writing} onClose={() => setWriting(false)} />
    </div>
  );
}
