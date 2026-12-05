import { readdirSync, readFileSync } from "node:fs"
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler"

import type { Env } from "./d1"

export async function createTestD1() {
  const proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false })
  const directory = new URL("../migrations/", import.meta.url)
  try {
    for (const file of readdirSync(directory).sort()) {
      if (!file.endsWith(".sql") || file === "0002_seed.sql") continue
      const sql = readFileSync(new URL(file, directory), "utf8")
      await proxy.env.DB.batch(unstable_splitSqlQuery(sql).map(query => proxy.env.DB.prepare(query)))
    }
    return proxy
  } catch (error) {
    await proxy.dispose()
    throw error
  }
}
