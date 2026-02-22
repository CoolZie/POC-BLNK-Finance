import { BlnkClient } from "./blnk-client.js";

function required(value, label) {
  if (!value) {
    throw new Error(`Champ requis manquant: ${label}`);
  }
  return value;
}

async function runDemo() {
  const client = new BlnkClient({
    baseUrl: process.env.BLNK_BASE_URL || "http://localhost:5001",
    apiKey: process.env.BLNK_KEY || undefined,
  });

  const suffix = Date.now();

  console.log("1) Vérification Blnk...");
  const health = await client.health();
  console.log("Blnk:", health);

  console.log("2) Création d'un ledger...");
  const ledger = await client.createLedger({
    name: `ledger-node-${suffix}`,
    meta_data: { source: "poc-nodejs" },
  });
  const ledgerId = required(ledger?.ledger_id, "ledger_id");
  console.log("ledger_id:", ledgerId);

  console.log("3) Création identité source...");
  const sourceIdentity = await client.createIdentity({
    first_name: "Alice",
    last_name: `Source-${suffix}`,
    email_address: `alice.${suffix}@example.com`,
    category: "individual",
    identity_type: "individual",
    country: "CI",
    meta_data: { role: "sender", source: "poc-nodejs" },
  });
  const sourceIdentityId = required(sourceIdentity?.identity_id, "source identity_id");
  console.log("source identity_id:", sourceIdentityId);

  console.log("4) Création identité destination...");
  const destinationIdentity = await client.createIdentity({
    first_name: "Bob",
    last_name: `Dest-${suffix}`,
    email_address: `bob.${suffix}@example.com`,
    category: "individual",
    identity_type: "individual",
    country: "CI",
    meta_data: { role: "receiver", source: "poc-nodejs" },
  });
  const destinationIdentityId = required(destinationIdentity?.identity_id, "destination identity_id");
  console.log("destination identity_id:", destinationIdentityId);

  console.log("5) Création balance source...");
  const sourceBalance = await client.createBalance({
    ledger_id: ledgerId,
    identity_id: sourceIdentityId,
    currency: "XOF",
    precision: 100,
    meta_data: { label: "wallet-source", source: "poc-nodejs" },
  });
  const sourceBalanceId = required(sourceBalance?.balance_id, "source balance_id");
  console.log("source balance_id:", sourceBalanceId);

  console.log("6) Création balance destination...");
  const destinationBalance = await client.createBalance({
    ledger_id: ledgerId,
    identity_id: destinationIdentityId,
    currency: "XOF",
    precision: 100,
    meta_data: { label: "wallet-destination", source: "poc-nodejs" },
  });
  const destinationBalanceId = required(destinationBalance?.balance_id, "destination balance_id");
  console.log("destination balance_id:", destinationBalanceId);

  console.log("7) Création transaction...");
  const transaction = await client.createTransaction({
    amount: 1500,
    precision: 100,
    currency: "XOF",
    source: sourceBalanceId,
    destination: destinationBalanceId,
    description: "Transfert POC Node.js",
    reference: `poc-ref-${suffix}`,
    allow_overdraft: true,
    meta_data: { use_case: "poc", source: "poc-nodejs" },
  });

  console.log("transaction_id:", transaction?.transaction_id);
  console.log("\n✅ POC terminé avec succès.");
  console.log(JSON.stringify({ ledgerId, sourceIdentityId, destinationIdentityId, sourceBalanceId, destinationBalanceId, transactionId: transaction?.transaction_id }, null, 2));
}

runDemo().catch((error) => {
  console.error("\n❌ Erreur POC:", error.message);
  process.exit(1);
});
