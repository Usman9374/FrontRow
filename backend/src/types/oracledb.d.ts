declare module 'oracledb' {
  export const OUT_FORMAT_OBJECT: number
  export const OUT_FORMAT_ARRAY: number
  export const CLOB: number
  export const BLOB: number
  export const NUMBER: number
  export const STRING: number
  export const DATE: number
  export const BIND_IN: number
  export const BIND_OUT: number
  export const BIND_INOUT: number

  export let outFormat: number
  export let fetchAsString: number[]
  export let autoCommit: boolean
  export let fetchArraySize: number

  export interface BindDefinition {
    dir?: number
    type?: number
    val?: unknown
    maxSize?: number
  }

  export type BindParameters = Record<string, unknown | BindDefinition> | unknown[]

  export interface ExecuteOptions {
    outFormat?: number
    autoCommit?: boolean
    fetchInfo?: Record<string, { type: number }>
    batchErrors?: boolean
  }

  export interface Result<T = Record<string, unknown>> {
    rows?: T[]
    rowsAffected?: number
    outBinds?: T
  }

  export interface Connection {
    execute<T = Record<string, unknown>>(
      sql: string,
      bindParams?: BindParameters,
      options?: ExecuteOptions,
    ): Promise<Result<T>>
    executeMany<T = Record<string, unknown>>(
      sql: string,
      binds: BindParameters[],
      options?: ExecuteOptions,
    ): Promise<Result<T>>
    commit(): Promise<void>
    rollback(): Promise<void>
    close(): Promise<void>
  }

  export interface PoolAttributes {
    user?: string
    password?: string
    connectString?: string
    poolMin?: number
    poolMax?: number
    poolIncrement?: number
    stmtCacheSize?: number
  }

  export interface Pool {
    getConnection(): Promise<Connection>
    close(drainTime?: number): Promise<void>
  }

  export function createPool(poolAttributes: PoolAttributes): Promise<Pool>
}
