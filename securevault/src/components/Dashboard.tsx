import type { Card, CollectionKey, VaultData } from "../types/vault";
import { SECTIONS } from "./sections";

interface Props {
  vault: VaultData;
  onOpen: (key: CollectionKey) => void;
}

/** Days until the next occurrence of a day-of-month. */
function daysUntil(day: number, today: Date): number {
  const next = new Date(today.getFullYear(), today.getMonth(), day);
  if (next < new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
    next.setMonth(next.getMonth() + 1);
  }
  return Math.round((next.getTime() - new Date(today.toDateString()).getTime()) / 86_400_000);
}

function upcomingPayments(cards: Card[]) {
  const today = new Date();
  return cards
    .filter((c) => c.cardType === "Credit" && Number(c.paymentDueDate) >= 1 && Number(c.paymentDueDate) <= 31)
    .map((c) => ({ card: c, days: daysUntil(Number(c.paymentDueDate), today) }))
    .sort((a, b) => a.days - b.days)
    .slice(0, 5);
}

function expiringCards(cards: Card[]) {
  const now = new Date();
  const current = now.getFullYear() % 100 * 12 + now.getMonth() + 1;
  return cards.filter((c) => {
    const expiry = Number(c.expiryYear) * 12 + Number(c.expiryMonth);
    return expiry - current <= 2;
  });
}

export function Dashboard({ vault, onOpen }: Props) {
  const payments = upcomingPayments(vault.cards);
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
            <h2>Upcoming card payments</h2>
            <button onClick={() => onOpen("cards")}>View cards</button>
          </div>

          {payments.map(({ card, days }) => (
            <div className="mini-item" key={card.id}>
              <div className="mini-icon">💳</div>
              <div>
                <strong>{card.name}</strong>
                <span>{card.bank} • •••• {card.cardNumber.slice(-4)}</span>
              </div>
              <span className={days <= 3 ? "due-soon" : undefined}>
                {days === 0 ? "Due today" : `in ${days} day${days === 1 ? "" : "s"}`}
              </span>
            </div>
          ))}

          {payments.length === 0 && (
            <div className="empty">Add a payment due day to a credit card to see reminders here.</div>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Needs attention</h2>
          </div>

          {expiring.map((card) => (
            <div className="mini-item" key={card.id}>
              <div className="mini-icon">⏳</div>
              <div>
                <strong>{card.name}</strong>
                <span>Expires {card.expiryMonth}/{card.expiryYear}</span>
              </div>
            </div>
          ))}

          {expiring.length === 0 && <div className="empty">No cards expiring in the next two months.</div>}
        </section>
      </div>
    </>
  );
}
