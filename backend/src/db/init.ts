import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { closeMongo, ensureReviewIndexes, initMongo } from './mongo.js'
import { closeOraclePool, initOraclePool, withConnection } from './oracle.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ORACLE_DIR = path.resolve(__dirname, '../../db/oracle')

function stripLineComments(sql: string): string {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
}

function splitSqlStatements(sql: string): string[] {
  const cleaned = stripLineComments(sql)
  const out: string[] = []
  let current = ''
  let inSingleQuote = false

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]
    if (ch === "'") {
      if (inSingleQuote && cleaned[i + 1] === "'") {
        current += "''"
        i++
        continue
      }
      inSingleQuote = !inSingleQuote
      current += ch
    } else if (ch === ';' && !inSingleQuote) {
      const stmt = current.trim()
      if (stmt) out.push(stmt)
      current = ''
    } else {
      current += ch
    }
  }
  const tail = current.trim()
  if (tail) out.push(tail)
  return out
}

function splitPlsqlBlocks(sql: string): string[] {
  const blocks: string[] = []
  let current: string[] = []
  for (const line of sql.split(/\r?\n/)) {
    if (line.trim() === '/') {
      const text = current.join('\n').trim()
      if (text) blocks.push(text)
      current = []
    } else {
      current.push(line)
    }
  }
  const tail = current.join('\n').trim()
  if (tail) blocks.push(tail)
  return blocks
}

async function dropExistingObjects() {
  console.log('Dropping existing Oracle objects...')
  await withConnection(async (conn) => {
    const dropJob = `
      BEGIN
        DBMS_SCHEDULER.DROP_JOB(job_name => 'JOB_RELEASE_EXPIRED_HOLDS', force => TRUE);
      EXCEPTION WHEN OTHERS THEN NULL;
      END;`
    await conn.execute(dropJob)

    const objects: [string, string][] = [
      ['VIEW', 'v_event_listing'],
      ['VIEW', 'v_daily_sales'],
      ['VIEW', 'v_daily_tickets'],
      ['VIEW', 'v_daily_tickets_by_event'],
      ['PROCEDURE', 'sp_hold_seats'],
      ['PROCEDURE', 'sp_book_seats'],
      ['PROCEDURE', 'sp_cancel_booking'],
      ['PROCEDURE', 'sp_check_in'],
      ['PROCEDURE', 'sp_release_expired_holds'],
      ['FUNCTION', 'fn_apply_promo'],
      ['FUNCTION', 'fn_occupancy_pct'],
      ['PROCEDURE', 'sp_refund_booking'],
      ['PROCEDURE', 'sp_cancel_event'],
      ['PROCEDURE', 'sp_issue_comp'],
      ['FUNCTION', 'fn_refundable_amount'],
      ['FUNCTION', 'fn_event_payout'],
      ['VIEW', 'v_event_payouts'],
      ['VIEW', 'v_organizer_summary'],
      ['SEQUENCE', 'seq_hold_id'],
      ['SEQUENCE', 'seq_ticket_salt'],
    ]
    for (const [kind, name] of objects) {
      try {
        await conn.execute(`DROP ${kind} ${name}`)
      } catch {
        /* ignore if missing */
      }
    }

    const tables = [
      'announcements',
      'refunds',
      'event_faqs',
      'event_sessions',
      'event_performers',
      'seat_changes',
      'favourites',
      'audit_log',
      'check_ins',
      'tickets',
      'booking_items',
      'bookings',
      'promo_codes',
      'hold_items',
      'event_seats',
      'seat_blocks',
      'holds',
      'ticket_tiers',
      'events',
      'seats',
      'zones',
      'venue_assets',
      'venues',
      'organizers',
      'users',
      'roles',
    ]
    for (const t of tables) {
      try {
        await conn.execute(`DROP TABLE ${t} CASCADE CONSTRAINTS PURGE`)
      } catch {
        /* ignore if missing */
      }
    }
  })

  console.log('Clearing MongoDB reviews collection...')
  const mongoDb = await initMongo()
  try {
    await mongoDb.collection('reviews').drop()
  } catch {
    /* ignore if namespace does not exist */
  }
}

async function main() {
  const shouldDrop = process.argv.includes('--drop')
  await initOraclePool()

  if (shouldDrop) {
    await dropExistingObjects()
  }

  console.log('Running 01_schema.sql...')
  const schemaSql = await fs.readFile(path.join(ORACLE_DIR, '01_schema.sql'), 'utf8')
  await withConnection(async (conn) => {
    for (const stmt of splitSqlStatements(schemaSql)) {
      await conn.execute(stmt)
    }
  })

  console.log('Running 02_views.sql...')
  const viewsSql = await fs.readFile(path.join(ORACLE_DIR, '02_views.sql'), 'utf8')
  await withConnection(async (conn) => {
    for (const stmt of splitSqlStatements(viewsSql)) {
      await conn.execute(stmt)
    }
  })

  console.log('Running 03_plsql.sql...')
  const plsqlSql = await fs.readFile(path.join(ORACLE_DIR, '03_plsql.sql'), 'utf8')
  await withConnection(async (conn) => {
    for (const block of splitPlsqlBlocks(plsqlSql)) {
      await conn.execute(block)
    }
    // Check for any PL/SQL compilation errors
    const errs = await conn.execute<{ NAME: string; TYPE: string; LINE: number; TEXT: string }>(
      `SELECT name, type, line, text FROM user_errors ORDER BY name, sequence`,
    )
    if (errs.rows && errs.rows.length > 0) {
      console.error('PL/SQL compilation errors:', errs.rows)
      throw new Error('PL/SQL compilation failed')
    }
  })

  console.log('Ensuring MongoDB reviews indexes...')
  await ensureReviewIndexes()

  console.log('Database initialization complete.')
}

main()
  .catch((err) => {
    console.error('Init failed:', err)
    process.exitCode = 1
  })
  .finally(async () => {
    await closeMongo()
    await closeOraclePool()
  })
