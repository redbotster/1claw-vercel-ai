# @1claw/vercel-ai

**Vault-backed, policy-checked credential resolution for [Vercel AI SDK](https://ai-sdk.dev) tools.**

> Status: **alpha / reference implementation.** Interfaces may change. Production users should pin a version.

Give your AI SDK tools real API keys from the [1Claw](https://1claw.xyz/for-ai) vault instead of hardcoding them. Tools resolve their secrets **just-in-time** on each invocation — fetched fresh, deny-by-default, never written to disk, never shown to the model.

## What this is

The Vercel AI SDK makes tool calling easy: define an `inputSchema`, write an `execute`, hand it to `generateText`. But most tools still take an API key directly — pulled from `process.env`, baked into a closure, or passed as an argument. In production that means:

- The agent process holds long-lived credentials in memory for its whole lifetime.
- A compromised agent (prompt injection, jailbreak, or just a bug) can use those credentials for anything they are scoped to.
- There is no per-call policy check, no audit trail of *intent*, and no fast revocation that does not mean rotating the key everywhere.

This package sits between the AI SDK `tool()` and the credential. Instead of the agent holding the key, it holds an opaque **reference**. When — and only when — the model actually invokes the tool, the wrapper resolves that reference against the vault, the vault runs the **operator policy**, and either returns the value for the duration of that one call or denies it.

```
+---------+   resolve ref   +-------+   policy check   +--------+
|  Tool   | --------------> | Vault | ---------------> | Policy |
| execute |                 +-------+ <--------------- +--------+
+---------+                     |     value / deny
      ^                         v
      |   plaintext, scoped to this one call only
      +-------------------------+
```

The model never sees the credential. The agent never holds it between calls.

## Install

```bash
npm install @1claw/vercel-ai
# peers (you almost certainly already have these):
npm install ai zod
```

`ai` and `zod` are **peer dependencies** so this package stays framework-true and version-flexible.

## Configure

Authentication uses your 1Claw agent key. The vault reads these from the environment by default (or you can pass them explicitly):

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ONECLAW_AGENT_API_KEY` | Yes | — | `ocv_`-prefixed agent API key |
| `ONECLAW_VAULT_ID` | Yes | — | UUID of the vault to read from |
| `ONECLAW_API_BASE` | No | `https://api.1claw.xyz` | Vault API base URL |
| `ONECLAW_AGENT_ID` | No | — | Agent UUID, paired with the API key for agent-token auth |

Don't have an agent key yet? See **[1claw.xyz/for-ai](https://1claw.xyz/for-ai)** and the [docs](https://docs.1claw.xyz).

## Minimal example

```ts
import { z } from "zod";
import { generateText } from "ai";
import { withOneClawSecrets } from "@1claw/vercel-ai";

const getWeather = withOneClawSecrets(
  {
    description: "Get the current weather for a city.",
    inputSchema: z.object({ city: z.string() }),
    // `secrets` is the third argument, resolved just-in-time from the vault.
    async execute({ city }, _options, { apiKey }) {
      const res = await fetch(
        `https://api.weather.example/v1/current?city=${city}`,
        { headers: { authorization: `Bearer ${apiKey}` } },
      );
      return res.json();
    },
  },
  // alias -> vault reference. The agent and model only ever see "weather-api".
  { secrets: { apiKey: "weather-api" } },
);

const { text } = await generateText({
  model: yourModel,
  prompt: "What's the weather in Houston?",
  tools: { getWeather },
});
```

The returned value is a plain AI SDK `Tool` — drop it straight into the `tools` map of `generateText` or `streamText`. A full runnable script lives in [`examples/weather.ts`](./examples/weather.ts).

## API

### `withOneClawSecrets(toolDef, { secrets, vault?, reason? })`

Wraps a tool definition so its declared `secrets` (a map of `alias -> vaultRef`) are resolved before every call and passed to `execute(input, options, secrets)`. Returns a standard `Tool`.

### `createSecretResolver(secrets, { vault?, reason? })`

Lower-level alternative. Returns a `() => Promise<ResolvedSecrets>` you can call from inside any plain `tool()`'s `execute` — useful when you want to keep using the unwrapped `tool()` and resolve on demand.

```ts
const resolveSecrets = createSecretResolver({ apiKey: "weather-api" });

const getWeather = tool({
  description: "Get the weather.",
  inputSchema: z.object({ city: z.string() }),
  async execute({ city }) {
    const { apiKey } = await resolveSecrets(); // fetched fresh, scoped to this call
    // ...
  },
});
```

### `new OneClawVault(options?)`

A thin, typed wrapper around `@1claw/sdk` focused on one job: resolving a named reference to its plaintext value.

- `resolve(ref, reason?)` — one secret.
- `resolveMany({ alias: ref }, reason?)` — several, in parallel.
- Caching is **off by default** (`cacheTtlMs: 0`) — every resolve is just-in-time. Set `cacheTtlMs` only if you have measured latency pressure and accept the exposure window.

Share one `OneClawVault` across all your tools to reuse its authenticated client (and JWT lifecycle).

## Security notes

- **Nothing on disk.** Secrets are fetched over the wire at call time and held only for the duration of one `execute`. Nothing is written to a file or `.env` by this package.
- **Deny-by-default.** The vault performs the policy check. A denied read surfaces as a `SecretResolutionError` with the underlying `@1claw/sdk` error (e.g. `ApprovalRequiredError`, `PaymentRequiredError`) attached as `cause`.
- **Out of the model's reach.** Resolved values go to your `execute` function only. They are not part of the tool's input/output schema, so they are never serialized into the model context or tool-call transcript.
- **Don't log them.** This package never logs secret values; make sure your `execute` doesn't either.
- **Audit trail.** Every resolve sends a `reason` to the vault, recorded in the immutable audit log.
- **Fast revocation.** Because the agent holds only a reference, revoking access is a vault-side policy change — no key rotation across your fleet.

## Links

- [1claw.xyz/for-ai](https://1claw.xyz/for-ai) — the vault + policy + intent layer for AI agents
- [docs.1claw.xyz](https://docs.1claw.xyz) — full documentation
- [@1claw/sdk](https://www.npmjs.com/package/@1claw/sdk) — the TypeScript SDK this builds on
- [Vercel AI SDK](https://ai-sdk.dev) — the `ai` package

## Why "1claw"

[@1clawAI](https://x.com/1clawAI) is building the vault, policy, and intent layer for AI agents. This adapter is the Vercel-AI-side glue. The same vault-backed, policy-checked pattern ships for LangChain, MCP servers, and direct integrations — one adapter per framework.

## License

MIT — Copyright (c) 2026 1Claw. See [LICENSE](./LICENSE).
