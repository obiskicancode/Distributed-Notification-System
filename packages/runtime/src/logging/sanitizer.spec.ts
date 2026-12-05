import { sanitize_object } from "./sanitizer"
it("redacts application keys, credentials and destinations from logs", () => {
  expect(
    sanitize_object({
      "X-API-Key": "secret",
      recipient: { email: "private@example.com" },
      configuration: { private_key: "private" },
      variables: { email: "private" },
    }),
  ).toEqual({
    "X-API-Key": "***REDACTED***",
    recipient: "***REDACTED***",
    configuration: "***REDACTED***",
    variables: "***REDACTED***",
  })
})
