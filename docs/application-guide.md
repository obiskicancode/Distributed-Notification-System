# Application-owner guide: CLI activation and API keys

Use this guide to connect an application such as Orders to the notification platform. The platform operator follows the [operator guide](operator-guide.md). If you own the platform and the application, keep their credentials separate even when using one workstation.

The CLI uses the real HTTP API. It reads no target address, operator private-key path, management key or seeding application ID from the notification server's `.env`. Every network command selects its server with `--url`; management commands select a credential file with `--management-key-file`.

## 1. Prepare your workstation

From the repository root, using Node.js 22+ and pnpm 10.24.0:

```sh
pnpm install --frozen-lockfile
pnpm build:packages
mkdir -p .secrets
chmod 700 .secrets
pnpm app --help
```

The commands below use `http://localhost:3003` for local development. Use your operator-provided HTTPS origin for a deployed gateway. Supply the origin without `/api/v1`. The CLI requires HTTPS except for loopback addresses and has no default server.

## 2. Generate this application's private and public bundles

```sh
pnpm app client-keygen \
  .secrets/orders-private.json \
  .secrets/orders-public.json
```

This generates an Ed25519 signing pair and a separate X25519 encryption pair:

| File                  | Contains                            | Share it?                                                                 |
| --------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| `orders-private.json` | Signing and encryption private keys | Keep with the application owner; never give it to the operator or gateway |
| `orders-public.json`  | The corresponding public keys       | Send to the operator through a trusted channel                            |

The CLI creates the private bundle with mode `0600` and refuses to overwrite existing files. Generate separate bundles for different applications and environments. `.secrets` is excluded from Git and Docker build contexts; a private directory outside this repository also works.

These bundles are used for activation/recovery. Your regular notification-sending process uses a delivery API key instead.

## 3. Ask the operator to register your application

Send `orders-public.json` to the operator. The operator verifies it, registers the application's name and quota, and returns an activation grant. Save that grant as `.secrets/orders-activation.json` and restrict its permissions:

```sh
chmod 600 .secrets/orders-activation.json
```

An activation grant normally expires after 15 minutes. It is bound to your application and registered public keys. A stolen token alone cannot produce the required signing proof.

## 4. Activate and save the management credential

```sh
pnpm app activate \
  .secrets/orders-activation.json \
  .secrets/orders-private.json \
  --url http://localhost:3003 \
  --output .secrets/orders-management.json
```

The CLI signs the activation request locally. The gateway accepts the grant only once and returns the initial management key encrypted to your registered encryption public key. The CLI decrypts that response locally and saves:

```json
{
  "application_id": "<application UUID>",
  "key": {
    "key_id": "<management-key UUID>",
    "api_key": "dns_<key-id>.<secret>",
    "role": "management",
    "expires_at": "<expiry timestamp>"
  }
}
```

The placeholders above describe the file format; the command creates real credentials. The file is created with mode `0600`, and its contents are not printed when `--output` is used. Do not commit it or put its contents in the notification service's `.env`.

Output filenames must be new. The CLI refuses an existing file before contacting the gateway, so an accidental filename collision does not consume your activation. Without `--output`, JSON, including any returned secret, is printed to the local terminal. Prefer `--output` for credentials and grants.

If the grant expired, was revoked, or was already consumed, ask the operator for a new grant. If activation succeeded but the response was lost, a retry cannot retrieve the old plaintext key. A captured signed activation request might consume the grant first, but its response remains encrypted to your private key.

## 5. Issue a delivery key for your backend

```sh
pnpm app key delivery \
  --url http://localhost:3003 \
  --management-key-file .secrets/orders-management.json \
  --expires-in-days 30 \
  --output .secrets/orders-delivery.json
```

The response file contains `data.key_id`, `data.api_key`, `data.role`, and `data.expires_at`. Put the delivery key in your application's backend secret store and send it as `X-API-Key` when calling the notification API. Keep the management credential out of routine sending processes.

New API keys expire after 30 days by default. You can choose 1–90 days with `--expires-in-days`. Rotation is an explicit action; there is no automatic rotation scheduler.

To issue an additional management key, change `delivery` to `management` and choose another output filename. Both issuance operations require an active management key for the same application. A delivery key cannot create, rotate or revoke keys.

`--management-key-file` accepts the JSON produced by activation, key issuance or rotation. It also accepts a file containing only the raw API key. Do not paste a plaintext API key as a command argument or place it in the notification server's environment.

## 6. Configure providers and create templates

Prepare your actual SMTP, Firebase or webhook settings in a local JSON file with restricted permissions. An SMTP configuration contains `host`, `port`, `secure`, optional `require_tls`, and `user` and `password` when authentication is required. Your application supplies `from` with each email request. [API examples](api.md#provider-configuration)

Replace `APPLICATION_ID` with the `application_id` in `orders-management.json`:

```sh
pnpm app configure APPLICATION_ID email .secrets/orders-smtp.json \
  --url http://localhost:3003 \
  --management-key-file .secrets/orders-management.json
```

Use `push` or `webhook` instead of `email` for the other provider types. You can pass `-` instead of the JSON filename to read configuration JSON from stdin. The CLI verifies that the management credential belongs to the selected application.

Create your templates using authenticated HTTP requests or Swagger, following the [templates API](api.md#templates). The repository has no sample template seeder or application-ID seeding environment variable; templates belong to the authenticated application and are created through the API.

## 7. Rotate or revoke a key

Use the key's UUID (`key_id`), not its complete `dns_...` API key, in these commands.

To immediately replace a delivery key:

```sh
pnpm app rotate-key KEY_ID \
  --url http://localhost:3003 \
  --management-key-file .secrets/orders-management.json \
  --expires-in-days 30 \
  --output .secrets/orders-delivery-2.json
```

The old key is revoked as the replacement is issued. Update your backend to use the new `data.api_key`. Requests using the old key fail after rotation commits; already authorized requests may finish.

For a deployment overlap, first issue a second delivery key with `key delivery`, update the backend, then revoke the original:

```sh
pnpm app revoke-key OLD_KEY_ID \
  --url http://localhost:3003 \
  --management-key-file .secrets/orders-management.json
```

A management key can also rotate itself. After that operation, use the newly saved replacement file with `--management-key-file` for subsequent commands. The replacement preserves the old key's role.

If a management key was stolen, contact the operator: it may have been used to create additional keys. The operator can revoke every key for your application and issue a fresh activation. If your private bundle was lost or stolen, generate new bundles and have the operator independently verify their public keys before recovery.

## 8. Inspect your credential audit trail

```sh
pnpm app audit \
  --url http://localhost:3003 \
  --management-key-file .secrets/orders-management.json \
  --limit 100 --offset 0
```

This returns only your application's credential events. Operators can read broader audit records; delivery keys cannot read audits. Records contain credential IDs, actions, timestamps and request context rather than the secrets themselves.

Keep private bundles, management credentials and delivery keys backed up in an appropriate secret store. The gateway stores API-key hashes and cannot retrieve the plaintext key for you later.
