"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { HandCoins, History, NotebookPen, Trash2 } from "lucide-react";
import { PayDebtSheet, WriteDebtSheet, type DebtCategory, type DebtCustomer } from "@/components/debt-sheets";
import { toast } from "@/components/toast";
import { Button, IconChip, Tile, TileTitle, cx } from "@/components/ui";
import { deleteExpense } from "@/lib/actions";
import { money, shortDate, weekdayShort } from "@/lib/format";
import type { Payable, PayableMove } from "@/lib/reports";

export function PayablesView({
  today,
  total,
  payables,
  moves,
  customers,
  categories,
}: {
  today: string;
  total: number;
  payables: Payable[];
  moves: PayableMove[];
  customers: DebtCustomer[];
  categories: DebtCategory[];
}) {
  const [paying, setPaying] = useState<Payable | null>(null);
  const [writing, setWriting] = useState(false);
  // Her açılışta "Borç yaz" formu sıfırdan başlasın (önceki cari seçili kalmasın).
  const [opens, setOpens] = useState(0);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* Toplam ve borç yaz */}
      <section className="neu flex flex-col gap-4 rounded-tile p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <p className="text-small font-semibold text-ink-2">Toplam borcumuz</p>
          <p className={cx("tnum font-display text-display font-semibold leading-none", total > 0 ? "text-debt" : "text-ink")}>{money(total)}</p>
          <p className="mt-1 text-label text-ink-3">
            {payables.length === 0 ? "Şu an hiçbir cariye borcunuz yok." : `${payables.length} cariye borçlusunuz`}
          </p>
        </div>
        <Button variant="primary" onClick={() => { setOpens((n) => n + 1); setWriting(true); }} className="min-h-12 sm:w-auto">
          <NotebookPen size={18} /> Borç yaz
        </Button>
      </section>

      {/* Borçlu olduğumuz cariler */}
      {payables.length > 0 && (
        <Tile>
          <TileTitle icon={<IconChip icon={HandCoins} tone="debt" size="sm" />}>Kime borçluyuz</TileTitle>
          <ul className="flex flex-col divide-y divide-line">
            {payables.map((p) => (
              <li key={p.customerId} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/musteriler/${p.customerId}`} className="block truncate font-semibold hover:text-brand-deep dark:hover:text-brand">
                    {p.name}
                  </Link>
                  {p.lastMoveDate && <span className="text-label text-ink-3">Son hareket {shortDate(p.lastMoveDate)}</span>}
                </div>
                <span className="tnum font-display text-lead font-semibold text-debt">{money(p.debt)}</span>
                <Button onClick={() => setPaying(p)} className="min-h-11">
                  <HandCoins size={17} /> Ödeme yap
                </Button>
              </li>
            ))}
          </ul>
        </Tile>
      )}

      {/* Son hareketler */}
      <Tile>
        <TileTitle icon={<IconChip icon={History} tone="neutral" size="sm" />}>Son hareketler</TileTitle>
        {moves.length === 0 ? (
          <p className="rounded-xl bg-bg-deep/60 px-3.5 py-3 text-small text-ink-2">Henüz borç ya da ödeme yazılmadı.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {moves.map((m) => (
              <MoveRow key={m.expenseId} move={m} />
            ))}
          </ul>
        )}
      </Tile>

      {paying && (
        <PayDebtSheet
          key={paying.customerId}
          customer={{ id: paying.customerId, name: paying.name, debt: paying.debt }}
          today={today}
          open
          onClose={() => setPaying(null)}
        />
      )}
      <WriteDebtSheet key={opens} customers={customers} categories={categories} today={today} open={writing} onClose={() => setWriting(false)} />
    </div>
  );
}

/** Hareket satırı. Silme iki adımlı ("Sil?" onayı); geçmiş haftadaki satırda silme yok. */
function MoveRow({ move: m }: { move: PayableMove }) {
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 3500);
    return () => clearTimeout(t);
  }, [confirm]);

  const isPayment = m.kind === "odeme";
  return (
    <li className={cx("flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5", pending && "opacity-50")}>
      <span className="tnum w-20 shrink-0 text-label text-ink-3">
        {shortDate(m.date)} {weekdayShort(m.date)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{m.customerName}</span>
        <span className="block truncate text-label text-ink-3">
          {isPayment ? "Ödendi" : "Borç yazıldı"}
          {m.description ? ` · ${m.description}` : ""}
        </span>
      </span>
      <span className={cx("tnum font-semibold", isPayment ? "text-credit" : "text-debt")}>
        {isPayment ? "−" : "+"}
        {money(m.amount)}
      </span>
      {!m.locked && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            confirm
              ? start(async () => {
                  const res = await deleteExpense(m.expenseId);
                  if (res.ok) toast("Hareket silindi.");
                  else toast(res.error, "error");
                })
              : setConfirm(true)
          }
          className={cx(
            "inline-flex h-10 items-center justify-center rounded-xl text-label font-semibold transition-colors",
            confirm ? "bg-debt px-3 text-white" : "w-10 text-ink-3 hover:bg-debt-soft hover:text-debt",
          )}
          aria-label={confirm ? "Silmeyi onayla" : `${m.customerName} hareketini sil`}
        >
          {confirm ? "Sil?" : <Trash2 size={16} />}
        </button>
      )}
    </li>
  );
}
