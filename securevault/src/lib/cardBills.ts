/** Monthly credit-card bills: which one is due, and whether it is paid. */
import type { Card, Payment, VaultData } from "../types/vault";
import { todayIso } from "./money";

export interface CardBill {
  /** The month the bill is due in, YYYY-MM. */
  month: string;
  dueDate: string;
  /** How this bill was paid, or null while it is pending. */
  payment: Payment | null;
  /** The latest bill marked as paid (can be undone). */
  lastPayment: Payment | null;
}

/** The same on every device, so marking one bill twice counts once. */
export const cardPaymentId = (cardId: string, month: string) => `${cardId}:${month}`;

/** Only credit cards with a payment due day have bills to track. */
export function hasBills(card: Pick<Card, "cardType" | "paymentDueDate">): boolean {
  const day = Number(card.paymentDueDate);
  return card.cardType === "Credit" && Number.isInteger(day) && day >= 1 && day <= 31;
}

/** The due date `offset` months from the month of `today`; day 31 becomes the 30th or 28th when needed. */
function dueDateIn(today: string, offset: number, day: number): string {
  const [y, m] = today.split("-").map(Number);
  const first = new Date(y, m - 1 + offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(Math.min(day, last))}`;
}

/** The bill to show now: the last one if it was missed, otherwise the next one due. */
export function cardBill(card: Card, payments: Payment[], today = todayIso()): CardBill | null {
  if (!hasBills(card)) return null;
  const day = Number(card.paymentDueDate);
  const paid = payments
    .filter((p) => p.parentId === card.id && p.billMonth)
    .sort((a, b) => a.billMonth!.localeCompare(b.billMonth!));

  const thisMonth = dueDateIn(today, 0, day);
  const passed = thisMonth < today;
  const previous = passed ? thisMonth : dueDateIn(today, -1, day);
  const upcoming = passed ? dueDateIn(today, 1, day) : thisMonth;

  const bill = (dueDate: string): CardBill => {
    const month = dueDate.slice(0, 7);
    return { month, dueDate, payment: paid.find((p) => p.billMonth === month) ?? null, lastPayment: paid.at(-1) ?? null };
  };

  // A bill counts as missed only if it was being tracked: an earlier one was
  // marked as paid, or its amount was entered before it was due. Otherwise a
  // newly added card would start out overdue.
  const last = bill(previous);
  const tracked =
    paid.some((p) => p.billMonth! < last.month) ||
    (Number(card.amountDue) > 0 && (card.updatedAt ?? "").slice(0, 10) <= previous && Boolean(card.updatedAt));
  return !last.payment && tracked ? last : bill(upcoming);
}

/** Mark a bill as paid. The amount moves to the payment, ready for the next bill. */
export function withBillPaid(vault: VaultData, cardId: string, month: string, now: string): VaultData {
  const card = vault.cards.find((c) => c.id === cardId);
  if (!card) return vault;
  const id = cardPaymentId(cardId, month);
  const payment: Payment = {
    id,
    parentId: cardId,
    billMonth: month,
    amount: card.amountDue ?? "",
    date: todayIso(),
    updatedAt: now,
  };
  return {
    ...vault,
    cards: card.amountDue
      ? vault.cards.map((c) => (c.id === cardId ? { ...c, amountDue: "", updatedAt: now } : c))
      : vault.cards,
    payments: [...vault.payments.filter((p) => p.id !== id), payment],
    updatedAt: now,
  };
}

/** Undo that, and put the amount back unless a new one was entered. */
export function withBillUnpaid(vault: VaultData, paymentId: string, now: string): VaultData {
  const payment = vault.payments.find((p) => p.id === paymentId);
  if (!payment) return vault;
  return {
    ...vault,
    cards: vault.cards.map((c) =>
      c.id === payment.parentId && !c.amountDue && payment.amount
        ? { ...c, amountDue: payment.amount, updatedAt: now }
        : c
    ),
    payments: vault.payments.filter((p) => p.id !== paymentId),
    tombstones: [...vault.tombstones.filter((t) => t.id !== paymentId), { id: paymentId, deletedAt: now }],
    updatedAt: now,
  };
}
