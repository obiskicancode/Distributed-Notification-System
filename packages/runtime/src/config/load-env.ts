import * as dotenv from "dotenv"
import path from "path"

dotenv.config({
  quiet: true,
  path: path.join(process.cwd(), "../../", ".env"),
})
