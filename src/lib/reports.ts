// Rapor okumaları (sunucu). Procedure sonuçlarını sayfaların kullandığı biçime çevirir.

import { day, isoDay, num, proc, query, type Row } from "@/lib/db";

export type TotalsRow = {
  period_start: string;
  delivered_qty: number;
  returned_qty: number;
  gross_amount: number;
  return_amount: number;
  net_amount: number;
  collection: number;
  period_delta: number;
  customer_count: number;
};

export async function getTotals(from: string, to: string, group: "day" | "week" | "month" | "year"): Promise<TotalsRow[]> {
  const { sets } = await proc("dbo.sp_Report_Totals", { From: day(from), To: day(to), Group: group });
  return (sets[0] as Row[]).map((r) => ({
    period_start: isoDay(r.PeriodStart)!,
    delivered_qty: num(r.DeliveredQty),
    returned_qty: num(r.ReturnedQty),
    gross_amount: num(r.GrossAmount),
    return_amount: num(r.ReturnAmount),
    net_amount: num(r.NetAmount),
    collection: num(r.Collection),
    period_delta: num(r.PeriodDelta),
    customer_count: num(r.CustomerCount),
  }));
}

export type CustomerPeriodRow = {
  customer_id: number;
  customer_name: string;
  customer_type: number;
  opening_balance: number;
  delivered_qty: number;
  returned_qty: number;
  gross_amount: number;
  return_amount: number;
  net_amount: number;
  collection: number;
  period_delta: number;
  closing_balance: number;
  entry_days: number;
};

export async function getCustomerPeriod(from: string, to: string): Promise<CustomerPeriodRow[]> {
  const { sets } = await proc("dbo.sp_Report_CustomerPeriod", { From: day(from), To: day(to) });
  return (sets[0] as Row[]).map((r) => ({
    customer_id: r.CustomerId,
    customer_name: r.CustomerName,
    customer_type: r.CustomerTypeId,
    opening_balance: num(r.OpeningBalance),
    delivered_qty: num(r.DeliveredQty),
    returned_qty: num(r.ReturnedQty),
    gross_amount: num(r.GrossAmount),
    return_amount: num(r.ReturnAmount),
    net_amount: num(r.NetAmount),
    collection: num(r.Collection),
    period_delta: num(r.PeriodDelta),
    closing_balance: num(r.ClosingBalance),
    entry_days: num(r.EntryDays),
  }));
}

export type CustomerSummary = {
  id: number;
  name: string;
  type: number;
  address: string | null;
  note: string | null;
  is_active: boolean;
  buys_products: boolean;
  created_at: string | null;
  balance: number;
  last_entry_date: string | null;
  products: Array<{ product_id: number; name: string; unit: string; price: number | null; since: string | null }>;
};

/** Aktif ürün kataloğu (müşteriye ürün eklerken). */
export async function getCatalog(): Promise<Array<{ id: number; name: string; unit: string; suggested_price: number | null }>> {
  const rows = await query<Row>(`SELECT ProductId, Name, Unit, SuggestedPrice FROM dbo.Products WHERE IsActive = 1 ORDER BY SortOrder, ProductId`);
  return rows.map((p) => ({ id: p.ProductId, name: p.Name, unit: p.Unit, suggested_price: p.SuggestedPrice == null ? null : num(p.SuggestedPrice) }));
}

/** Müşteri listesi / kartı (vw_CustomerOverview). */
export async function getCustomers(where = "1 = 1", params: Record<string, string | number | boolean | null> = {}): Promise<CustomerSummary[]> {
  const rows = await query<Row>(
    `SELECT CustomerId, Name, CustomerTypeId, Address, Note, IsActive, BuysProducts, CreatedAt, Balance, LastEntryDate, Products
       FROM dbo.vw_CustomerOverview WHERE ${where} ORDER BY Name`,
    params,
  );
  return rows.map((c) => ({
    id: c.CustomerId,
    name: c.Name,
    type: c.CustomerTypeId,
    address: c.Address,
    note: c.Note,
    is_active: c.IsActive,
    buys_products: c.BuysProducts,
    created_at: isoDay(c.CreatedAt),
    balance: num(c.Balance),
    last_entry_date: isoDay(c.LastEntryDate),
    products: (JSON.parse(c.Products || "[]") as Row[]).map((p) => ({
      product_id: p.ProductId,
      name: p.Name,
      unit: p.Unit,
      price: p.Price == null ? null : Number(p.Price),
      since: p.Since ? String(p.Since).slice(0, 10) : null,
    })),
  }));
}

// --- Günlük kayıt: hamur ve ekmek ---------------------------------------------------

export type DaySummary = {
  routeBreadSold: number;
  counterBreadsIn: number;
  counterBreadsLeft: number;
  counterBreadSold: number;
  totalBreadSold: number;
  doughKg: number | null;
};

/** O günün ekmek özeti: dağıtım (yalnız ekmek türü) + tezgah (gelen − kalan), hamur. */
export async function getDaySummary(date: string): Promise<DaySummary> {
  const { sets } = await proc("dbo.sp_Day_Summary", { Date: day(date) });
  const r = (sets[0] as Row[])[0] ?? {};
  return {
    routeBreadSold: num(r.RouteBreadSold),
    counterBreadsIn: num(r.CounterBreadsIn),
    counterBreadsLeft: num(r.CounterBreadsLeft),
    counterBreadSold: num(r.CounterBreadSold),
    totalBreadSold: num(r.TotalBreadSold),
    doughKg: r.DoughKg == null ? null : num(r.DoughKg),
  };
}

// --- Borçlar --------------------------------------------------------------------------

export type Payable = { customerId: number; name: string; debt: number; lastMoveDate: string | null };

/** Borçlu olduğumuz cariler (en büyük borç üstte). */
export async function getPayables(): Promise<Payable[]> {
  const rows = await query<Row>(`SELECT CustomerId, Name, Debt, LastMoveDate FROM dbo.vw_CustomerPayables ORDER BY Debt DESC, Name`);
  return rows.map((r) => ({ customerId: r.CustomerId, name: r.Name, debt: num(r.Debt), lastMoveDate: isoDay(r.LastMoveDate) }));
}

export type PayableMove = {
  expenseId: number;
  date: string;
  customerId: number;
  customerName: string;
  kind: "borc" | "odeme";
  amount: number;
  description: string | null;
  locked: boolean;
};

/** Cari hareketleri (borç yazma ve ödemeler), en yeni üstte. */
export async function getPayableMoves(limit = 50): Promise<PayableMove[]> {
  const rows = await query<Row>(
    `SELECT TOP (@Limit) ExpenseId, EntryDate, CustomerId, CustomerName, KindCode, Amount, Description, Locked = dbo.fn_IsLocked(EntryDate)
       FROM dbo.vw_ExpenseDetails
      WHERE CustomerId IS NOT NULL AND (KindCode = 'payment' OR PaymentCode = 'account')
      ORDER BY EntryDate DESC, CreatedAt DESC, ExpenseId DESC`,
    { Limit: limit },
  );
  return rows.map((r) => ({
    expenseId: r.ExpenseId,
    date: isoDay(r.EntryDate)!,
    customerId: r.CustomerId,
    customerName: r.CustomerName,
    kind: r.KindCode === "payment" ? "odeme" : "borc",
    amount: num(r.Amount),
    description: r.Description,
    locked: r.Locked === true,
  }));
}

// --- Giderler -------------------------------------------------------------------------

export type ExpenseReport = {
  total: number;
  prevTotal: number;
  prevFrom: string;
  prevTo: string;
  byCategory: Array<{ categoryId: number | null; name: string; amount: number; prevAmount: number }>;
  byPlace: Array<{ code: string; name: string; amount: number }>;
};

/** Dönemin gider özeti (yalnız gider; cari ödemeler hariç) ve önceki dönemle karşılaştırma. */
export async function getExpenseReport(from: string, to: string): Promise<ExpenseReport> {
  const { sets } = await proc("dbo.sp_Report_Expenses", { From: day(from), To: day(to) });
  const [head, cats, places] = sets as Row[][];
  const h = head?.[0] ?? {};
  return {
    total: num(h.Total),
    prevTotal: num(h.PrevTotal),
    prevFrom: isoDay(h.PrevFrom) ?? from,
    prevTo: isoDay(h.PrevTo) ?? to,
    byCategory: (cats ?? []).map((c) => ({ categoryId: c.ExpenseCategoryId, name: c.CategoryName ?? "Türsüz", amount: num(c.Amount), prevAmount: num(c.PrevAmount) })),
    byPlace: (places ?? []).map((p) => ({ code: p.PlaceCode, name: p.PlaceName, amount: num(p.Amount) })),
  };
}
