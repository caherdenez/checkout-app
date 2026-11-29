#!/usr/bin/env node
/**
 * End-to-end smoke test of a running checkout API against the payment gateway SANDBOX, with the
 * gateway's published test cards. It follows the same path as the web app:
 *
 *   product + stock -> acceptance terms -> card token (browser-side call, PUBLIC key)
 *   -> POST /transactions -> POST /transactions/:id/sync until final -> delivery -> stock
 *
 *   node scripts/sandbox-smoke.mjs                              # deployed API
 *   API_URL=http://localhost:3000 node scripts/sandbox-smoke.mjs # local API
 *
 * Only public values are needed: PAYMENT_API_URL and PAYMENT_PUBLIC_KEY, from the environment or,
 * when missing, from frontend/.env.local (VITE_PAYMENT_API_URL / VITE_PAYMENT_PUBLIC_KEY).
 * Each run buys one unit with the approved card, so the stock of that product goes down by one.
 * Sandbox only: real cards never work there and must never be used here.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const API_URL = (
  process.env.API_URL ?? 'https://checkout-api-linf.onrender.com'
).replace(/\/$/, '');

const localEnv = (() => {
  try {
    const text = readFileSync(
      new URL('../frontend/.env.local', import.meta.url),
      'utf8',
    );
    return Object.fromEntries(
      [...text.matchAll(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?/gm)].map((m) => [
        m[1],
        m[2].trim(),
      ]),
    );
  } catch {
    return {};
  }
})();
const PAYMENT_API_URL =
  process.env.PAYMENT_API_URL ?? localEnv.VITE_PAYMENT_API_URL;
const PAYMENT_PUBLIC_KEY =
  process.env.PAYMENT_PUBLIC_KEY ?? localEnv.VITE_PAYMENT_PUBLIC_KEY;

// The gateway's published sandbox test cards: any future expiry and any 3-digit CVC are valid.
const CARDS = [
  { name: 'approved card', number: '4242424242424242', expect: 'APPROVED' },
  { name: 'declined card', number: '4111111111111111', expect: 'DECLINED' },
];
const EXPIRY_YEAR = String((new Date().getFullYear() + 2) % 100).padStart(
  2,
  '0',
);
const FINAL = ['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'];
// The shared sandbox sometimes keeps a payment PENDING for minutes; the app then keeps it reserved.
const SYNC_TIMEOUT_MS = 180_000;

if (!PAYMENT_API_URL || !PAYMENT_PUBLIC_KEY) {
  console.error(
    'Set PAYMENT_API_URL and PAYMENT_PUBLIC_KEY, or create frontend/.env.local.',
  );
  process.exit(2);
}
if (
  !PAYMENT_PUBLIC_KEY.startsWith('pub_') ||
  !/sandbox/.test(PAYMENT_API_URL)
) {
  console.error(
    'Refusing to run: this smoke test only targets the sandbox with a public test key.',
  );
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(method, url, { body, headers = {} } = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90_000), // the free plan's API may be waking up
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}

async function expectOk(label, promise, statuses = [200, 201]) {
  const { status, data } = await promise;
  if (!statuses.includes(status)) {
    throw new Error(
      `${label}: HTTP ${status} ${JSON.stringify(data)?.slice(0, 200)}`,
    );
  }
  return data;
}

async function tokenize(number) {
  // Same request the browser makes; the card number never goes to our API.
  const data = await expectOk(
    'card tokenization',
    call('POST', `${PAYMENT_API_URL}/tokens/cards`, {
      headers: { authorization: `Bearer ${PAYMENT_PUBLIC_KEY}` },
      body: {
        number,
        cvc: '123',
        exp_month: '12',
        exp_year: EXPIRY_YEAR,
        card_holder: 'Sandbox Tester',
      },
    }),
  );
  if (typeof data?.data?.id !== 'string')
    throw new Error('card tokenization: no token in the answer');
  return data.data.id;
}

async function stockOf(productId) {
  return (
    await expectOk('product', call('GET', `${API_URL}/products/${productId}`))
  ).stock;
}

async function run(card, product) {
  const before = await stockOf(product.id);
  const terms = await expectOk(
    'payment terms',
    call('GET', `${API_URL}/payment/terms`),
  );
  const cardToken = await tokenize(card.number);

  const created = await expectOk(
    'create transaction',
    call('POST', `${API_URL}/transactions`, {
      body: {
        idempotencyKey: randomUUID(),
        productId: product.id,
        quantity: 1,
        cardToken,
        acceptanceToken: terms.terms.token,
        personalDataAuthToken: terms.personalDataAuth.token,
        customer: {
          email: 'sandbox.tester@example.com',
          fullName: 'Sandbox Tester',
          phone: '3001234567',
        },
        delivery: {
          address: 'Calle 1 # 2-3',
          city: 'Bogota',
          region: 'Cundinamarca',
          postalCode: '110111',
        },
      },
    }),
  );
  const auth = { 'x-access-key': created.accessKey };

  let tx = created;
  const deadline = Date.now() + SYNC_TIMEOUT_MS;
  while (!FINAL.includes(tx.status) && Date.now() < deadline) {
    await sleep(3000);
    tx = await expectOk(
      'sync',
      call('POST', `${API_URL}/transactions/${created.id}/sync`, {
        headers: auth,
      }),
    );
  }

  if (tx.status === 'PENDING') {
    // Not a failure of this app: the gateway has not decided yet. The stock stays reserved.
    console.log(
      `\n${card.name} (order ${created.reference.slice(0, 8)}, ${product.name})`,
    );
    console.log(
      `  WAIT  the gateway still reports PENDING after ${SYNC_TIMEOUT_MS / 1000}s; run again later`,
    );
    return 'pending';
  }

  const delivery = await expectOk(
    'delivery',
    call('GET', `${API_URL}/deliveries/${created.id}`, { headers: auth }),
  );
  const after = await stockOf(product.id);
  const expectedStock = card.expect === 'APPROVED' ? before - 1 : before;

  const checks = [
    [`status is ${card.expect}`, tx.status === card.expect, tx.status],
    [
      `delivery is ${card.expect === 'APPROVED' ? 'CONFIRMED' : 'PENDING'}`,
      delivery.status ===
        (card.expect === 'APPROVED' ? 'CONFIRMED' : 'PENDING'),
      delivery.status,
    ],
    [`stock ${before} -> ${expectedStock}`, after === expectedStock, after],
  ];
  console.log(
    `\n${card.name} (order ${created.reference.slice(0, 8)}, ${product.name})`,
  );
  for (const [label, ok, actual] of checks)
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${actual})`}`,
    );
  return checks.every(([, ok]) => ok) ? 'pass' : 'fail';
}

const products = await expectOk('products', call('GET', `${API_URL}/products`));
// The product with the most stock, so runs never use up the low-stock one the demo shows.
const product = products
  .filter((p) => p.stock > 0)
  .sort((a, b) => b.stock - a.stock)[0];
if (!product) throw new Error('No product has stock');
console.log(`API ${API_URL}\nGateway ${PAYMENT_API_URL} (sandbox)`);

const results = [];
for (const card of CARDS) {
  try {
    results.push(await run(card, product));
  } catch (error) {
    console.log(`\n${card.name}\n  FAIL  ${error.message}`);
    results.push('fail');
  }
}
if (results.includes('fail')) {
  console.log('\nSome checks failed.');
  process.exit(1);
}
if (results.includes('pending')) {
  console.log(
    '\nNo failures, but the gateway left a payment PENDING: inconclusive, run again later.',
  );
  process.exit(3);
}
console.log('\nAll checks passed.');
