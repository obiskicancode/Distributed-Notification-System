import { sanitize_object } from "./sanitizer"
it("redacts application keys, credentials and destinations from logs", () => {
  expect(
    sanitize_object({
      "X-API-Key": "secret",
      "X-Operator-Signature": "operator-proof",
      activation_token: "one-use-secret",
      from: "Sender <sender@example.com>",
      recipient: { email: "private@example.com" },
      configuration: { private_key: "private" },
      variables: { email: "private" },
    }),
  ).toEqual({
    "X-API-Key": "***REDACTED***",
    "X-Operator-Signature": "***REDACTED***",
    activation_token: "***REDACTED***",
    from: "***REDACTED***",
    recipient: "***REDACTED***",
    configuration: "***REDACTED***",
    variables: "***REDACTED***",
  })
})
