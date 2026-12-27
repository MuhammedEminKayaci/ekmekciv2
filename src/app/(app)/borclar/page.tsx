import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui";
import { query, type Row } from "@/lib/db";
import { todayTR } from "@/lib/format";
import { getPayableMoves, getPayables } from "@/lib/reports";
import { requireUser } from "@/lib/session";
import { PayablesView } from "./payables-view";

export const metadata: Metadata = { title: "Borçlar" };

async function Payables() {
  await requireUser();
  const today = todayTR();
  const [payables, moves, customerRows, categoryRows] = await Promise.all([
    getPayables(),
    getPayableMoves(60),
    // Borç yazılabilecek cariler: önce ürün almayanlar (oduncu, un deposu …), sonra diğer aktif müşteriler.
    query<Row>(`SELECT CustomerId, Name FROM dbo.Customers WHERE IsActive = 1 ORDER BY BuysProducts, Name`),
    query<Row>(`SELECT ExpenseCategoryId, Name FROM dbo.ExpenseCategories WHERE IsActive = 1 ORDER BY SortOrder, Name`),
  ]);
  const total = payables.reduce((a, p) => a + p.debt, 0);

  return (
    <>
      <PageHeader
        title="Borçlar"
        description="Carilere (oduncu, un deposu …) olan borcumuz. Veresiye alınca borç yazın, ödeme yapınca borç kapanır."
      />
      <PayablesView
        today={today}
        total={total}
        payables={payables}
        moves={moves}
        customers={customerRows.map((c) => ({ id: c.CustomerId as number, name: c.Name as string }))}
        categories={categoryRows.map((c) => ({ id: c.ExpenseCategoryId as number, name: c.Name as string }))}
      />
    </>
  );
}

export default function PayablesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-6">
          <Skeleton className="h-12 w-60" />
          <Skeleton className="h-40 rounded-tile" />
          <Skeleton className="h-72 rounded-tile" />
        </div>
      }
    >
      <Payables />
    </Suspense>
  );
}
