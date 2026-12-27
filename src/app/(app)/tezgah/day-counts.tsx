"use client";

import { useRef, useState } from "react";
import { Check, CookingPot, Wheat } from "lucide-react";
import { toast } from "@/components/toast";
import { IconChip, Tile, TileTitle, cx, inputClass } from "@/components/ui";
import { saveCounterCounts } from "@/lib/actions";
import { parseAmount, qty } from "@/lib/format";
import type { DaySummary } from "@/lib/reports";

type Saved = { dough: number | null; breadsIn: number; breadsLeft: number };

const kgText = (v: number | null) => (v == null ? "" : Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, "").replace(".", ","));
const countText = (v: number) => (v ? String(v) : "");

/**
 * Günün kaydı: yoğurulan hamur (kg) ve tezgah ekmek sayımı (gelen / akşam kalan).
 * Satılan ekmek kendiliğinden hesaplanır: tezgah (gelen − kalan) + dağıtım (yalnız ekmek türü).
 * Üç kutu birlikte kaydedilir: kutudan çıkınca, değer değiştiyse.
 */
export function DayCounts({ day, locked, summary }: { day: string; locked: boolean; summary: DaySummary }) {
  const server: Saved = { dough: summary.doughKg, breadsIn: summary.counterBreadsIn, breadsLeft: summary.counterBreadsLeft };
  const [dough, setDough] = useState(kgText(server.dough));
  const [breadsIn, setBreadsIn] = useState(countText(server.breadsIn));
  const [breadsLeft, setBreadsLeft] = useState(countText(server.breadsLeft));
  const [saved, setSaved] = useState<Saved>(server);
  const [editing, setEditing] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const typed: Saved = {
    dough: dough.trim() === "" ? null : Math.round(Math.max(0, parseAmount(dough) ?? 0) * 100) / 100,
    breadsIn: Math.max(0, Math.trunc(parseAmount(breadsIn) ?? 0)),
    breadsLeft: Math.max(0, Math.trunc(parseAmount(breadsLeft) ?? 0)),
  };
  const same = (a: Saved, b: Saved) => a.dough === b.dough && a.breadsIn === b.breadsIn && a.breadsLeft === b.breadsLeft;

  // Başka cihazdan gelen değer: kutularda değilken ve kaydedilmemiş değişiklik yokken yaz.
  const [seen, setSeen] = useState<Saved>(server);
  if (!same(seen, server)) {
    setSeen(server);
    if (!editing && state !== "failed" && same(typed, saved)) {
      setDough(kgText(server.dough));
      setBreadsIn(countText(server.breadsIn));
      setBreadsLeft(countText(server.breadsLeft));
      setSaved(server);
    }
  }

  const counterSold = Math.max(0, typed.breadsIn - typed.breadsLeft);
  const total = summary.routeBreadSold + counterSold;
  const tooMany = typed.breadsLeft > typed.breadsIn;

  function commit() {
    setEditing(false);
    const value = typed;
    if (locked || (same(value, saved) && state !== "failed")) return;
    if (value.breadsLeft > value.breadsIn) {
      setState("failed");
      setProblem("Kalan ekmek gelenden fazla olamaz.");
      return;
    }
    setState("saving");
    setProblem(null);
    queue.current = queue.current.then(async () => {
      const res = await saveCounterCounts(day, { doughKg: value.dough, breadsIn: value.breadsIn, breadsLeft: value.breadsLeft });
      if (res.ok) {
        setSaved(value);
        setState("saved");
        setTimeout(() => setState((s) => (s === "saved" ? "idle" : s)), 1600);
      } else {
        setState("failed");
        setProblem(res.error);
        toast(res.error, "error");
      }
    });
  }

  const status = (
    <span className="flex h-6 items-center gap-1 text-label font-semibold text-ink-3" aria-live="polite">
      {state === "saving" && "Kaydediliyor…"}
      {state === "saved" && (
        <span className="flex items-center gap-1 text-brand-deep dark:text-brand">
          <Check size={14} /> Kaydedildi
        </span>
      )}
    </span>
  );

  const field = (props: {
    label: string;
    unit: string;
    value: string;
    onChange: (v: string) => void;
    decimal?: boolean;
    invalid?: boolean;
  }) => (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-label font-semibold text-ink-2">{props.label}</span>
      <span className="relative block">
        <input
          value={props.value}
          readOnly={locked}
          inputMode={props.decimal ? "decimal" : "numeric"}
          placeholder="0"
          autoComplete="off"
          aria-invalid={props.invalid || undefined}
          onFocus={(e) => {
            setEditing(true);
            e.currentTarget.select();
          }}
          onChange={(e) => props.onChange(e.target.value.replace(props.decimal ? /[^\d.,]/g : /\D/g, ""))}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={cx(
            inputClass,
            "min-h-14 pr-14 text-right font-display text-title font-semibold",
            locked && "bg-transparent shadow-none",
            props.invalid && "ring-2 ring-debt",
          )}
        />
        <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-small font-semibold text-ink-3">{props.unit}</span>
      </span>
    </label>
  );

  return (
    <div className="grid gap-4 sm:gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <Tile>
        <TileTitle icon={<IconChip icon={CookingPot} tone="amber" size="sm" />} aside={status}>
          Hamur
        </TileTitle>
        {field({ label: "Bugün yoğurulan", unit: "kg", value: dough, onChange: setDough, decimal: true })}
      </Tile>

      <Tile>
        <TileTitle icon={<IconChip icon={Wheat} tone="brand" size="sm" />}>Ekmek</TileTitle>
        <div className="grid grid-cols-2 gap-3">
          {field({ label: "Tezgaha gelen", unit: "adet", value: breadsIn, onChange: setBreadsIn, invalid: state === "failed" })}
          {field({ label: "Akşam kalan", unit: "adet", value: breadsLeft, onChange: setBreadsLeft, invalid: tooMany || state === "failed" })}
        </div>
        {(problem || tooMany) && (
          <p role="alert" className="mt-2 text-small font-semibold text-debt">
            {tooMany ? "Kalan ekmek gelenden fazla olamaz." : `${problem} Kutudan çıkınca yeniden denenecek.`}
          </p>
        )}
        <dl className="tnum mt-4 flex flex-col gap-1.5 border-t border-line pt-3 text-body">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-2">Tezgahta satılan</dt>
            <dd className="font-semibold">{qty(counterSold)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-2">Dağıtımda satılan</dt>
            <dd className="font-semibold">{qty(summary.routeBreadSold)}</dd>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-3 rounded-xl bg-brand-soft px-3 py-2.5">
            <dt className="font-semibold">Bugün toplam satılan</dt>
            <dd className="font-display text-heading font-semibold text-brand-deep dark:text-brand">
              {qty(total)} <span className="text-small font-semibold">ekmek</span>
            </dd>
          </div>
        </dl>
      </Tile>
    </div>
  );
}
