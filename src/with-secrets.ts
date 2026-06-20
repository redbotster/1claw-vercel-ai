import { tool, type Tool, type ToolCallOptions } from "ai";
import { OneClawVault } from "./vault.js";

/**
 * A map of `alias -> vaultRef`. The alias is the key your `execute` function
 * reads from the resolved-secrets object; the vaultRef is the secret's
 * key/path inside the 1Claw vault.
 *
 * @example
 * { apiKey: "weather-api", signingKey: "prod/hmac" }
 */
export type SecretRefs = Record<string, string>;

/**
 * The resolved-secrets object handed to your `execute` function. Same keys as
 * the {@link SecretRefs} you declared, with plaintext values fetched
 * just-in-time from the vault.
 */
export type ResolvedSecrets<R extends SecretRefs> = {
  [K in keyof R]: string;
};

/**
 * A tool definition that resolves secrets before running. Identical to the
 * Vercel AI SDK `Tool` shape, except `execute` receives a third argument: the
 * resolved secrets object, fetched fresh from the vault on each call.
 */
export type SecretBackedToolDef<INPUT, OUTPUT, R extends SecretRefs> = Omit<
  Tool<INPUT, OUTPUT>,
  "execute"
> & {
  /**
   * Your tool logic. Receives the model-supplied `input`, the AI SDK
   * `ToolCallOptions`, and `secrets` — the resolved vault values.
   */
  execute: (
    input: INPUT,
    options: ToolCallOptions,
    secrets: ResolvedSecrets<R>,
  ) => PromiseLike<OUTPUT> | OUTPUT;
};

/** Options for {@link withOneClawSecrets}. */
export interface WithOneClawSecretsOptions<R extends SecretRefs> {
  /** Map of `alias -> vaultRef` to resolve before each invocation. */
  secrets: R;
  /**
   * The vault to resolve against. Pass a shared {@link OneClawVault}, or omit
   * it to construct one from environment variables on first use.
   */
  vault?: OneClawVault;
  /**
   * Reason string recorded in the 1Claw audit trail for every resolve.
   * Defaults to a string derived from the tool description.
   */
  reason?: string;
}

/**
 * Wrap a Vercel AI SDK tool so its declared secrets are resolved from the
 * 1Claw vault just-in-time on every invocation and handed to `execute` —
 * fetched fresh, never logged, never persisted, never seen by the model.
 *
 * The returned value is a plain AI SDK `Tool` you can drop straight into the
 * `tools` map of `generateText` / `streamText`.
 *
 * @example
 * ```ts
 * import { z } from "zod";
 * import { withOneClawSecrets } from "@1claw/vercel-ai";
 *
 * const getWeather = withOneClawSecrets(
 *   {
 *     description: "Get the current weather for a city.",
 *     inputSchema: z.object({ city: z.string() }),
 *     async execute({ city }, _opts, { apiKey }) {
 *       const res = await fetch(
 *         `https://api.weather.example/v1/current?city=${city}`,
 *         { headers: { authorization: `Bearer ${apiKey}` } },
 *       );
 *       return res.json();
 *     },
 *   },
 *   { secrets: { apiKey: "weather-api" } },
 * );
 * ```
 */
export function withOneClawSecrets<INPUT, OUTPUT, R extends SecretRefs>(
  toolDef: SecretBackedToolDef<INPUT, OUTPUT, R>,
  options: WithOneClawSecretsOptions<R>,
): Tool<INPUT, OUTPUT> {
  const { execute, ...rest } = toolDef;
  const reason =
    options.reason ??
    (rest.description
      ? `vercel-ai tool: ${rest.description}`
      : "vercel-ai tool secret resolution");

  // Lazily build a vault from env on first call if none was supplied. This
  // keeps construction side-effect-free (no env read at import time).
  let vault = options.vault;

  const wrappedExecute = async (
    input: INPUT,
    callOptions: ToolCallOptions,
  ): Promise<OUTPUT> => {
    if (!vault) vault = new OneClawVault();
    const resolved = (await vault.resolveMany(
      options.secrets,
      reason,
    )) as ResolvedSecrets<R>;
    return execute(input, callOptions, resolved);
  };

  // `tool()` validates/normalizes the def and preserves type inference.
  return tool({
    ...rest,
    execute: wrappedExecute,
  } as Tool<INPUT, OUTPUT>);
}

/**
 * Lower-level alternative to {@link withOneClawSecrets}: returns a reusable
 * resolver bound to one vault and one set of refs. Call it inside any
 * `execute` to get the resolved secrets on demand.
 *
 * @example
 * ```ts
 * const resolveSecrets = createSecretResolver(
 *   { apiKey: "weather-api" },
 *   { vault },
 * );
 *
 * const getWeather = tool({
 *   description: "Get the weather.",
 *   inputSchema: z.object({ city: z.string() }),
 *   async execute({ city }) {
 *     const { apiKey } = await resolveSecrets();
 *     // ...use apiKey, fetched fresh, scoped to this call
 *   },
 * });
 * ```
 */
export function createSecretResolver<R extends SecretRefs>(
  secrets: R,
  options: { vault?: OneClawVault; reason?: string } = {},
): () => Promise<ResolvedSecrets<R>> {
  let vault = options.vault;
  return async () => {
    if (!vault) vault = new OneClawVault();
    return (await vault.resolveMany(
      secrets,
      options.reason,
    )) as ResolvedSecrets<R>;
  };
}
