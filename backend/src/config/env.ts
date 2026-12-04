import 'dotenv/config'

function required(name: string, fallback?: string): string {
  const val = process.env[name]?.trim()
  if (val) return val
  if (fallback !== undefined) return fallback
  throw new Error(`Missing required environment variable: ${name}`)
}

export const env = {
  oracleUser: required('ORACLE_USER'),
  oraclePassword: required('ORACLE_PASSWORD'),
  oracleConnectString: required('ORACLE_CONNECT_STRING', 'localhost:1521/XEPDB1'),
  oracleWalletDir: process.env.ORACLE_WALLET_DIR?.trim() || undefined,
  oracleWalletPassword: process.env.ORACLE_WALLET_PASSWORD?.trim() || undefined,
  mongoUri: required('MONGO_URI', 'mongodb://localhost:27017/frontrow'),
  jwtSecret: required('JWT_SECRET'),
  port: Number(process.env.PORT ?? 4000),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
}
