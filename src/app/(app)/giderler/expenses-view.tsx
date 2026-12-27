"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Check, ListFilter, Lock, Plus, ReceiptText, Settings2, Trash2, X } from "lucide-react";
import { Combobox } from "@/components/combobox";
import { toast } from "@/components/toast";
import { Button, IconChip, Tile, TileTitle, cx, inputClass } from "@/components/ui";
import { addExpense, createExpenseCategory, deleteExpense, deleteExpenseCategory } from "@/lib/actions";
import { longDate, money, parseAmount, shortDate, weekdayShort } from "@/lib/format";
import type { ExpenseReport } from "@/lib/reports";

export type Period = "gun" | "hafta" | "ay";
export type Expense = {
  id: number;
  entry_date: string;
  place: "driver" | "counter" | "general";
  driver_id: number | null;
  customer_id: number | null;
  kind: "expense" | "payment";
  payment: "cash" | "account";
  amount: number;
  category: string | null;
  description: string | null;
  /** Satırın günü kilitli mi (geçmiş hafta). */
  locked: boolean;
};
type Driver = { id: number; name: string; is_active: boolean };
type Customer = { id: number; name: string };
type ExpenseType = { id: number; name: string };

const PERIOD_NAME = { gun: "Günün", hafta: "Haftanın", ay: "Ayın" } as const;
const PREV_NAME = { gun: "Düne", hafta: "Geçen haftaya", ay: "Geçen aya" } as const;
const PREV_PARTIAL = { gun: "Düne", hafta: "Geçen haftanın aynı günlerine", ay: "Geçen ayın aynı günlerine" } as const;

function Diff({ now, prev }: { now: number; prev: number }) {
  if (prev === 0 && now === 0) return <span className="text-ink-3">—</span>;
  if (prev === 0) return <span className="text-ink-3">yeni</span>;
  const d = now - prev;
  if (Math.abs(d) < 0.005) return <span className="text-ink-3">aynı</span>;
  return (
    <span className={d > 0 ? "text-debt" : "text-credit"}>
      {d > 0 ? "+" : "−"}
      {money(Math.abs(d))}
    </span>
  );
}

export function ExpensesView({
  day,
  period,
  from,
  to,
  today,
  report,
  expenses,
  drivers,
  customers,
  types,
  isAdmin,
  locked,
}: {
  day: string;
  period: Period;
  from: string;
  to: string;
  today: string;
  report: ExpenseReport;
  expenses: Expense[];
  drivers: Driver[];
  customers: Customer[];
  types: ExpenseType[];
  isAdmin: boolean;
  locked: boolean;
}) {
  const [filter, setFilter] = useState<string | null>(null);
  const driverName = new Map(drivers.map((d) => [d.id, d.name]));
  const customerName = new Map(customers.map((c) => [c.id, c.name]));
  const placeLabel = (e: Expense) =>
    e.place === "general" ? "Genel" : e.place === "counter" ? "Tezgah" : (driverName.get(e.driver_id ?? 0) ?? "Dağıtıcı");

  const partial = today >= from && today <= to;
  const prevLabel = partial ? PREV_PARTIAL[period] : PREV_NAME[period];
  const range = from === to ? longDate(from) : `${shortDate(from)} – ${shortDate(to)}`;
  const shown = filter == null ? expenses : expenses.filter((e) => (e.category ?? "Türsüz") === filter);
  const maxCat = Math.max(0, ...report.byCategory.map((c) => c.amount));

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {locked && (
        <p className="flex items-center gap-2 rounded-2xl bg-bg-deep px-4 py-3 text-small font-medium text-ink-2">
          <Lock size={16} /> Geçmiş hafta kilitli; yalnızca görüntülenir.
        </p>
      )}

      {/* Dönem toplamı */}
      <section className="neu rounded-tile p-5 sm:p-6">
        <p className="text-small font-semibold text-ink-2">
          {PERIOD_NAME[period]} gideri <span className="font-normal text-ink-3">· {range}</span>
        </p>
        <p className="tnum mt-1 font-display text-display leading-none font-semibold text-debt">{money(report.total)}</p>
        <p className="tnum mt-2 text-small text-ink-2">
          {report.prevTotal === 0 ? (
            "Önceki dönemde gider yok."
          ) : (
            <>
              {prevLabel} göre <Diff now={report.total} prev={report.prevTotal} />{" "}
              <span className="text-ink-3">({money(report.prevTotal)})</span>
            </>
          )}
        </p>
      </section>

      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-12">
        {/* Türe göre */}
        <Tile className="min-w-0 lg:col-span-7">
          <TileTitle icon={<IconChip icon={ReceiptText} tone="debt" size="sm" />}>Türe göre</TileTitle>
          {report.byCategory.length === 0 ? (
            <p className="rounded-xl bg-bg-deep/60 px-3.5 py-3 text-small text-ink-2">Bu dönemde gider yok.</p>
          ) : (
            <>
              {/* Telefonda her tür iki satır (ad + tutar; önceki + fark), geniş ekranda dört sütunlu tablo. */}
              <div className="hidden grid-cols-[minmax(0,1fr)_6.5rem_6.5rem_6.5rem] gap-x-3 border-b border-line pb-2 text-caption font-semibold text-ink-3 sm:grid">
                <span>Tür</span>
                <span className="text-right">Bu dönem</span>
                <span className="text-right">Önceki</span>
                <span className="text-right">Fark</span>
              </div>
              <ul className="tnum flex flex-col">
                {report.byCategory.map((c) => {
                  const active = filter === c.name;
                  return (
                    <li key={c.categoryId ?? "yok"}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFilter(active ? null : c.name)}
                        className={cx(
                          "flex min-h-12 w-full flex-col gap-1 border-b border-line py-2.5 text-left text-body transition-colors sm:grid sm:grid-cols-[minmax(0,1fr)_6.5rem_6.5rem_6.5rem] sm:items-center sm:gap-x-3 sm:py-2",
                          active ? "bg-brand-soft" : "hover:bg-brand-soft/40",
                        )}
                      >
                        <span className="min-w-0">
                          <span className="flex items-baseline justify-between gap-3">
                            <span className="truncate font-semibold">{c.name}</span>
                            <span className="shrink-0 font-semibold sm:hidden">{money(c.amount)}</span>
                          </span>
                          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-bg-deep" aria-hidden>
                            <span className="block h-full rounded-full bg-debt/70" style={{ width: `${maxCat ? (c.amount / maxCat) * 100 : 0}%` }} />
                          </span>
                        </span>
                        <span className="hidden text-right font-semibold sm:block">{money(c.amount)}</span>
                        <span className="flex justify-between gap-3 text-label text-ink-3 sm:contents">
                          <span className="whitespace-nowrap sm:text-right sm:text-body sm:text-ink-2">
                            <span className="sm:hidden">Önceki </span>
                            {c.prevAmount ? money(c.prevAmount) : "—"}
                          </span>
                          <span className="font-semibold whitespace-nowrap sm:text-right sm:text-body">
                            <Diff now={c.amount} prev={c.prevAmount} />
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {report.byPlace.length > 0 && (
                <div className="mt-4">
                  <p className="mb-1.5 text-caption font-semibold text-ink-3">Yere göre</p>
                  <div className="tnum flex flex-wrap gap-1.5">
                    {report.byPlace.map((p) => (
                      <span key={p.code} className="rounded-full bg-bg-deep px-3 py-1 text-label">
                        <b className="font-semibold">{p.name}</b> {money(p.amount)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </Tile>

        {/* Kayıt */}
        <Tile className="min-w-0 lg:col-span-5">
          <TileTitle icon={<IconChip icon={Plus} tone="brand" size="sm" />} aside={<span className="text-label font-semibold text-ink-3">{longDate(day)}</span>}>
            Gider yaz
          </TileTitle>
          {locked ? (
            <p className="rounded-xl bg-bg-deep/60 px-3.5 py-3 text-small text-ink-2">Bu gün kilitli; kayıt girilemez.</p>
          ) : (
            <EntryForm day={day} drivers={drivers.filter((d) => d.is_active)} customers={customers} types={types} isAdmin={isAdmin} />
          )}
        </Tile>
      </div>

      {/* Hareketler */}
      <section className="neu rounded-tile">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
          <h2 className="font-display text-lead font-semibold">Hareketler</h2>
          {filter ? (
            <button
              type="button"
              onClick={() => setFilter(null)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand-soft px-3.5 text-small font-semibold"
              aria-label={`${filter} süzmesini kaldır`}
            >
              <ListFilter size={15} /> {filter} <X size={14} />
            </button>
          ) : (
            <span className="text-label text-ink-3">{expenses.length} kayıt · en yeni üstte</span>
          )}
        </div>
        {shown.length === 0 ? (
          <p className="mx-5 mb-5 rounded-xl bg-bg-deep/60 px-3.5 py-3 text-small text-ink-2 sm:mx-6">Bu dönemde gider yok.</p>
        ) : (
          <ul className="scroll-soft flex max-h-[36rem] flex-col overflow-y-auto border-t border-line">
            {shown.map((e) => (
              <ExpenseRow
                key={e.id}
                e={e}
                who={e.customer_id ? (customerName.get(e.customer_id) ?? "Cari") : placeLabel(e)}
                customerId={e.customer_id}
                locked={locked || e.locked}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Hareket satırı. Silme iki adımlı ("Sil?" onayı). */
function ExpenseRow({ e, who, customerId, locked }: { e: Expense; who: string; customerId: number | null; locked: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 3500);
    return () => clearTimeout(t);
  }, [confirm]);

  return (
    <li className={cx("flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-2.5 sm:px-6", pending && "opacity-50")}>
      <span className="tnum w-20 shrink-0 text-label text-ink-3">
        {shortDate(e.entry_date)} {weekdayShort(e.entry_date)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{e.category || "Türsüz"}</span>
        <span className="block truncate text-label text-ink-3">
          {customerId ? (
            <Link href={`/musteriler/${customerId}`} className="hover:text-ink">
              {who}
            </Link>
          ) : (
            who
          )}
          {e.payment === "account" && " · cariye yazıldı"}
          {e.description ? ` · ${e.description}` : ""}
        </span>
      </span>
      <span className="tnum font-semibold text-debt">{money(e.amount)}</span>
      {!locked && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            confirm
              ? start(async () => {
                  const res = await deleteExpense(e.id);
                  if (res.ok) toast("Gider silindi.");
                  else toast(res.error, "error");
                })
              : setConfirm(true)
          }
          className={cx(
            "inline-flex h-10 items-center justify-center rounded-xl text-label font-semibold transition-colors",
            confirm ? "bg-debt px-3 text-white" : "w-10 text-ink-3 hover:bg-debt-soft hover:text-debt",
          )}
          aria-label={confirm ? "Silmeyi onayla" : "Gideri sil"}
        >
          {confirm ? "Sil?" : <Trash2 size={16} />}
        </button>
      )}
    </li>
  );
}

/** Sade gider formu: tutar → tür → nereye ait → açıklama → (isteğe bağlı) cariye yaz. */
function EntryForm({
  day,
  drivers,
  customers,
  types,
  isAdmin,
}: {
  day: string;
  drivers: Driver[];
  customers: Customer[];
  types: ExpenseType[];
  isAdmin: boolean;
}) {
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [target, setTarget] = useState("general");
  const [description, setDescription] = useState("");
  const [onAccount, setOnAccount] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [search, setSearch] = useState("");
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [newType, setNewType] = useState("");
  const [managing, setManaging] = useState(false);
  const [typePending, startType] = useTransition();

  const targets = [
    { value: "general", label: "Genel" },
    { value: "counter", label: "Tezgah" },
    ...drivers.map((d) => ({ value: `d:${d.id}`, label: d.name })),
  ];

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const value = parseAmount(amount);
    if (!value || value <= 0) return toast("Tutarı yazın.", "error");
    if (onAccount && !customer) return toast("Borç yazılacak cariyi seçin.", "error");
    const isDriver = !onAccount && target.startsWith("d:");
    start(async () => {
      const res = await addExpense({
        date: day,
        place: onAccount ? "general" : isDriver ? "driver" : (target as "general" | "counter"),
        driverId: isDriver ? Number(target.slice(2)) : null,
        customerId: onAccount ? (customer?.id ?? null) : null,
        kind: "expense",
        payment: onAccount ? "account" : "cash",
        amount: value,
        category,
        description,
      });
      if (res.ok) {
        setAmount("");
        setDescription("");
        toast(onAccount ? `${customer?.name} hesabına ${money(value)} borç yazıldı.` : "Gider eklendi.");
      } else toast(res.error, "error");
    });
  }

  function addType() {
    startType(async () => {
      const res = await createExpenseCategory(newType);
      if (res.ok) {
        setCategory(res.data ?? null);
        setNewType("");
        setAdding(false);
        toast("Gider türü eklendi.");
      } else toast(res.error, "error");
    });
  }

  function removeType(t: ExpenseType) {
    startType(async () => {
      const res = await deleteExpenseCategory(t.id);
      if (res.ok) {
        if (category === t.name) setCategory(null);
        toast(`"${t.name}" listeden kaldırıldı; eski giderler etkilenmez.`);
      } else toast(res.error, "error");
    });
  }

  const chip = (active: boolean) =>
    cx(
      "inline-flex min-h-10 items-center gap-1 rounded-full px-3.5 text-small font-semibold transition-colors",
      active ? "brand-fill" : "bg-bg-deep text-ink-2 hover:text-ink",
    );
  const label = "mb-1.5 text-label font-semibold text-ink-2";

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <p className={label}>Tutar</p>
        <span className="relative block">
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
            inputMode="decimal"
            placeholder="0"
            aria-label="Tutar"
            className={cx(inputClass, "min-h-14 pr-10 text-right font-display text-title font-semibold")}
          />
          <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 font-semibold text-ink-3">₺</span>
        </span>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="text-label font-semibold text-ink-2">Tür</p>
          {isAdmin && types.length > 0 && (
            <button
              type="button"
              onClick={() => setManaging((v) => !v)}
              className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-caption font-semibold text-ink-3 hover:bg-bg-deep hover:text-ink"
            >
              <Settings2 size={13} /> {managing ? "Bitti" : "Türleri düzenle"}
            </button>
          )}
        </div>
        <div className={cx("flex flex-wrap gap-1.5", typePending && "opacity-60")} role="group" aria-label="Gider türü">
          {types.map((t) =>
            managing ? (
              <button key={t.id} type="button" onClick={() => removeType(t)} className={cx(chip(false), "hover:bg-debt-soft hover:text-debt")}>
                {t.name} <X size={13} />
              </button>
            ) : (
              <button key={t.id} type="button" aria-pressed={category === t.name} onClick={() => setCategory(category === t.name ? null : t.name)} className={chip(category === t.name)}>
                {t.name}
              </button>
            ),
          )}
          {!managing &&
            (adding ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-bg-deep p-1 pl-3">
                <input
                  autoFocus
                  value={newType}
                  onChange={(e) => setNewType(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (newType.trim()) addType();
                    }
                    if (e.key === "Escape") setAdding(false);
                  }}
                  maxLength={40}
                  placeholder="Yeni tür"
                  aria-label="Yeni gider türü"
                  className="w-28 bg-transparent text-small font-semibold outline-none"
                />
                <button type="button" disabled={!newType.trim() || typePending} onClick={addType} className="brand-fill grid size-8 place-items-center rounded-full disabled:opacity-50" aria-label="Türü ekle">
                  <Check size={14} strokeWidth={3} />
                </button>
                <button type="button" onClick={() => setAdding(false)} className="grid size-8 place-items-center rounded-full text-ink-3 hover:text-ink" aria-label="Vazgeç">
                  <X size={14} />
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="inline-flex min-h-10 items-center gap-1 rounded-full border border-dashed border-edge-strong px-3 text-small font-semibold text-ink-2 hover:border-brand hover:text-brand-deep"
              >
                <Plus size={14} /> Tür ekle
              </button>
            ))}
        </div>
      </div>

      {!onAccount && (
        <div>
          <p className={label}>Nereye ait</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Gider yeri">
            {targets.map((t) => (
              <button key={t.value} type="button" aria-pressed={target === t.value} onClick={() => setTarget(t.value)} className={chip(target === t.value)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className={label}>Açıklama (isteğe bağlı)</p>
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Örn. Shell, 40 lt" aria-label="Açıklama" className={inputClass} />
      </div>

      <div className="rounded-2xl border border-dashed border-edge-strong p-3">
        <label className="flex min-h-10 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={onAccount} onChange={(e) => setOnAccount(e.target.checked)} className="size-5 shrink-0 accent-brand" />
          <span>
            <span className="block font-semibold">Veresiye aldım, cariye yaz</span>
            <span className="block text-label text-ink-3">Seçerseniz tutar o carinin borcuna eklenir (Borçlar).</span>
          </span>
        </label>
        {onAccount && (
          <div className="mt-3">
            {customer ? (
              <div className="flex min-h-12 items-center gap-3 rounded-control bg-brand-soft/60 px-3.5 ring-1 ring-brand/30">
                <span className="min-w-0 flex-1 truncate font-semibold">{customer.name}</span>
                <button type="button" onClick={() => setCustomer(null)} className="rounded-lg px-2 py-1 text-label font-semibold text-ink-3 hover:text-ink">
                  Değiştir
                </button>
              </div>
            ) : (
              <Combobox
                value={search}
                onChange={setSearch}
                options={customers.map((c) => ({ key: String(c.id), label: c.name }))}
                onPick={(o) => {
                  setCustomer(customers.find((c) => String(c.id) === o.key) ?? null);
                  setSearch("");
                }}
                placeholder="Cari ara"
                ariaLabel="Cari ara"
                emptyText="Bu isimde cari yok. Önce Müşteriler'den ekleyin (ürün almaz seçerek)."
              />
            )}
          </div>
        )}
      </div>

      <Button type="submit" variant="primary" disabled={pending} className="min-h-14 w-full">
        <Plus size={18} /> {pending ? "Kaydediliyor…" : onAccount ? "Borç olarak yaz" : "Gideri ekle"}
      </Button>
    </form>
  );
}
