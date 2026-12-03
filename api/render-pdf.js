import { createClient } from '@supabase/supabase-js'
import chromium from '@sparticuz/chromium'
import {
  maxPdfRequestBytes,
  pdfPayloadHtml,
  renderPdfPayload,
  sanitizePdfFileName,
} from '../src/serverPdf.js'

export const config = {
  api: {
    bodyParser: { sizeLimit: '4mb' },
  },
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return response.status(405).json({ error: 'Method not allowed.' })
  }

  const authorization = request.headers.authorization || ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!token || !url || !key) return response.status(401).json({ error: 'Sesi tidak valid. Silakan masuk kembali.' })
  const client = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await client.auth.getUser(token)
  if (authError || !authData.user) return response.status(401).json({ error: 'Sesi tidak valid. Silakan masuk kembali.' })

  const payload = typeof request.body === 'string' ? safeJson(request.body) : request.body
  if (!payload || Buffer.byteLength(JSON.stringify(payload)) > maxPdfRequestBytes) {
    return response.status(413).json({ error: 'Data dokumen terlalu besar.' })
  }
  if (!pdfPayloadHtml(payload)) return response.status(400).json({ error: 'Data dokumen tidak lengkap.' })

  try {
    const pdfPayload = await embedStorageAssets(payload, client, url)
    const renderedPdf = await renderPdfPayload(pdfPayload, {
      args: chromium.args,
      executablePath: await chromium.executablePath(),
      headless: 'shell',
    })
    // Puppeteer returns a Uint8Array. Normalize it to Buffer so Vercel sends
    // the PDF bytes as-is instead of serializing the typed array as JSON.
    const pdf = Buffer.from(renderedPdf)
    if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('PDF renderer returned invalid data.')
    }
    response.setHeader('Content-Type', 'application/pdf')
    response.setHeader('Content-Length', pdf.byteLength)
    response.setHeader('Content-Disposition', `attachment; filename="${sanitizePdfFileName(payload.fileName)}"`)
    response.setHeader('Cache-Control', 'no-store')
    response.statusCode = 200
    return response.end(pdf)
  } catch (error) {
    console.error('[render-pdf] Gagal membuat PDF:', error)
    return response.status(500).json({ error: 'PDF gagal dibuat. Coba lagi.' })
  }
}

const storageAssetPrefix = 'supabase-storage://company-assets/'

function storageAssetPath(value, supabaseUrl) {
  if (typeof value !== 'string') return null
  if (value.startsWith(storageAssetPrefix)) return value.slice(storageAssetPrefix.length)
  try {
    const assetUrl = new URL(value)
    const projectUrl = new URL(supabaseUrl)
    const pathPrefix = '/storage/v1/object/sign/company-assets/'
    if (assetUrl.origin !== projectUrl.origin || !assetUrl.pathname.startsWith(pathPrefix)) return null
    return decodeURIComponent(assetUrl.pathname.slice(pathPrefix.length))
  } catch { return null }
}

async function embedStorageAssets(payload, client, supabaseUrl) {
  const paths = new Set()
  const collect = (value) => {
    if (typeof value === 'string') {
      const path = storageAssetPath(value, supabaseUrl)
      if (path) paths.add(path)
    } else if (Array.isArray(value)) value.forEach(collect)
    else if (value && typeof value === 'object') Object.values(value).forEach(collect)
  }
  collect(payload)
  if (!paths.size) return payload

  const replacements = new Map()
  const pathList = [...paths]
  for (let offset = 0; offset < pathList.length; offset += 100) {
    const batch = pathList.slice(offset, offset + 100)
    const { data, error } = await client.storage.from('company-assets').createSignedUrls(batch, 60)
    if (error) throw error
    if (!Array.isArray(data) || data.length !== batch.length) throw new Error('URL gambar PDF tidak lengkap.')
    await Promise.all(data.map(async (entry, index) => {
      if (!entry.signedUrl || entry.error) throw new Error('Akses gambar PDF ditolak.')
      const assetResponse = await fetch(entry.signedUrl)
      if (!assetResponse.ok) throw new Error('Gambar PDF gagal diunduh dari Storage.')
      const mimeType = assetResponse.headers.get('content-type') || 'application/octet-stream'
      if (!mimeType.startsWith('image/')) throw new Error('File aset PDF bukan gambar.')
      const bytes = Buffer.from(await assetResponse.arrayBuffer())
      replacements.set(batch[index], `data:${mimeType};base64,${bytes.toString('base64')}`)
    }))
  }

  const replace = (value) => {
    if (typeof value === 'string') {
      const path = storageAssetPath(value, supabaseUrl)
      return path ? replacements.get(path) || value : value
    }
    if (Array.isArray(value)) return value.map(replace)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, replace(child)]))
    return value
  }
  return replace(payload)
}

function safeJson(value) {
  try { return JSON.parse(value) } catch { return null }
}
