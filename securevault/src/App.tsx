import { useEffect, useState } from "react";
import "./App.css";

import {
  generateVaultKey,
  createVaultEncryption,
  unwrapVaultKey,
  decryptVaultData,
  buildEncryptedVault,
  type EncryptedVault,
} from "./crypto/vaultCrypto";

import {
  loadEncryptedVault,
  saveEncryptedVault,
} from "./storage/vaultStorage";

import type {
  VaultData,
  Card,
  BankAccount,
} from "./types/vault";

function createEmptyVault(): VaultData {
  const now = new Date().toISOString();

  return {
    version: 1,
    createdAt: now,
    updatedAt: now,
    cards: [],
    bankAccounts: [],
  };
}

function App() {
  const [encryptedVault, setEncryptedVault] =
    useState<EncryptedVault | null>(null);

  const [vault, setVault] =
    useState<VaultData | null>(null);

  const [vaultKey, setVaultKey] =
  useState<CryptoKey | null>(null);

  const [password, setPassword] =
    useState("");

  const [confirmPassword, setConfirmPassword] =
    useState("");

  const [error, setError] =
    useState("");

  const [loading, setLoading] =
    useState(false);

  const [cardName, setCardName] =
    useState("");

  const [cardBank, setCardBank] =
    useState("");

  const [cardNumber, setCardNumber] =
    useState("");

  async function checkExistingVault() {
    const existing = await loadEncryptedVault();

    setEncryptedVault(existing);
  }

  useEffect(() => {
    checkExistingVault();
  }, []);

  async function createVault() {
  setError("");

  if (password.length < 12) {
    setError(
      "Use a master password with at least 12 characters."
    );
    return;
  }

  if (password !== confirmPassword) {
    setError("Passwords do not match.");
    return;
  }

  try {
    setLoading(true);

    // Create the empty vault.
    const newVault = createEmptyVault();

    // Generate a completely random Vault Key.
    const newVaultKey =
      await generateVaultKey();

    // Use the master password ONLY to protect
    // the Vault Key.
    const encryptionMetadata =
      await createVaultEncryption(
        password,
        newVaultKey
      );

    // Encrypt the actual vault with the Vault Key.
    const encrypted =
      await buildEncryptedVault(
        newVault,
        newVaultKey,
        encryptionMetadata
      );

    // Save only encrypted information.
    await saveEncryptedVault(encrypted);

    setEncryptedVault(encrypted);
    setVault(newVault);

    // Keep the Vault Key in memory.
    setVaultKey(newVaultKey);

    // IMPORTANT:
    // Remove the master password from React state.
    setPassword("");
    setConfirmPassword("");
  } catch (err) {
    console.error(
      "Failed to create vault:",
      err
    );

    setError(
      "Unable to create the vault."
    );
  } finally {
    setLoading(false);
  }
}

  async function unlockVault() {
  setError("");

  if (!encryptedVault) {
    return;
  }

  try {
    setLoading(true);

    // Use the master password ONLY during unlock.
    const unlockedVaultKey =
      await unwrapVaultKey(
        encryptedVault,
        password
      );

    // Decrypt the vault using the unwrapped key.
    const decrypted =
      await decryptVaultData(
        encryptedVault,
        unlockedVaultKey
      );

    // Store the actual Vault Key for the session.
    setVaultKey(unlockedVaultKey);

    setVault(decrypted);

    // IMPORTANT:
    // Remove master password from React state.
    setPassword("");
  } catch (err) {
    console.error(
      "Failed to unlock vault:",
      err
    );

    setError(
      "Incorrect password or corrupted vault."
    );
  } finally {
    setLoading(false);
  }
}

  async function saveVault(
  updatedVault: VaultData
) {
  if (!vaultKey || !encryptedVault) {
    throw new Error(
      "Vault is locked."
    );
  }

  const encrypted =
    await buildEncryptedVault(
      updatedVault,
      vaultKey,
      {
        kdf: encryptedVault.kdf,
        keyEncryption:
          encryptedVault.keyEncryption,
      }
    );

  await saveEncryptedVault(
    encrypted
  );

  setEncryptedVault(
    encrypted
  );

  setVault(
    updatedVault
  );
}

  async function addCard() {
  setError("");

  if (!vault) {
    setError("Vault is locked.");
    return;
  }

  if (!vaultKey) {
    setError("Vault key is unavailable.");
    return;
  }

  if (!cardName || !cardBank || !cardNumber) {
    setError(
      "Please complete the card details."
    );
    return;
  }

  try {
    setLoading(true);

    const card: Card = {
      id: crypto.randomUUID(),
      name: cardName,
      bank: cardBank,
      cardholder: "Test User",
      cardNumber,
      expiryMonth: "08",
      expiryYear: "29",
      cardType: "Credit",
    };

    const updatedVault: VaultData = {
      ...vault,
      cards: [...vault.cards, card],
      updatedAt: new Date().toISOString(),
    };

    await saveVault(updatedVault);

    setCardName("");
    setCardBank("");
    setCardNumber("");
  } catch (err) {
    console.error("Failed to add card:", err);

    setError(
      "Unable to save the card. Check the browser console for details."
    );
  } finally {
    setLoading(false);
  }
}

function lockVault() {
  setVault(null);

  // Remove the Vault Key from application state.
  setVaultKey(null);

  // Ensure password state is also cleared.
  setPassword("");
  setConfirmPassword("");

  setError("");
}

  if (!encryptedVault) {
    return (
      <main className="container">
        <div className="card">
          <h1>🔐 SecureVault</h1>

          <p className="subtitle">
            Create your encrypted local vault
          </p>

          <input
            type="password"
            placeholder="Master password"
            value={password}
            onChange={(e) =>
              setPassword(e.target.value)
            }
          />

          <input
            type="password"
            placeholder="Confirm master password"
            value={confirmPassword}
            onChange={(e) =>
              setConfirmPassword(e.target.value)
            }
          />

          <button
            onClick={createVault}
            disabled={loading}
          >
            {loading
              ? "Creating..."
              : "Create Secure Vault"}
          </button>

          {error && (
            <p className="error">{error}</p>
          )}

          <p className="warning">
            Do not use real financial information
            during Phase 1 testing.
          </p>
        </div>
      </main>
    );
  }

  if (!vault) {
    return (
      <main className="container">
        <div className="card">
          <h1>🔐 SecureVault</h1>

          <p className="subtitle">
            Enter your master password
          </p>

          <input
            type="password"
            placeholder="Master password"
            value={password}
            onChange={(e) =>
              setPassword(e.target.value)
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                unlockVault();
              }
            }}
          />

          <button
            onClick={unlockVault}
            disabled={loading}
          >
            {loading
              ? "Unlocking..."
              : "Unlock Vault"}
          </button>

          {error && (
            <p className="error">{error}</p>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="container">
      <div className="header">
        <div>
          <h1>🔐 SecureVault</h1>
          <p>Local encrypted vault</p>
        </div>

        <button
          className="lock"
          onClick={lockVault}
        >
          🔒 Lock
        </button>
      </div>

      <section className="stats">
        <div className="stat">
          <strong>{vault.cards.length}</strong>
          <span>Cards</span>
        </div>

        <div className="stat">
          <strong>
            {vault.bankAccounts.length}
          </strong>
          <span>Bank Accounts</span>
        </div>
      </section>

      <section className="card">
        <h2>Add Test Card</h2>

        <input
          placeholder="Card name"
          value={cardName}
          onChange={(e) =>
            setCardName(e.target.value)
          }
        />

        <input
          placeholder="Bank"
          value={cardBank}
          onChange={(e) =>
            setCardBank(e.target.value)
          }
        />

        <input
          placeholder="Test card number"
          value={cardNumber}
          onChange={(e) =>
            setCardNumber(e.target.value)
          }
        />

        <button
          onClick={addCard}
          disabled={loading}
        >
          {loading ? "Saving..." : "Add Card"}
        </button>
      </section>

      <section>
        <h2>Cards</h2>

        {vault.cards.length === 0 && (
          <p>No cards added.</p>
        )}

        {vault.cards.map((card) => (
          <div
            className="item"
            key={card.id}
          >
            <strong>{card.name}</strong>

            <span>{card.bank}</span>

            <span>
              •••• •••• ••••{" "}
              {card.cardNumber.slice(-4)}
            </span>
          </div>
        ))}
      </section>

      {error && (
        <p className="error">{error}</p>
      )}
    </main>
  );
}

export default App;