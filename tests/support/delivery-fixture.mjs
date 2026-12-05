/**
 * Local integration-only SMTP and webhook receiver.
 *
 * Never deploy this service. SMTP listens on port 2525; the webhook receiver
 * listens on port 3010 and fails the first delivery of each event so retries
 * can be exercised.
 */
import { createServer as tcpServer } from "node:net"
import { createServer as httpServer } from "node:http"
const messages = [],
  webhooks = []
const attempts = new Map()
tcpServer(socket => {
  socket.setEncoding("utf8")
  socket.write("220 integration-fixture ESMTP\r\n")
  let buffer = "",
    collecting = false,
    lines = []
  socket.on("error", () => {})
  socket.on("data", chunk => {
    buffer += chunk
    while (buffer.includes("\r\n")) {
      const index = buffer.indexOf("\r\n"),
        line = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      if (collecting) {
        if (line === ".") {
          messages.push(lines.join("\r\n"))
          lines = []
          collecting = false
          socket.write("250 2.0.0 accepted\r\n")
        } else lines.push(line)
      } else if (/^EHLO|^HELO/i.test(line))
        socket.write("250-integration-fixture\r\n250 8BITMIME\r\n")
      else if (/^DATA/i.test(line)) {
        collecting = true
        socket.write("354 End with a dot\r\n")
      } else if (/^QUIT/i.test(line)) {
        socket.end("221 Bye\r\n")
      } else socket.write("250 OK\r\n")
    }
  })
}).listen(2525, "0.0.0.0")
httpServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json")
  if (request.method === "GET" && request.url === "/events") {
    response.end(JSON.stringify({ messages, webhooks }))
    return
  }
  if (request.method === "POST" && request.url === "/hook") {
    let body = ""
    for await (const chunk of request) body += chunk.toString()
    const id = request.headers["x-notification-event-id"],
      attempt = (attempts.get(id) ?? 0) + 1
    attempts.set(id, attempt)
    webhooks.push({ headers: request.headers, body, attempt })
    response.writeHead(attempt === 1 ? 503 : 204)
    response.end()
    return
  }
  response.writeHead(404)
  response.end("{}")
}).listen(3010, "0.0.0.0")
