import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

try { process.loadEnvFile('.env') } catch { /* values can be supplied by the shell instead */ }
try { process.loadEnvFile('.env.migration.local') } catch { /* values can be supplied by the shell instead */ }

const supabaseUrl = process.env.VITE_SUPABASE_URL
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const email = process.env.SUPABASE_MIGRATION_EMAIL
const password = process.env.SUPABASE_MIGRATION_PASSWORD
const companyId = process.env.SUPABASE_COMPANY_ID
const bucket = 'company-assets'

if (![supabaseUrl, publishableKey, email, password, companyId].every(Boolean)) {
  throw new Error('Lengkapi VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_MIGRATION_EMAIL, SUPABASE_MIGRATION_PASSWORD, dan SUPABASE_COMPANY_ID di .env.migration.local.')
}

const supabase = createClient(supabaseUrl, publishableKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password })
if (authError) throw authError
const user = authData.user
const { data: profile, error: profileError } = await supabase.from('profiles')
  .select('user_id, company_id, role')
  .eq('user_id', user.id)
  .single()
if (profileError) throw profileError
if (profile.company_id !== companyId || profile.role !== 'director') {
  throw new Error('Akun migrasi harus terdaftar sebagai direktur pada company_id yang dituju.')
}

const summary = { assetsUploaded: 0, imageBytesRead: 0, imageBytesStored: 0, recordsUpdated: 0 }
const dataUrlPattern = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\r\n]+)$/i
const extensionFor = (mime) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mime] || mime.split('/')[1].replace(/[^a-z0-9]/gi, ''))

async function migrateImage(value, relativePath) {
  if (typeof value !== 'string') return value
  const match = dataUrlPattern.exec(value)
  if (!match) return value
  const mime = match[1].toLowerCase()
  const bytes = Buffer.from(match[2].replace(/\s/g, ''), 'base64')
  const hash = createHash('sha256').update(bytes).digest('hex')
  const path = `${companyId}/${relativePath}/${hash}.${extensionFor(mime)}`
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, {
    upsert: true,
    contentType: mime,
    cacheControl: '31536000',
  })
  if (error) throw error
  summary.assetsUploaded += 1
  summary.imageBytesRead += Buffer.byteLength(value, 'utf8')
  summary.imageBytesStored += bytes.byteLength
  return `supabase-storage://${bucket}/${path}`
}

async function transform(value, path) {
  if (Array.isArray(value)) {
    const result = []
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index]
      result.push(await transform(item, `${path}/${item?.id || index}`))
    }
    return result
  }
  if (!value || typeof value !== 'object') return value
  const entries = []
  for (const [key, child] of Object.entries(value)) {
    const imageField = ['image', 'imageData', 'photo', 'photoData', 'logo', 'signatureStamp'].includes(key)
    const next = imageField ? await migrateImage(child, `${path}/${key}`) : await transform(child, `${path}/${key}`)
    entries.push([key, next])
  }
  return Object.fromEntries(entries)
}

async function migrateTable(table, pageSize = 50) {
  for (let offset = 0; ; offset += pageSize) {
    const { data: rows, error } = await supabase.from(table)
      .select('id, payload')
      .eq('company_id', companyId)
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (error) throw error
    for (const row of rows || []) {
      const payload = await transform(row.payload, `${table}/${row.id}`)
      if (JSON.stringify(payload) === JSON.stringify(row.payload)) continue
      const { error: updateError } = await supabase.from(table).update({ payload, updated_by: user.id })
        .eq('id', row.id)
        .eq('company_id', companyId)
      if (updateError) throw updateError
      summary.recordsUpdated += 1
    }
    if (!rows || rows.length < pageSize) break
  }
}

async function migrateSettings() {
  const { data, error } = await supabase.from('company_settings')
    .select('company_id, payload')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) throw error
  if (!data) return
  const payload = await transform(data.payload, 'company_settings')
  if (JSON.stringify(payload) === JSON.stringify(data.payload)) return
  const { error: updateError } = await supabase.from('company_settings')
    .update({ payload, updated_by: user.id })
    .eq('company_id', companyId)
  if (updateError) throw updateError
  summary.recordsUpdated += 1
}

try {
  await migrateTable('documents')
  await migrateTable('receipts')
  await migrateSettings()
  console.log('Migrasi gambar selesai:', summary)
} finally {
  await supabase.auth.signOut()
}
