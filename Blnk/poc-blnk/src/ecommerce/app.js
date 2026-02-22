import { BlnkClient } from "../blnk-client.js";
import { CATALOG, findProduct, listCatalogLines } from "./catalog.js";
import { getStatePath, readState, writeState } from "./state.js";

function createClient() {
  return new BlnkClient({
    baseUrl: process.env.BLNK_BASE_URL || "http://localhost:5001",
    apiKey: process.env.BLNK_KEY || undefined,
  });
}

function nowSuffix() {
  return `${Date.now()}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toMajorAmount(minorAmount, precision) {
  if (!precision) {
    return minorAmount;
  }
  return minorAmount / precision;
}

async function waitForBalanceValue({ client, balanceId, expectedDelta, timeoutMs = 90000, intervalMs = 1500 }) {
  const startedAt = Date.now();
  const initial = await client.getBalance(balanceId);
  const initialBalance = toNumber(initial.balance);

  while (Date.now() - startedAt < timeoutMs) {
    await sleep(intervalMs);
    const current = await client.getBalance(balanceId);
    const currentBalance = toNumber(current.balance);
    if (currentBalance - initialBalance === expectedDelta) {
      return current;
    }
  }

  throw new Error(`Timeout en attente d'application transaction sur balance ${balanceId}`);
}

function requireStateId(value, label) {
  if (!value) {
    throw new Error(`Etat invalide: ${label} manquant. Exécute d'abord: npm run app:seed`);
  }
  return value;
}

function toOrderSummary(order) {
  return {
    orderId: order.orderId,
    sku: order.sku,
    quantity: order.quantity,
    totalXof: order.totalXof,
    platformFeeXof: order.platformFeeXof,
    sellerPayoutXof: order.sellerPayoutXof,
    status: order.status,
    refundedAt: order.refundedAt || null,
    createdAt: order.createdAt,
  };
}

function findOrderOrThrow(state, orderId) {
  const order = state.orders.find((item) => item.orderId === orderId);
  if (!order) {
    throw new Error(`Commande introuvable: ${orderId}`);
  }
  return order;
}

async function seed() {
  const client = createClient();
  const state = await readState();

  await client.health();
  const suffix = nowSuffix();

  const ledger = await client.createLedger({
    name: `ecommerce-ledger-${suffix}`,
    meta_data: { app: "poc-blnk-ecommerce" },
  });

  const platformIdentity = await client.createIdentity({
    first_name: "Platform",
    last_name: "BLNK Shop",
    email_address: `platform.${suffix}@shop.local`,
    category: "business",
    identity_type: "organization",
    country: "CI",
    meta_data: { role: "platform", app: "poc-blnk-ecommerce" },
  });

  const sellerIdentity = await client.createIdentity({
    first_name: "Vendor",
    last_name: "One",
    email_address: `seller.${suffix}@shop.local`,
    category: "merchant",
    identity_type: "individual",
    country: "CI",
    meta_data: { role: "seller", app: "poc-blnk-ecommerce" },
  });

  const customerIdentity = await client.createIdentity({
    first_name: "Customer",
    last_name: "One",
    email_address: `customer.${suffix}@shop.local`,
    category: "customer",
    identity_type: "individual",
    country: "CI",
    meta_data: { role: "customer", app: "poc-blnk-ecommerce" },
  });

  const precision = state.business.precision;

  const platformBalance = await client.createBalance({
    ledger_id: ledger.ledger_id,
    identity_id: platformIdentity.identity_id,
    currency: state.business.currency,
    precision,
    meta_data: { role: "platform_wallet", app: "poc-blnk-ecommerce" },
  });

  const sellerBalance = await client.createBalance({
    ledger_id: ledger.ledger_id,
    identity_id: sellerIdentity.identity_id,
    currency: state.business.currency,
    precision,
    meta_data: { role: "seller_wallet", app: "poc-blnk-ecommerce" },
  });

  const customerBalance = await client.createBalance({
    ledger_id: ledger.ledger_id,
    identity_id: customerIdentity.identity_id,
    currency: state.business.currency,
    precision,
    meta_data: { role: "customer_wallet", app: "poc-blnk-ecommerce" },
  });

  state.ledger = ledger.ledger_id;
  state.identities = {
    platform: platformIdentity.identity_id,
    seller: sellerIdentity.identity_id,
    customer: customerIdentity.identity_id,
  };
  state.balances = {
    platform: platformBalance.balance_id,
    seller: sellerBalance.balance_id,
    customer: customerBalance.balance_id,
  };
  state.orders = [];
  state.transactions = [];

  await writeState(state);

  console.log("✅ Seed terminé");
  console.log("state:", getStatePath());
  console.log(JSON.stringify({ ledger: state.ledger, identities: state.identities, balances: state.balances }, null, 2));
}

async function topup(amountXof) {
  if (!Number.isFinite(amountXof) || amountXof <= 0) {
    throw new Error("Montant topup invalide. Exemple: npm run app:topup -- 50000");
  }

  const client = createClient();
  const state = await readState();
  const platformBalanceId = requireStateId(state.balances.platform, "balance platform");
  const customerBalanceId = requireStateId(state.balances.customer, "balance customer");

  const customerBefore = await client.getBalance(customerBalanceId);
  const customerBeforeAmount = toNumber(customerBefore.balance);

  const tx = await client.createTransaction({
    amount: amountXof,
    precision: state.business.precision,
    currency: state.business.currency,
    source: platformBalanceId,
    destination: customerBalanceId,
    description: `Topup customer ${amountXof} ${state.business.currency}`,
    reference: `topup-${nowSuffix()}`,
    allow_overdraft: true,
    meta_data: { app: "poc-blnk-ecommerce", flow: "topup" },
  });

  const expectedDeltaMinor = amountXof * state.business.precision;
  const customerAfter = await waitForBalanceValue({
    client,
    balanceId: customerBalanceId,
    expectedDelta: expectedDeltaMinor,
  });

  const customerAfterAmount = toNumber(customerAfter.balance);

  state.transactions.push({
    type: "topup",
    transactionId: tx.transaction_id,
    amountXof,
    createdAt: new Date().toISOString(),
  });
  await writeState(state);

  console.log("✅ Topup effectué", {
    amountXof,
    transactionId: tx.transaction_id,
    customerBalanceBeforeMinor: customerBeforeAmount,
    customerBalanceAfterMinor: customerAfterAmount,
  });
}

async function checkout(sku, quantityValue) {
  const quantity = Number.parseInt(quantityValue, 10);
  if (!sku || !Number.isInteger(quantity) || quantity <= 0) {
    throw new Error("Usage: npm run app:checkout -- <SKU> <QUANTITE>");
  }

  const product = findProduct(sku);
  if (!product) {
    throw new Error(`SKU introuvable: ${sku}. Voir: npm run app:catalog`);
  }

  const client = createClient();
  const state = await readState();

  const customerBalanceId = requireStateId(state.balances.customer, "balance customer");
  const platformBalanceId = requireStateId(state.balances.platform, "balance platform");
  const sellerBalanceId = requireStateId(state.balances.seller, "balance seller");

  const [customerBefore, sellerBefore] = await Promise.all([
    client.getBalance(customerBalanceId),
    client.getBalance(sellerBalanceId),
  ]);

  const customerBeforeAmount = toNumber(customerBefore.balance);
  const sellerBeforeAmount = toNumber(sellerBefore.balance);

  const totalXof = product.priceXof * quantity;
  const platformFeeXof = Math.round((totalXof * state.business.feePercent) / 100);
  const sellerPayoutXof = totalXof - platformFeeXof;

  const checkoutTx = await client.createTransaction({
    amount: totalXof,
    precision: state.business.precision,
    currency: state.business.currency,
    source: customerBalanceId,
    destination: platformBalanceId,
    description: `Checkout ${product.name} x${quantity}`,
    reference: `checkout-${nowSuffix()}`,
    allow_overdraft: false,
    meta_data: { app: "poc-blnk-ecommerce", flow: "checkout", sku: product.sku },
  });

  const sellerPayoutTx = await client.createTransaction({
    amount: sellerPayoutXof,
    precision: state.business.precision,
    currency: state.business.currency,
    source: platformBalanceId,
    destination: sellerBalanceId,
    description: `Payout vendeur pour ${product.name} x${quantity}`,
    reference: `payout-${nowSuffix()}`,
    allow_overdraft: true,
    meta_data: { app: "poc-blnk-ecommerce", flow: "settlement", sku: product.sku },
  });

  const customerExpectedDeltaMinor = -1 * totalXof * state.business.precision;
  const sellerExpectedDeltaMinor = sellerPayoutXof * state.business.precision;

  const [customerAfter, sellerAfter] = await Promise.all([
    waitForBalanceValue({
      client,
      balanceId: customerBalanceId,
      expectedDelta: customerExpectedDeltaMinor,
    }),
    waitForBalanceValue({
      client,
      balanceId: sellerBalanceId,
      expectedDelta: sellerExpectedDeltaMinor,
    }),
  ]);

  const order = {
    orderId: `ord-${nowSuffix()}`,
    sku: product.sku,
    productName: product.name,
    quantity,
    totalXof,
    platformFeeXof,
    sellerPayoutXof,
    checkoutTransactionId: checkoutTx.transaction_id,
    sellerPayoutTransactionId: sellerPayoutTx.transaction_id,
    status: "PAID",
    createdAt: new Date().toISOString(),
  };

  state.orders.push(order);
  state.transactions.push(
    {
      type: "checkout",
      transactionId: checkoutTx.transaction_id,
      amountXof: totalXof,
      createdAt: new Date().toISOString(),
    },
    {
      type: "seller_payout",
      transactionId: sellerPayoutTx.transaction_id,
      amountXof: sellerPayoutXof,
      createdAt: new Date().toISOString(),
    }
  );

  await writeState(state);

  console.log("✅ Checkout terminé");
  console.log(
    JSON.stringify(
      {
        customerBalanceBeforeMinor: customerBeforeAmount,
        customerBalanceAfterMinor: toNumber(customerAfter.balance),
        sellerBalanceBeforeMinor: sellerBeforeAmount,
        sellerBalanceAfterMinor: toNumber(sellerAfter.balance),
      },
      null,
      2
    )
  );
  console.log(JSON.stringify(toOrderSummary(order), null, 2));
}

async function report() {
  const client = createClient();
  const state = await readState();

  const platformBalanceId = requireStateId(state.balances.platform, "balance platform");
  const sellerBalanceId = requireStateId(state.balances.seller, "balance seller");
  const customerBalanceId = requireStateId(state.balances.customer, "balance customer");

  const [platformBalance, sellerBalance, customerBalance] = await Promise.all([
    client.getBalance(platformBalanceId),
    client.getBalance(sellerBalanceId),
    client.getBalance(customerBalanceId),
  ]);

  console.log("📊 Rapport e-commerce");
  const precision = state.business.precision;
  const platformMinor = toNumber(platformBalance.balance);
  const sellerMinor = toNumber(sellerBalance.balance);
  const customerMinor = toNumber(customerBalance.balance);

  console.log(
    JSON.stringify(
      {
        walletBalancesMinor: {
          platform: platformMinor,
          seller: sellerMinor,
          customer: customerMinor,
          currency: state.business.currency,
          precision,
        },
        walletBalancesMajor: {
          platform: toMajorAmount(platformMinor, precision),
          seller: toMajorAmount(sellerMinor, precision),
          customer: toMajorAmount(customerMinor, precision),
          currency: state.business.currency,
        },
        ordersCount: state.orders.length,
        orders: state.orders.map(toOrderSummary),
        statePath: getStatePath(),
      },
      null,
      2
    )
  );
}

async function refund(orderId) {
  if (!orderId) {
    throw new Error("Usage: npm run app:refund -- <ORDER_ID>");
  }

  const client = createClient();
  const state = await readState();
  const order = findOrderOrThrow(state, orderId);

  if (order.status !== "PAID") {
    throw new Error(`La commande ${orderId} n'est pas remboursable (status=${order.status})`);
  }

  const platformBalanceId = requireStateId(state.balances.platform, "balance platform");
  const sellerBalanceId = requireStateId(state.balances.seller, "balance seller");
  const customerBalanceId = requireStateId(state.balances.customer, "balance customer");

  const [sellerBefore, customerBefore] = await Promise.all([
    client.getBalance(sellerBalanceId),
    client.getBalance(customerBalanceId),
  ]);

  const sellerBeforeMinor = toNumber(sellerBefore.balance);
  const customerBeforeMinor = toNumber(customerBefore.balance);

  const reversePayoutTx = await client.createTransaction({
    amount: order.sellerPayoutXof,
    precision: state.business.precision,
    currency: state.business.currency,
    source: sellerBalanceId,
    destination: platformBalanceId,
    description: `Reverse payout pour refund ${order.orderId}`,
    reference: `reverse-payout-${nowSuffix()}`,
    allow_overdraft: true,
    meta_data: { app: "poc-blnk-ecommerce", flow: "refund_reverse_payout", order_id: order.orderId },
  });

  const customerRefundTx = await client.createTransaction({
    amount: order.totalXof,
    precision: state.business.precision,
    currency: state.business.currency,
    source: platformBalanceId,
    destination: customerBalanceId,
    description: `Refund client pour ${order.orderId}`,
    reference: `refund-customer-${nowSuffix()}`,
    allow_overdraft: true,
    meta_data: { app: "poc-blnk-ecommerce", flow: "refund_customer", order_id: order.orderId },
  });

  const sellerExpectedDeltaMinor = -1 * order.sellerPayoutXof * state.business.precision;
  const customerExpectedDeltaMinor = order.totalXof * state.business.precision;

  const [sellerAfter, customerAfter] = await Promise.all([
    waitForBalanceValue({
      client,
      balanceId: sellerBalanceId,
      expectedDelta: sellerExpectedDeltaMinor,
    }),
    waitForBalanceValue({
      client,
      balanceId: customerBalanceId,
      expectedDelta: customerExpectedDeltaMinor,
    }),
  ]);

  order.status = "REFUNDED";
  order.refundedAt = new Date().toISOString();
  order.refundTransactions = {
    reversePayoutTransactionId: reversePayoutTx.transaction_id,
    customerRefundTransactionId: customerRefundTx.transaction_id,
  };

  state.transactions.push(
    {
      type: "refund_reverse_payout",
      transactionId: reversePayoutTx.transaction_id,
      amountXof: order.sellerPayoutXof,
      orderId: order.orderId,
      createdAt: new Date().toISOString(),
    },
    {
      type: "refund_customer",
      transactionId: customerRefundTx.transaction_id,
      amountXof: order.totalXof,
      orderId: order.orderId,
      createdAt: new Date().toISOString(),
    }
  );

  await writeState(state);

  console.log("✅ Refund terminé");
  console.log(
    JSON.stringify(
      {
        orderId: order.orderId,
        previousStatus: "PAID",
        newStatus: order.status,
        reversePayoutTransactionId: reversePayoutTx.transaction_id,
        customerRefundTransactionId: customerRefundTx.transaction_id,
        sellerBalanceBeforeMinor: sellerBeforeMinor,
        sellerBalanceAfterMinor: toNumber(sellerAfter.balance),
        customerBalanceBeforeMinor: customerBeforeMinor,
        customerBalanceAfterMinor: toNumber(customerAfter.balance),
      },
      null,
      2
    )
  );
}

function showCatalog() {
  console.log("🛍️ Catalogue");
  for (const line of listCatalogLines()) {
    console.log(`- ${line}`);
  }
}

function showHelp() {
  console.log(`
Usage:
  npm run app:seed
  npm run app:catalog
  npm run app:topup -- <montantXOF>
  npm run app:checkout -- <SKU> <quantite>
  npm run app:refund -- <ORDER_ID>
  npm run app:report
`);
}

async function main() {
  const command = process.argv[2];

  switch (command) {
    case "seed":
      await seed();
      break;
    case "catalog":
      showCatalog();
      break;
    case "topup":
      await topup(Number.parseInt(process.argv[3], 10));
      break;
    case "checkout":
      await checkout(process.argv[3], process.argv[4]);
      break;
    case "report":
      await report();
      break;
    case "refund":
      await refund(process.argv[3]);
      break;
    default:
      showHelp();
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("❌", error.message);
  process.exit(1);
});
