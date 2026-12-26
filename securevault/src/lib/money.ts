/** Maths and dates for the EMI and money-lent trackers. */
import type { Emi, Loan, Payment } from "../types/vault";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", trailingZeroDisplay: "stripIfInteger" });

export const formatMoney = (value: number) => inr.format(value);

/** Avoid floating-point dust such as 0.30000000000000004. */
const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------- Dates (local calendar days, YYYY-MM-DD) ---------- */

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayIso = () => toIso(new Date());

function parseDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function isDate(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && toIso(parseDate(iso)) === iso;
}

export function formatDate(iso: string): string {
  return parseDate(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Whole days from `from` to `to`; negative when `to` is in the past. */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
}

/** Same day in a later month, or that month's last day (31 Jan → 28 Feb). */
export function addMonths(iso: string, months: number): string {
  const start = parseDate(iso);
  const lastDay = new Date(start.getFullYear(), start.getMonth() + months + 1, 0).getDate();
  return toIso(new Date(start.getFullYear(), start.getMonth() + months, Math.min(start.getDate(), lastDay)));
}

export function dueLabel(days: number): string {
  if (days === 0) return "Due today";
  const n = Math.abs(days);
  const text = `${n} day${n === 1 ? "" : "s"}`;
  return days < 0 ? `Overdue by ${text}` : `Due in ${text}`;
}

/* ---------- EMIs ---------- */

/** Standard reducing-balance EMI, rounded to the rupee. */
export function calculateEmi(principal: number, yearlyRate: number, months: number): number {
  if (!(principal > 0) || !(months >= 1)) return 0;
  const r = yearlyRate / 1200;
  if (r === 0) return Math.round(principal / months);
  const growth = (1 + r) ** months;
  return Math.round((principal * r * growth) / (growth - 1));
}

export interface EmiStatus {
  total: number;
  paid: number;
  remaining: number;
  amountLeft: number;
  /** The earliest unpaid instalment, or null when finished. */
  next: { instalment: number; dueDate: string } | null;
  /** The latest payment recorded here (can be undone). */
  lastPayment: Payment | null;
}

/** The same on every device, so marking one EMI twice counts once. */
export const emiPaymentId = (emiId: string, instalment: number) => `${emiId}:${instalment}`;

export function emiStatus(emi: Emi, payments: Payment[]): EmiStatus {
  const total = Number(emi.months) || 0;
  const paidBefore = Number(emi.paidBefore) || 0;
  const recorded = payments
    .filter((p) => p.parentId === emi.id)
    .sort((a, b) => Number(a.instalment) - Number(b.instalment));
  const recordedNumbers = new Set(recorded.map((p) => Number(p.instalment)));

  let paid = 0;
  let next: EmiStatus["next"] = null;
  for (let n = 1; n <= total; n++) {
    if (n <= paidBefore || recordedNumbers.has(n)) paid++;
    else next ??= { instalment: n, dueDate: addMonths(emi.firstDueDate, n - 1) };
  }

  return {
    total,
    paid,
    remaining: total - paid,
    amountLeft: round2((total - paid) * Number(emi.emiAmount)),
    next,
    lastPayment: recorded.at(-1) ?? null,
  };
}

/* ---------- Money lent ---------- */

export interface LoanStatus {
  returned: number;
  /** Still owed (never negative). */
  balance: number;
  settled: boolean;
  repayments: Payment[];
}

export function loanStatus(loan: Loan, payments: Payment[]): LoanStatus {
  const repayments = payments
    .filter((p) => p.parentId === loan.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const returned = round2(repayments.reduce((sum, p) => sum + Number(p.amount), 0));
  const balance = Math.max(0, round2(Number(loan.amount) - returned));
  return { returned, balance, settled: balance === 0, repayments };
}
