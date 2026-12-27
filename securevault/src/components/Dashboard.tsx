import type { Card, VaultData } from "../types/vault";
import { daysBetween, dueLabel, emiStatus, formatMoney, loanStatus, todayIso } from "../lib/money";
import { SECTIONS, type SectionKey } from "./sections";

interface Props {
  vault: VaultData;
  onOpen: (key: SectionKey) => void;
}

/** Days until the next occurrence of a day-of-month. */
function daysUntil(day: number, today: Date): number {
  const next = new Date(today.getFullYear(), today.getMonth(), day);
  if (next < new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
    next.setMonth(next.getMonth() + 1);
  }
  return Math.round((next.getTime() - new Date(today.toDateString()).getTime()) / 86_400_000);
}

interface Reminder {
  id: string;
  page: SectionKey;
  icon: string;
  title: string;
  detail: string;
  days: number;
}

function cardReminders(cards: Card[]): Reminder[] {
  const today = new Date();
  return cards
    .filter((c) => c.cardType === "Credit" && Number(c.paymentDueDate) >= 1 && Number(c.paymentDueDate) <= 31)
    .map((c) => ({
      id: c.id,
      page: "cards",
      icon: "💳",
      title: c.name,
      detail: [
        c.bank,
        c.cardNumber && `•••• ${c.cardNumber.slice(-4)}`,
        Number(c.amountDue) > 0 && formatMoney(Number(c.amountDue)),
      ]
        .filter(Boolean)
        .join(" • "),
      days: daysUntil(Number(c.paymentDueDate), today),
    }));
}

function emiReminders(vault: VaultData): Reminder[] {
  return vault.emis.flatMap((emi) => {
    const { next } = emiStatus(emi, vault.payments);
    if (!next) return [];
    return {
      id: emi.id,
      page: "emis" as const,
      icon: "📅",
      title: emi.name,
      detail: `${emi.lender} • EMI of ${formatMoney(Number(emi.emiAmount))}`,
      days: daysBetween(todayIso(), next.dueDate),
    };
  });
}

/** Money due back within a week, or already late. */
function loanReminders(vault: VaultData): Reminder[] {
  return vault.loans.flatMap((loan) => {
    const { balance, settled } = loanStatus(loan, vault.payments);
    if (settled || !loan.dueDate) return [];
    const days = daysBetween(todayIso(), loan.dueDate);
    if (days > 7) return [];
    return {
      id: loan.id,
      page: "loans" as const,
      icon: "🤝",
      title: loan.person,
      detail: `${formatMoney(balance)} to receive`,
      days,
    };
  });
}

function ReminderRow({ reminder, onOpen }: { reminder: Reminder; onOpen: Props["onOpen"] }) {
  return (
    <button className="mini-item" onClick={() => onOpen(reminder.page)}>
      <div className="mini-icon">{reminder.icon}</div>
      <div>
        <strong>{reminder.title}</strong>
        <span>{reminder.detail}</span>
      </div>
      <span className={reminder.days <= 3 ? "due-soon" : undefined}>{dueLabel(reminder.days)}</span>
    </button>
  );
}

function expiringCards(cards: Card[]) {
  const now = new Date();
  const current = now.getFullYear() % 100 * 12 + now.getMonth() + 1;
  return cards.filter((c) => {
    if (!c.expiryMonth || !c.expiryYear) return false;
    const expiry = Number(c.expiryYear) * 12 + Number(c.expiryMonth);
    return expiry - current <= 2;
  });
}

export function Dashboard({ vault, onOpen }: Props) {
  const payments = [...cardReminders(vault.cards), ...emiReminders(vault)].sort((a, b) => a.days - b.days).slice(0, 6);
  const toReceive = loanReminders(vault).sort((a, b) => a.days - b.days);
  const expiring = expiringCards(vault.cards);

  return (
    <>
      <div className="stats-grid">
        {SECTIONS.map((section) => (
          <button className="stat-card" key={section.key} onClick={() => onOpen(section.key)}>
            <div className="stat-icon">{section.icon}</div>
            <div>
              <strong>{vault[section.key].length}</strong>
              <span>{section.title}</span>
            </div>
          </button>
        ))}
      </div>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-header">
            <h2>Upcoming payments</h2>
          </div>

          {payments.map((r) => (
            <ReminderRow key={r.id} reminder={r} onOpen={onOpen} />
          ))}

          {payments.length === 0 && (
            <div className="empty">Add an EMI, or a payment due day on a credit card, to see reminders here.</div>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Needs attention</h2>
          </div>

          {toReceive.map((r) => (
            <ReminderRow key={r.id} reminder={r} onOpen={onOpen} />
          ))}

          {expiring.map((card) => (
            <div className="mini-item" key={card.id}>
              <div className="mini-icon">⏳</div>
              <div>
                <strong>{card.name}</strong>
                <span>Expires {card.expiryMonth}/{card.expiryYear}</span>
              </div>
            </div>
          ))}

          {expiring.length === 0 && toReceive.length === 0 && (
            <div className="empty">Nothing right now. Expiring cards and money due back to you appear here.</div>
          )}
        </section>
      </div>
    </>
  );
}
