const DEFAULT_TIMEOUT_MS = 15000;

export class BlnkClient {
  constructor({ baseUrl, apiKey, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    this.baseUrl = (baseUrl || "http://localhost:5001").replace(/\/$/, "");
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
  }

  async request(path, { method = "GET", body } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers = { "Content-Type": "application/json" };
      if (this.apiKey) {
        headers["X-Blnk-Key"] = this.apiKey;
      }

      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      const data = text ? JSON.parse(text) : null;

      if (!response.ok) {
        const details = typeof data === "object" && data !== null ? JSON.stringify(data) : text;
        throw new Error(`[${response.status}] ${response.statusText}${details ? ` - ${details}` : ""}`);
      }

      return data;
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error(`Request timeout after ${this.timeoutMs}ms`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  health() {
    return this.request("/");
  }

  createLedger(payload) {
    return this.request("/ledgers", { method: "POST", body: payload });
  }

  createIdentity(payload) {
    return this.request("/identities", { method: "POST", body: payload });
  }

  createBalance(payload) {
    return this.request("/balances", { method: "POST", body: payload });
  }

  getBalance(balanceId) {
    return this.request(`/balances/${balanceId}`);
  }

  createTransaction(payload) {
    return this.request("/transactions", { method: "POST", body: payload });
  }
}
