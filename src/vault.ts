import { createClient, type OneclawClient } from "@1claw/sdk";
import { OneClawConfigError, SecretResolutionError } from "./errors.js";

/**
 * Options for constructing a {@link OneClawVault}.
 *
 * Everything has an environment-variable fallback so a tool author can ship
 * code with zero hardcoded config:
 *
 * - `apiKey`    ← `ONECLAW_AGENT_API_KEY`  (the `ocv_` agent key)
 * - `vaultId`   ← `ONECLAW_VAULT_ID`
 * - `baseUrl`   ← `ONECLAW_API_BASE` (default `https://api.1claw.xyz`)
 * - `agentId`   ← `ONECLAW_AGENT_ID`
 */
export interface OneClawVaultOptions {
  /** `ocv_`-prefixed agent API key. Defaults to `ONECLAW_AGENT_API_KEY`. */
  apiKey?: string;
  /** Vault UUID to read secrets from. Defaults to `ONECLAW_VAULT_ID`. */
  vaultId?: string;
  /** API base URL. Defaults to `ONECLAW_API_BASE` or `https://api.1claw.xyz`. */
  baseUrl?: string;
  /** Optional agent ID paired with `apiKey` for agent-token auth. */
  agentId?: string;
  /**
   * Time-to-live for cached secret values, in milliseconds.
   *
   * Defaults to `0` — caching is **disabled**. Secrets are fetched fresh on
   * every tool invocation (just-in-time), which is the deny-by-default,
   * nothing-lingers-in-memory posture. Set a small positive TTL only if you
   * have measured latency pressure and accept the exposure window.
   */
  cacheTtlMs?: number;
  /**
   * Bring your own pre-configured {@link OneclawClient}. When provided,
   * `apiKey` / `baseUrl` / `agentId` are ignored. Useful for sharing a
   * client (and its JWT lifecycle) across multiple vaults or with other
   * 1Claw integrations.
   */
  client?: OneclawClient;
}

interface CacheEntry {
  value: string;
  expiresAt: number;
}

const DEFAULT_BASE_URL = "https://api.1claw.xyz";

/**
 * A thin, typed wrapper around `@1claw/sdk` focused on one job: resolving a
 * named secret reference to its plaintext value for just-in-time use inside a
 * tool's `execute`.
 *
 * Caching is **off by default** (`cacheTtlMs: 0`). The vault holds the
 * credential; your agent only ever holds an opaque reference until the moment
 * a tool actually needs it.
 */
export class OneClawVault {
  private readonly client: OneclawClient;
  private readonly vaultId: string;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: OneClawVaultOptions = {}) {
    const vaultId = options.vaultId ?? process.env.ONECLAW_VAULT_ID;
    if (!vaultId) {
      throw new OneClawConfigError(
        "Missing vault ID. Pass `vaultId` or set ONECLAW_VAULT_ID.",
      );
    }
    this.vaultId = vaultId;
    this.cacheTtlMs = options.cacheTtlMs ?? 0;

    if (options.client) {
      this.client = options.client;
    } else {
      const apiKey = options.apiKey ?? process.env.ONECLAW_AGENT_API_KEY;
      if (!apiKey) {
        throw new OneClawConfigError(
          "Missing agent API key. Pass `apiKey` or set ONECLAW_AGENT_API_KEY " +
            "(the `ocv_`-prefixed agent key).",
        );
      }
      const agentId = options.agentId ?? process.env.ONECLAW_AGENT_ID;
      this.client = createClient({
        baseUrl: options.baseUrl ?? process.env.ONECLAW_API_BASE ?? DEFAULT_BASE_URL,
        apiKey,
        ...(agentId ? { agentId } : {}),
      });
    }
  }

  /**
   * Resolve a single secret reference to its plaintext value.
   *
   * The vault performs the policy check; a denied or otherwise failed read
   * surfaces as a {@link SecretResolutionError} with the original SDK error
   * attached as `cause`.
   *
   * @param ref The secret key / path within the vault.
   * @param reason Optional human-readable reason recorded in the audit trail.
   */
  async resolve(ref: string, reason?: string): Promise<string> {
    if (this.cacheTtlMs > 0) {
      const cached = this.cache.get(ref);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.value;
      }
    }

    let res: Awaited<ReturnType<OneclawClient["secrets"]["get"]>>;
    try {
      res = await this.client.secrets.get(this.vaultId, ref, { reason });
    } catch (cause) {
      throw new SecretResolutionError(
        ref,
        `Failed to resolve secret "${ref}": ${errorMessage(cause)}`,
        { cause },
      );
    }

    if (res.error || !res.data) {
      throw new SecretResolutionError(
        ref,
        `Vault denied or could not return secret "${ref}": ${
          res.error?.message ?? "no value returned"
        }`,
        { cause: res.error ?? undefined },
      );
    }

    const value = res.data.value;
    if (this.cacheTtlMs > 0) {
      this.cache.set(ref, { value, expiresAt: Date.now() + this.cacheTtlMs });
    }
    return value;
  }

  /**
   * Resolve many references at once, returning a map keyed by the alias you
   * choose. `refs` maps `alias -> vaultRef`. Resolution runs in parallel and
   * fails fast on the first denied or missing secret.
   */
  async resolveMany(
    refs: Record<string, string>,
    reason?: string,
  ): Promise<Record<string, string>> {
    const entries = Object.entries(refs);
    const values = await Promise.all(
      entries.map(([, ref]) => this.resolve(ref, reason)),
    );
    const out: Record<string, string> = {};
    entries.forEach(([alias], i) => {
      // values[i] is defined: same length as entries, resolve() returns string.
      out[alias] = values[i] as string;
    });
    return out;
  }

  /** Drop any cached secret values (no-op when caching is disabled). */
  clearCache(): void {
    this.cache.clear();
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
