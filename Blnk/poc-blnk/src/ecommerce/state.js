import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const DATA_PATH = resolve(process.cwd(), ".data", "store-state.json");

const DEFAULT_STATE = {
  business: {
    name: "BLNK Shop",
    currency: "XOF",
    precision: 100,
    feePercent: 5,
  },
  ledger: null,
  identities: {
    platform: null,
    seller: null,
    customer: null,
  },
  balances: {
    platform: null,
    seller: null,
    customer: null,
  },
  orders: [],
  transactions: [],
};

export async function readState() {
  try {
    const raw = await readFile(DATA_PATH, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") {
      return structuredClone(DEFAULT_STATE);
    }
    throw error;
  }
}

export async function writeState(state) {
  await mkdir(dirname(DATA_PATH), { recursive: true });
  await writeFile(DATA_PATH, JSON.stringify(state, null, 2), "utf8");
}

export function getStatePath() {
  return DATA_PATH;
}
