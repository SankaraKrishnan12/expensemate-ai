import { randomBytes, randomUUID, scrypt as scryptCallback, createHash, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import pg from 'pg'

const { Pool } = pg
const scrypt = promisify(scryptCallback)
const COOKIE = 'expensemate_session'
const categories = ['Food', 'Transport', 'Shopping', 'Bills', 'Health', 'Entertainment', 'Other']
let pool
let schemaReady

function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured.')
  if (!pool) {
    const connectionString = process.env.DATABASE_URL.replace(/^postgresql\+psycopg:\/\//, 'postgresql://')
    pool = new Pool({ connectionString, ssl: connectionString.includes('localhost') ? false : true, max: 2 })
  }
  return pool
}
async function initializeSchema() {
  if (!schemaReady) schemaReady = (async () => {
    const client = await db().connect()
    try {
      await client.query("DO $$ BEGIN CREATE TYPE expense_category AS ENUM ('Food','Transport','Shopping','Bills','Health','Entertainment','Other'); EXCEPTION WHEN duplicate_object THEN NULL; END $$")
      await client.query(`CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY,name VARCHAR(120) NOT NULL,email VARCHAR(320) UNIQUE NOT NULL,password_hash VARCHAR(255) NOT NULL)`)
      await client.query(`CREATE TABLE IF NOT EXISTS auth_sessions (id SERIAL PRIMARY KEY,token_hash VARCHAR(64) UNIQUE NOT NULL,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at TIMESTAMPTZ NOT NULL)`)
      await client.query(`CREATE TABLE IF NOT EXISTS expenses (id SERIAL PRIMARY KEY,user_id INTEGER REFERENCES users(id),amount NUMERIC(12,2) NOT NULL,currency VARCHAR(3) NOT NULL DEFAULT 'INR',category expense_category NOT NULL,description VARCHAR(255) NOT NULL,expense_date DATE NOT NULL DEFAULT CURRENT_DATE)`)
      await client.query(`CREATE TABLE IF NOT EXISTS savings_goals (id SERIAL PRIMARY KEY,user_id INTEGER REFERENCES users(id),name VARCHAR(120) NOT NULL,target_amount NUMERIC(12,2) NOT NULL,saved_amount NUMERIC(12,2) NOT NULL DEFAULT 0,currency VARCHAR(3) NOT NULL DEFAULT 'INR',target_date DATE)`)
      await client.query('ALTER TABLE expenses ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)')
      await client.query('ALTER TABLE savings_goals ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)')
      await client.query('CREATE INDEX IF NOT EXISTS ix_auth_sessions_token_hash ON auth_sessions(token_hash)')
      await client.query('CREATE INDEX IF NOT EXISTS ix_expenses_user_id ON expenses(user_id)')
      await client.query('CREATE INDEX IF NOT EXISTS ix_savings_goals_user_id ON savings_goals(user_id)')
    } finally { client.release() }
  })()
  await schemaReady
}

function json(statusCode, body, headers = {}) {
  return { statusCode, headers: { 'content-type': 'application/json; charset=utf-8', ...headers }, body: body === null ? '' : JSON.stringify(body) }
}
function fail(status, detail) { return json(status, { detail }) }
function bodyOf(event) { try { return JSON.parse(event.body || '{}') } catch { return {} } }
function cookies(event) {
  const raw = event.headers?.cookie || event.headers?.Cookie || ''
  return Object.fromEntries(raw.split(';').map((v) => v.trim().split(/=(.*)/s).slice(0, 2)).filter((v) => v.length === 2))
}
function cookieHeader(token, clear = false) {
  const secure = process.env.URL?.startsWith('https://') || process.env.DEPLOY_PRIME_URL?.startsWith('https://')
  return `${COOKIE}=${clear ? '' : token}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}; Max-Age=${clear ? 0 : 2592000}`
}
function userView(user) { return { id: user.id, name: user.name, email: user.email } }
function hashToken(token) { return createHash('sha256').update(token).digest('hex') }
async function passwordHash(password) {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 })
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`
}
async function passwordMatches(password, encoded) {
  try {
    const [kind, saltHex, hashHex] = encoded.split('$')
    if (kind !== 'scrypt') return false
    const expected = Buffer.from(hashHex, 'hex')
    const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length, { N: 16384, r: 8, p: 1 })
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  } catch { return false }
}
async function currentUser(event) {
  const token = cookies(event)[COOKIE]
  if (!token) return null
  const { rows } = await db().query(`SELECT u.id,u.name,u.email FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()`, [hashToken(token)])
  return rows[0] || null
}
async function issueSession(user) {
  const token = randomBytes(32).toString('base64url')
  await db().query('INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'30 days\')', [hashToken(token), user.id])
  return token
}
function validAmount(value) { return Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) <= 9999999999.99 }
function validDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) }
function validCurrency(value) { return /^[A-Za-z]{3}$/.test(value || '') }
function expenseView(row) { return { id: row.id, amount: Number(row.amount), currency: row.currency, category: row.category, description: row.description, expense_date: row.expense_date instanceof Date ? row.expense_date.toISOString().slice(0, 10) : String(row.expense_date).slice(0, 10) } }
function goalView(row) { return { id: row.id, name: row.name, target_amount: Number(row.target_amount), saved_amount: Number(row.saved_amount), currency: row.currency, target_date: row.target_date ? (row.target_date instanceof Date ? row.target_date.toISOString().slice(0, 10) : String(row.target_date).slice(0, 10)) : null } }

async function saveExpense(userId, data) {
  if (!validAmount(data.amount) || !categories.includes(data.category) || !validDate(data.expense_date) || !validCurrency(data.currency) || typeof data.description !== 'string' || !data.description.trim()) throw new Error('Invalid expense details.')
  const split = Math.max(1, Math.min(1000, Number.parseInt(data.split_count, 10) || 1))
  const share = Math.round((Number(data.amount) / split + Number.EPSILON) * 100) / 100
  const description = `${data.description.trim().slice(0, 220)}${split > 1 ? ` (split ${split} ways)` : ''}`
  const { rows } = await db().query(`INSERT INTO expenses(user_id,amount,currency,category,description,expense_date) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,amount,currency,category,description,expense_date`, [userId, share, data.currency.toUpperCase(), data.category, description.slice(0, 255), data.expense_date])
  return expenseView(rows[0])
}

async function aiExpense(userId, message) {
  if (!process.env.GROQ_API_KEY) return fail(503, 'AI is not configured. Add GROQ_API_KEY in Netlify environment variables.')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata' }).format(new Date())
  let response
  try { response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b', messages: [
      { role: 'system', content: 'You are ExpenseMate. Record one expense only when the amount is clear. Never invent amounts. For an equally split expense, amount is total; set split_count to people. Ask one short question when amount is missing. Use stated date or today; INR by default. For unrelated requests, say you can record expenses.' },
      { role: 'user', content: `Today is ${today}. User message: ${message}` },
    ], tools: [{ type: 'function', function: { name: 'save_expense', description: 'Save one clearly specified expense', strict: true, parameters: { type: 'object', properties: { amount: { type: 'number' }, split_count: { type: 'integer' }, currency: { type: 'string' }, category: { type: 'string', enum: categories }, description: { type: 'string' }, expense_date: { type: 'string' } }, required: ['amount','split_count','currency','category','description','expense_date'], additionalProperties: false } } }], tool_choice: 'auto', parallel_tool_calls: false }), signal: AbortSignal.timeout(25000),
  }) } catch { return fail(502, 'The AI service could not process this request. Please try again.') }
  if (!response.ok) return fail(502, 'The AI service could not process this request. Please try again.')
  const result = await response.json()
  const choice = result.choices?.[0]?.message
  const calls = choice?.tool_calls || []
  if (calls.length !== 1 || calls[0].function?.name !== 'save_expense') return json(200, { reply: calls.length ? 'I can only record one expense at a time. Please try again with one expense.' : choice?.content || 'Please include the amount so I can record the expense.', expense: null })
  let args
  try { args = JSON.parse(calls[0].function.arguments) } catch { return json(200, { reply: "I couldn't confidently read the amount or date. Please rephrase the expense.", expense: null }) }
  try {
    const expense = await saveExpense(userId, args)
    const reply = args.split_count > 1 ? `Saved your ${args.split_count}-way share: ${expense.currency} ${expense.amount.toFixed(2)} of ${expense.currency} ${Number(args.amount).toFixed(2)} for ${expense.description} under ${expense.category}.` : `Saved ${expense.currency} ${expense.amount.toFixed(2)} for ${expense.description} under ${expense.category}.`
    return json(200, { reply, expense })
  } catch { return json(200, { reply: "I couldn't confidently read the amount or date. Please rephrase the expense.", expense: null }) }
}

export const handler = async (event) => {
  const path = event.path.replace(/\/$/, '')
  const method = event.httpMethod
  const data = bodyOf(event)
  try {
    await initializeSchema()
    if (path === '/api/v1/auth/signup' && method === 'POST') {
      if (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 120 || !/^\S+@\S+\.\S+$/.test(data.email || '') || typeof data.password !== 'string' || data.password.length < 8 || data.password.length > 128 || data.confirm_password !== data.password) return fail(422, 'Please provide a valid name, email, and matching password of at least 8 characters.')
      const client = await db().connect()
      try {
        await client.query('BEGIN')
        const { rows } = await client.query('INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email', [data.name.trim(), data.email.trim().toLowerCase(), await passwordHash(data.password)])
        const user = rows[0]
        const first = (await client.query('SELECT count(*)::int AS count FROM users')).rows[0].count === 1
        if (first) {
          await client.query('UPDATE expenses SET user_id=$1 WHERE user_id IS NULL', [user.id])
          await client.query('UPDATE savings_goals SET user_id=$1 WHERE user_id IS NULL', [user.id])
        }
        const token = randomBytes(32).toString('base64url')
        await client.query("INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '30 days')", [hashToken(token), user.id])
        await client.query('COMMIT')
        return json(201, userView(user), { 'set-cookie': cookieHeader(token) })
      } catch (error) { await client.query('ROLLBACK'); if (error.code === '23505') return fail(409, 'An account with this email already exists.'); throw error } finally { client.release() }
    }
    if (path === '/api/v1/auth/login' && method === 'POST') {
      if (typeof data.email !== 'string' || !/^\S+@\S+\.\S+$/.test(data.email) || typeof data.password !== 'string' || !data.password) return fail(422, 'Please provide a valid email and password.')
      const { rows } = await db().query('SELECT id,name,email,password_hash FROM users WHERE email=$1', [(data.email || '').trim().toLowerCase()])
      if (!rows[0] || !(await passwordMatches(data.password || '', rows[0].password_hash))) return fail(401, 'Email or password is incorrect.')
      const token = await issueSession(rows[0])
      return json(200, userView(rows[0]), { 'set-cookie': cookieHeader(token) })
    }
    if (path === '/api/v1/auth/logout' && method === 'POST') {
      const token = cookies(event)[COOKIE]
      if (token) await db().query('DELETE FROM auth_sessions WHERE token_hash=$1', [hashToken(token)])
      return json(204, null, { 'set-cookie': cookieHeader('', true) })
    }
    if (path === '/api/v1/auth/me' && method === 'GET') {
      const user = await currentUser(event)
      return user ? json(200, userView(user)) : fail(401, 'Please log in.')
    }
    const user = await currentUser(event)
    if (!user) return fail(401, 'Please log in.')

    if (path === '/api/v1/expenses' && method === 'POST') {
      try { return json(201, await saveExpense(user.id, data)) } catch { return fail(422, 'Please provide a valid expense.') }
    }
    if (path === '/api/v1/expenses' && method === 'GET') {
      const q = new URLSearchParams(event.rawQuery || '')
      const start = q.get('start_date'), end = q.get('end_date')
      const limit = Math.max(1, Math.min(500, Number.parseInt(q.get('limit') || '100', 10) || 100))
      const offset = Math.max(0, Number.parseInt(q.get('offset') || '0', 10) || 0)
      if (start && end && start > end) return fail(400, 'start_date must be before end_date')
      const { rows } = await db().query(`SELECT id,amount,currency,category,description,expense_date FROM expenses WHERE user_id=$1 AND ($2::date IS NULL OR expense_date >= $2::date) AND ($3::date IS NULL OR expense_date <= $3::date) ORDER BY expense_date DESC,id DESC LIMIT $4 OFFSET $5`, [user.id, start, end, limit, offset])
      return json(200, rows.map(expenseView))
    }
    if (path === '/api/v1/expenses/summary' && method === 'GET') {
      const q = new URLSearchParams(event.rawQuery || '')
      const start = q.get('start_date'), end = q.get('end_date'), currency = (q.get('currency') || 'INR').toUpperCase()
      if (!validDate(start) || !validDate(end) || start > end) return fail(422, 'Valid start_date and end_date are required.')
      const { rows } = await db().query('SELECT category,sum(amount) AS total FROM expenses WHERE user_id=$1 AND expense_date BETWEEN $2 AND $3 AND currency=$4 GROUP BY category ORDER BY category', [user.id, start, end, currency])
      const by_category = rows.map((row) => ({ category: row.category, total: Number(row.total) }))
      return json(200, { currency, total: by_category.reduce((sum, row) => sum + row.total, 0), by_category })
    }
    if (path === '/api/v1/goals' && method === 'GET') {
      const { rows } = await db().query('SELECT id,name,target_amount,saved_amount,currency,target_date FROM savings_goals WHERE user_id=$1 ORDER BY id DESC', [user.id])
      return json(200, rows.map(goalView))
    }
    if (path === '/api/v1/goals' && method === 'POST') {
      if (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 120 || !validAmount(data.target_amount) || !validCurrency(data.currency || 'INR') || (data.target_date && !validDate(data.target_date))) return fail(422, 'Please provide a valid savings goal.')
      const { rows } = await db().query('INSERT INTO savings_goals(user_id,name,target_amount,saved_amount,currency,target_date) VALUES($1,$2,$3,0,$4,$5) RETURNING id,name,target_amount,saved_amount,currency,target_date', [user.id, data.name.trim(), data.target_amount, (data.currency || 'INR').toUpperCase(), data.target_date || null])
      return json(201, goalView(rows[0]))
    }
    const contribution = path.match(/^\/api\/v1\/goals\/(\d+)\/contributions$/)
    if (contribution && method === 'POST') {
      if (!validAmount(data.amount)) return fail(422, 'Please provide a valid contribution amount.')
      const { rows } = await db().query('UPDATE savings_goals SET saved_amount=saved_amount+$1 WHERE id=$2 AND user_id=$3 RETURNING id,name,target_amount,saved_amount,currency,target_date', [data.amount, contribution[1], user.id])
      return rows[0] ? json(200, goalView(rows[0])) : fail(404, 'Savings goal not found.')
    }
    if (path === '/api/v1/agent/expense' && method === 'POST') {
      if (typeof data.message !== 'string' || !data.message.trim() || data.message.length > 1000) return fail(422, 'Please provide an expense description.')
      return await aiExpense(user.id, data.message.trim())
    }
    return fail(404, 'Not found.')
  } catch (error) {
    console.error('API request failed:', error.message)
    return fail(500, 'The request could not be completed.')
  }
}

export const config = { path: '/api/v1/*' }
