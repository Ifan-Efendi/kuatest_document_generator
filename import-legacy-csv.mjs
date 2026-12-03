import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

try { process.loadEnvFile('.env.migration.local') } catch { /* values can be supplied by the shell instead */ }

const url = process.env.VITE_SUPABASE_URL
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const email = process.env.SUPABASE_MIGRATION_EMAIL
const password = process.env.SUPABASE_MIGRATION_PASSWORD
const companyId = process.env.SUPABASE_COMPANY_ID
const bucket = 'company-assets'
const inputDirectory = resolve(process.cwd(), '..', 'supabase-import-ready')
const documents = await loadCsv('documents_rows.csv')
const receipts = await loadCsv('receipts_rows.csv')
const settingsRows = await loadCsv('company_settings_rows.csv')

function validateRows(rows, requiredColumns, table) {
  for (const [index, row] of rows.entries()) {
    for (const column of requiredColumns) {
      if (!(column in row)) throw new Error(`${table}.csv tidak memiliki kolom ${column}.`)
    }
    if (!row.payload) throw new Error(`${table}.csv baris ${index + 1}: payload kosong.`)
    try { JSON.parse(row.payload) } catch { throw new Error(`${table}.csv baris ${index + 1}: payload JSON tidak valid.`) }
  }
}

validateRows(documents, ['id', 'company_id', 'document_type', 'document_number', 'payload'], 'documents')
validateRows(receipts, ['id', 'company_id', 'document_number', 'invoice_id', 'payload'], 'receipts')
validateRows(settingsRows, ['company_id', 'payload'], 'company_settings')
const documentIds = new Set(documents.map((row) => row.id))
for (const [index, row] of receipts.entries()) {
  if (row.invoice_id && !documentIds.has(row.invoice_id)) throw new Error(`receipts.csv baris ${index + 1}: invoice_id tidak ditemukan di documents.csv.`)
}

if (![url, publishableKey, email, password, companyId].every(Boolean)) {
  throw new Error('Lengkapi VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_MIGRATION_EMAIL, SUPABASE_MIGRATION_PASSWORD, dan SUPABASE_COMPANY_ID di .env.migration.local.')
}

function parseCsv(source) {
  source = source.replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index += 1 }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"' && field.length === 0) quoted = true
    else if (char === ',') { row.push(field); field = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1
      row.push(field)
      if (row.some((value) => value.length > 0)) rows.push(row)
      row = []
      field = ''
    } else field += char
  }
  if (quoted) throw new Error('CSV berakhir di tengah nilai yang diapit tanda kutip.')
  if (field.length || row.length) { row.push(field); rows.push(row) }
  const headers = rows.shift() || []
  return rows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])))
}

async function loadCsv(filename) {
  const text = await readFile(resolve(inputDirectory, filename), 'utf8')
  return parseCsv(text)
}

const mimeExtensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }
const summary = { documents: 0, receipts: 0, settings: 0, imagesUploaded: 0, imageBytes: 0 }
const supabase = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
const { data: auth, error: authError } = await supabase.auth.signInWithPassword({ email, password })
if (authError) throw authError
const userId = auth.user.id
const { data: profile, error: profileError } = await supabase.from('profiles')
  .select('user_id, company_id, role')
  .eq('user_id', userId)
  .single()
if (profileError) throw profileError
if (profile.company_id !== companyId || profile.role !== 'director') throw new Error('Gunakan akun direktur yang terhubung ke company_id tujuan.')

const { data: company, error: companyError } = await supabase.from('companies')
  .select('id')
  .eq('id', companyId)
  .single()
if (companyError || !company) throw companyError || new Error('Company tujuan tidak ditemukan.')

async function uploadDataUrl(value, path) {
  if (typeof value !== 'string') return value
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\r\n]+)$/i.exec(value)
  if (!match) return value
  const mime = match[1].toLowerCase()
  const extension = mimeExtensions[mime]
  if (!extension) throw new Error('Format gambar tidak didukung: ' + mime)
  const bytes = Buffer.from(match[2].replace(/\s/g, ''), 'base64')
  const hash = createHash('sha256').update(bytes).digest('hex')
  const storagePath = `${companyId}/${path}/${hash}.${extension}`
  const { error } = await supabase.storage.from(bucket).upload(storagePath, bytes, {
    upsert: true,
    contentType: mime,
    cacheControl: '31536000',
  })
  if (error) throw error
  summary.imagesUploaded += 1
  summary.imageBytes += bytes.byteLength
  return `supabase-storage://${bucket}/${storagePath}`
}

async function transformAssets(value, path) {
  if (Array.isArray(value)) {
    const result = []
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index]
      result.push(await transformAssets(item, `${path}/${item?.id || index}`))
    }
    return result
  }
  if (!value || typeof value !== 'object') return value
  const result = {}
  for (const [key, child] of Object.entries(value)) {
    const assetField = ['image', 'imageData', 'photo', 'photoData', 'logo', 'signatureStamp'].includes(key)
    result[key] = assetField ? await uploadDataUrl(child, `${path}/${key}`) : await transformAssets(child, `${path}/${key}`)
  }
  return result
}

async function upsertTable(table, rows, convert) {
  for (let index = 0; index < rows.length; index += 1) {
    const record = await convert(rows[index])
    const { error } = await supabase.from(table).upsert(record)
    if (error) throw new Error(`${table}, baris ${index + 1}: ${error.message}`)
    summary[table === 'documents' ? 'documents' : 'receipts'] += 1
    console.log(`${table}: ${index + 1}/${rows.length} selesai`)
  }
}

try {
  await upsertTable('documents', documents, async (row) => {
    const payload = await transformAssets(JSON.parse(row.payload), `documents/${row.id}`)
    return {
      id: row.id,
      company_id: companyId,
      document_type: row.document_type,
      document_number: row.document_number,
      payload,
      updated_by: userId,
    }
  })

  await upsertTable('receipts', receipts, async (row) => ({
    id: row.id,
    company_id: companyId,
    document_number: row.document_number,
    invoice_id: row.invoice_id || null,
    payload: await transformAssets(JSON.parse(row.payload), `receipts/${row.id}`),
    updated_by: userId,
  }))

  for (const row of settingsRows) {
    const payload = await transformAssets(JSON.parse(row.payload), 'company_settings')
    const { error } = await supabase.from('company_settings').upsert({
      company_id: companyId,
      payload,
      updated_by: userId,
    })
    if (error) throw new Error('company_settings: ' + error.message)
    summary.settings += 1
  }

  console.log('Impor CSV selesai:', summary)
} finally {
  await supabase.auth.signOut()
}
