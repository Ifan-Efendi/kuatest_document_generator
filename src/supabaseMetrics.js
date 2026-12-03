let activePage = 'auth'
const pageMetrics = new Map()

export function setSupabaseMetricsPage(page) {
  activePage = page || 'unknown'
}

export function trackSupabaseHttp(path, response) {
  const metric = pageMetrics.get(activePage) || { calls: 0, approxBytes: 0, unknownResponseSizes: 0 }
  metric.calls += 1
  const responseBytes = Number(response?.headers?.get('content-length'))
  if (Number.isFinite(responseBytes) && responseBytes > 0) metric.approxBytes += responseBytes
  else metric.unknownResponseSizes += 1

  pageMetrics.set(activePage, metric)
  console.log(`[Supabase audit] page=${activePage} HTTP calls=${metric.calls} responseBytes>=${metric.approxBytes}B unknownSizes=${metric.unknownResponseSizes} lastResponseBytes=${responseBytes > 0 ? responseBytes : 'unknown'} endpoint=${path}`)
}

export function trackSupabaseRealtimeEvent(event, payload) {
  const metric = pageMetrics.get(activePage) || { realtimeEvents: 0, approxRealtimeBytes: 0 }
  metric.realtimeEvents = (metric.realtimeEvents || 0) + 1
  let eventBytes = 0
  if (payload !== undefined) {
    try { eventBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength } catch { /* metrics must not affect sync */ }
  }
  metric.approxRealtimeBytes = (metric.approxRealtimeBytes || 0) + eventBytes
  pageMetrics.set(activePage, metric)
  console.log(`[Supabase audit] page=${activePage} realtimeEvents=${metric.realtimeEvents} approxRealtime=${metric.approxRealtimeBytes}B lastEventBytes=${eventBytes} event=${event}`)
}
