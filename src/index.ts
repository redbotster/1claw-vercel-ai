export { OneClawVault } from "./vault.js";
export type { OneClawVaultOptions } from "./vault.js";

export {
  withOneClawSecrets,
  createSecretResolver,
} from "./with-secrets.js";
export type {
  SecretRefs,
  ResolvedSecrets,
  SecretBackedToolDef,
  WithOneClawSecretsOptions,
} from "./with-secrets.js";

export { SecretResolutionError, OneClawConfigError } from "./errors.js";
