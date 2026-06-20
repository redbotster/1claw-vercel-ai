/**
 * Example: a weather tool whose API key lives in the 1Claw vault, used with
 * the Vercel AI SDK's `generateText`.
 *
 * The point of this script is the *secret-resolution wiring*: the agent never
 * holds the weather API key. It holds the opaque reference "weather-api".
 * Only when the model decides to call `getWeather` does the wrapper resolve
 * that reference, fetch the plaintext from the vault just-in-time, hand it to
 * `execute`, and let it fall out of scope when the call returns.
 *
 * Run (after `npm run build` or with tsx):
 *   ONECLAW_AGENT_API_KEY=ocv_... ONECLAW_VAULT_ID=... \
 *     node --import tsx examples/weather.ts
 *
 * `model` below is a placeholder — swap in a real provider model
 * (e.g. `@ai-sdk/openai`'s `openai("gpt-4o")`) plus that provider's key to
 * actually run an end-to-end generation.
 */
import { z } from "zod";
import { generateText, type LanguageModel } from "ai";
import { withOneClawSecrets, OneClawVault } from "@1claw/vercel-ai";

// One shared vault for the whole agent. Caching is off by default, so every
// tool call resolves the secret fresh (just-in-time).
const vault = new OneClawVault();

const getWeather = withOneClawSecrets(
  {
    description: "Get the current weather for a city.",
    inputSchema: z.object({
      city: z.string().describe("City name, e.g. 'Houston'"),
    }),
    // `secrets` is the third arg — resolved from the vault before this runs.
    async execute({ city }, _options, { apiKey }) {
      const url = new URL("https://api.weather.example/v1/current");
      url.searchParams.set("city", city);
      const res = await fetch(url, {
        headers: { authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) {
        return { error: `weather lookup failed: ${res.status}` };
      }
      return (await res.json()) as unknown;
    },
  },
  {
    // alias -> vault reference. The model and agent see only "weather-api".
    secrets: { apiKey: "weather-api" },
    vault,
    reason: "weather tool current-conditions lookup",
  },
);

async function main() {
  // Placeholder. Replace with a real provider model to actually generate.
  const model = "openai/gpt-4o" as unknown as LanguageModel;

  const result = await generateText({
    model,
    prompt: "What's the weather like in Houston right now?",
    tools: { getWeather },
  });

  console.log(result.text);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
