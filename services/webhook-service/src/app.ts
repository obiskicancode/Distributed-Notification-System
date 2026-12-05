import { createServer } from "node:http"
export function create_app() {
  return createServer((request, response) => {
    response.setHeader("Content-Type", "application/json")
    if (request.url !== "/health") {
      response.writeHead(404)
      response.end('{"success":false}')
      return
    }
    response.end(JSON.stringify({ success: true, uptime: process.uptime() }))
  })
}
