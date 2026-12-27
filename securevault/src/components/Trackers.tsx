import { useState } from "react";
import type { Card, Emi, Loan, Payment } from "../types/vault";
import { cardBill } from "../lib/cardBills";
import {
  daysBetween,
  dueLabel,
  emiPaymentId,
  emiStatus,
  formatDate,
  formatMoney,
  isDate,
  loanStatus,
  todayIso,
} from "../lib/money";

interface TrackerProps {
  payments: Payment[];
  busy: boolean;
  onAddPayment: (payment: Payment) => Promise<void>;
  onRemovePayment: (id: string) => Promise<void>;
}

function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div
      className="progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
    >
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

function Totals({ items }: { items: { label: string; value: string }[] }) {
  return (
    <div className="totals">
      {items.map((t) => (
        <div key={t.label}>
          <span>{t.label}</span>
          <strong>{t.value}</strong>
        </div>
      ))}
    </div>
  );
}

/* ---------- EMIs ---------- */

export function EmiSummary({ emis, payments }: { emis: Emi[]; payments: Payment[] }) {
  const active = emis
    .map((emi) => ({ emi, status: emiStatus(emi, payments) }))
    .filter(({ status }) => status.next);
  const monthly = active.reduce((sum, { emi }) => sum + Number(emi.emiAmount), 0);
  const left = active.reduce((sum, { status }) => sum + status.amountLeft, 0);

  return (
    <Totals
      items={[
        { label: "EMIs per month", value: formatMoney(monthly) },
        { label: "Total left to pay", value: formatMoney(left) },
      ]}
    />
  );
}

export function EmiDetails({ emi, payments, busy, onAddPayment, onRemovePayment }: TrackerProps & { emi: Emi }) {
  const s = emiStatus(emi, payments);
  const days = s.next ? daysBetween(todayIso(), s.next.dueDate) : 0;
  const { lastPayment } = s;

  return (
    <div className="tracker">
      <div className="tracker-line">
        <strong>{formatMoney(Number(emi.emiAmount))} per month</strong>
        {s.next ? (
          <span className={days < 0 ? "badge badge-bad" : days <= 3 ? "badge badge-warn" : "badge"}>{dueLabel(days)}</span>
        ) : (
          <span className="badge badge-good">Fully paid</span>
        )}
      </div>

      <Progress value={s.paid} max={s.total} label={`${emi.name}: EMIs paid`} />

      <small>
        {s.paid} of {s.total} paid
        {s.next && ` • ${formatMoney(s.amountLeft)} left • Next EMI ${formatDate(s.next.dueDate)}`}
      </small>

      <div className="tracker-actions">
        {s.next && (
          <button
            className="secondary-button"
            disabled={busy}
            onClick={() =>
              onAddPayment({
                id: emiPaymentId(emi.id, s.next!.instalment),
                parentId: emi.id,
                instalment: String(s.next!.instalment),
                amount: emi.emiAmount,
                date: todayIso(),
              })
            }
          >
            ✓ Mark EMI {s.next.instalment} as paid
          </button>
        )}
        {lastPayment && (
          <button className="link-button" disabled={busy} onClick={() => onRemovePayment(lastPayment.id)}>
            Undo EMI {lastPayment.instalment}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- Credit card bills ---------- */

interface CardDetailsProps {
  card: Card;
  payments: Payment[];
  busy: boolean;
  onPaid: (cardId: string, month: string) => Promise<void>;
  onUndo: (paymentId: string) => Promise<void>;
}

export function CardDetails({ card, payments, busy, onPaid, onUndo }: CardDetailsProps) {
  const bill = cardBill(card, payments);
  if (!bill) return null;

  const { payment, lastPayment } = bill;
  const days = daysBetween(todayIso(), bill.dueDate);
  const amount = Number(payment ? payment.amount : card.amountDue);

  return (
    <div className="tracker">
      <div className="tracker-line">
        <strong>{amount > 0 ? `${formatMoney(amount)} bill` : "Card bill"}</strong>
        {payment ? (
          <span className="badge badge-good">Paid</span>
        ) : (
          <span className={days < 0 ? "badge badge-bad" : days <= 3 ? "badge badge-warn" : "badge"}>
            Pending • {dueLabel(days)}
          </span>
        )}
      </div>

      <small>
        Due {formatDate(bill.dueDate)}
        {payment && ` • Paid on ${formatDate(payment.date)}`}
      </small>

      <div className="tracker-actions">
        {!payment && (
          <button className="secondary-button" disabled={busy} onClick={() => onPaid(card.id, bill.month)}>
            ✓ Mark as paid
          </button>
        )}
        {lastPayment && (
          <button className="link-button" disabled={busy} onClick={() => onUndo(lastPayment.id)}>
            {payment ? "Undo" : `Undo last payment (${formatDate(lastPayment.date)})`}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- Money lent ---------- */

export function LoanSummary({ loans, payments }: { loans: Loan[]; payments: Payment[] }) {
  const all = loans.map((loan) => loanStatus(loan, payments));
  return (
    <Totals
      items={[
        { label: "Still to receive", value: formatMoney(all.reduce((sum, s) => sum + s.balance, 0)) },
        { label: "Received back", value: formatMoney(all.reduce((sum, s) => sum + s.returned, 0)) },
      ]}
    />
  );
}

export function LoanDetails({ loan, payments, busy, onAddPayment, onRemovePayment }: TrackerProps & { loan: Loan }) {
  const s = loanStatus(loan, payments);
  const [form, setForm] = useState<{ amount: string; date: string } | null>(null);
  const [error, setError] = useState("");
  const days = loan.dueDate ? daysBetween(todayIso(), loan.dueDate) : null;

  async function save() {
    if (!form) return;
    const amount = Number(form.amount);
    if (!(amount > 0)) return setError("Enter the amount you received.");
    if (amount > s.balance) return setError(`Only ${formatMoney(s.balance)} is pending.`);
    if (!isDate(form.date)) return setError("Choose the date you received it.");
    try {
      await onAddPayment({ id: crypto.randomUUID(), parentId: loan.id, amount: String(amount), date: form.date });
      setForm(null);
    } catch {
      setError("Could not save. Please try again.");
    }
  }

  return (
    <div className="tracker">
      <div className="tracker-line">
        <strong>{s.settled ? formatMoney(Number(loan.amount)) : `${formatMoney(s.balance)} pending`}</strong>
        {s.settled ? (
          <span className="badge badge-good">Fully returned</span>
        ) : (
          days !== null && (
            <span className={days < 0 ? "badge badge-bad" : days <= 3 ? "badge badge-warn" : "badge"}>{dueLabel(days)}</span>
          )
        )}
      </div>

      <Progress value={s.returned} max={Number(loan.amount)} label={`${loan.person}: money returned`} />

      <small>
        {formatMoney(s.returned)} of {formatMoney(Number(loan.amount))} returned • Given on {formatDate(loan.lentOn)}
      </small>

      {s.repayments.length > 0 && (
        <ul className="repayments">
          {s.repayments.map((p) => (
            <li key={p.id}>
              <span>
                {formatMoney(Number(p.amount))} on {formatDate(p.date)}
              </span>
              <button
                className="link-button"
                disabled={busy}
                aria-label={`Remove repayment of ${formatMoney(Number(p.amount))}`}
                onClick={() => {
                  if (window.confirm(`Remove the repayment of ${formatMoney(Number(p.amount))}?`)) onRemovePayment(p.id);
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {form ? (
        <form
          className="form-panel repayment-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="form-grid">
            <div>
              <label htmlFor={`repay-amount-${loan.id}`}>Amount received (₹)</label>
              <input
                id={`repay-amount-${loan.id}`}
                inputMode="decimal"
                autoComplete="off"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^\d.]/g, "") })}
              />
            </div>
            <div>
              <label htmlFor={`repay-date-${loan.id}`}>Received on</label>
              <input
                id={`repay-date-${loan.id}`}
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </div>
          </div>
          {error && <div className="error">{error}</div>}
          <div className="form-actions">
            <button type="button" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={busy}>
              Save
            </button>
          </div>
        </form>
      ) : (
        !s.settled && (
          <div className="tracker-actions">
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => {
                setError("");
                setForm({ amount: String(s.balance), date: todayIso() });
              }}
            >
              + Money received
            </button>
          </div>
        )
      )}
    </div>
  );
}
