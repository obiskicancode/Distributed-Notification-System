# Operator guide: CLI keys and application onboarding

Use this guide as the person administering the notification platform. An application owner follows the separate [application guide](application-guide.md). You may perform both roles for applications you own, using separate credentials for each role.

The CLI calls the real HTTP API. It has no mock mode, default API address, or environment-based operator credentials. Private keys and management keys are read from explicitly selected local files. The gateway needs only `OPERATOR_PUBLIC_KEY` to verify administrative requests.

## 1. Prepare your workstation

Run from the repository root with Node.js 22+ and pnpm 10.24.0:

```sh
pnpm install --frozen-lockfile
pnpm build:packages
mkdir -p .secrets
chmod 700 .secrets
pnpm app --help
```

The examples use `http://localhost:3003` for a gateway on your machine. For a deployed gateway, replace it with its actual HTTPS origin, such as `https://notify.example.com`. Do not append `/api/v1` to `--url`; the CLI adds it. Plain HTTP is accepted only for loopback addresses.

`.secrets` is excluded from Git and Docker build contexts. You can use another private directory outside the repository. Do not mount operator private keys into gateway or worker containers. Use separate operator keys for separate environments.

## 2. Generate the operator signing key pair

```sh
pnpm app operator-keygen \
  .secrets/operator-private.pem \
  .secrets/operator-public.pem
```

| File                   | Keep it where?                                                 | Purpose                       |
| ---------------------- | -------------------------------------------------------------- | ----------------------------- |
| `operator-private.pem` | Operator workstation or an appropriately secured operator host | Signs administrative requests |
| `operator-public.pem`  | Gateway configuration and operator records                     | Verifies those signatures     |

The CLI generates real Ed25519 keys. It creates the private file with mode `0600`, the public file with mode `0644`, and refuses to overwrite existing files. If an operator key already exists, keep using it unless you intend to rotate the operator identity.

## 3. Configure the gateway's public key

Generate a dotenv-compatible line containing the **public key only**:

```sh
node -e 'const fs = require("node:fs"); console.log("OPERATOR_PUBLIC_KEY=" + JSON.stringify(fs.readFileSync(process.argv[1], "utf8")))' \
  .secrets/operator-public.pem
```

Put that generated line into the gateway's server environment (`.env` for development, or your production configuration). Apply the configuration through your normal deployment process so the gateway loads the new public key.

Do not put the private key, its path, an application management key, or a CLI target address in the gateway's environment. The CLI obtains the private-key path from `--operator-key` on each administrative command.

Verify administrative access:

```sh
pnpm app list \
  --url http://localhost:3003 \
  --operator-key .secrets/operator-private.pem
```

The CLI signs each request with a fresh timestamp and nonce. It sends the signature, never the private key. A `503` indicating operator authentication is not configured means the gateway has no valid public key. A `401` can mean the wrong private/public pair, stale clocks, or a replayed request. Keep the operator, gateway and PostgreSQL clocks synchronized.

## 4. Obtain the application's public bundle

Ask the owner to complete steps 1–2 of the [application guide](application-guide.md). The owner sends you a JSON public bundle containing:

```json
{
  "signing_public_key": "<Ed25519 public PEM>",
  "encryption_public_key": "<X25519 public PEM>"
}
```

Save it as `.secrets/orders-public.json` in this example. Verify the owner's identity and the public keys through a trusted channel. You do not need, and should not request, the owner's private bundle.

## 5. Register a pending application

```sh
pnpm app create "Orders" .secrets/orders-public.json 100 \
  --url http://localhost:3003 \
  --operator-key .secrets/operator-private.pem \
  --output .secrets/orders-activation.json
```

`100` is the application's shared notification quota per minute. The CLI takes the public keys from the supplied bundle; the bundle cannot override the application name or quota you chose.

The server creates a pending application and a unique activation grant. No management key is issued yet. `orders-activation.json` contains the application ID, activation ID, token, challenge and expiry.

The grant expires after 15 minutes by default. To choose a lifetime between 60 and 1800 seconds, add `--expires-in-seconds 900`. Keep the grant private and send it to the verified owner promptly. They redeem it with their own private bundle, following the application guide.

`--output` reserves a new file before the HTTP request and writes JSON with mode `0600`. An existing destination is rejected before the server is contacted. Use a new filename for every grant or replacement key. Avoid redirecting `pnpm` output with `>`: the package manager can add command output around JSON.

## 6. Reissue or revoke an activation

Replace `APPLICATION_ID` and `ACTIVATION_ID` with the UUIDs in the grant; these IDs are not the token secret.

To issue a fresh grant after expiry, response loss, or an owner key change:

```sh
pnpm app reissue-activation APPLICATION_ID .secrets/orders-public.json \
  --url http://localhost:3003 \
  --operator-key .secrets/operator-private.pem \
  --output .secrets/orders-activation-2.json
```

This revokes all outstanding unused grants for that application. Existing API keys remain valid. If private keys were lost or stolen, obtain and verify a newly generated public bundle before reissuing.

To cancel an unused grant without replacing it:

```sh
pnpm app revoke-activation APPLICATION_ID ACTIVATION_ID \
  --url http://localhost:3003 \
  --operator-key .secrets/operator-private.pem
```

A consumed grant cannot be redeemed again. If activation succeeded but the owner lost its returned management key, reissue a grant; the server cannot retrieve the old plaintext key.

## 7. Recover from an API-key compromise

Revoking one stolen management key does not revoke other keys an attacker may already have created. Revoke all keys for the application:

```sh
pnpm app revoke-all-keys APPLICATION_ID \
  --url http://localhost:3003 \
  --operator-key .secrets/operator-private.pem
```

Then reissue an activation to the verified owner. If the application is disabled, re-enable it before activation:

```sh
pnpm app enable APPLICATION_ID \
  --url http://localhost:3003 \
  --operator-key .secrets/operator-private.pem
```

Use `disable APPLICATION_ID` with the same options to stop application API-key access. Disabling is reversible; explicit key revocation remains permanent. Accepted notification jobs may continue processing.

## 8. Inspect audits

For one application:

```sh
pnpm app audit APPLICATION_ID \
  --url http://localhost:3003 \
  --operator-key .secrets/operator-private.pem \
  --limit 100 --offset 0
```

For the global trail, including operator and unknown-key authentication failures, omit `APPLICATION_ID`. Use a larger offset for subsequent pages.

Audit events identify credentials, not organisation user accounts. Protect the operator private key, review unusual issuance and recovery activity, and define database retention/export policies. If the operator private key is compromised, install a newly generated public key through your server configuration process and investigate affected applications. Changing the operator key does not automatically revoke application API keys.

See the [HTTP API](api.md) for endpoint contracts, signature messages and the full security model. These operations are also available to your own HTTP client; the CLI automates signing.
