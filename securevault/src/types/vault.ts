export interface Card {
  id: string;
  name: string;
  bank: string;
  cardholder: string;
  cardNumber: string;
  expiryMonth: string;
  expiryYear: string;
  cardType: "Credit" | "Debit";
  creditLimit?: string;
  billingDate?: string;
  paymentDueDate?: string;
  notes?: string;
}

export interface BankAccount {
  id: string;
  bank: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  accountType: "Savings" | "Current" | "Other";
  branch?: string;
  upiId?: string;
  notes?: string;
}

export interface VaultData {
  version: 1;
  createdAt: string;
  updatedAt: string;
  cards: Card[];
  bankAccounts: BankAccount[];
}