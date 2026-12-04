/**
 * Which repository files may leave the machine inside a model prompt.
 *
 * Every model call in this package is a request to a third-party gateway, and
 * the gateway's retention is a contract we do not control: a provider can
 * forward the request onward, enable moderation that reads it, or lose the
 * zero-retention label without changing a line of our code. So the only
 * guarantee that holds is the one we enforce before the bytes are read.
 *
 * A committed `.env` is the worst possible thing to forward. It is also the
 * thing this product exists to report — which is why the obvious fix, "skip
 * secret files", is the wrong one. The offline secret scanner already reads
 * these files locally and reports `path:line`; that finding, not the value, is
 * what reaches the red team. Withholding the contents therefore costs no
 * detection and removes the disclosure path entirely.
 *
 * The match is on the file *name*, not the extension: `.env.local` and
 * `.env.production` have no suffix a generic extension test would recognise,
 * and a private key has no extension at all.
 */

/** Templates document which variables an app needs and carry no real value. */
const TEMPLATE_SUFFIX = /\.(example|sample|template)$/i;

/**
 * True when the file's *contents* are the credential, rather than code that
 * might use one.
 *
 * Deliberately narrow. `config/database.ts` is code that may hold a key and is
 * exactly what the review needs to read; `secrets.yml` is the key. Widening this
 * to "any config file" would blind the analyst without reducing exposure, since
 * a key in application code is caught by the secret scanner anyway.
 */
export function isSecretBearingPath(path: string): boolean {
  const base = (path.split("/").pop() ?? "").toLowerCase();
  if (!base) return false;

  // `.env.example` is the shape of the config, not the config. It is useful
  // context for the review and safe to send.
  if (TEMPLATE_SUFFIX.test(base)) return false;

  // `.env`, `.env.local`, `.env.production`, `prod.env`, `.envrc`
  if (base === ".env" || base === ".envrc" || base.startsWith(".env.") || base.endsWith(".env")) {
    return true;
  }

  // Key material and stores.
  if (/\.(pem|key|p12|pfx|jks|keystore|ppk|asc|tfstate)$/.test(base)) return true;

  // SSH private keys. `.pub` is the public half and stays readable.
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(base)) return true;

  // Credential files that hold tokens by definition.
  return /^(\.netrc|\.npmrc|\.pgpass|\.htpasswd|\.dockercfg|credentials|credentials\.json|secrets\.json|secrets\.ya?ml)$/.test(
    base
  );
}
