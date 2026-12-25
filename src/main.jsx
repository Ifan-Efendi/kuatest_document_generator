import React, { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { loadProfile, supabase, supabaseConfigured } from './supabase'
import { setSupabaseMetricsPage, trackSupabaseHttp, trackSupabaseRealtimeEvent } from './supabaseMetrics'
import { createRoot } from 'react-dom/client'
import {
  amountInWords,
  downloadPdf,
  paymentPurpose,
  previewPdf,
} from './pdfTemplates'
import {
  deleteRecord,
  getDocuments,
  getDocumentDetails,
  getDocumentWithAssets,
  getDocumentSummary,
  getReceipts,
  getReceiptSummary,
  invalidateRecordDetails,
  getSettings,
  saveDocument,
  saveReceipt,
  saveSettings,
  setWorkspace,
} from './storage'
import './style.css'
import { docTotal, documentSubtotal, normalizeDocumentItems } from './documentData.js'

const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const matchesDatePeriod = (recordDate, period, referenceDate) => {
  if (period === 'all') return true
  if (!recordDate || !referenceDate) return false
  if (period === 'daily') return recordDate === referenceDate
  if (period === 'monthly') return recordDate.slice(0, 7) === referenceDate.slice(0, 7)
  const date = new Date(recordDate + 'T00:00:00Z')
  const reference = new Date(referenceDate + 'T00:00:00Z')
  if (Number.isNaN(date.getTime()) || Number.isNaN(reference.getTime())) return false
  const start = new Date(Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), reference.getUTCDate() - ((reference.getUTCDay() + 6) % 7)))
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 7)
  return date >= start && date < end
}
const formatLongDate = (value) => {
  if (!value) return ''
  const date = new Date(value + 'T12:00:00Z')
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)
}
const createId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = new Uint8Array(16)
  try {
    globalThis.crypto?.getRandomValues?.(bytes)
  } catch { /* use the UUID-shaped fallback below */ }
  if (!bytes.some(Boolean)) bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256) })
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''))
const periodKey = (date = today()) => date.slice(0, 7)
const currentPeriod = periodKey()
const defaultCompany = {
  name: "PT. KUATEST MEGA TAMA",
  description: "Material Testing Equipment | Calibration Services | Maintenance & Repair Services",
  legal_number: "AHU-0083816.AH.01.01.TAHUN 2025",
  business_number: "3009250104971",
  address: "Komplek bukit permata cimahi, Jl. Raya Bukit Permata No.8 Blk I1, Cilame, Kec. Ngamprah, Kabupaten Bandung Barat, Jawa Barat 40552",
  phone: "+62 895-3445-73716",
  email: "contact@kuatest.co.id",
  website: "www.kuatest.co.id",
  bank_name: "BCA",
  bank_account: "3371997677",
  bank_account_name: "RIKA ANGGARENI",
  signatory_name: "Rika Anggareni, S.M.",
  invoice_signatory_name: "Rika Anggareni, S.M.",
  logo: '/assets/company-logo.png',
  numberBaselines: { [currentPeriod]: { quotation: 35, invoice: 7, receipt: 7, delivery_note: 0, goods_receipt: 0 } },
}
const previousCompanyDescriptions = ["Material Testing Equipment | Calibration Services | Equipment Repair & Maintenance", "Maintenance & Repair Services"]
const labels = { quotation: 'Penawaran', invoice: 'Invoice', receipt: 'Kwitansi', delivery_note: 'Surat Jalan', goods_receipt: 'Tanda Terima' }
const codes = { quotation: 'QUO', invoice: 'INV', receipt: 'KWT', delivery_note: 'SJ', goods_receipt: 'TT' }
const defaultWorkConditions = [
  'Garansi 1 Tahun',
  'Harga sudah termasuk kalibrasi',
  'Pekerjaan dilakukan setelah turun PO',
  'Harga Belum Termasuk Biaya Pengiriman',
  'Pembayaran Uang Muka 50%, 50% Setelah Alat Siap Dikirim',
].join('\n')
const defaultPaymentTerms = [
  'Pembayaran Ditransfer Melalui Bank BCA',
  'No. Rek : 3371997677 Atas Nama : RIKA ANGGARENI',
].join('\n')
const months = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']
const todayAt = (date) => date || today()
const addDaysToDate = (value, days) => {
  const date = new Date(`${todayAt(value)}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
const safeFilePart = (value, fallback) => String(value || fallback)
  .trim()
  .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
  .replace(/\s+/g, ' ')
  .replace(/-+/g, '-')
  .replace(/[. ]+$/g, '')
const pdfFileName = (type, number, companyName) => {
  const title = ({ quotation: 'QUOTATION', invoice: 'INVOICE', receipt: 'KWITANSI', delivery_note: 'SURAT JALAN', goods_receipt: 'TANDA TERIMA' })[type] || 'DOKUMEN'
  const sequence = String(number || '').split('/')[0]
  return `${title} ${safeFilePart(sequence, 'TANPA-NOMOR')} - ${safeFilePart(companyName, 'TANPA-NAMA')}.pdf`
}

const workspaceCachePrefix = 'kuatest:workspace:v4:'
const workspaceCacheTtl = 5 * 60 * 1000
const workspaceCacheKey = (profile) => `${workspaceCachePrefix}${encodeURIComponent(profile.user_id)}:${encodeURIComponent(profile.company_id)}`
const workspaceCacheDatabase = 'kuatest-browser-cache'
const workspaceCacheStore = 'workspaces'
let workspaceCacheDatabasePromise
const cacheRecord = (record) => {
  const withoutAssets = (value) => {
    if (Array.isArray(value)) return value.map(withoutAssets)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !['image', 'imageData', 'photo', 'photoData', 'logo', 'signatureStamp'].includes(key))
      .map(([key, child]) => [key, withoutAssets(child)]))
  }
  return withoutAssets(record)
}
const validCachedRecords = (records, documents = false) => records.every((record) =>
  record && typeof record === 'object' && typeof record.id === 'string' && typeof record.number === 'string' &&
  (!documents || ['quotation', 'invoice', 'delivery_note', 'goods_receipt'].includes(record.type)) &&
  (record.items === undefined || (Array.isArray(record.items) && record.items.every((item) => item && typeof item === 'object')))
)
function openWorkspaceCacheDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB tidak tersedia.'))
  if (!workspaceCacheDatabasePromise) {
    workspaceCacheDatabasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(workspaceCacheDatabase, 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(workspaceCacheStore)) request.result.createObjectStore(workspaceCacheStore, { keyPath: 'key' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error || new Error('Cache browser gagal dibuka.'))
      request.onblocked = () => reject(new Error('Cache browser sedang digunakan tab lain.'))
    }).catch((error) => {
      workspaceCacheDatabasePromise = null
      throw error
    })
  }
  return workspaceCacheDatabasePromise
}
function runWorkspaceCacheRequest(mode, operation) {
  return openWorkspaceCacheDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(workspaceCacheStore, mode)
    const request = operation(transaction.objectStore(workspaceCacheStore))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Cache browser gagal diakses.'))
    transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan cache dibatalkan.'))
  }))
}
function validateWorkspaceCache(cache, profile) {
  const age = Date.now() - Number(cache?.savedAt)
  if (cache?.version !== 4 || cache.userId !== profile.user_id || cache.companyId !== profile.company_id || !Number.isFinite(age) || age < 0 || !Array.isArray(cache.documents) || !Array.isArray(cache.receipts) || !validCachedRecords(cache.documents, true) || !validCachedRecords(cache.receipts)) return null
  return { ...cache, stale: age > workspaceCacheTtl }
}
async function readWorkspaceCache(profile) {
  const key = workspaceCacheKey(profile)
  try {
    const stored = await runWorkspaceCacheRequest('readonly', (store) => store.get(key))
    const valid = validateWorkspaceCache(stored, profile)
    if (valid) return valid
    if (stored) await runWorkspaceCacheRequest('readwrite', (store) => store.delete(key))
  } catch { /* remote data remains authoritative */ }
  return null
}
async function writeWorkspaceCache(profile, documents, receipts) {
  if (!profile?.user_id || !profile?.company_id) return
  const key = workspaceCacheKey(profile)
  const createCache = () => ({
    key, version: 4, userId: profile.user_id, companyId: profile.company_id, savedAt: Date.now(),
    documents: documents.map(cacheRecord),
    receipts: receipts.map(cacheRecord),
  })
  try {
    await runWorkspaceCacheRequest('readwrite', (store) => store.put(createCache()))
  } catch {
    try { await runWorkspaceCacheRequest('readwrite', (store) => store.put(createCache())) } catch { /* remote data remains authoritative */ }
  }
}
async function clearWorkspaceCaches(keepKey = null) {
  try {
    const keys = await runWorkspaceCacheRequest('readonly', (store) => store.getAllKeys())
    const obsoleteKeys = keys.filter((key) => typeof key === 'string' && key.startsWith('kuatest:workspace:') && key !== keepKey)
    if (obsoleteKeys.length) {
      const database = await openWorkspaceCacheDatabase()
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(workspaceCacheStore, 'readwrite')
        const store = transaction.objectStore(workspaceCacheStore)
        obsoleteKeys.forEach((key) => store.delete(key))
        transaction.oncomplete = resolve
        transaction.onerror = () => reject(transaction.error || new Error('Cache browser gagal dibersihkan.'))
        transaction.onabort = () => reject(transaction.error || new Error('Pembersihan cache dibatalkan.'))
      })
    }
  } catch { /* browser cache cleanup is best effort */ }
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index)
      if (key?.startsWith('kuatest:workspace:') && key !== keepKey) sessionStorage.removeItem(key)
    }
  } catch { /* session storage can be unavailable */ }
}
const embeddedAssetCache = new Map()
async function embedAsset(value) {
  if (!value || String(value).startsWith('data:')) return value
  if (embeddedAssetCache.has(value)) return embeddedAssetCache.get(value)
  const request = (async () => {
    const response = await fetch(value)
    try {
      const assetUrl = new URL(value, window.location.href)
      if (assetUrl.origin === new URL(import.meta.env.VITE_SUPABASE_URL).origin) {
        if (new URLSearchParams(window.location.search).get('supabaseAudit') === '1') {
          void response.clone().arrayBuffer().then((bytes) => trackSupabaseHttp(assetUrl.pathname, response, bytes.byteLength)).catch(() => trackSupabaseHttp(assetUrl.pathname, response))
        }
      }
    } catch { /* the asset may be a relative URL */ }
    if (!response.ok) return value
    const blob = await response.blob()
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => resolve(value)
      reader.readAsDataURL(blob)
    })
  })()
  embeddedAssetCache.set(value, request)
  while (embeddedAssetCache.size > 100) embeddedAssetCache.delete(embeddedAssetCache.keys().next().value)
  try { return await request } catch {
    embeddedAssetCache.delete(value)
    return value
  }
}

async function embedDocumentAssets(document) {
  const fullDocument = await getDocumentWithAssets(document.id)
  return {
    ...fullDocument,
    items: await Promise.all((fullDocument.items || []).map(async (item) => ({ ...item, image: await embedAsset(item.image) }))),
  }
}

async function preparePdfCompany(company) {
  return {
    ...company,
    logo: await embedAsset(company.logo),
    signatureStamp: await embedAsset(company.signatureStamp),
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Foto gagal dibaca.'))
    reader.readAsDataURL(blob)
  })
}

async function compressProductImage(file) {
  let source
  let releaseSource = () => {}
  try {
    source = await createImageBitmap(file)
    releaseSource = () => source.close()
  } catch {
    const objectUrl = URL.createObjectURL(file)
    try {
      source = await new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = reject
        image.src = objectUrl
      })
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  }

  const maxDimension = 1280
  const scale = Math.min(1, maxDimension / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * scale))
  canvas.height = Math.max(1, Math.round(source.height * scale))
  const context = canvas.getContext('2d')
  if (!context) {
    releaseSource()
    return blobToDataUrl(file)
  }
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  releaseSource()

  const compressed = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.72))
  return blobToDataUrl(compressed && compressed.size < file.size ? compressed : file)
}
function numberFor(type, date, documents, receipts, baselines = {}) {
  const [year, month] = todayAt(date).split('-')
  const code = codes[type]
  const legacyCodePattern = type === 'goods_receipt' ? '(?:TT|TTB)' : code
  const numberSuffix = new RegExp(`/${legacyCodePattern}/KMT/[IVX]+/${year}$`)
  const matches = (type === 'receipt' ? receipts : documents.filter((row) => row.type === type))
    .filter((row) => numberSuffix.test(String(row.number || '')))
    .map((row) => Number(String(row.number).split('/')[0]) || 0)
  const baseline = Number(baselines?.[`${year}-${month}`]?.[type] ?? 0)
  const next = Math.max(0, baseline, ...matches) + 1
  return `${String(next).padStart(4, '0')}/${code}/KMT/${months[Number(month)]}/${year}`
}

const money = (value) => `Rp ${Number(value || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const roundMoney = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100
function invoiceDueAmount(invoice) {
  const total = docTotal(invoice)
  const configuredAmount = Number(invoice.downPaymentAmount)
  if (isSettlementInvoice(invoice)) {
    return Math.min(total, Math.max(0, configuredAmount > 0 ? configuredAmount : roundMoney(total * (100 - Number(invoice.billingPercentage || 50)) / 100)))
  }
  if (invoice.billingStage === 'dp') return Math.min(total, Math.max(0, configuredAmount > 0 ? configuredAmount : roundMoney(total * Number(invoice.billingPercentage || 50) / 100)))
  return total
}
const formatAmount = (value) => {
  if (value === '' || value == null || !Number.isFinite(Number(value))) return ''
  return Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 })
}
const parseAmountInput = (value) => {
  const [integer = '', fraction] = String(value).split(',', 2)
  const whole = integer.replace(/\D/g, '')
  const decimals = fraction?.replace(/\D/g, '')
  if (!whole && !decimals) return ''
  return `${whole || '0'}${decimals === undefined ? '' : `.${decimals}`}`
}
const formatAmountDraft = (value) => {
  const [integer = '', fraction] = String(value).replace(/[^\d,.]/g, '').split(',', 2)
  const digits = integer.replace(/\D/g, '')
  const grouped = digits ? Number(digits).toLocaleString('id-ID') : ''
  return `${grouped}${fraction === undefined ? '' : `,${fraction.replace(/\D/g, '')}`}`
}

function AmountInput({ value, onValueChange, ...props }) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState(() => formatAmount(value))
  useEffect(() => {
    if (!focused) setDraft(formatAmount(value))
  }, [value, focused])
  return <input {...props} type="text" inputMode="decimal" value={draft}
    onFocus={() => setFocused(true)}
    onChange={(event) => {
      const next = formatAmountDraft(event.target.value)
      setDraft(next)
      onValueChange(parseAmountInput(next))
    }}
    onBlur={() => {
      setFocused(false)
      setDraft(formatAmount(parseAmountInput(draft)))
    }} />
}

const invoiceStatuses = ['Draft', 'DP', 'Tagihan Penuh', 'Lunas']
const invoiceStatusValue = (status) => {
  if (status === 'DP 50%' || status === 'DP' || status === 'Uang Muka') return 'DP'
  if (status === 'Belum Lunas' || status === 'Belum Bayar' || status === 'Tagihan Penuh') return 'Tagihan Penuh'
  return invoiceStatuses.includes(status) ? status : 'Tagihan Penuh'
}
const invoiceStatusLabel = (status) => invoiceStatusValue(status) === 'DP' ? 'Uang Muka' : invoiceStatusValue(status)
const statusColorClass = (status, documentType = '') => {
  if (status === 'Draft') return ' status-select-draft'
  if (status === 'Ditolak') return ' status-select-rejected'
  if (['DP', 'Uang Muka'].includes(status)) return ' status-select-down-payment'
  if (['Belum Dikirim', 'Siap Dikirim'].includes(status)) return ' status-select-full-bill'
  if (status === 'Terkirim' && documentType === 'quotation') return ' status-select-full-bill'
  if (status === 'Tagihan Penuh') return ' status-select-full-bill'
  if (['Lunas', 'Terkirim', 'Sudah Disetujui', 'Disetujui'].includes(status)) return ' status-select-paid'
  return ''
}
const isSettlementInvoice = (invoice) => Boolean(invoice && invoice.type === 'invoice' && (
  invoice.invoicePurpose === 'pelunasan' || invoice.billingStage === 'pelunasan' || invoice.relatedInvoiceId
))
const sameInvoiceQuotation = (left, right) => {
  if (left?.quotationId && right?.quotationId) return left.quotationId === right.quotationId
  return Boolean(left?.quotationNumber && right?.quotationNumber
    && left.quotationNumber === right.quotationNumber
    && String(left.companyName || '').trim().toLowerCase() === String(right.companyName || '').trim().toLowerCase())
}
const hasOtherInvoiceForQuotation = (invoice, documents) => documents.some((row) => (
  row.type === 'invoice' && row.id !== invoice?.id && sameInvoiceQuotation(invoice, row)
))
const activeReceiptsForInvoice = (invoice, receipts) => receipts.filter((receipt) => (
  receipt.sendStatus !== 'Draft' && (
    receipt.invoiceId === invoice?.id || (invoice?.number && receipt.invoiceNumber === invoice.number)
  )
))
const invoiceStatusForDocument = (invoice) => {
  const status = invoiceStatusValue(invoice?.status)
  return isSettlementInvoice(invoice) && status === 'DP' ? 'Tagihan Penuh' : status
}

function newDocument(type, quotation = null, documents = [], receipts = [], baselines = {}) {
  const date = today()
  const autoNumber = numberFor(type, date, documents, receipts, baselines)
  return {
    id: createId(), type, number: autoNumber, autoNumber, date, dueDate: '',
    status: type === 'invoice' ? 'Tagihan Penuh' : 'Draft', paymentStatus: 'DP', recipientName: quotation?.recipientName || '', companyName: quotation?.companyName || '',
    phone: quotation?.phone || '', email: quotation?.email || '', address: quotation?.address || '',
    workConditions: quotation?.workConditions || (type === 'quotation' ? defaultWorkConditions : ''),
    paymentTerms: quotation?.paymentTerms || defaultPaymentTerms,
    quotationId: quotation?.id || '', quotationNumber: quotation?.number || '', billingStage: 'penuh',
    billingPercentage: 0, downPaymentAmount: '', vatRate: quotation?.vatRate ?? quotation?.pphRate ?? 0,
    vatAmount: quotation?.vatAmount ?? quotation?.pph ?? 0,
    shippingFee: quotation?.shippingFee || 0, discount: quotation?.discount || 0,
    items: quotation?.items?.map((item) => ({ ...item, id: createId(), specification: String(item.specification || '').trim() || 'N/A' })) || [{ id: createId(), name: '', specification: 'N/A', quantity: 1, unit: 'Unit', price: 0, image: '' }],
  }
}

function newReceipt(invoice, documents, receipts, baselines = {}) {
  const date = today()
  const autoNumber = numberFor('receipt', date, documents, receipts, baselines)
  return {
    id: createId(), invoiceId: invoice?.id || '', number: autoNumber, autoNumber,
    date, amount: '', sendStatus: 'Belum Dikirim', receivedFrom: invoice?.companyName || '', description: invoice ? paymentPurpose(invoice) : '',
    method: 'transfer', amountWords: '',
  }
}

function newLogisticsDocument(type, documents, receipts, baselines = {}) {
  const date = today()
  const autoNumber = numberFor(type, date, documents, receipts, baselines)
  return {
    id: createId(), type, number: autoNumber, autoNumber, date, status: 'Draft',
    sourceInvoiceId: '', sourceInvoiceNumber: '', sourceDeliveryNoteId: '', sourceDeliveryNoteNumber: '',
    quotationNumber: '', orderNumber: '', recipientName: '', companyName: '', address: '', note: '',
    items: [],
  }
}

function Icon({ name }) {
  if (name === 'settings') return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1"/><circle cx="15" cy="6" r="2" fill="white"/><circle cx="9" cy="12" r="2" fill="white"/><circle cx="17" cy="18" r="2" fill="white"/></svg>
  const paths = {
    quotation: <><path d="M7 3.75h7l4.25 4.3v12.2H7z"/><path d="M14 3.75v4.5h4.25M9.5 12h6M9.5 15.5h6"/></>,
    invoice: <><path d="M6.5 3.75h11v16.5h-11z"/><path d="M9 8h6M9 11.5h6M9 15h3"/></>,
    receipt: <><path d="M7 3.75h10v16.5l-2.5-1.8-2.5 1.8-2.5-1.8L7 20.25z"/><path d="M9.5 9.5h5M9.5 13h5"/></>,
    delivery: <><path d="M3.5 6h10v12h-10zM13.5 10h4l3 3v5h-7"/><circle cx="7.5" cy="18" r="1.7"/><circle cx="17.5" cy="18" r="1.7"/></>,
    goodsReceipt: <><path d="M4 5h16v14H4zM8 9h8M8 12h8"/><path d="m8 16 2 2 5-5"/></>,
    calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M16 3v4M8 3v4M3.5 10h17"/></>,
    search: <><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4 4"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    eye: <><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></>,
    eyeOff: <><path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c6.3 0 9.5 7 9.5 7a15 15 0 0 1-2.6 3.5M6.2 6.2C3.9 7.8 2.5 12 2.5 12s3.2 7 9.5 7c1 0 1.9-.2 2.7-.5"/></>,
    edit: <><path d="m4 16.8-.8 4 4-.8L19 8.2a2.1 2.1 0 0 0-3-3Z"/><path d="m14.5 6.7 3 3"/></>,
    download: <><path d="M12 3.5v12m0 0 4-4m-4 4-4-4M4.5 20h15"/></>,
    loading: <><circle cx="12" cy="12" r="9" opacity=".25"/><path d="M21 12a9 9 0 0 0-9-9"/></>,
    close: <><path d="m6 6 12 12M18 6 6 18"/></>,
    trash: <><path d="M4.5 7h15M9 7V4.5h6V7m2 0-.7 13H7.7L7 7m3.5 3v6m3-6v6"/></>,
    arrow: <><path d="M4 12h15m-6-6 6 6-6 6"/></>,
    receiptAdd: <><path d="M7 3.75h10v16.5l-2.5-1.8-2.5 1.8-2.5-1.8L7 20.25z"/><path d="M9 9.5h6M9 13h3m5 1v5m-2.5-2.5h5"/></>,
    user: <><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.5-3.3 3.3-5.3 7-5.3s6.5 2 7 5.3"/></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></>,
  }
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

function App() {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [documents, setDocuments] = useState([])
  const [receipts, setReceipts] = useState([])
  const [company, setCompany] = useState(defaultCompany)
  const [page, setPage] = useState('quotation')
  const [query, setQuery] = useState('')
  const [datePeriod, setDatePeriod] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [dateAnchor, setDateAnchor] = useState(today)
  const [appliedFilters, setAppliedFilters] = useState({ query: '', status: 'all', period: 'all', date: today() })
  const [currentPage, setCurrentPage] = useState(1)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [modal, setModal] = useState(null)
  const modalRef = useRef(modal)
  modalRef.current = modal
  const [docForm, setDocForm] = useState(null)
  const [receiptForm, setReceiptForm] = useState(null)
  const [settingsForm, setSettingsForm] = useState(defaultCompany)
  const [ready, setReady] = useState(false)
  const [recordsStatus, setRecordsStatus] = useState('loading')
  const [recordsError, setRecordsError] = useState('')
  const [realtimeStatus, setRealtimeStatus] = useState('connecting')
  const [message, setMessage] = useState('')
  const sessionLoadRef = useRef(0)
  const refreshSequenceRef = useRef(0)
  const refreshInFlightRef = useRef(null)
  const lastRemoteSyncAtRef = useRef(0)
  const realtimeCatchupRequiredRef = useRef(false)
  const synchronizedWorkspaceRef = useRef(null)
  const settingsRefreshRef = useRef(0)
  const activeWorkspaceRef = useRef(null)
  const savingReceiptRef = useRef(false)
  const [downloadingPdf, setDownloadingPdf] = useState(null)
  const savingDocumentIds = useRef(new Set())
  const [savingDocuments, setSavingDocuments] = useState(() => new Set())
  const [viewingPdf, setViewingPdf] = useState(null)
  const pdfTabsRef = useRef(new Map())
  const [readyPdf, setReadyPdf] = useState(null)
  const deletingRecords = useRef(new Set())
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuRef = useRef(null)

  useEffect(() => { setSupabaseMetricsPage(page) }, [page])

  useEffect(() => {
    if (!message || readyPdf) return

    const timeout = window.setTimeout(() => {
      setMessage((current) => current === message ? '' : current)
    }, 3000)

    return () => window.clearTimeout(timeout)
  }, [message, readyPdf])

  useEffect(() => {
    if (recordsStatus !== 'ready' || !profile?.user_id || !profile?.company_id) return
    writeWorkspaceCache(profile, documents, receipts)
  }, [recordsStatus, profile?.user_id, profile?.company_id, documents, receipts])
  const refresh = async (canPersistTagline = false, bypassDeduplication = false, includeSettings = false) => {
    const workspaceAtStart = activeWorkspaceRef.current
    if (!bypassDeduplication && workspaceAtStart) {
      const existingRefresh = refreshInFlightRef.current
      if (existingRefresh?.user_id === workspaceAtStart.user_id && existingRefresh?.company_id === workspaceAtStart.company_id) {
        return existingRefresh.promise
      }

      const promise = refresh(canPersistTagline, true, includeSettings)
      const refreshFlight = { user_id: workspaceAtStart.user_id, company_id: workspaceAtStart.company_id, promise }
      refreshInFlightRef.current = refreshFlight
      try {
        return await promise
      } finally {
        if (refreshInFlightRef.current === refreshFlight) refreshInFlightRef.current = null
      }
    }
    const refreshId = ++refreshSequenceRef.current
    const settingsRefreshId = ++settingsRefreshRef.current
    const settingsPromise = includeSettings ? getSettings().then(
      (value) => ({ value }),
      (error) => ({ error }),
    ) : null
    const [documentsResult, receiptsResult] = await Promise.allSettled([
      getDocuments(), getReceipts(),
    ])
    if (refreshId !== refreshSequenceRef.current || !workspaceAtStart || activeWorkspaceRef.current?.user_id !== workspaceAtStart.user_id || activeWorkspaceRef.current?.company_id !== workspaceAtStart.company_id) return

    if (documentsResult.status === 'fulfilled') {
      setDocuments(documentsResult.value.sort((a, b) => String(b.date).localeCompare(String(a.date))))
    }
    if (receiptsResult.status === 'fulfilled') {
      setReceipts(receiptsResult.value.sort((a, b) => String(b.date).localeCompare(String(a.date))))
    }

    const dataErrors = [documentsResult, receiptsResult]
      .filter((result) => result.status === 'rejected')
      .map((result) => result.reason?.message || 'Data dokumen gagal dimuat.')
    if (dataErrors.length) throw new Error(dataErrors.join(' '))
    lastRemoteSyncAtRef.current = Date.now()
    setRecordsError('')
    setRecordsStatus('ready')
    synchronizedWorkspaceRef.current = { user_id: workspaceAtStart.user_id, company_id: workspaceAtStart.company_id }

    // Company settings update independently so a slow settings request cannot
    // keep document rows, totals, and actions in the loading state.
    if (settingsPromise) void settingsPromise.then(async (settingsResult) => {
      if (settingsRefreshId !== settingsRefreshRef.current || !workspaceAtStart || activeWorkspaceRef.current?.user_id !== workspaceAtStart.user_id || activeWorkspaceRef.current?.company_id !== workspaceAtStart.company_id) return
      if (settingsResult.error) {
        setMessage(`Data dokumen sudah dimuat, tetapi pengaturan perusahaan gagal dimuat: ${settingsResult.error.message || 'Coba lagi.'}`)
        return
      }

      const savedCompany = settingsResult.value || {}
      const savedBaselines = savedCompany.numberBaselines || {}
      const numberBaselines = { ...defaultCompany.numberBaselines, ...savedBaselines }
      numberBaselines[currentPeriod] = Object.fromEntries(
        ['quotation', 'invoice', 'receipt', 'delivery_note', 'goods_receipt'].map((type) => [
          type,
          Math.max(
            Number(defaultCompany.numberBaselines[currentPeriod][type] || 0),
            Number(savedBaselines[currentPeriod]?.[type] || 0),
          ),
        ]),
      )
      const mergedCompany = { ...defaultCompany, ...savedCompany, city: '', numberBaselines }
      Object.entries(defaultCompany).forEach(([key, fallback]) => {
        const value = mergedCompany[key]
        if (typeof fallback === 'string' && fallback && (typeof value !== 'string' || !value.trim() || /^\[.*\]$/.test(value.trim()))) {
          mergedCompany[key] = fallback
        }
      })
      if (previousCompanyDescriptions.includes(savedCompany.description)) {
        mergedCompany.description = defaultCompany.description
        if (canPersistTagline) {
          try { await saveSettings(mergedCompany) } catch { /* retry on next director login */ }
        }
      }
      setCompany(mergedCompany)
    })
  }
  const retryDataLoad = async () => {
    if (!profile?.company_id || recordsStatus === 'loading') return
    setRecordsStatus(documents.length || receipts.length ? 'cached' : 'loading')
    setRecordsError('')
    setMessage('')
    try {
      await refresh(profile.role === 'director', false, true)
      setRecordsStatus('ready')
    } catch (error) {
      setRecordsError(error.message || 'Data gagal dimuat.')
      setRecordsStatus(documents.length || receipts.length ? 'cached-error' : 'error')
      setMessage(error.message || 'Data gagal dimuat. Coba lagi.')
    }
  }

  useEffect(() => {
    if (!supabaseConfigured) { setReady(true); return }
    let active = true
    const openSession = async (session) => {
      if (!active) return
      const loadId = ++sessionLoadRef.current
      const nextUser = session?.user || null
      if (activeWorkspaceRef.current && activeWorkspaceRef.current.user_id !== nextUser?.id) {
        setProfile(null)
        setWorkspace(null)
        setDocuments([])
        setReceipts([])
        activeWorkspaceRef.current = null
        synchronizedWorkspaceRef.current = null
      }
      setUser(nextUser)
      if (!nextUser) {
        setProfile(null)
        setWorkspace(null)
        setDocuments([])
        setReceipts([])
        activeWorkspaceRef.current = null
        synchronizedWorkspaceRef.current = null
        setRecordsStatus('idle')
        setReady(true)
        return
      }
      if (synchronizedWorkspaceRef.current?.user_id !== nextUser.id) setRecordsStatus('loading')
      let cachedWorkspace = null
      try {
        const nextProfile = await loadProfile(nextUser.id)
        if (!active || loadId !== sessionLoadRef.current) return
        const workspaceAlreadySynced = synchronizedWorkspaceRef.current?.user_id === nextProfile.user_id && synchronizedWorkspaceRef.current?.company_id === nextProfile.company_id
        if (activeWorkspaceRef.current && (activeWorkspaceRef.current.user_id !== nextProfile.user_id || activeWorkspaceRef.current.company_id !== nextProfile.company_id)) {
          setDocuments([])
          setReceipts([])
          synchronizedWorkspaceRef.current = null
          setRecordsStatus('loading')
        }
        setWorkspace(nextProfile); setProfile(nextProfile)
        activeWorkspaceRef.current = nextProfile
        cachedWorkspace = await readWorkspaceCache(nextProfile)
        await clearWorkspaceCaches(workspaceCacheKey(nextProfile))
        if (cachedWorkspace && !workspaceAlreadySynced) {
          setDocuments(cachedWorkspace.documents)
          setReceipts(cachedWorkspace.receipts)
          setRecordsStatus('cached')
        }
        // Keep an already synchronized workspace interactive while refreshing the same session.
        setReady(true)
        if (workspaceAlreadySynced) {
          setRecordsError('')
          return
        }
        await refresh(nextProfile.role === 'director', false, true)
        if (!active || loadId !== sessionLoadRef.current) return
        setRecordsStatus('ready')
      } catch (error) {
        if (active && loadId === sessionLoadRef.current) {
          const keepSynchronizedWorkspace = synchronizedWorkspaceRef.current?.user_id === nextUser.id && activeWorkspaceRef.current?.user_id === nextUser.id && activeWorkspaceRef.current?.company_id === synchronizedWorkspaceRef.current?.company_id
          if (!keepSynchronizedWorkspace) setRecordsStatus(cachedWorkspace ? 'cached-error' : 'error')
          setRecordsError(error.message || 'Data gagal dimuat.')
          setMessage(error.message)
          setReady(true)
        }
      }
    }
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        setRecordsStatus('error')
        setRecordsError(error.message || 'Data gagal dimuat.')
        setMessage(error.message)
        setReady(true)
        return
      }
      return openSession(data.session)
    }).catch((error) => {
      if (active) {
        setRecordsStatus('error')
        setRecordsError(error.message || 'Sesi gagal diperiksa.')
        setMessage(error.message || 'Sesi gagal diperiksa.')
        setReady(true)
      }
    })
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        queueMicrotask(() => openSession(session))
      }
    })
    return () => { active = false; listener.subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    const companyId = profile?.company_id
    if (!supabaseConfigured || !user?.id || !ready || !companyId) return

    let active = true
    setRealtimeStatus('connecting')
    const applyRecordChange = async (setRows, fetchSummary, eventPayload) => {
      const { id, operation } = eventPayload || {}
      if (!id) return
      invalidateRecordDetails(eventPayload.table, id)
      if (operation === 'DELETE') {
        setRows(rows => rows.filter(row => row.id !== id))
        return
      }
      try {
        const record = await fetchSummary(id)
        if (!active) return
        setRows(rows => {
          const exists = rows.some(row => row.id === record.id)
          const next = exists
            ? rows.map(row => row.id === record.id ? record : row)
            : [...rows, record]
          return next.sort((a, b) => String(b.date).localeCompare(String(a.date)))
        })
      } catch (error) {
        console.error('Gagal memuat ringkasan setelah perubahan dokumen.', error)
        realtimeCatchupRequiredRef.current = true
      }
    }
    const applyCompanySettings = (settingsEventId, settings) => {
      if (!active || settingsEventId !== settingsRefreshRef.current) return
      const mergedSettings = {
        ...defaultCompany,
        ...(settings || {}),
        city: '',
        numberBaselines: { ...defaultCompany.numberBaselines, ...(settings?.numberBaselines || {}) },
      }
      setCompany(mergedSettings)
      if (modalRef.current !== 'settings') setSettingsForm(mergedSettings)
    }
    const channel = supabase.channel(`company-documents-${companyId}`, { config: { private: true } })
    channel.on('broadcast', { event: 'workspace-change' }, ({ payload }) => {
        if (!active) return
        trackSupabaseRealtimeEvent(payload?.table || 'unknown', payload)
        if (payload?.company_id !== companyId) return
        if (payload.table === 'documents') {
          void applyRecordChange(setDocuments, getDocumentSummary, payload)
          return
        }
        if (payload.table === 'receipts') {
          void applyRecordChange(setReceipts, getReceiptSummary, payload)
          return
        }
        if (payload.table !== 'company_settings') return
        const settingsEventId = ++settingsRefreshRef.current
        void getSettings().then((settings) => applyCompanySettings(settingsEventId, settings)).catch((error) => console.error('Gagal menyinkronkan identitas perusahaan.', error))
      })
    channel.subscribe((status, error) => {
        if (!active) return
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('connected')
          if (realtimeCatchupRequiredRef.current) {
            realtimeCatchupRequiredRef.current = false
            void refresh().catch((refreshError) => {
              realtimeCatchupRequiredRef.current = true
              console.error('Gagal menyinkronkan data setelah Realtime tersambung.', refreshError)
            })
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('disconnected')
          realtimeCatchupRequiredRef.current = true
          console.error('Supabase Realtime gagal tersambung.', error)
        }
      })

    const syncWhenVisible = () => {
      const syncIsStale = Date.now() - lastRemoteSyncAtRef.current > 5 * 60_000
      if (active && document.visibilityState === 'visible' && (syncIsStale || realtimeCatchupRequiredRef.current)) {
        realtimeCatchupRequiredRef.current = false
        void refresh().catch((error) => {
          realtimeCatchupRequiredRef.current = true
          console.error('Gagal menyinkronkan data terbaru.', error)
        })
      }
    }
    document.addEventListener('visibilitychange', syncWhenVisible)
    trackSupabaseRealtimeEvent('subscribe')

    return () => {
      active = false
      document.removeEventListener('visibilitychange', syncWhenVisible)
      void supabase.removeChannel(channel)
    }
  }, [profile?.company_id, ready, user?.id])

  useEffect(() => {
    const closeOutside = (event) => {
      if (!userMenuRef.current?.contains(event.target)) setUserMenuOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setUserMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  const signIn = async (event) => {
    event.preventDefault(); setMessage('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setMessage('Email atau kata sandi tidak sesuai.')
  }
  const signOut = () => {
    setUserMenuOpen(false)
    setPage('quotation')
    setModal(null)
    setUser(null)
    setProfile(null)
    setWorkspace(null)
    setDocuments([])
    setReceipts([])
    activeWorkspaceRef.current = null
    synchronizedWorkspaceRef.current = null
    setRecordsStatus('idle')
    setReady(true)
    sessionLoadRef.current += 1
    void supabase.auth.signOut({ scope: 'local' }).then(({ error }) => {
      if (error) setMessage(error.message || 'Gagal keluar dari akun.')
    }).catch((error) => setMessage(error?.message || 'Gagal keluar dari akun.'))
  }

  const items = page === 'receipt' ? receipts : documents.filter((row) => row.type === page)
  const statusOptions = page === 'quotation'
    ? ['Draft', 'Terkirim', 'Sudah Disetujui', 'Ditolak']
    : page === 'invoice'
      ? invoiceStatuses
        : page === 'receipt' ? ['Draft', 'Belum Dikirim', 'Terkirim'] : ['Draft', 'Siap Dikirim', 'Terkirim']
  const filtered = useMemo(() => {
    const filters = appliedFilters
    const orderedItems = [...items].sort((a, b) => {
      const isDraft = (record) => page === 'receipt'
        ? (record.sendStatus || 'Belum Dikirim') === 'Draft'
        : page === 'invoice'
          ? invoiceStatusValue(record.status) === 'Draft'
          : (record.status || 'Draft') === 'Draft'
      const draftOrder = Number(isDraft(b)) - Number(isDraft(a))
      if (draftOrder) return draftOrder
      const sequence = (record) => {
        const value = Number.parseInt(String(record.number || '').split('/')[0], 10)
        return Number.isFinite(value) ? value : -1
      }
      const sequenceOrder = sequence(b) - sequence(a)
      if (sequenceOrder) return sequenceOrder
      const dateOrder = String(b.date || '').localeCompare(String(a.date || ''))
      if (dateOrder) return dateOrder
      return String(b.number || '').localeCompare(String(a.number || ''), 'id-ID', { numeric: true })
    })
    return orderedItems.filter((row) => {
      const searchable = (row.number + ' ' + (row.companyName || row.receivedFrom || '') + ' ' + (page === 'invoice' ? invoiceStatusLabel(invoiceStatusForDocument(row)) : row.status || '')).toLowerCase()
      const rowStatus = page === 'receipt' ? row.sendStatus || 'Belum Dikirim' : page === 'invoice' ? invoiceStatusForDocument(row) : row.status || 'Draft'
      const matchesStatus = filters.status === 'all' || rowStatus === filters.status
      return searchable.includes(filters.query.toLowerCase()) && matchesDatePeriod(row.date, filters.period, filters.date) && matchesStatus
    })
  }, [items, query, datePeriod, dateAnchor, statusFilter, appliedFilters, page])
  const quotationStats = useMemo(() => {
    const quotations = documents.filter((row) => row.type === 'quotation')
    return {
      total: quotations.length,
      sent: quotations.filter((row) => row.status === 'Terkirim').length,
      approved: quotations.filter((row) => ['Sudah Disetujui', 'Disetujui', 'Acc'].includes(row.status)).length,
      rejected: quotations.filter((row) => row.status === 'Ditolak').length,
    }
  }, [documents])
  const invoiceStats = useMemo(() => {
    const invoices = documents.filter((row) => row.type === 'invoice')
    return {
      total: invoices.length,
      unpaid: invoices.filter((row) => invoiceStatusForDocument(row) === 'Tagihan Penuh').length,
      dp: invoices.filter((row) => invoiceStatusForDocument(row) === 'DP').length,
      paid: invoices.filter((row) => invoiceStatusForDocument(row) === 'Lunas').length,
    }
  }, [documents])
  const receiptStats = useMemo(() => ({
    total: receipts.length,
    draft: receipts.filter((row) => row.sendStatus === 'Draft').length,
    unsent: receipts.filter((row) => (row.sendStatus || 'Belum Dikirim') === 'Belum Dikirim').length,
    sent: receipts.filter((row) => row.sendStatus === 'Terkirim').length,
  }), [receipts])
  const pageSize = 20
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safeCurrentPage = Math.min(currentPage, pageCount)
  const visibleRecords = filtered.slice((safeCurrentPage - 1) * pageSize, safeCurrentPage * pageSize)
  const actionsLocked = recordsStatus !== 'ready'
  const displayStat = (value) => ['ready', 'cached', 'cached-error'].includes(recordsStatus) ? value : recordsStatus === 'loading' ? '…' : '—'

  if (!supabaseConfigured) return <main className="auth-screen"><section className="auth-card"><div className="auth-brand-mark"><img src={company.logo || '/assets/company-logo.png'} alt="Logo KUATEST"/></div><h1>PT. KUATEST MEGA TAMA</h1><p>Konfigurasi Supabase belum dipasang.</p><p>Tambahkan VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY di environment Vercel.</p></section></main>
  if (!ready) return <main className="auth-screen"><section className="auth-card auth-loading" role="status" aria-live="polite"><div className="auth-brand-mark"><img src={company.logo || '/assets/company-logo.png'} alt="Logo KUATEST"/></div><h1>PT. KUATEST MEGA TAMA</h1><p><Icon name="loading"/>Memeriksa sesi...</p></section></main>
  if (!user || !profile) return <main className="auth-screen"><form className="auth-card" onSubmit={signIn}><div className="auth-brand-mark"><img src={company.logo || '/assets/company-logo.png'} alt="Logo KUATEST"/></div><h1>PT. KUATEST MEGA TAMA</h1><p className="auth-subtitle">Masuk ke Document Generator</p><label className="field"><span>Email</span><input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label><label className="field"><span>Kata sandi</span><div className="password-input"><input type={showPassword ? 'text' : 'password'} required value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password"/><button type="button" className="password-toggle" onPointerDown={(event) => { event.preventDefault(); setShowPassword(true) }} onPointerUp={() => setShowPassword(false)} onPointerLeave={() => setShowPassword(false)} onPointerCancel={() => setShowPassword(false)} onKeyDown={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); setShowPassword(true) } }} onKeyUp={(event) => { if (event.key === ' ' || event.key === 'Enter') setShowPassword(false) }} onBlur={() => setShowPassword(false)} aria-label="Tekan dan tahan untuk melihat kata sandi" aria-pressed={showPassword}><Icon name={showPassword ? 'eyeOff' : 'eye'}/></button></div></label><button className="button primary">Masuk</button>{message && <p role="alert">{message}</p>}</form></main>

  const startDocument = (type, quotation = null) => {
    try {
      const currentBaselines = company.numberBaselines || {}
      const form = newDocument(type, quotation, documents, receipts, currentBaselines)
      setDocForm(form)
      setModal('document')
    } catch (error) {
      setMessage(error.message || `Form ${labels[type]} gagal dibuka.`)
    }
  }

  const startSettlementInvoice = (sourceInvoice) => {
    if (!sourceInvoice || sourceInvoice.type !== 'invoice' || sourceInvoice.billingStage !== 'dp' || isSettlementInvoice(sourceInvoice)) return
    if (hasOtherInvoiceForQuotation(sourceInvoice, documents)) {
      setMessage('Invoice pelunasan hanya dapat dibuat dari invoice Uang Muka pertama untuk penawaran ini.')
      return
    }
    const existingSettlement = documents.find((row) => row.type === 'invoice' && isSettlementInvoice(row) && (
      row.relatedInvoiceId === sourceInvoice.id || row.relatedInvoiceNumber === sourceInvoice.number
    ))
    if (existingSettlement) {
      setMessage(`Invoice pelunasan ${existingSettlement.number} sudah dibuat.`)
      return
    }
    const total = docTotal(sourceInvoice)
    const downPayment = invoiceDueAmount(sourceInvoice)
    const remaining = roundMoney(Math.max(0, total - downPayment))
    if (remaining <= 0) {
      setMessage('Tidak ada sisa tagihan untuk dibuatkan invoice pelunasan.')
      return
    }
    const date = today()
    const autoNumber = numberFor('invoice', date, documents, receipts, company.numberBaselines)
    setDocForm({
      ...sourceInvoice,
      id: createId(),
      number: autoNumber,
      autoNumber,
      date,
      dueDate: '',
      status: 'Tagihan Penuh',
      invoicePurpose: 'pelunasan',
      billingStage: 'pelunasan',
      billingPercentage: Number(sourceInvoice.billingPercentage || 50),
      billingLabel: 'Pelunasan',
      downPaymentAmount: remaining,
      originalDownPaymentAmount: downPayment,
      relatedInvoiceId: sourceInvoice.id,
      relatedInvoiceNumber: sourceInvoice.number,
      items: (sourceInvoice.items || []).map((item) => ({ ...item, id: createId() })),
    })
    setMessage('')
    setModal('document')
  }

  const startReceipt = (invoice = null) => {
    setReceiptForm(newReceipt(invoice, documents, receipts, company.numberBaselines))
    setModal('receipt')
  }

  const startLogisticsDocument = (type, source = null) => {
    const form = newLogisticsDocument(type, documents, receipts, company.numberBaselines)
    if (type === 'delivery_note' && source?.type === 'invoice') {
      Object.assign(form, {
        sourceInvoiceId: source.id,
        sourceInvoiceNumber: source.number,
        quotationNumber: source.quotationNumber || '',
        recipientName: source.recipientName || '',
        companyName: source.companyName || '',
        address: source.address || '',
        items: (source.items || []).map((item) => ({ ...item, id: createId(), image: '', price: 0, total: 0 })),
      })
    } else if (type === 'goods_receipt' && source?.type === 'delivery_note') {
      Object.assign(form, {
        sourceDeliveryNoteId: source.id,
        sourceDeliveryNoteNumber: source.number,
        sourceInvoiceNumber: source.sourceInvoiceNumber || '',
        quotationNumber: source.quotationNumber || '',
        orderNumber: source.orderNumber || '',
        recipientName: source.recipientName || '',
        companyName: source.companyName || '',
        address: source.address || '',
        items: (source.items || []).map((item) => ({ ...item, id: createId(), image: '', price: 0, total: 0, note: '' })),
      })
    }
    setDocForm(form)
    setModal('logistics')
  }

  const saveDoc = async (event, asDraft = false) => {
    event?.preventDefault?.()
    const documentId = isUuid(docForm.id) ? docForm.id : createId()
    if (savingDocumentIds.current.has(documentId)) {
      setMessage('Dokumen masih disimpan. Tunggu sebentar lalu coba lagi.')
      return
    }

    const previous = documents.find((row) => row.id === documentId || row.id === docForm.id) || null
    if (previous?.type === 'invoice' && activeReceiptsForInvoice(previous, receipts).length > 0) {
      setMessage('Invoice terkunci karena sudah memiliki kwitansi aktif. Koreksi atau batalkan kwitansi terkait sebelum mengubah invoice.')
      return
    }
    const form = {
      ...docForm,
      id: documentId,
      paymentTerms: profile.role === 'director' ? docForm.paymentTerms : previous?.paymentTerms ?? docForm.paymentTerms,
      status: asDraft ? 'Draft' : docForm.status,
      number: docForm.number.trim() || docForm.autoNumber || numberFor(docForm.type, docForm.date, documents, receipts, company.numberBaselines),
      items: docForm.items.filter((item) => item.name.trim()).map((item) => ({
        ...item,
        total: Math.round((Number(item.quantity || 0) * Number(item.price || 0) + Number.EPSILON) * 100) / 100,
      })),
    }
    if (!asDraft && (!form.number || !form.companyName.trim() || form.items.length === 0)) {
      setMessage('Isi nomor, nama perusahaan, dan minimal satu barang.')
      return
    }
    if (!asDraft && form.type === 'delivery_note' && !form.sourceInvoiceId) {
      setMessage('Pilih invoice sumber untuk membuat Surat Jalan.')
      return
    }
    if (!asDraft && form.type === 'goods_receipt' && !form.sourceDeliveryNoteId) {
      setMessage('Pilih Surat Jalan sumber untuk membuat Tanda Terima.')
      return
    }
    if (form.type === 'invoice' && isSettlementInvoice(form)) {
      form.invoicePurpose = 'pelunasan'
      form.billingStage = 'pelunasan'
      form.billingLabel = 'Pelunasan'
      if (invoiceStatusValue(form.status) === 'DP') form.status = 'Tagihan Penuh'
    }
    const subtotal = form.items.reduce((sum, item) => sum + Number(item.total || 0), 0)
    const taxable = Math.max(0, subtotal + Number(form.shippingFee || 0) - Number(form.discount || 0))
    form.subtotal = subtotal
    form.total = taxable
    form.vatAmount = Number(form.vatRate || 0) > 0 ? taxable * Number(form.vatRate || 0) / 100 : Number(form.vatAmount || form.pph || 0)
    form.grandTotal = taxable + form.vatAmount
    if (form.type === 'invoice' && form.billingStage === 'pelunasan') {
      form.downPaymentAmount = roundMoney(Math.max(0, form.grandTotal - Number(form.originalDownPaymentAmount || 0)))
    }
    if (form.type === 'invoice' && form.status !== 'Draft') {
      if (form.billingStage === 'dp') {
        if (invoiceStatusValue(form.status) !== 'Lunas') form.status = 'DP'
        form.billingPercentage = Number(form.billingPercentage || 50)
      } else if (form.billingStage === 'pelunasan') {
        if (invoiceStatusValue(form.status) !== 'Lunas') form.status = 'Tagihan Penuh'
        form.billingLabel = 'Pelunasan'
      } else if (invoiceStatusValue(form.status) === 'DP') {
        form.status = 'DP'
        form.billingStage = 'dp'
        form.billingPercentage = 50
      } else {
        form.status = invoiceStatusValue(form.status)
        form.billingStage = 'penuh'
        form.billingPercentage = 0
        form.downPaymentAmount = ''
      }
    }
    if (form.billingStage === 'dp') form.billingLabel = 'Uang Muka'
    else if (form.billingStage !== 'pelunasan') form.billingLabel = 'Tagihan Penuh'

    savingDocumentIds.current.add(form.id)
    setSavingDocuments((ids) => new Set(ids).add(form.id))
    setDocuments((rows) => {
      const exists = rows.some((row) => row.id === form.id)
      const next = exists ? rows.map((row) => row.id === form.id ? form : row) : [...rows, form]
      return next.sort((a, b) => String(b.date).localeCompare(String(a.date)))
    })
    setModal(null)
    setMessage(`Menyimpan ${labels[form.type].toLowerCase()}...`)
    saveDocument(form).then((savedDocument) => {
      setDocuments((rows) => rows.map((row) => row.id === savedDocument.id ? savedDocument : row))
      setMessage(asDraft ? `${labels[form.type]} disimpan sebagai draft.` : `${labels[form.type]} tersimpan.`)
    }).catch((error) => {
      setDocuments((rows) => previous
        ? rows.map((row) => row.id === form.id ? previous : row)
        : rows.filter((row) => row.id !== form.id))
      setMessage(error.message || `${labels[form.type]} gagal disimpan.`)
      if (!modalRef.current) {
        setDocForm(form)
        setModal(['delivery_note', 'goods_receipt'].includes(form.type) ? 'logistics' : 'document')
      }
    }).finally(() => {
      savingDocumentIds.current.delete(form.id)
      setSavingDocuments((ids) => {
        const next = new Set(ids)
        next.delete(form.id)
        return next
      })
    })
  }
  const saveReceiptForm = async (event, asDraft = false) => {
    event?.preventDefault?.()
    if (savingReceiptRef.current) return
    savingReceiptRef.current = true
    const form = receiptForm
    const invoice = documents.find((row) => row.id === form.invoiceId)
    const number = form.number.trim() || form.autoNumber || numberFor('receipt', form.date, documents, receipts, company.numberBaselines)
    if (!asDraft && (!invoice || Number(form.amount) <= 0 || !number)) {
      savingReceiptRef.current = false
      setMessage('Pilih invoice dan isi nomor serta jumlah pembayaran.')
      return
    }
    const otherPaid = receipts.filter((row) => row.invoiceId === invoice?.id && row.id !== form.id && row.sendStatus !== 'Draft').reduce((sum, row) => sum + Number(row.amount || 0), 0)
    const billableAmount = invoice ? invoiceDueAmount(invoice) : 0
    const remaining = invoice ? Math.max(0, billableAmount - otherPaid) : 0
    if (!asDraft && Number(form.amount) > remaining) {
      savingReceiptRef.current = false
      setMessage(`Jumlah pembayaran melebihi sisa invoice ${money(remaining)}.`)
      return
    }
    const saved = {
      ...form,
      method: ['transfer', 'tunai'].includes(form.method) ? form.method : 'transfer',
      number,
      invoiceId: invoice?.id || form.invoiceId || '',
      invoiceNumber: invoice?.number || form.invoiceNumber || '',
      companyName: invoice?.companyName || form.companyName || form.receivedFrom || '',
      amount: asDraft ? form.amount : Number(form.amount),
      amountWords: asDraft ? form.amountWords : form.amountWords.trim() || amountInWords(form.amount),
      sendStatus: asDraft ? 'Draft' : form.sendStatus === 'Draft' ? 'Belum Dikirim' : form.sendStatus || 'Belum Dikirim',
    }
    const previousReceipt = receipts.find((row) => row.id === form.id) || null
    let updatedInvoice = null
    let previousInvoice = null
    let invoicePaymentUpdates = null
    let updatedSourceInvoice = null
    let previousSourceInvoice = null
    if (invoice && !asDraft) {
      const paidAfterSave = otherPaid + Number(saved.amount || 0)
      const fullyPaid = paidAfterSave >= billableAmount
      const paymentUpdates = fullyPaid
        ? { status: 'Lunas' }
        : paidAfterSave > 0
          ? { status: !isSettlementInvoice(invoice) && invoice.billingStage === 'dp' ? 'DP' : 'Tagihan Penuh' }
          : null
      if (paymentUpdates) {
        previousInvoice = invoice
        invoicePaymentUpdates = paymentUpdates
        updatedInvoice = { ...invoice, ...paymentUpdates }
      }
      if (fullyPaid && isSettlementInvoice(invoice) && invoice.relatedInvoiceId) {
        previousSourceInvoice = documents.find((row) => row.id === invoice.relatedInvoiceId) || null
        if (previousSourceInvoice) updatedSourceInvoice = { ...previousSourceInvoice, status: 'Lunas' }
      }
    }
    setReceipts((rows) => {
      const exists = rows.some((row) => row.id === saved.id)
      const next = exists ? rows.map((row) => row.id === saved.id ? saved : row) : [...rows, saved]
      return next.sort((a, b) => String(b.date).localeCompare(String(a.date)))
    })
    if (updatedInvoice || updatedSourceInvoice) setDocuments((rows) => rows.map((row) =>
      row.id === updatedInvoice?.id ? updatedInvoice : row.id === updatedSourceInvoice?.id ? updatedSourceInvoice : row))
    setModal(null)
    setMessage('Menyimpan kwitansi...')
    void (async () => {
      let receiptPersisted = false
      let invoicePersisted = false
      let sourceInvoicePersisted = false
      try {
        await saveReceipt(saved)
        receiptPersisted = true
        if (updatedInvoice) {
          const fullInvoice = await getDocumentDetails(updatedInvoice.id)
          await saveDocument({ ...fullInvoice, ...invoicePaymentUpdates })
          invoicePersisted = true
        }
        if (updatedSourceInvoice) {
          const fullSourceInvoice = await getDocumentDetails(updatedSourceInvoice.id)
          await saveDocument({ ...fullSourceInvoice, status: 'Lunas' })
          sourceInvoicePersisted = true
        }
        setMessage(asDraft ? 'Kwitansi disimpan sebagai draft.' : 'Kwitansi tersimpan.')
      } catch (error) {
        if (receiptPersisted) {
          try {
            if (previousReceipt) await saveReceipt(previousReceipt)
            else await deleteRecord('receipts', saved.id)
          } catch { /* refresh below reconciles local state */ }
        }
        if (sourceInvoicePersisted && previousSourceInvoice) {
          try {
            const current = await getDocumentDetails(previousSourceInvoice.id)
            await saveDocument({ ...current, status: previousSourceInvoice.status })
          } catch { /* refresh below reconciles local state */ }
        }
        if (invoicePersisted && previousInvoice) {
          try {
            const current = await getDocumentDetails(previousInvoice.id)
            await saveDocument({ ...current, status: previousInvoice.status })
          } catch { /* refresh below reconciles local state */ }
        }
        setReceipts((rows) => previousReceipt
          ? rows.map((row) => row.id === saved.id ? previousReceipt : row)
          : rows.filter((row) => row.id !== saved.id))
        if (previousInvoice) setDocuments((rows) => rows.map((row) => row.id === previousInvoice.id ? previousInvoice : row))
        if (previousSourceInvoice) setDocuments((rows) => rows.map((row) => row.id === previousSourceInvoice.id ? previousSourceInvoice : row))
        setMessage(error?.message || 'Kwitansi gagal disimpan. Periksa koneksi lalu coba lagi.')
        if (!modalRef.current) {
          setReceiptForm(saved)
          setModal('receipt')
        }
      } finally {
        savingReceiptRef.current = false
      }
    })()
  }

  const changeStatus = async (document, status) => {
    const currentDocument = documents.find(row => row.id === document.id) || document
    const normalizedStatus = currentDocument.type === 'invoice' ? invoiceStatusValue(status) : status
    if (currentDocument.status === normalizedStatus) return
    const settlementInvoice = isSettlementInvoice(currentDocument)
    if (settlementInvoice && normalizedStatus === 'DP') {
      setMessage('Invoice pelunasan tidak dapat diubah menjadi Uang Muka.')
      return
    }

    const previousStatus = currentDocument.status
    const updates = currentDocument.type === 'invoice'
      ? settlementInvoice
        ? { status: normalizedStatus, invoicePurpose: 'pelunasan', billingStage: 'pelunasan', billingLabel: 'Pelunasan' }
        : normalizedStatus === 'DP'
        ? { status: normalizedStatus, billingStage: 'dp', billingPercentage: 50 }
        : normalizedStatus === 'Lunas'
          ? { status: normalizedStatus }
          : { status: normalizedStatus, billingStage: 'penuh', billingPercentage: 0, downPaymentAmount: '' }
      : { status: normalizedStatus }
    setDocuments(rows => rows.map(row => row.id === document.id ? { ...row, ...updates } : row))
    setMessage('')
    try {
      const fullDocument = await getDocumentDetails(currentDocument.id)
      await saveDocument({ ...fullDocument, ...updates })
      setMessage('Status berhasil diperbarui.')
    } catch (error) {
      setDocuments(rows => rows.map(row => row.id === document.id ? { ...currentDocument, status: previousStatus } : row))
      try { await refresh() } catch { /* keep the optimistic rollback when refresh also fails */ }
      setMessage(`Status gagal disimpan: ${error.message}`)
    }
  }

  const editDocument = async (document) => {
    setMessage('')
    if (document.type === 'invoice' && activeReceiptsForInvoice(document, receipts).length > 0) {
      setMessage('Invoice tidak dapat diedit karena sudah memiliki kwitansi aktif. Koreksi atau batalkan kwitansi terkait terlebih dahulu.')
      return
    }
    try {
    const fullDocument = await getDocumentWithAssets(document.id)
    if (fullDocument.type === 'invoice' && activeReceiptsForInvoice(fullDocument, receipts).length > 0) {
      setMessage('Invoice tidak dapat diedit karena sudah memiliki kwitansi aktif. Koreksi atau batalkan kwitansi terkait terlebih dahulu.')
      return
    }
    const defaultPhone = '+62 895-3445-73716'
    const autoNumber = fullDocument.autoNumber || (!fullDocument.number ? numberFor(fullDocument.type, fullDocument.date, documents, receipts, company.numberBaselines) : '')
    const items = normalizeDocumentItems(fullDocument.items ?? fullDocument.lineItems ?? fullDocument.products, fullDocument.id)
    const settlementInvoice = isSettlementInvoice(fullDocument)
    setDocForm({ ...fullDocument, ...(settlementInvoice ? { invoicePurpose: 'pelunasan', billingStage: 'pelunasan', billingLabel: 'Pelunasan', status: invoiceStatusForDocument(fullDocument) } : {}), number: fullDocument.number || autoNumber, autoNumber: fullDocument.autoNumber || autoNumber, dueDate: fullDocument.dueDate === addDaysToDate(fullDocument.date, 14) ? '' : fullDocument.dueDate || '', phone: fullDocument.phone === defaultPhone ? '' : fullDocument.phone || '', paymentTerms: fullDocument.paymentTerms || defaultPaymentTerms, vatRate: fullDocument.vatRate ?? fullDocument.pphRate ?? 0, vatAmount: fullDocument.vatAmount ?? fullDocument.pph ?? 0, items: items.length ? items : [{ id: createId(), name: '', specification: 'N/A', quantity: 1, unit: 'Unit', price: 0, total: 0, image: '' }] })
    setModal(['delivery_note', 'goods_receipt'].includes(fullDocument.type) ? 'logistics' : 'document')
    } catch (error) {
      setMessage(error.message || 'Data dokumen gagal dibuka. Coba lagi.')
    }
  }

  const editReceipt = (receipt) => {
    setReceiptForm({ ...receipt })
    setModal('receipt')
  }

  const findReceiptInvoice = (receipt) => documents.find((row) => row.id === receipt.invoiceId)
    || documents.find((row) => row.type === 'invoice' && receipt.invoiceNumber && row.number === receipt.invoiceNumber)
    || (receipt.invoiceNumber || receipt.companyName || receipt.receivedFrom
      ? { number: receipt.invoiceNumber || '', companyName: receipt.companyName || receipt.receivedFrom || '' }
      : null)

  const changeReceiptStatus = async (receipt, sendStatus) => {
    const previousReceipt = receipt
    const previousStatus = receipt.sendStatus || 'Belum Dikirim'
    if (previousStatus === sendStatus) return

    const invoice = documents.find((row) => row.id === receipt.invoiceId)
      || documents.find((row) => row.type === 'invoice' && receipt.invoiceNumber && row.number === receipt.invoiceNumber)
    const otherPayments = receipts
      .filter((row) => row.id !== receipt.id && row.sendStatus !== 'Draft' && (
        (invoice?.id && row.invoiceId === invoice.id)
        || (receipt.invoiceNumber && row.invoiceNumber === receipt.invoiceNumber)
      ))
      .reduce((sum, row) => sum + Number(row.amount || 0), 0)
    const paidTotal = otherPayments + (sendStatus === 'Draft' ? 0 : Number(receipt.amount || 0))
    const invoiceTotal = invoice ? invoiceDueAmount(invoice) : 0

    if (invoice && sendStatus !== 'Draft' && paidTotal > invoiceTotal) {
      setMessage(`Status tidak dapat diubah karena total pembayaran akan melebihi invoice ${money(invoiceTotal)}.`)
      return
    }

    const updatedReceipt = { ...receipt, sendStatus }
    const paymentUpdates = invoice
      ? invoiceTotal > 0 && paidTotal >= invoiceTotal
        ? { status: 'Lunas' }
        : paidTotal > 0
          ? { status: !isSettlementInvoice(invoice) && invoice.billingStage === 'dp' ? 'DP' : 'Tagihan Penuh' }
          : { status: !isSettlementInvoice(invoice) && invoice.billingStage === 'dp' ? 'DP' : 'Tagihan Penuh' }
      : null
    const fullyPaid = Boolean(invoice && invoiceTotal > 0 && paidTotal >= invoiceTotal)
    const sourceInvoice = fullyPaid && isSettlementInvoice(invoice) && invoice.relatedInvoiceId
      ? documents.find((row) => row.id === invoice.relatedInvoiceId)
      : null

    setReceipts((rows) => rows.map((row) => row.id === receipt.id ? updatedReceipt : row))
    if (invoice && paymentUpdates) {
      setDocuments((rows) => rows.map((row) => row.id === invoice.id
        ? { ...row, ...paymentUpdates }
        : row.id === sourceInvoice?.id ? { ...row, status: 'Lunas' } : row))
    }
    setMessage('')

    let receiptSaved = false
    let invoiceSaved = false
    let sourceInvoiceSaved = false
    try {
      await saveReceipt(updatedReceipt)
      receiptSaved = true
      if (invoice && paymentUpdates) {
        const fullInvoice = await getDocumentDetails(invoice.id)
        await saveDocument({ ...fullInvoice, ...paymentUpdates })
        invoiceSaved = true
      }
      if (sourceInvoice) {
        const fullSourceInvoice = await getDocumentDetails(sourceInvoice.id)
        await saveDocument({ ...fullSourceInvoice, status: 'Lunas' })
        sourceInvoiceSaved = true
      }
      setMessage('Status kwitansi berhasil diperbarui.')
    } catch (error) {
      if (receiptSaved) {
        try { await saveReceipt(previousReceipt) } catch { /* refresh below reconciles local state */ }
      }
      if (sourceInvoiceSaved && sourceInvoice) {
        try {
          const current = await getDocumentDetails(sourceInvoice.id)
          await saveDocument({ ...current, status: sourceInvoice.status })
        } catch { /* refresh below reconciles local state */ }
      }
      if (invoiceSaved && invoice) {
        try {
          const current = await getDocumentDetails(invoice.id)
          await saveDocument({ ...current, status: invoice.status })
        } catch { /* refresh below reconciles local state */ }
      }
      setReceipts((rows) => rows.map((row) => row.id === receipt.id ? previousReceipt : row))
      if (invoice) setDocuments((rows) => rows.map((row) => row.id === invoice.id ? invoice : row))
      if (sourceInvoice) setDocuments((rows) => rows.map((row) => row.id === sourceInvoice.id ? sourceInvoice : row))
      try { await refresh() } catch { /* retain optimistic rollback if refresh fails */ }
      setMessage(`Status kwitansi gagal disimpan: ${error.message}`)
    }
  }

  const openDocumentPdf = async (document) => {
    document = await embedDocumentAssets(document)
    const pdfCompany = await preparePdfCompany(company)
    const fileName = pdfFileName(document.type, document.number, document.companyName)
    await downloadPdf({ kind: 'document', document, company: pdfCompany }, fileName)
  }
  const previewDocumentPdf = async (document) => {
    document = await embedDocumentAssets(document)
    const pdfCompany = await preparePdfCompany(company)
    return previewPdf({ kind: 'document', document, company: pdfCompany }, pdfFileName(document.type, document.number, document.companyName))
  }
  const openReceiptPdf = async (receipt) => {
    let invoice = findReceiptInvoice(receipt)
    if (!invoice) throw new Error('Invoice untuk kuitansi ini tidak ditemukan di penyimpanan lokal.')
    if (invoice.id) invoice = await embedDocumentAssets(invoice)
    const pdfCompany = await preparePdfCompany(company)
    const fileName = pdfFileName('receipt', receipt.number, receipt.receivedFrom || invoice.companyName)
    await downloadPdf({ kind: 'receipt', receipt, invoice, company: pdfCompany }, fileName)
  }
  const waitForUiPaint = () => new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)))
  const downloadRecordPdf = async (record) => {
    if (downloadingPdf || viewingPdf) return
    const key = `${page}:${record.id}`
    setDownloadingPdf(key)
    setMessage('Mengunduh PDF…')
    try {
      await waitForUiPaint()
      if (page === 'receipt') await openReceiptPdf(record)
      else await openDocumentPdf(record)
      setMessage('PDF berhasil diunduh.')
    } catch (error) {
      setMessage(error.message || 'PDF gagal dibuat. Coba lagi.')
    } finally {
      setDownloadingPdf(null)
    }
  }
  const trackPdfTab = (pdfTab, url) => {
    pdfTab.opener = null
    const cleanupTimer = window.setInterval(() => {
      if (!pdfTab.closed) return
      window.clearInterval(cleanupTimer)
      URL.revokeObjectURL(url)
      pdfTabsRef.current.delete(pdfTab)
    }, 1000)
    pdfTabsRef.current.set(pdfTab, { url, cleanupTimer })
  }

  const openReadyPdf = () => {
    if (!readyPdf) return
    const pdfTab = window.open(readyPdf.url, '_blank')
    if (!pdfTab) {
      setMessage('Chrome masih memblokir tab baru. Izinkan pop-up untuk membuka PDF.')
      return
    }
    trackPdfTab(pdfTab, readyPdf.url)
    setReadyPdf(null)
    setMessage('')
  }

  const viewRecordPdf = async (record) => {
    if (downloadingPdf || viewingPdf) return
    if (readyPdf) {
      URL.revokeObjectURL(readyPdf.url)
      setReadyPdf(null)
    }
    const key = `${page}:${record.id}`
    setViewingPdf(key)
    setMessage('Menyiapkan PDF untuk ditampilkan...')
    try {
      await waitForUiPaint()
      const url = page === 'receipt' ? await previewReceiptPdf(record) : await previewDocumentPdf(record)
      const pdfTab = window.open(url, '_blank')
      if (!pdfTab) {
        setReadyPdf({ url })
        setMessage('PDF siap. Ketuk Buka PDF jika browser memblokir pembukaan otomatis.')
        return
      }
      trackPdfTab(pdfTab, url)
      setMessage('')
    } catch (error) {
      setMessage(error.message || 'PDF gagal dibuka. Coba lagi.')
    } finally {
      setViewingPdf(null)
    }
  }
  const previewReceiptPdf = async (receipt) => {
    let invoice = findReceiptInvoice(receipt)
    if (!invoice) throw new Error('Invoice untuk kuitansi ini tidak ditemukan di penyimpanan lokal.')
    if (invoice.id) invoice = await embedDocumentAssets(invoice)
    const pdfCompany = await preparePdfCompany(company)
    return previewPdf({ kind: 'receipt', receipt, invoice, company: pdfCompany }, pdfFileName('receipt', receipt.number, receipt.receivedFrom || invoice.companyName))
  }

  const createInvoiceFrom = async (quotation) => {
    const existing = documents.some((row) => row.type === 'invoice' && row.quotationId === quotation.id)
    if (existing && !window.confirm('Penawaran ini sudah memiliki invoice. Buat invoice baru juga?')) return
    try {
      startDocument('invoice', await getDocumentWithAssets(quotation.id))
    } catch (error) {
      setMessage(error.message || 'Data penawaran gagal dibuka. Coba lagi.')
    }
  }

  const remove = async (record, storeName) => {
    const recordKey = `${storeName}:${record.id}`
    if (deletingRecords.current.has(recordKey)) return
    if (storeName === 'documents' && receipts.some((receipt) => receipt.invoiceId === record.id)) {
      setMessage('Invoice ini memiliki kuitansi terkait. Hapus kuitansinya dulu jika memang ingin menghapus invoice.')
      return
    }
    if (!window.confirm(`Hapus ${record.number}? Data lokal yang dihapus tidak bisa dikembalikan kecuali ada cadangan.`)) return
    deletingRecords.current.add(recordKey)
    const setRows = storeName === 'receipts' ? setReceipts : setDocuments
    const kind = storeName === 'receipts' ? 'kwitansi' : (labels[record.type] || 'dokumen').toLowerCase()
    flushSync(() => {
      setRows((rows) => rows.filter((row) => row.id !== record.id))
      setMessage(`Menghapus ${kind}...`)
    })
    try {
      await deleteRecord(storeName, record.id)
      setMessage(`${kind[0].toUpperCase()}${kind.slice(1)} ${record.number} dihapus.`)
    } catch (error) {
      setRows((rows) => rows.some((row) => row.id === record.id)
        ? rows
        : [...rows, record].sort((a, b) => String(b.date).localeCompare(String(a.date))))
      setMessage(error?.message || `Gagal menghapus ${kind}.`)
    } finally {
      deletingRecords.current.delete(recordKey)
    }
  }

  const showSettings = () => { setSettingsForm({ ...company }); setModal('settings') }
  const saveCompanySettings = async (event) => {
    event.preventDefault()
    await saveSettings(settingsForm)
    setCompany({ ...settingsForm })
    setModal(null)
    setMessage('Detail perusahaan tersimpan.')
  }


  const documentType = page === 'receipt' ? 'receipt' : page
  const title = labels[documentType]
  const updateFilter = (field, value) => {
    const setters = { query: setQuery, status: setStatusFilter, period: setDatePeriod, date: setDateAnchor }
    setters[field](value)
    if (window.matchMedia('(max-width: 700px)').matches) {
      setAppliedFilters((current) => ({ ...current, [field]: value }))
      setCurrentPage(1)
    }
  }

  return <div className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
    <aside className="sidebar">
      <div className="brand"><img src={company.logo || '/assets/company-logo.png'} alt=""/><div><strong>KUATEST</strong><strong>MEGA TAMA</strong></div></div>
      {['quotation', 'invoice', 'receipt', 'delivery_note', 'goods_receipt'].map((key) => <button key={key} className={`nav-item ${page === key ? 'active' : ''}`} onClick={() => { setPage(key); setQuery(''); setStatusFilter('all'); setDatePeriod('all'); setDateAnchor(today()); setAppliedFilters({ query: '', status: 'all', period: 'all', date: today() }); setCurrentPage(1) }}><Icon name={key === 'delivery_note' ? 'delivery' : key === 'goods_receipt' ? 'goodsReceipt' : key}/><span>{labels[key]}</span></button>)}
      <div className="sidebar-spacer" />
    </aside>

    <main className="main-area">
      <header className="topbar"><button type="button" className="topbar-menu" onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? "Tampilkan sidebar" : "Sembunyikan sidebar"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={sidebarCollapsed ? "m9 5 7 7-7 7" : "m15 5-7 7 7 7"}/></svg></button><div className="mobile-brand"><img src={company.logo || '/assets/company-logo.png'} alt=""/><span>KUATEST<br/>MEGA TAMA</span></div><nav className="topbar-nav" aria-label="Navigasi utama">{['quotation', 'invoice', 'receipt'].map((key) => <button type="button" key={key} className={`top-nav-item ${page === key ? 'active' : ''}`} aria-current={page === key ? 'page' : undefined} onClick={() => { setPage(key); setQuery(''); setStatusFilter('all'); setDatePeriod('all'); setDateAnchor(today()); setAppliedFilters({ query: '', status: 'all', period: 'all', date: today() }); setCurrentPage(1) }}>{labels[key]}</button>)}</nav><div className="topbar-right">
        {profile.role === 'director' && <button type="button" className="icon-button settings-trigger" disabled={actionsLocked} onClick={showSettings} title="Detail perusahaan" aria-label="Detail perusahaan"><Icon name="settings"/></button>}
        <div className="account-menu" ref={userMenuRef}>
          <button type="button" className="account-trigger" onClick={() => setUserMenuOpen((open) => !open)} aria-label="Menu akun" aria-expanded={userMenuOpen} aria-haspopup="menu"><span className="account-avatar"><Icon name="user"/></span><span className="account-name">{profile.role === 'director' ? 'Direktur' : 'Admin'}</span><svg className="account-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7 5 5 5-5"/></svg></button>
          {userMenuOpen && <div className="account-popover" role="menu">
            <div className="account-details"><strong>{profile.full_name || (profile.role === 'director' ? 'Direktur' : 'Administrator')}</strong><span>{user?.email || ''}</span><small>{profile.role === 'director' ? 'Direktur' : 'Administrator'}</small></div>
            <button type="button" className="account-logout" role="menuitem" onClick={signOut}><Icon name="logout"/>Keluar</button>
          </div>}
        </div>
      </div></header>

      <section className={`page-content page-content-${page}`}>
        <div className={`page-heading${page === 'quotation' ? ' quotation-heading' : ' document-heading'}`}><div className="heading-copy"><h1>{title}</h1><p>{page === 'receipt' ? 'Penerimaan pembayaran dari invoice' : page === 'quotation' ? 'Daftar penawaran pelanggan' : page === 'delivery_note' ? 'Dokumen pengiriman barang berdasarkan invoice' : page === 'goods_receipt' ? 'Konfirmasi penerimaan barang dari Surat Jalan' : 'Daftar tagihan pelanggan'}</p></div>
          {page === 'receipt'
            ? <button className="button primary" disabled={actionsLocked} onClick={() => startReceipt()}><Icon name="plus"/>Buat Kwitansi</button>
            : ['delivery_note', 'goods_receipt'].includes(page)
              ? <button type="button" className="button primary" disabled={actionsLocked} onClick={() => startLogisticsDocument(page)}><Icon name="plus"/>Buat {title}</button>
              : <button type="button" className="button primary" disabled={actionsLocked} onClick={() => startDocument(page)}><Icon name="plus"/>Buat {title}</button>}
          {['quotation', 'invoice', 'receipt'].includes(page) && <div className="hero-illustration" aria-hidden="true"><svg viewBox="0 0 270 250" fill="none" xmlns="http://www.w3.org/2000/svg"><defs><filter id="clipboard-shadow" x="22" y="16" width="238" height="235" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="9"/></filter><linearGradient id="clipboard-frame" x1="54" y1="44" x2="204" y2="216" gradientUnits="userSpaceOnUse"><stop stopColor="#67B8FF"/><stop offset="1" stopColor="#0872DF"/></linearGradient></defs><ellipse cx="136" cy="218" rx="92" ry="17" fill="#062E68" fillOpacity=".45" filter="url(#clipboard-shadow)"/><g transform="rotate(10 135 127)"><rect x="51" y="38" width="158" height="184" rx="22" fill="url(#clipboard-frame)"/><rect x="65" y="52" width="130" height="154" rx="13" fill="#F8FBFF"/><rect x="111" y="34" width="55" height="26" rx="8" fill="#F8B900"/><rect x="119" y="29" width="39" height="10" rx="5" fill="#FFD64A"/><rect x="82" y="79" width="20" height="20" rx="4" fill="#E9F4FF" stroke="#1473D1" strokeWidth="3"/><path d="m87 88 4 4 7-9" stroke="#1473D1" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/><path d="M116 85h54M116 94h40" stroke="#8FA8C8" strokeWidth="5" strokeLinecap="round"/><rect x="82" y="116" width="20" height="20" rx="4" fill="#E9F4FF" stroke="#1473D1" strokeWidth="3"/><path d="m87 125 4 4 7-9" stroke="#1473D1" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/><path d="M116 122h54M116 131h34" stroke="#8FA8C8" strokeWidth="5" strokeLinecap="round"/><rect x="82" y="153" width="20" height="20" rx="4" fill="#E9F4FF" stroke="#A7BAD3" strokeWidth="3"/><path d="M116 159h49M116 168h31" stroke="#A7BAD3" strokeWidth="5" strokeLinecap="round"/></g><g transform="rotate(28 203 158)"><path d="M204 82 216 90 163 187 151 179 204 82Z" fill="#0B75D1"/><path d="m151 179 12 8-17 19 5-27Z" fill="#F6C04A"/><path d="m147 194-1 12 8-9" fill="#143965"/><path d="m204 82 6-11a7 7 0 0 1 12 7l-6 12-12-8Z" fill="#F5B825"/><path d="m202 86 12 8" stroke="#DCEEFF" strokeWidth="4"/></g></svg></div>}
        </div>



        {page === 'quotation' && <section className="quotation-stats" aria-label="Ringkasan penawaran">
          <article className="quotation-stat stat-total"><span className="stat-icon"><Icon name="quotation"/></span><div><span>Total Penawaran</span><strong>{displayStat(quotationStats.total)}</strong></div><span className="stat-watermark"><Icon name="quotation"/></span></article>
          <article className="quotation-stat stat-progress"><span className="stat-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span><div><span>Dikirim</span><strong>{displayStat(quotationStats.sent)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></article>
          <article className="quotation-stat stat-approved"><span className="stat-icon"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></span><div><span>Disetujui</span><strong>{displayStat(quotationStats.approved)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg></article>
          <article className="quotation-stat stat-rejected"><span className="stat-icon"><svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17"/></svg></span><div><span>Ditolak</span><strong>{displayStat(quotationStats.rejected)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><path d="m5 5 14 14M19 5 5 19"/></svg></article>
        </section>}
        {page === 'invoice' && <section className="quotation-stats" aria-label="Ringkasan invoice">
          <article className="quotation-stat stat-total"><span className="stat-icon"><Icon name="invoice"/></span><div><span>Total Invoice</span><strong>{displayStat(invoiceStats.total)}</strong></div><span className="stat-watermark"><Icon name="invoice"/></span></article>
          <article className="quotation-stat stat-progress"><span className="stat-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span><div><span>Tagihan Penuh</span><strong>{displayStat(invoiceStats.unpaid)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></article>
          <article className="quotation-stat stat-invoice-dp"><span className="stat-icon"><Icon name="receipt"/></span><div><span>Uang Muka</span><strong>{displayStat(invoiceStats.dp)}</strong></div><span className="stat-watermark"><Icon name="receipt"/></span></article>
          <article className="quotation-stat stat-approved"><span className="stat-icon"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></span><div><span>Lunas</span><strong>{displayStat(invoiceStats.paid)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg></article>
        </section>}
        {page === 'receipt' && <section className="quotation-stats" aria-label="Ringkasan kwitansi">
          <article className="quotation-stat stat-total"><span className="stat-icon"><Icon name="receipt"/></span><div><span>Total Kwitansi</span><strong>{displayStat(receiptStats.total)}</strong></div><span className="stat-watermark"><Icon name="receipt"/></span></article>
          <article className="quotation-stat stat-progress"><span className="stat-icon"><svg viewBox="0 0 24 24"><path d="M7 3.75h7l4.25 4.3v12.2H7z"/><path d="M14 3.75v4.5h4.25M9.5 12h6M9.5 15.5h6"/></svg></span><div><span>Draft</span><strong>{displayStat(receiptStats.draft)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><path d="M7 3.75h7l4.25 4.3v12.2H7z"/><path d="M14 3.75v4.5h4.25"/></svg></article>
          <article className="quotation-stat stat-invoice-dp"><span className="stat-icon"><svg viewBox="0 0 24 24"><path d="M4 5h16l-6.2 7.3v5.3l-3.6 1.8v-7.1z"/></svg></span><div><span>Belum Dikirim</span><strong>{displayStat(receiptStats.unsent)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><path d="M4 5h16l-6.2 7.3v5.3l-3.6 1.8v-7.1z"/></svg></article>
          <article className="quotation-stat stat-approved"><span className="stat-icon"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></span><div><span>Terkirim</span><strong>{displayStat(receiptStats.sent)}</strong></div><svg className="stat-watermark" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg></article>
        </section>}
        <section className="table-card">
          <div className="table-toolbar quotation-toolbar"><div className="search-filter"><label htmlFor="document-search">Cari Dokumen</label><div className="search-box"><Icon name="search"/><input id="document-search" value={query} onChange={(event) => updateFilter('query', event.target.value)} placeholder="Cari nomor atau perusahaan..." aria-label="Cari dokumen"/></div></div><div className="status-filter"><label htmlFor="status-filter"><svg className="filter-mobile-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16.5 8.5"/></svg><span>Status</span></label><select id="status-filter" value={statusFilter} onChange={(event) => updateFilter('status', event.target.value)} aria-label="Filter status"><option value="all">Semua status</option>{statusOptions.map((status) => <option key={status} value={status}>{status === 'Sudah Disetujui' ? 'Disetujui' : page === 'invoice' ? invoiceStatusLabel(status) : status}</option>)}</select></div><div className="period-filter"><label htmlFor="date-period"><svg className="filter-mobile-icon" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M16 3v4M8 3v4M3.5 10h17"/></svg><span>Periode</span></label><select id="date-period" value={datePeriod} onChange={(event) => updateFilter('period', event.target.value)} aria-label="Pilih periode tanggal"><option value="all">Semua tanggal</option><option value="daily">Harian</option><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></div><div className="date-filter"><label><svg className="filter-mobile-icon" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M16 3v4M8 3v4M3.5 10h17"/></svg><span>Tanggal</span></label><DateInput value={dateAnchor} onChange={(value) => updateFilter('date', value)} ariaLabel="Pilih tanggal acuan"/></div><button type="button" className="button apply-filter" onClick={() => { setAppliedFilters({ query, status: statusFilter, period: datePeriod, date: dateAnchor }); setCurrentPage(1) }}><svg viewBox="0 0 24 24"><path d="M4 5h16l-6.2 7.3v5.3l-3.6 1.8v-7.1z"/></svg>Terapkan</button></div>
          {['cached', 'cached-error'].includes(recordsStatus) && (documents.length > 0 || receipts.length > 0) && <div className={`records-sync-notice${recordsStatus === 'cached-error' ? ' is-error' : ''}`} role={recordsStatus === 'cached-error' ? 'alert' : 'status'}>
            {recordsStatus === 'cached' ? <><Icon name="loading"/><span>Data tersimpan sedang disinkronkan. Tombol perubahan aktif setelah sinkronisasi selesai.</span></> : <><span>Sinkronisasi gagal{recordsError ? `: ${recordsError}` : '.'} Tombol perubahan dinonaktifkan agar data lama tidak menimpa data terbaru.</span><button type="button" className="button subtle" onClick={retryDataLoad}>Coba lagi</button></>}
          </div>}
          <div className="table-scroll"><table className={['delivery_note', 'goods_receipt'].includes(page) ? 'logistics-document-table' : ''}><thead><tr><th>Nomor</th><th>Tanggal</th><th>Perusahaan</th><th>Status</th><th>{page === 'delivery_note' ? 'No. Invoice' : page === 'goods_receipt' ? 'No. Surat Jalan' : 'Total'}</th><th className="actions-heading">Aksi</th></tr></thead>
            <tbody>{visibleRecords.map((record) => {
              const pdfKey = `${page}:${record.id}`
              const settlementInvoice = page === 'invoice' && isSettlementInvoice(record)
              const rowInvoiceStatus = invoiceStatusForDocument(record)
              const rowInvoiceStatuses = settlementInvoice ? invoiceStatuses.filter((status) => status !== 'DP') : invoiceStatuses
              const isSavingDocument = savingDocuments.has(record.id)
              const isViewingPdf = viewingPdf === pdfKey
              const isDownloadingPdf = downloadingPdf === pdfKey
              const isPdfBusy = Boolean(viewingPdf || downloadingPdf)
              const rowDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${record.date}T12:00:00Z`))
              return <tr key={record.id} className="document-row" onClick={(event) => {
                if (actionsLocked || isSavingDocument || event.target.closest('.status-cell, td:last-child, button, select, a, input, textarea')) return
                if (page === 'receipt') editReceipt(record)
                else editDocument(record)
              }}>
                <td className={'number-cell number-cell-' + page}><span className="row-document-icon"><Icon name={page === 'receipt' ? 'receipt' : page === 'delivery_note' ? 'delivery' : page === 'goods_receipt' ? 'goodsReceipt' : page}/></span><span className="document-number-text">{record.number}</span></td>
                {page === 'quotation' ? <><td>{rowDate}</td><td className="company-cell">{record.companyName || '-'}</td><td className="status-cell"><select className={`status-select${statusColorClass(record.status || 'Draft', 'quotation')}`} value={record.status || 'Draft'} onChange={(event) => changeStatus(record, event.target.value)} aria-label={`Status ${record.number}`} disabled={actionsLocked || isSavingDocument}>
                  {['Draft', 'Terkirim', 'Sudah Disetujui', 'Ditolak'].map((status) => <option key={status} value={status}>{status === 'Sudah Disetujui' ? 'Disetujui' : status}</option>)}
                </select></td><td className="amount-cell">{money(docTotal(record))}</td></> : <>
                  <td>{rowDate}</td>
                  <td className="company-cell" title={record.companyName || record.receivedFrom || '-'}>{record.companyName || record.receivedFrom || '-'}</td>
                  <td className="status-cell">{page === 'receipt' ? <select className={`status-select${statusColorClass(record.sendStatus || 'Belum Dikirim')}`} value={record.sendStatus || 'Belum Dikirim'} onChange={(event) => changeReceiptStatus(record, event.target.value)} aria-label={`Status ${record.number}`} disabled={actionsLocked || isSavingDocument}>
                    {['Draft', 'Belum Dikirim', 'Terkirim'].map((status) => <option key={status}>{status}</option>)}
                  </select> : page === 'invoice' ? <select className={`status-select${statusColorClass(rowInvoiceStatus)}`} value={rowInvoiceStatus} onChange={(event) => changeStatus(record, event.target.value)} aria-label={`Status ${record.number}`} disabled={actionsLocked || isSavingDocument}>
                    {rowInvoiceStatuses.map((status) => <option key={status} value={status}>{invoiceStatusLabel(status)}</option>)}
                  </select> : <select className={`status-select${statusColorClass(record.status || 'Draft')}`} value={record.status || 'Draft'} onChange={(event) => changeStatus(record, event.target.value)} aria-label={`Status ${record.number}`} disabled={actionsLocked || isSavingDocument}>
                    {['Draft', 'Siap Dikirim', 'Terkirim'].map((status) => <option key={status}>{status}</option>)}
                  </select>}</td>
                  <td className={`amount-cell${['delivery_note', 'goods_receipt'].includes(page) ? ' reference-number-cell' : ''}`} title={page === 'delivery_note' ? record.sourceInvoiceNumber || '—' : page === 'goods_receipt' ? record.sourceDeliveryNoteNumber || '—' : undefined}>{page === 'receipt' ? money(record.amount) : page === 'delivery_note' ? <span>{record.sourceInvoiceNumber || '—'}</span> : page === 'goods_receipt' ? <span>{record.sourceDeliveryNoteNumber || '—'}</span> : money(docTotal(record))}</td>
                </>}
                <td><div className={`row-actions${page === 'quotation' ? ' quotation-actions' : ''}`}>
                  {page === 'quotation' ? <>
                    <button className={`icon-button${isViewingPdf ? ' is-loading' : ''}`} title="Lihat PDF" aria-label="Lihat PDF" disabled={isPdfBusy} aria-busy={isViewingPdf} onClick={() => viewRecordPdf(record)}><Icon name={isViewingPdf ? 'loading' : 'eye'}/></button>
                    <button type="button" className={isDownloadingPdf ? "icon-button is-loading" : "icon-button"} title={isDownloadingPdf ? "Mengunduh PDF..." : "Unduh PDF"} aria-label="Unduh PDF" disabled={isPdfBusy} aria-busy={isDownloadingPdf} onClick={() => downloadRecordPdf(record)}><Icon name={isDownloadingPdf ? 'loading' : 'download'}/></button>
                    <button type="button" className="icon-button" title="Buat invoice" aria-label="Buat invoice" disabled={actionsLocked || isSavingDocument} onClick={() => createInvoiceFrom(record)}><Icon name="arrow"/></button>
                    <button type="button" className="icon-button" title={isSavingDocument ? "Menyimpan..." : "Ubah"} aria-label="Ubah penawaran" disabled={actionsLocked || isSavingDocument} onClick={() => editDocument(record)}><Icon name="edit"/></button>
                    {profile.role === 'director' && <button type="button" className="icon-button danger" title="Hapus penawaran" aria-label="Hapus penawaran" disabled={actionsLocked} onClick={() => remove(record, 'documents')}><Icon name="trash"/></button>}
                    </> : <>
                    <button className={`icon-button${isViewingPdf ? ' is-loading' : ''}`} title={isViewingPdf ? 'Menyiapkan PDF...' : 'Lihat PDF'} aria-label="Lihat PDF" disabled={isPdfBusy} aria-busy={isViewingPdf} onClick={() => viewRecordPdf(record)}><Icon name={isViewingPdf ? 'loading' : 'eye'}/></button>
                    <button className={`icon-button${isDownloadingPdf ? ' is-loading' : ''}`} title={isDownloadingPdf ? 'Mengunduh PDF...' : 'Unduh PDF'} aria-label="Unduh PDF" disabled={isPdfBusy} aria-busy={isDownloadingPdf} onClick={() => downloadRecordPdf(record)}><Icon name={isDownloadingPdf ? 'loading' : 'download'}/></button>
                    <button className="icon-button" title={isSavingDocument ? "Menyimpan..." : "Ubah"} disabled={actionsLocked || isSavingDocument} onClick={() => page === 'receipt' ? editReceipt(record) : editDocument(record)}><Icon name="edit"/></button>
                    {page === 'invoice' && <button className="icon-button" title="Buat kwitansi dari invoice" disabled={actionsLocked} onClick={() => startReceipt(record)}><Icon name="receiptAdd"/></button>}
                    {page === 'invoice' && <button className="icon-button" title="Buat Surat Jalan" aria-label="Buat Surat Jalan" disabled={actionsLocked} onClick={() => startLogisticsDocument('delivery_note', record)}><Icon name="delivery"/></button>}
                    {page === 'delivery_note' && <button className="icon-button" title="Buat Tanda Terima" aria-label="Buat Tanda Terima" disabled={actionsLocked} onClick={() => startLogisticsDocument('goods_receipt', record)}><Icon name="goodsReceipt"/></button>}
                    {profile.role === 'director' && <button className="icon-button danger" title="Hapus" disabled={actionsLocked} onClick={() => remove(record, page === 'receipt' ? 'receipts' : 'documents')}><Icon name="trash"/></button>}
                  </>}
                </div></td>
              </tr>
            })}
            {!filtered.length && <tr><td colSpan={6} className="empty-row">{recordsStatus === 'loading' ? 'Memuat data...' : recordsStatus === 'error' ? <div className="records-load-error"><span>Data gagal dimuat{recordsError ? `: ${recordsError}` : '.'}</span><button type="button" className="button subtle" onClick={retryDataLoad}>Coba lagi</button></div> : (query || datePeriod !== 'all' || statusFilter !== 'all') ? 'Tidak ada dokumen yang cocok dengan pencarian, status, atau periode.' : 'Belum ada dokumen. Buat dokumen pertama untuk memulai.'}</td></tr>}
            </tbody></table></div>
          <div className="quotation-pagination"><span>Menampilkan {filtered.length ? (safeCurrentPage - 1) * pageSize + 1 : 0}–{Math.min(safeCurrentPage * pageSize, filtered.length)} dari {filtered.length} data{recordsStatus === 'cached-error' ? <small className="cache-state"> · Data belum tersinkron</small> : null}</span>{realtimeStatus === 'disconnected' ? <small className="cache-state" role="status">Sinkronisasi realtime terputus; mencoba menyambungkan kembali</small> : null}<div className="pagination-controls"><button type="button" aria-label="Halaman sebelumnya" disabled={safeCurrentPage <= 1} onClick={() => setCurrentPage((pageNumber) => Math.max(1, pageNumber - 1))}>&lsaquo;</button>{Array.from({ length: pageCount }, (_, index) => index + 1).filter((number) => pageCount <= 5 || number === 1 || number === pageCount || Math.abs(number - safeCurrentPage) <= 1).map((number, index, pages) => <React.Fragment key={number}>{index > 0 && number - pages[index - 1] > 1 && <span className="pagination-ellipsis">&hellip;</span>}<button type="button" className={safeCurrentPage === number ? 'active' : ''} aria-current={safeCurrentPage === number ? 'page' : undefined} onClick={() => setCurrentPage(number)}>{number}</button></React.Fragment>)}<button type="button" aria-label="Halaman berikutnya" disabled={safeCurrentPage >= pageCount} onClick={() => setCurrentPage((pageNumber) => Math.min(pageCount, pageNumber + 1))}>&rsaquo;</button></div></div>
        </section>

      </section>
    </main>

    {!modal && <button type="button" className="floating-create-button" disabled={actionsLocked} aria-label={'Buat ' + title} title={'Buat ' + title} onClick={() => page === 'receipt' ? startReceipt() : ['delivery_note', 'goods_receipt'].includes(page) ? startLogisticsDocument(page) : startDocument(page)}><Icon name="plus"/></button>}

    {modal === 'document' && docForm && <DocumentModal document={docForm} setDocument={setDocForm} onClose={() => setModal(null)} onSave={saveDoc} onSaveDraft={() => saveDoc(null, true)} onCreateSettlement={startSettlementInvoice} company={company} documents={documents} receipts={receipts} isExisting={documents.some((row) => row.id === docForm.id)} canEditPayment={profile.role === 'director'}/>}
    {modal === 'logistics' && docForm && <LogisticsModal document={docForm} setDocument={setDocForm} isExisting={documents.some((row) => row.id === docForm.id)} documents={documents} invoices={documents.filter((row) => row.type === 'invoice')} deliveryNotes={documents.filter((row) => row.type === 'delivery_note')} baselines={company.numberBaselines} onClose={() => setModal(null)} onSave={saveDoc} onSaveDraft={() => saveDoc(null, true)}/>}
    {modal === 'receipt' && receiptForm && <ReceiptModal receipt={receiptForm} setReceipt={setReceiptForm} documents={documents} receipts={receipts} baselines={company.numberBaselines} onClose={() => setModal(null)} onSave={saveReceiptForm} onSaveDraft={() => saveReceiptForm(null, true)} setMessage={setMessage}/>}
    {modal === 'settings' && (profile.role === 'director' ? <SettingsModal settings={settingsForm} setSettings={setSettingsForm} onClose={() => setModal(null)} onSave={saveCompanySettings}/> : <div className="toast">Hanya direktur yang dapat mengubah detail perusahaan.</div>)}
    {message && <div className="toast" role="status"><span>{message}</span>{readyPdf && <button type="button" className="toast-action" onClick={openReadyPdf}>Buka PDF</button>}<button onClick={() => { if (readyPdf) { URL.revokeObjectURL(readyPdf.url); setReadyPdf(null) } setMessage('') }} aria-label="Tutup"><Icon name="close"/></button></div>}
  </div>
}

function DocumentModal({ document, setDocument, onClose, onSave, onSaveDraft, onCreateSettlement, company, documents, receipts, isExisting, canEditPayment }) {
  const set = (key, value) => setDocument((state) => ({ ...state, [key]: value }))
  const settlementInvoice = isSettlementInvoice(document)
  const [pendingImageCount, setPendingImageCount] = useState(0)
  const quotations = documents.filter((row) => row.type === 'quotation').sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  const selectQuotation = (quotationId) => {
    const quotation = quotations.find((row) => row.id === quotationId)
    if (!quotation) {
      setDocument((state) => ({ ...state, quotationId: '', quotationNumber: '' }))
      return
    }
    setDocument((state) => ({
      ...state,
      quotationId: quotation.id,
      quotationNumber: quotation.number || '',
      recipientName: quotation.recipientName || '',
      companyName: quotation.companyName || '',
      phone: quotation.phone || '',
      email: quotation.email || '',
      address: quotation.address || '',
      paymentTerms: quotation.paymentTerms || state.paymentTerms,
      vatRate: quotation.vatRate ?? quotation.pphRate ?? 0,
      vatAmount: quotation.vatAmount ?? quotation.pph ?? 0,
      shippingFee: quotation.shippingFee || 0,
      discount: quotation.discount || 0,
      items: (quotation.items || []).map((item) => ({ ...item, id: createId(), specification: String(item.specification || '').trim() || 'N/A' })),
    }))
  }
  const updateItem = (id, key, value) => setDocument((state) => ({ ...state, items: state.items.map((item) => {
    if (item.id !== id) return item
    const updated = { ...item, [key]: value }
    if (key === 'quantity' || key === 'price') updated.total = Math.round((Number(updated.quantity || 0) * Number(updated.price || 0) + Number.EPSILON) * 100) / 100
    return updated
  }) }))
  const addItem = () => setDocument((state) => ({ ...state, items: [...state.items, { id: createId(), name: '', specification: 'N/A', quantity: 1, unit: 'Unit', price: 0, image: '' }] }))
  const removeItem = (id) => setDocument((state) => ({ ...state, items: state.items.filter((item) => item.id !== id) }))
  const total = docTotal(document)
  const settlementExists = documents.some((row) => row.type === 'invoice' && isSettlementInvoice(row) && (
    row.relatedInvoiceId === document.id || row.relatedInvoiceNumber === document.number
  ))
  const anotherInvoiceExists = hasOtherInvoiceForQuotation(document, documents)
  const receivedForInvoice = document.type === 'invoice'
    ? receipts.filter((row) => row.invoiceId === document.id && row.sendStatus !== 'Draft').reduce((sum, row) => sum + Number(row.amount || 0), 0)
    : 0
  const enteredDownPayment = Number(document.downPaymentAmount || 0)
  const hasEnteredDownPayment = document.downPaymentAmount !== null && document.downPaymentAmount !== undefined && document.downPaymentAmount !== ''
  const plannedDownPayment = document.billingStage === 'dp' ? Math.round(total * Number(document.billingPercentage || 50) / 100 * 100) / 100 : 0
  const downPayment = Math.min(total, Math.max(0, hasEnteredDownPayment ? enteredDownPayment : plannedDownPayment))
  const remainingAfterDownPayment = Math.max(0, Math.round((total - downPayment) * 100) / 100)
  const settlementAmount = Math.min(total, Math.max(0, roundMoney(total - Number(document.originalDownPaymentAmount || 0))))
  const readImage = (file, itemId) => {
    if (!file) return
    if (file.size > 3 * 1024 * 1024) return window.alert('Ukuran gambar maksimal 3 MB.')
    setPendingImageCount((count) => count + 1)
    void compressProductImage(file)
      .then((image) => updateItem(itemId, 'image', image))
      .catch(() => window.alert('Foto gagal diproses. Silakan coba gambar lain.'))
      .finally(() => setPendingImageCount((count) => Math.max(0, count - 1)))
  }
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <form className="modal document-modal" onSubmit={onSave}>
      <div className="modal-head"><div><h2>{isExisting ? 'Ubah' : 'Buat'} {labels[document.type]}</h2></div><button type="button" className="icon-button" onClick={onClose}><Icon name="close"/></button></div>
      <div className="modal-body">
        <section className="form-section"><h3>Informasi dokumen</h3><div className="form-grid">
          {document.type === 'invoice' && <Field label="Nomor penawaran" className="full"><select value={document.quotationId || ''} disabled={receivedForInvoice > 0} onChange={(event) => selectQuotation(event.target.value)}><option value="">Pilih nomor penawaran</option>{quotations.map((quotation) => <option key={quotation.id} value={quotation.id}>{quotation.number} · {quotation.companyName || 'Tanpa nama perusahaan'}</option>)}</select></Field>}
          <Field label={document.type === 'quotation' ? 'No. Quotation' : 'No. Invoice'}><input value={document.number} onChange={(event) => set('number', event.target.value)} /></Field>
          <Field label="Tanggal" required><DateInput required ariaLabel="Tanggal dokumen" value={document.date} onChange={(nextDateValue) => setDocument((state) => {
            const nextDate = nextDateValue
            const nextDueDate = state.type === 'invoice' && state.dueDate === addDaysToDate(state.date, 14) ? '' : state.dueDate
            if (state.autoNumber && (!state.number || state.number === state.autoNumber)) {
              const nextNumber = numberFor(state.type, nextDate, documents, receipts, company.numberBaselines)
              return { ...state, date: nextDate, dueDate: nextDueDate, number: state.number ? nextNumber : '', autoNumber: nextNumber }
            }
            return { ...state, date: nextDate, dueDate: nextDueDate }
          })} /></Field>
          {document.type === 'invoice' && <Field label="Jatuh tempo" className="full"><DateInput ariaLabel="Tanggal jatuh tempo" value={document.dueDate || ''} onChange={(value) => set('dueDate', value)} /></Field>}
          <Field label="Kepada"><input value={document.recipientName} onChange={(event) => set('recipientName', event.target.value)} /></Field>
          <Field label="Perusahaan" required><input required value={document.companyName} onChange={(event) => set('companyName', event.target.value)} /></Field>
          <Field label="Telepon / Fax"><input value={document.phone} onChange={(event) => set('phone', event.target.value)} /></Field>
          <Field label="Email"><input type="email" value={document.email} onChange={(event) => set('email', event.target.value)} /></Field>
          <Field label="Alamat" className="full"><textarea rows="2" value={document.address} onChange={(event) => set('address', event.target.value)} /></Field>
          {document.type === 'invoice' && <Field label="Jenis tagihan"><select value={settlementInvoice ? 'pelunasan' : document.billingStage || 'penuh'} disabled={settlementInvoice} onChange={(event) => {
            const stage = event.target.value
            setDocument((state) => {
              const common = { relatedInvoiceId: '', relatedInvoiceNumber: '', originalDownPaymentAmount: '' }
              if (stage === 'dp') return { ...state, ...common, status: 'DP', billingStage: 'dp', billingPercentage: 50, billingLabel: 'Uang Muka', downPaymentAmount: '' }
              if (stage === 'pelunasan') {
                const dpAmount = state.billingStage === 'pelunasan' && state.relatedInvoiceId
                  ? Number(state.originalDownPaymentAmount || 0)
                  : roundMoney(docTotal(state) * 50 / 100)
                return { ...state, status: 'Tagihan Penuh', billingStage: 'pelunasan', billingPercentage: 50, billingLabel: 'Pelunasan', originalDownPaymentAmount: dpAmount, downPaymentAmount: roundMoney(Math.max(0, docTotal(state) - dpAmount)), relatedInvoiceId: state.billingStage === 'pelunasan' ? state.relatedInvoiceId || '' : '', relatedInvoiceNumber: state.billingStage === 'pelunasan' ? state.relatedInvoiceNumber || '' : '' }
              }
              return { ...state, ...common, status: 'Tagihan Penuh', billingStage: 'penuh', billingPercentage: 0, billingLabel: 'Tagihan Penuh', downPaymentAmount: '' }
            })
          }}><option value="penuh">Tagihan penuh</option><option value="dp">Uang Muka</option><option value="pelunasan">Pelunasan</option></select></Field>}
          {document.type === 'invoice' && document.billingStage === 'pelunasan' && <><Field label="Referensi invoice uang muka"><input value={document.relatedInvoiceNumber || '-'} readOnly /></Field><Field label="Nominal Uang Muka"><output className="field-output">{money(document.originalDownPaymentAmount)}</output></Field></>}
        </div></section>

        <section className="form-section"><div className="section-head"><div><h3>Barang / jasa</h3><p>Masukkan nama alat.</p></div></div>
          <div className="line-items">{document.items.map((item, index) => <div className="line-item" key={item.id}>
            <div className="line-item-heading"><span className="line-index">{String(index + 1).padStart(2, '0')}</span><button className="icon-button danger remove-line" type="button" title="Hapus baris" disabled={document.items.length === 1} onClick={() => removeItem(item.id)}><Icon name="trash"/></button></div>
            <div className="line-fields"><Field label="Nama alat"><input value={item.name} onChange={(event) => updateItem(item.id, 'name', event.target.value)} /></Field><Field label="Spesifikasi"><textarea rows="1" value={item.specification} onChange={(event) => updateItem(item.id, 'specification', event.target.value)} /></Field><Field label="Jumlah"><input type="number" min="0.01" step="0.01" value={item.quantity} onChange={(event) => updateItem(item.id, 'quantity', event.target.value)} /></Field><Field label="Satuan"><input value={item.unit} onChange={(event) => updateItem(item.id, 'unit', event.target.value)} /></Field><Field label="Harga"><AmountInput value={item.price} onValueChange={(value) => updateItem(item.id, 'price', value)} /></Field>
              <Field label="Upload foto produk" className="full"><div className="upload-row"><input type="file" accept="image/*" onChange={(event) => readImage(event.target.files[0], item.id)}/>{pendingImageCount > 0 && <small role="status">Memproses foto...</small>}{item.image && <button type="button" className="text-button danger-text" onClick={() => updateItem(item.id, 'image', '')}>Hapus gambar</button>}</div></Field>
            </div>
          </div>)}</div>
          <div className="line-items-footer"><button className="button small subtle" type="button" onClick={addItem}><Icon name="plus"/>Tambah baris</button></div>
        </section>

        <section className="form-section"><h3>Perhitungan</h3><div className="form-grid">
          <Field label="Subtotal barang"><output className="field-output">{money(documentSubtotal(document.items))}</output></Field>
          <Field label="Ongkir"><AmountInput value={document.shippingFee || 0} onValueChange={(value) => set('shippingFee', value)} /></Field>
          <Field label="Diskon"><AmountInput value={document.discount || 0} onValueChange={(value) => set('discount', value)} /></Field>
          {document.type === 'quotation' && <Field label="PPN (%)"><input type="number" min="0" step="0.01" value={document.vatRate || 0} onChange={(event) => set('vatRate', event.target.value)} /></Field>}
          {document.type === 'invoice' && <Field label="PPN (%)"><input type="number" min="0" step="0.01" value={document.vatRate || 0} onChange={(event) => set('vatRate', event.target.value)} /></Field>}
          {document.type === 'invoice' && document.billingStage === 'dp' && <><Field label="Nominal Uang Muka"><AmountInput value={hasEnteredDownPayment ? document.downPaymentAmount : plannedDownPayment} onValueChange={(value) => set('downPaymentAmount', value)} disabled={receivedForInvoice > 0} /></Field><Field label="Sisa Tagihan"><output className="field-output total-output">{money(remainingAfterDownPayment)}</output></Field></>}
          {document.type === 'invoice' && document.billingStage === 'pelunasan' && <><Field label="Nominal Pelunasan"><output className="field-output total-output">{money(settlementAmount)}</output></Field><Field label="Sisa Tagihan"><output className="field-output">{money(0)}</output></Field></>}
        </div><div className="grand-total-panel"><span>{document.billingStage === 'pelunasan' ? 'Nilai Tagihan Pelunasan' : 'Grand Total'}</span><strong>{money(document.billingStage === 'pelunasan' ? settlementAmount : total)}</strong></div>{document.type === 'invoice' && <label className="invoice-signature-option"><input type="checkbox" checked={Boolean(document.includeSignatureStamp)} onChange={(event) => set('includeSignatureStamp', event.target.checked)}/><span>Sertakan TTD dan cap pada PDF Invoice</span></label>}</section>

        {document.type === 'quotation' && <section className="form-section"><h3>Syarat dan keterangan</h3><div className="form-grid"><Field label="Kondisi perjanjian kerja" className="full"><textarea rows="5" value={document.workConditions || ''} onChange={(event) => set('workConditions', event.target.value)} /></Field><Field label="Cara pembayaran" className="full payment-method-field"><textarea rows="2" value={document.paymentTerms || ''} disabled={!canEditPayment} onChange={(event) => set('paymentTerms', event.target.value)} /></Field></div></section>}
        {document.type === 'invoice' && <section className="form-section"><h3>Syarat dan keterangan</h3><div className="form-grid"><Field label="Cara pembayaran" className="full payment-method-field"><textarea rows="2" value={document.paymentTerms || ''} disabled={!canEditPayment} onChange={(event) => set('paymentTerms', event.target.value)} /></Field></div></section>}
      </div>
      <div className="modal-foot"><button type="button" className="button subtle" onClick={onClose}>Batal</button>{['quotation', 'invoice'].includes(document.type) && <button type="button" className="button subtle draft-save-button" disabled={pendingImageCount > 0} onClick={onSaveDraft}>Masukkan ke Draft</button>}<button type="submit" className="button primary" disabled={pendingImageCount > 0}>Simpan {labels[document.type]}</button>{document.type === 'invoice' && isExisting && document.billingStage === 'dp' && !settlementInvoice && !document.relatedInvoiceId && !settlementExists && !anotherInvoiceExists && <button type="button" className="button subtle settlement-create-button" onClick={() => onCreateSettlement(document)}>Buat Invoice Pelunasan</button>}</div>
    </form>
  </div>
}

function LogisticsModal({ document, setDocument, isExisting, documents, invoices, deliveryNotes, baselines, onClose, onSave, onSaveDraft }) {
  const type = document.type
  const isDeliveryNote = type === 'delivery_note'
  const set = (key, value) => setDocument((current) => ({ ...current, [key]: value }))
  const setItem = (id, key, value) => setDocument((current) => ({ ...current, items: current.items.map((item) => item.id === id ? { ...item, [key]: value } : item) }))
  const selectInvoice = (id) => {
    const invoice = invoices.find((row) => row.id === id)
    setDocument((current) => ({ ...current,
      sourceInvoiceId: invoice?.id || '', sourceInvoiceNumber: invoice?.number || '',
      quotationNumber: invoice?.quotationNumber || '', recipientName: invoice?.recipientName || '',
      companyName: invoice?.companyName || '', address: invoice?.address || '',
      items: (invoice?.items || []).map((item) => ({ ...item, id: createId(), image: '', price: 0, total: 0 })),
    }))
  }
  const selectDeliveryNote = (id) => {
    const source = deliveryNotes.find((row) => row.id === id)
    setDocument((current) => ({ ...current,
      sourceDeliveryNoteId: source?.id || '', sourceDeliveryNoteNumber: source?.number || '',
      sourceInvoiceNumber: source?.sourceInvoiceNumber || '', quotationNumber: source?.quotationNumber || '',
      orderNumber: source?.orderNumber || '', recipientName: source?.recipientName || '',
      companyName: source?.companyName || '', address: source?.address || '',
      items: (source?.items || []).map((item) => ({ ...item, id: createId(), image: '', price: 0, total: 0, note: '' })),
    }))
  }
  const addItem = () => setDocument((current) => ({ ...current, items: [...current.items, { id: createId(), name: '', specification: '', quantity: 1, unit: 'Unit', note: '' }] }))
  const removeItem = (id) => setDocument((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) }))
  const sourceOptions = isDeliveryNote ? invoices : deliveryNotes
  const sourceValue = isDeliveryNote ? document.sourceInvoiceId : document.sourceDeliveryNoteId
  const sourceChange = isDeliveryNote ? selectInvoice : selectDeliveryNote
  const sourceLabel = isDeliveryNote ? 'Invoice sumber' : 'Surat Jalan sumber'

  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <form className="modal logistics-modal" onSubmit={onSave}>
      <div className="modal-head"><div><h2>{isExisting ? 'Ubah' : 'Buat'} {labels[type]}</h2><p>{isDeliveryNote ? 'Pilih invoice untuk mengambil data pelanggan dan barang.' : 'Pilih Surat Jalan untuk mengambil data pengiriman.'}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Tutup"><Icon name="close"/></button></div>
      <div className="modal-body">
        <section className="form-section"><h3>Informasi dokumen</h3><div className="form-grid">
          <Field label={sourceLabel} required className="full"><select required value={sourceValue || ''} onChange={(event) => sourceChange(event.target.value)}><option value="">Pilih {sourceLabel.toLowerCase()}</option>{sourceOptions.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map((source) => <option key={source.id} value={source.id}>{source.number} · {source.companyName || ''} · {formatLongDate(source.date)}</option>)}</select></Field>
          <Field label={isDeliveryNote ? 'Nomor Surat Jalan' : 'Nomor Tanda Terima'}><input value={document.number || ''} onChange={(event) => set('number', event.target.value)}/></Field>
          <Field label="Tanggal" required><DateInput required ariaLabel="Tanggal dokumen" value={document.date} onChange={(date) => setDocument((current) => { const nextNumber = numberFor(type, date, documents, [], baselines); return { ...current, date, number: current.autoNumber && (!current.number || current.number === current.autoNumber) ? nextNumber : current.number, autoNumber: nextNumber } })}/></Field>
          <Field label="Nama Perusahaan"><input value={document.companyName || ''} onChange={(event) => set('companyName', event.target.value)}/></Field>
          {isDeliveryNote && <Field label="Perusahaan"><input value={document.companyName || ''} onChange={(event) => set('companyName', event.target.value)}/></Field>}
          <Field label={isDeliveryNote ? 'Alamat' : 'Alamat Perusahaan'} className="full"><textarea rows="2" value={document.address || ''} onChange={(event) => set('address', event.target.value)}/></Field>
          <Field label="Status"><select value={document.status || 'Draft'} onChange={(event) => set('status', event.target.value)}><option>Draft</option><option>Siap Dikirim</option><option>Terkirim</option></select></Field>
        </div></section>
        <section className="form-section"><div className="section-heading-row"><div><h3>{isDeliveryNote ? 'Barang yang dikirim' : 'Barang yang diterima'}</h3><p>Nama dan jumlah dapat disesuaikan untuk pengiriman ini.</p></div><button type="button" className="button subtle" onClick={addItem}><Icon name="plus"/>Tambah barang</button></div>
          {!document.items.length && <p className="logistics-empty-items">Pilih dokumen sumber atau tambahkan barang.</p>}
          {document.items.map((item, index) => <div className="logistics-item" key={item.id}><strong className="logistics-item-index">{String(index + 1).padStart(2, '0')}</strong><button type="button" className="icon-button danger logistics-item-remove" onClick={() => removeItem(item.id)} aria-label={`Hapus barang ${index + 1}`}><Icon name="trash"/></button>
            <Field label="Nama barang" required><input required value={item.name || ''} onChange={(event) => setItem(item.id, 'name', event.target.value)}/></Field>
            {!isDeliveryNote && <Field label="Spesifikasi"><textarea rows="2" value={item.specification || ''} onChange={(event) => setItem(item.id, 'specification', event.target.value)}/></Field>}
            <Field label="Jumlah" required><AmountInput required min="0.01" value={item.quantity ?? 1} onValueChange={(value) => setItem(item.id, 'quantity', Number(value || 0))}/></Field>
            <Field label="Satuan"><input value={item.unit || ''} onChange={(event) => setItem(item.id, 'unit', event.target.value)}/></Field>
            {!isDeliveryNote && <Field label="Keterangan"><input value={item.note || ''} onChange={(event) => setItem(item.id, 'note', event.target.value)}/></Field>}
          </div>)}
        </section>
        {!isDeliveryNote && <section className="form-section"><Field label="Catatan"><textarea rows="3" value={document.note || ''} onChange={(event) => set('note', event.target.value)}/></Field></section>}
      </div>
      <div className="modal-foot"><button type="button" className="button subtle" onClick={onClose}>Batal</button><button type="button" className="button subtle draft-save-button" onClick={onSaveDraft}>Masukkan ke Draft</button><button type="submit" className="button primary">Simpan {labels[type]}</button></div>
    </form>
  </div>
}

function DateInput({ value, onChange, required = false, ariaLabel }) {
  const openPicker = (event) => {
    const input = event.currentTarget
    if (typeof input.showPicker === 'function') {
      try { input.showPicker() } catch { input.focus() }
    }
  }
  return <span className="date-input-shell">
    <span className={value ? 'date-input-value' : 'date-input-placeholder'}>{formatLongDate(value) || 'Pilih tanggal'}</span>
    <Icon name="calendar"/>
    <input className="date-input-native" type="date" value={value || ''} onClick={openPicker} onChange={(event) => onChange(event.target.value)} required={required} aria-label={ariaLabel}/>
  </span>
}
function Field({ label, required = false, className = '', children }) {
  return <label className={`field ${className}`}><span>{label}{required && <b> *</b>}</span>{children}</label>
}

function ReceiptModal({ receipt, setReceipt, documents, receipts, baselines, onClose, onSave, onSaveDraft, setMessage }) {
  const invoice = documents.find((row) => row.id === receipt.invoiceId)
  const otherPayments = receipts.filter((row) => row.invoiceId === invoice?.id && row.id !== receipt.id && row.sendStatus !== 'Draft').reduce((sum, row) => sum + Number(row.amount || 0), 0)
  const remaining = invoice ? Math.max(0, invoiceDueAmount(invoice) - otherPayments - Number(receipt.amount || 0)) : 0
  const changeInvoice = (id) => {
    const selected = documents.find((row) => row.id === id)
    setReceipt((state) => ({ ...state, invoiceId: id, receivedFrom: selected?.companyName || '', description: selected ? paymentPurpose(selected) : '' }))
  }
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <form className="modal compact-modal" onSubmit={onSave} onInvalid={(event) => {
      event.preventDefault()
      setMessage('Lengkapi invoice, tanggal pembayaran, dan jumlah pembayaran sebelum menyimpan.')
    }}>
      <div className="modal-head"><div><h2>Buat Kwitansi</h2></div><button type="button" className="icon-button" onClick={onClose}><Icon name="close"/></button></div>
      <div className="modal-body"><section className="form-section"><div className="form-grid">
        <Field label="Invoice" required className="full"><select required value={receipt.invoiceId} onChange={(event) => changeInvoice(event.target.value)}><option value="">Pilih invoice</option>{documents.filter((doc) => doc.type === 'invoice').map((doc) => <option key={doc.id} value={doc.id}>{doc.number} · {doc.companyName} · {money(Math.max(0, invoiceDueAmount(doc) - receipts.filter((row) => row.invoiceId === doc.id && row.id !== receipt.id && row.sendStatus !== 'Draft').reduce((sum, row) => sum + Number(row.amount || 0), 0)))}</option>)}</select></Field>
        <Field label="Nomor kwitansi"><input value={receipt.number} onChange={(event) => setReceipt((state) => ({ ...state, number: event.target.value }))}/></Field>
        <Field label="Tanggal pembayaran" required><DateInput required ariaLabel="Tanggal pembayaran" value={receipt.date} onChange={(nextDateValue) => setReceipt((state) => {
          const nextDate = nextDateValue
          if (state.autoNumber && (!state.number || state.number === state.autoNumber)) {
            const nextNumber = numberFor('receipt', nextDate, documents, receipts, baselines)
            return { ...state, date: nextDate, number: state.number ? nextNumber : '', autoNumber: nextNumber }
          }
          return { ...state, date: nextDate }
        })}/></Field>
        <Field label="Telah terima dari"><input value={receipt.receivedFrom} onChange={(event) => setReceipt((state) => ({ ...state, receivedFrom: event.target.value }))}/></Field>
        <Field label="Jumlah pembayaran" required><AmountInput required value={receipt.amount} onValueChange={(value) => setReceipt((state) => ({ ...state, amount: value, amountWords: amountInWords(value) }))}/></Field>
        <Field label="Metode pembayaran"><select value={['transfer', 'tunai'].includes(receipt.method) ? receipt.method : 'transfer'} onChange={(event) => setReceipt((state) => ({ ...state, method: event.target.value }))}><option value="transfer">Transfer bank</option><option value="tunai">Tunai</option></select></Field>
        <Field label="Status pengiriman kwitansi"><select value={receipt.sendStatus || 'Belum Dikirim'} onChange={e => setReceipt(v => ({...v,sendStatus:e.target.value}))}><option>Draft</option><option>Belum Dikirim</option><option>Terkirim</option></select></Field>
        <Field label="Untuk pembayaran" className="full"><input value={receipt.description} onChange={(event) => setReceipt((state) => ({ ...state, description: event.target.value }))}/></Field>
        <Field label="Uang sejumlah (terbilang)" className="full"><input value={receipt.amountWords || ''} onChange={(event) => setReceipt((state) => ({ ...state, amountWords: event.target.value }))}/></Field>
        <div className="full outstanding"><span>Sisa invoice</span><strong>{money(remaining)}</strong></div>
      </div></section></div>
      <div className="modal-foot"><button type="button" className="button subtle" onClick={onClose}>Batal</button><button type="button" className="button subtle draft-save-button" onClick={onSaveDraft}>Masukkan ke Draft</button><button type="submit" className="button primary">Simpan Kwitansi</button></div>
    </form>
  </div>
}

function SettingsModal({ settings, setSettings, onClose, onSave }) {
  const update = (key, value) => setSettings((state) => ({ ...state, [key]: value }))
  const image = (key, file) => {
    if (!file) return
    if (file.size > 3 * 1024 * 1024) return window.alert('Ukuran gambar maksimal 3 MB.')
    const reader = new FileReader()
    reader.onload = () => update(key, reader.result)
    reader.readAsDataURL(file)
  }
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <form className="modal compact-modal settings-modal" onSubmit={onSave}>
      <div className="modal-head"><div className="settings-title"><span className="settings-title-icon"><Icon name="settings"/></span><div><h2>Detail Perusahaan</h2><p>Kelola identitas dan informasi pembayaran perusahaan.</p></div></div><button type="button" className="icon-button" onClick={onClose}><Icon name="close"/></button></div>
      <div className="modal-body"><section className="form-section"><div className="form-grid">
        {[['name','Nama perusahaan'],['description','Deskripsi'],['legal_number','No. SK Menkumham'],['business_number','NIB'],['phone','Telepon / Fax'],['email','Email'],['website','Website'],['address','Alamat kantor'],['bank_name','Nama bank'],['bank_account','Nomor rekening'],['bank_account_name','Nama pemilik rekening'],['signatory_name','Penandatangan penawaran'],['invoice_signatory_name','Penandatangan invoice / kuitansi']].map(([key,label]) => <Field key={key} label={label} className={key === 'description' || key === 'address' ? 'full' : ''}><input value={settings[key] || ''} onChange={(event) => update(key, event.target.value)}/></Field>)}
        {['logo','signatureStamp'].map((key) => <Field key={key} label={{logo:'Logo',signatureStamp:'Upload Cap dan Tanda Tangan'}[key]}><input type="file" accept="image/*" onChange={(event) => image(key, event.target.files[0])}/>{settings[key] && <span className="file-status">Gambar sudah dipilih</span>}</Field>)}
      </div></section></div>
      <div className="modal-foot"><button type="button" className="button subtle" onClick={onClose}>Batal</button><button type="submit" className="button primary">Simpan Identitas</button></div>
    </form>
  </div>
}

createRoot(document.getElementById('root')).render(<App />)
