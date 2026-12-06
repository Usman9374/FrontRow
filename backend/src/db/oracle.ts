import oracledb from 'oracledb'
import { env } from '../config/env.js'

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT
// Only CLOB as string — NEVER NUMBER (per contract: IDs & amounts must be JSON numbers)
oracledb.fetchAsString = [oracledb.CLOB]
oracledb.autoCommit = false
// Reduce WAN round-trips when fetching 26k stadium seats from Oracle Cloud
oracledb.fetchArraySize = 5000

let pool: oracledb.Pool | null = null

export async function initOraclePool(): Promise<oracledb.Pool> {
  if (pool) return pool
  pool = await oracledb.createPool({
    user: env.oracleUser,
    password: env.oraclePassword,
    connectString: env.oracleConnectString,
    ...(env.oracleWalletDir
      ? {
          configDir: env.oracleWalletDir,
          walletLocation: env.oracleWalletDir,
          walletPassword: env.oracleWalletPassword,
        }
      : {}),
    poolMin: 2,
    poolMax: 24,
    poolIncrement: 2,
    stmtCacheSize: 40,
  })
  return pool
}

export async function closeOraclePool(): Promise<void> {
  if (pool) {
    await pool.close(5)
    pool = null
  }
}

export async function withConnection<T>(fn: (conn: oracledb.Connection) => Promise<T>): Promise<T> {
  const p = await initOraclePool()
  const conn = await p.getConnection()
  try {
    return await fn(conn)
  } finally {
    await conn.close()
  }
}

export async function withTx<T>(fn: (conn: oracledb.Connection) => Promise<T>): Promise<T> {
  return withConnection(async (conn) => {
    try {
      const result = await fn(conn)
      await conn.commit()
      return result
    } catch (err) {
      try {
        await conn.rollback()
      } catch {
        /* ignore rollback failure */
      }
      throw err
    }
  })
}

export async function query<T = Record<string, unknown>>(
  sql: string,
  binds: oracledb.BindParameters = {},
  options: oracledb.ExecuteOptions = {},
): Promise<T[]> {
  return withConnection(async (conn) => {
    const res = await conn.execute<T>(sql, binds, options)
    return res.rows ?? []
  })
}

export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  binds: oracledb.BindParameters = {},
  options: oracledb.ExecuteOptions = {},
): Promise<T | null> {
  const rows = await query<T>(sql, binds, options)
  return rows[0] ?? null
}

export { oracledb }
