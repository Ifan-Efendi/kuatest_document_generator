import { supabase } from './supabase'
import { withDataRequestTimeout } from './requestTimeout'
import { trackSupabaseQuery } from './supabaseMetrics'

const ASSET_BUCKET = 'company-assets'
const ASSET_REF_PREFIX = 'supabase-storage://' + ASSET_BUCKET + '/'
const SIGNED_URL_TTL_SECONDS = 3600
const SIGNED_URL_CACHE_MS = 50 * 60 * 1000
const LIST_PAGE_SIZE = 200
const DETAIL_CACHE_LIMIT = 5

let workspace = null
const detailCache = new Map()
const detailRequests = new Map()
const signedAssetCache = new Map()
const lightweightViewAvailability = { documents: true, receipts: true }

export const areLightweightViewsAvailable = () => Object.values(lightweightViewAvailability).every(Boolean)

export const setWorkspace = (profile) => {
  if (workspace?.user_id !== profile?.user_id || workspace?.company_id !== profile?.company_id) {
    detailCache.clear()
    detailRequests.clear()
    signedAssetCache.clear()
    clearPersistedAssetUrls()
  }
  workspace = profile
}

const recordKey = (table, id) => (workspace?.company_id || '') + ':' + table + ':' + id
const requireWorkspace = () => {
  if (!workspace?.company_id) throw new Error('Sesi pengguna belum siap.')
  return workspace
}
const fail = (error) => {
  if (error) throw new Error(error.message || 'Supabase gagal memproses permintaan.')
}
const audit = (name, data, rows) => trackSupabaseQuery(name, data, rows)

function cacheDetail(table, id, value) {
  const key = recordKey(table, id)
  detailCache.delete(key)
  detailCache.set(key, value)
  while (detailCache.size > DETAIL_CACHE_LIMIT) detailCache.delete(detailCache.keys().next().value)
}

export function invalidateRecordDetails(table, id) {
  const key = recordKey(table, id)
  detailCache.delete(key)
  detailRequests.delete(key)
}

function clearPersistedAssetUrls() {
  if (typeof sessionStorage === 'undefined') return
  const prefix = 'kuatest:signed-asset:v1:'
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key)
    }
  } catch { /* session cache is best effort */ }
}

function signedUrlCacheKey(path) {
  return 'kuatest:signed-asset:v1:' + workspace?.company_id + ':' + path
}

function readSignedUrlCache(path) {
  const memory = signedAssetCache.get(path)
  if (memory && memory.expiresAt > Date.now()) return memory.url
  try {
    const stored = JSON.parse(sessionStorage.getItem(signedUrlCacheKey(path)) || 'null')
    if (stored?.url && stored.expiresAt > Date.now() + 30_000) {
      signedAssetCache.set(path, stored)
      return stored.url
    }
  } catch { /* session cache is best effort */ }
  return null
}

function writeSignedUrlCache(path, url) {
  const value = { url, expiresAt: Date.now() + SIGNED_URL_CACHE_MS }
  signedAssetCache.set(path, value)
  try { sessionStorage.setItem(signedUrlCacheKey(path), JSON.stringify(value)) } catch { /* session cache is best effort */ }
}

function assetPathFromValue(value) {
  if (typeof value !== 'string') return null
  if (value.startsWith(ASSET_REF_PREFIX)) return value.slice(ASSET_REF_PREFIX.length)
  try {
    const parsed = new URL(value)
    const baseUrl = new URL(import.meta.env.VITE_SUPABASE_URL)
    if (parsed.origin !== baseUrl.origin) return null
    const prefix = '/storage/v1/object/sign/' + ASSET_BUCKET + '/'
    if (!parsed.pathname.startsWith(prefix)) return null
    return decodeURIComponent(parsed.pathname.slice(prefix.length))
  } catch { return null }
}

function assetReference(path) {
  return ASSET_REF_PREFIX + path
}

function fileExtension(mimeType) {
  if (mimeType === 'image/jpeg') return 'jpg'
  if (mimeType === 'image/png') return 'png'
  if (mimeType === 'image/gif') return 'gif'
  if (mimeType === 'image/webp') return 'webp'
  const subtype = String(mimeType || '').split('/')[1]?.replace(/[^a-z0-9]/gi, '').toLowerCase()
  return subtype || 'img'
}

async function contentHash(blob) {
  const bytes = await blob.arrayBuffer()
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (part) => part.toString(16).padStart(2, '0')).join('')
  }
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
}

async function uploadDataImage(dataUrl, relativePath) {
  const response = await fetch(dataUrl)
  const blob = await response.blob()
  if (!blob.type.startsWith('image/')) throw new Error('File harus berupa gambar.')
  const hash = await contentHash(blob)
  const path = workspace.company_id + '/' + relativePath + '/' + hash + '.' + fileExtension(blob.type)
  const { data, error } = await supabase.storage.from(ASSET_BUCKET).upload(path, blob, {
    upsert: true,
    contentType: blob.type,
    cacheControl: '31536000',
  })
  audit('storage.upload.' + ASSET_BUCKET, data)
  fail(error)
  signedAssetCache.delete(path)
  return assetReference(path)
}

async function persistImage(value, relativePath) {
  if (!value) return ''
  if (typeof value === 'string' && value.startsWith('data:image/')) return uploadDataImage(value, relativePath)
  const path = assetPathFromValue(value)
  return path ? assetReference(path) : value
}

async function signedAssetUrls(values) {
  const paths = [...new Set(values.map(assetPathFromValue).filter(Boolean))]
  const urls = new Map()
  const missing = []
  for (const path of paths) {
    const cached = readSignedUrlCache(path)
    if (cached) urls.set(path, cached)
    else missing.push(path)
  }
  for (let offset = 0; offset < missing.length; offset += 100) {
    const batch = missing.slice(offset, offset + 100)
    const { data, error } = await supabase.storage.from(ASSET_BUCKET).createSignedUrls(batch, SIGNED_URL_TTL_SECONDS)
    audit('storage.sign.' + ASSET_BUCKET + '.batch', data)
    fail(error)
    for (const [index, item] of (data || []).entries()) {
      if (!item.signedUrl || item.error) throw new Error('URL gambar gagal disiapkan.')
      const path = item.path || batch[index]
      if (path) {
        urls.set(path, item.signedUrl)
        writeSignedUrlCache(path, item.signedUrl)
      }
    }
    if (batch.some((path) => !urls.has(path))) throw new Error('URL gambar gagal disiapkan.')
  }
  return values.map((value) => {
    const path = assetPathFromValue(value)
    return path ? urls.get(path) || value : value
  })
}

async function withSignedDocumentImages(document) {
  if (!Array.isArray(document?.items)) return document
  const images = await signedAssetUrls(document.items.map((item) => item.image))
  return {
    ...document,
    items: document.items.map((item, index) => ({
      ...item,
      image: images[index],
    })),
  }
}

async function persistDocumentImages(document) {
  if (!Array.isArray(document?.items)) return document
  return {
    ...document,
    items: await Promise.all(document.items.map(async (item, index) => ({
      ...item,
      image: await persistImage(item.image, 'documents/' + document.id + '/items/' + (item.id || index)),
    }))),
  }
}

async function withSignedSettingsImages(settings) {
  if (!settings || typeof settings !== 'object') return settings || {}
  const [logo, signatureStamp] = await signedAssetUrls([settings.logo, settings.signatureStamp])
  return {
    ...settings,
    logo,
    signatureStamp,
  }
}

async function persistSettingsImages(settings) {
  const companyId = requireWorkspace().company_id
  return {
    ...settings,
    logo: await persistImage(settings.logo, 'company/logo'),
    signatureStamp: await persistImage(settings.signatureStamp, 'company/signature-stamp'),
  }
}

async function list(table, full = false) {
  const { company_id } = requireWorkspace()
  const label = table === 'documents' ? 'documents' : 'receipts'
  const source = full ? table : table === 'documents' ? 'document_summaries' : 'receipt_summaries'
  return withDataRequestTimeout(async (signal) => {
    const rows = []
    for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
      let result = await supabase.from(source)
        .select('id, payload')
        .eq('company_id', company_id)
        .order('id', { ascending: true })
        .range(offset, offset + LIST_PAGE_SIZE - 1)
        .abortSignal(signal)
      audit(label + '.list.' + (full ? 'full' : 'summary') + '.page', result.data)

      if (!full && result.error && ['PGRST205', '42P01'].includes(result.error.code)) {
        lightweightViewAvailability[table] = false
        throw new Error('Tampilan ringkas ' + label + ' belum tersedia. Jalankan migrasi egress Supabase sebelum memuat data agar foto produk tidak ikut terunduh di daftar.')
      } else if (!full && !result.error) {
        lightweightViewAvailability[table] = true
      }
      const { data, error } = result
      fail(error)
      const page = data || []
      rows.push(...page.map((row) => row.payload))
      if (page.length < LIST_PAGE_SIZE) return rows
    }
  }, 'Data ' + label)
}

export const getDocuments = () => list('documents')
export const getReceipts = () => list('receipts')

const getRecord = async (table, id, source = table) => {
  const { company_id } = requireWorkspace()
  const key = recordKey(table, id)
  if (source === table && detailCache.has(key)) return detailCache.get(key)
  if (source === table && detailRequests.has(key)) return detailRequests.get(key)

  const request = withDataRequestTimeout(async (signal) => {
    const { data, error } = await supabase.from(source)
      .select('payload')
      .eq('company_id', company_id)
      .eq('id', id)
      .single()
      .abortSignal(signal)
    audit(table + '.detail.' + (source === table ? 'full' : 'summary'), data)
    fail(error)
    return data.payload
  }, table === 'documents' ? 'Detail dokumen' : 'Detail kwitansi').then((value) => {
    if (source === table) cacheDetail(table, id, value)
    return value
  }).finally(() => {
    if (source === table) detailRequests.delete(key)
  })
  if (source === table) detailRequests.set(key, request)
  return request
}

export const getDocumentDetails = (id) => getRecord('documents', id)
export const getDocumentWithAssets = async (id) => withSignedDocumentImages(await getRecord('documents', id))
export const getReceiptDetails = (id) => getRecord('receipts', id)
export const getDocumentSummary = (id) => getRecord('documents', id, 'document_summaries')
export const getReceiptSummary = (id) => getRecord('receipts', id, 'receipt_summaries')
export const getFullDocuments = () => list('documents', true)
export const getFullReceipts = () => list('receipts', true)

async function inlineAsset(value) {
  if (!value || (typeof value === 'string' && value.startsWith('data:'))) return value
  const url = (await signedAssetUrls([value]))[0]
  if (!url || url === value && !assetPathFromValue(value)) return value
  const response = await fetch(url)
  if (!response.ok) throw new Error('Gambar gagal disertakan ke cadangan.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)))
  }
  return 'data:' + (response.headers.get('content-type') || 'application/octet-stream') + ';base64,' + btoa(binary)
}

async function inlineDocumentAssets(document) {
  const full = await withSignedDocumentImages(document)
  return {
    ...full,
    items: await Promise.all((full.items || []).map(async (item) => ({ ...item, image: await inlineAsset(item.image) }))),
  }
}

async function inlineSettingsAssets(settings) {
  const signed = await withSignedSettingsImages(settings)
  return {
    ...signed,
    logo: await inlineAsset(signed.logo),
    signatureStamp: await inlineAsset(signed.signatureStamp),
  }
}

export async function saveDocument(document) {
  const profile = requireWorkspace()
  const payload = await persistDocumentImages(document)
  const { error } = await supabase.from('documents').upsert({
    id: payload.id,
    company_id: profile.company_id,
    document_type: payload.type,
    document_number: payload.number,
    payload,
    updated_by: profile.user_id,
  })
  audit('documents.upsert', null, 1)
  fail(error)
  cacheDetail('documents', payload.id, payload)
  return payload
}

export async function saveReceipt(receipt) {
  const profile = requireWorkspace()
  const { error } = await supabase.from('receipts').upsert({
    id: receipt.id,
    company_id: profile.company_id,
    document_number: receipt.number,
    invoice_id: receipt.invoiceId || null,
    payload: receipt,
    updated_by: profile.user_id,
  })
  audit('receipts.upsert', null, 1)
  fail(error)
  cacheDetail('receipts', receipt.id, receipt)
  return receipt
}

export async function deleteRecord(table, id) {
  const profile = requireWorkspace()
  if (!['documents', 'receipts'].includes(table)) throw new Error('Jenis data tidak valid.')
  const { error } = await supabase.from(table).delete().eq('id', id).eq('company_id', profile.company_id)
  audit(table + '.delete', null, 1)
  fail(error)
  invalidateRecordDetails(table, id)
}

export async function getSettings() {
  const profile = requireWorkspace()
  return withDataRequestTimeout(async (signal) => {
    const { data, error } = await supabase.from('company_settings')
      .select('payload')
      .eq('company_id', profile.company_id)
      .maybeSingle()
      .abortSignal(signal)
    audit('company_settings.read', data?.payload)
    fail(error)
    return withSignedSettingsImages(data?.payload || {})
  }, 'Pengaturan perusahaan')
}

export async function saveSettings(value) {
  const profile = requireWorkspace()
  const payload = await persistSettingsImages(value)
  const { error } = await supabase.from('company_settings').upsert({
    company_id: profile.company_id,
    payload,
    updated_by: profile.user_id,
  })
  audit('company_settings.upsert', null, 1)
  fail(error)
  return withSignedSettingsImages(payload)
}

export async function exportBackup() {
  const [rawDocuments, receipts, rawSettings] = await Promise.all([getFullDocuments(), getFullReceipts(), getSettings()])
  const [documents, settings] = await Promise.all([
    Promise.all(rawDocuments.map(inlineDocumentAssets)),
    inlineSettingsAssets(rawSettings),
  ])
  return new Blob([JSON.stringify({
    format: 'kuatest-local-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    documents,
    receipts,
    settings,
  }, null, 2)], { type: 'application/json' })
}

// Backup import is additive/upsert-only; it never removes existing company records.
export async function importBackup(file) {
  const profile = requireWorkspace()
  if (profile.role !== 'director') throw new Error('Hanya direktur yang dapat mengimpor cadangan.')
  const backup = JSON.parse(await file.text())
  if (backup?.format !== 'kuatest-local-backup' || backup?.version !== 1 || !Array.isArray(backup.documents) || !Array.isArray(backup.receipts)) {
    throw new Error('File cadangan KUATEST MEGA TAMA tidak valid.')
  }

  const docs = await Promise.all(backup.documents.map(async (record) => {
    const payload = await persistDocumentImages({ ...record, company_id: profile.company_id })
    return { id: payload.id, company_id: profile.company_id, document_type: payload.type, document_number: payload.number, payload, updated_by: profile.user_id }
  }))
  if (docs.length) {
    const { error } = await supabase.from('documents').upsert(docs)
    audit('documents.backup-upsert', docs)
    fail(error)
  }
  for (const record of backup.receipts) await saveReceipt({ ...record })
  await saveSettings(backup.settings || {})
  detailCache.clear()
  detailRequests.clear()
}
