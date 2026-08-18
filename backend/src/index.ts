import "dotenv/config"

import { buildApp } from "./app.js"

const app = buildApp()

app.listen({ port: Number(process.env.PORT) || 3000 }, (error, address) => {
  if (error) {
    app.log.error(error)
    process.exit(1)
  }

  app.log.info(`Server listening at ${address}`)
})
