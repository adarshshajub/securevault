/** Unpaid card bills and EMIs for the dashboard. */
import type { SectionKey } from "../components/sections";
import type { VaultData } from "../types/vault";
import { cardBill } from "./cardBills";
import { daysBetween, emiStatus, formatMoney, todayIso } from "./money";

export interface Reminder {
  id: string;
  page: SectionKey;
  icon: string;
  title: string;
  detail: string;
  /** Until it is due; negative when overdue. */
  days: number;
}

/** Bills due later than this stay hidden until they come into range. */
export const UPCOMING_DAYS = 30;

function cardReminders(vault: VaultData, today: string): Reminder[] {
  return vault.cards.flatMap((c) => {
    const bill = cardBill(c, vault.payments, today);
    if (!bill || bill.payment) return [];
    const amount = Number(c.amountDue);
    return {
      id: c.id,
      page: "cards" as const,
      icon: "💳",
      title: c.name,
      detail: [c.bank, c.cardNumber && `•••• ${c.cardNumber.slice(-4)}`, amount > 0 && formatMoney(amount)]
        .filter(Boolean)
        .join(" • "),
      days: daysBetween(today, bill.dueDate),
    };
  });
}

function emiReminders(vault: VaultData, today: string): Reminder[] {
  return vault.emis.flatMap((emi) => {
    const { next } = emiStatus(emi, vault.payments);
    if (!next) return [];
    return {
      id: emi.id,
      page: "emis" as const,
      icon: "📅",
      title: emi.name,
      detail: `${emi.lender} • EMI of ${formatMoney(Number(emi.emiAmount))}`,
      days: daysBetween(today, next.dueDate),
    };
  });
}

/** Overdue or due within the next 30 days, soonest first. Paid ones are left out. */
export function upcomingPayments(vault: VaultData, today = todayIso()): Reminder[] {
  return [...cardReminders(vault, today), ...emiReminders(vault, today)]
    .filter((r) => r.days <= UPCOMING_DAYS)
    .sort((a, b) => a.days - b.days);
}
