import { supabase } from './supabase'
import { withDataRequestTimeout } from './requestTimeout'
let workspace = null
const detailCache = new Map()
const detailRequests = new Map()
const DETAIL_CACHE_LIMIT = 5
const lightweightViewAvailability = { documents: true, receipts: true }
export const areLightweightViewsAvailable = () => Object.values(lightweightViewAvailability).every(Boolean)
export const setWorkspace = (profile) => {
 if (workspace?.user_id !== profile?.user_id || workspace?.company_id !== profile?.company_id) {
  detailCache.clear()
  detailRequests.clear()
 }
 workspace = profile
}
const recordKey = (table, id) => `${workspace?.company_id || ''}:${table}:${id}`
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
const requireWorkspace = () => { if (!workspace?.company_id) throw new Error('Sesi pengguna belum siap.'); return workspace }
const fail = (error) => { if (error) throw new Error(error.message || 'Supabase gagal memproses permintaan.') }
const LIST_PAGE_SIZE = 200
async function list(table, full = false) {
 const { company_id } = requireWorkspace()
 const label = table === 'documents' ? 'Data dokumen' : 'Data kwitansi'
 const source = full ? table : table === 'documents' ? 'document_summaries' : 'receipt_summaries'
 return withDataRequestTimeout(async (signal) => {
  const rows = []
  for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
   let result = await supabase.from(source).select('id, payload').eq('company_id', company_id).order('id', { ascending: true }).range(offset, offset + LIST_PAGE_SIZE - 1).abortSignal(signal)
   if (!full && result.error && ['PGRST205', '42P01'].includes(result.error.code)) {
    lightweightViewAvailability[table] = false
    result = await supabase.from(table).select('id, payload').eq('company_id', company_id).order('id', { ascending: true }).range(offset, offset + LIST_PAGE_SIZE - 1).abortSignal(signal)
   } else if (!full && !result.error) {
    lightweightViewAvailability[table] = true
   }
   const { data, error } = result
   fail(error)
   const page = data || []
   rows.push(...page.map((row) => row.payload))
   if (page.length < LIST_PAGE_SIZE) return rows
  }
 }, label)
}
export const getDocuments = () => list('documents')
export const getReceipts = () => list('receipts')
const getRecord = async (table, id, source = table) => {
 const { company_id } = requireWorkspace()
 const label = table === 'documents' ? 'Detail dokumen' : 'Detail kwitansi'
 const key = recordKey(table, id)
 if (source === table && detailCache.has(key)) return detailCache.get(key)
 if (source === table && detailRequests.has(key)) return detailRequests.get(key)
 const request = withDataRequestTimeout(async (signal) => {
  const { data, error } = await supabase.from(source).select('payload').eq('company_id', company_id).eq('id', id).single().abortSignal(signal)
  fail(error); return data.payload
 }, label).then((value) => {
  if (source === table) cacheDetail(table, id, value)
  return value
 }).finally(() => { if (source === table) detailRequests.delete(key) })
 if (source === table) detailRequests.set(key, request)
 return request
}
export const getDocumentDetails = (id) => getRecord('documents', id)
export const getReceiptDetails = (id) => getRecord('receipts', id)
export const getDocumentSummary = (id) => getRecord('documents', id, 'document_summaries')
export const getReceiptSummary = (id) => getRecord('receipts', id, 'receipt_summaries')
export const getFullDocuments = () => list('documents', true)
export const getFullReceipts = () => list('receipts', true)
export async function saveDocument(document) {
 const p = requireWorkspace()
 const { error } = await supabase.from('documents').upsert({ id: document.id, company_id: p.company_id, document_type: document.type, document_number: document.number, payload: document, updated_by: p.user_id })
 fail(error); cacheDetail('documents', document.id, document); return document
}
export async function saveReceipt(receipt) {
 const p = requireWorkspace()
 const { error } = await supabase.from('receipts').upsert({ id: receipt.id, company_id: p.company_id, document_number: receipt.number, invoice_id: receipt.invoiceId || null, payload: receipt, updated_by: p.user_id })
 fail(error); cacheDetail('receipts', receipt.id, receipt); return receipt
}
export async function deleteRecord(table, id) {
 const p = requireWorkspace()
 const { error } = await supabase.from(table).delete().eq('id', id).eq('company_id', p.company_id)
 fail(error); invalidateRecordDetails(table, id)
}
export async function getSettings() {
 const p = requireWorkspace()
 return withDataRequestTimeout(async (signal) => {
  const { data, error } = await supabase.from('company_settings').select('payload').eq('company_id', p.company_id).maybeSingle().abortSignal(signal)
  fail(error); return data?.payload || {}
 }, 'Pengaturan perusahaan')
}
export async function saveSettings(value) {
 const p = requireWorkspace()
 const { error } = await supabase.from('company_settings').upsert({ company_id: p.company_id, payload: value, updated_by: p.user_id })
 fail(error); return value
}
export async function exportBackup() {
 const [documents, receipts, settings] = await Promise.all([getFullDocuments(), getFullReceipts(), getSettings()])
 return new Blob([JSON.stringify({ format: 'kuatest-local-backup', version: 1, createdAt: new Date().toISOString(), documents, receipts, settings }, null, 2)], { type: 'application/json' })
}
export async function importBackup(file) {
 const p = requireWorkspace()
 if (p.role !== 'director') throw new Error('Hanya direktur yang dapat mengimpor cadangan.')
 const b = JSON.parse(await file.text())
 if (b?.format !== 'kuatest-local-backup' || b?.version !== 1 || !Array.isArray(b.documents) || !Array.isArray(b.receipts)) throw new Error('File cadangan KUATEST MEGA TAMA tidak valid.')
 const docs = b.documents.map((r) => ({ id:r.id, company_id:p.company_id, document_type:r.type, document_number:r.number, payload:r, updated_by:p.user_id }))
 const receipts = b.receipts.map((r) => ({ id:r.id, company_id:p.company_id, document_number:r.number, invoice_id:r.invoiceId || null, payload:r, updated_by:p.user_id }))
 const c = await supabase.from('receipts').delete().eq('company_id', p.company_id); fail(c.error)
 const a = await supabase.from('documents').delete().eq('company_id', p.company_id); fail(a.error)
 if (docs.length) { const { error } = await supabase.from('documents').upsert(docs); fail(error) }
 if (receipts.length) { const { error } = await supabase.from('receipts').upsert(receipts); fail(error) }
 detailCache.clear(); detailRequests.clear()
 await saveSettings(b.settings || {})
}
