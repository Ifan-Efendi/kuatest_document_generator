let activePage = 'auth'
const pageMetrics = new Map()

export function isSupabaseAuditEnabled() {
  try {
    return new URLSearchParams(globalThis.location?.search || '').get('supabaseAudit') === '1'
  } catch {
    return false
  }
}

export function setSupabaseMetricsPage(page) {
  activePage = page || 'unknown'
}

const byteLength = (value) => new TextEncoder().encode(value).byteLength
const metricFor = (key) => {
  if (!pageMetrics.has(key)) pageMetrics.set(key, { calls: 0, responseBytes: 0, unknownResponseSizes: 0, rows: 0 })
  return pageMetrics.get(key)
}

export function trackSupabaseHttp(path, response, measuredBytes) {
  if (!isSupabaseAuditEnabled()) return
  const metric = metricFor(activePage + ':http')
  metric.calls += 1
  const headerBytes = Number(response?.headers?.get('content-length'))
  const responseBytes = Number.isFinite(measuredBytes) && measuredBytes >= 0
    ? measuredBytes
    : Number.isFinite(headerBytes) && headerBytes > 0 ? headerBytes : null
  if (responseBytes === null) metric.unknownResponseSizes += 1
  else metric.responseBytes += responseBytes
  console.log('[Supabase audit]', {
    page: activePage,
    query: 'http:' + path,
    calls: metric.calls,
    rows: 'see named query log',
    responseBytes: responseBytes ?? 'unknown',
    cumulativeResponseBytes: metric.responseBytes,
    unknownResponseSizes: metric.unknownResponseSizes,
  })
}

export function trackSupabaseQuery(queryName, data, affectedRows = null) {
  if (!isSupabaseAuditEnabled()) return
  const metric = metricFor(activePage + ':query')
  const rows = Number.isFinite(affectedRows) ? affectedRows : Array.isArray(data) ? data.length : data == null ? 0 : 1
  let approxResponseBytes = 0
  try { approxResponseBytes = byteLength(JSON.stringify(data ?? null)) } catch { /* metrics must not affect data requests */ }
  metric.calls += 1
  metric.rows += rows
  metric.responseBytes += approxResponseBytes
  console.log('[Supabase audit]', {
    page: activePage,
    query: queryName,
    calls: metric.calls,
    rows,
    approxResponseBytes,
    cumulativeRows: metric.rows,
    cumulativeApproxResponseBytes: metric.responseBytes,
  })
}

export function trackSupabaseRealtimeEvent(event, payload) {
  if (!isSupabaseAuditEnabled()) return
  const metric = metricFor(activePage + ':realtime')
  metric.calls += 1
  let eventBytes = 0
  if (payload !== undefined) {
    try { eventBytes = byteLength(JSON.stringify(payload)) } catch { /* metrics must not affect sync */ }
  }
  metric.responseBytes += eventBytes
  console.log('[Supabase audit]', {
    page: activePage,
    query: 'realtime:' + event,
    calls: metric.calls,
    rows: payload == null ? 0 : 1,
    approxResponseBytes: eventBytes,
    cumulativeApproxResponseBytes: metric.responseBytes,
  })
}
