import { createClient } from '@supabase/supabase-js'
import { withDataRequestTimeout } from './requestTimeout'
import { trackSupabaseHttp } from './supabaseMetrics'
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabaseConfigured = Boolean(url && key)
const trackedFetch = async (input, init) => {
 const response = await globalThis.fetch(input, init)
 try {
  const requestUrl = typeof input === 'string' ? input : input.url
  if (new URL(requestUrl).origin === new URL(url).origin) trackSupabaseHttp(new URL(requestUrl).pathname, response)
 } catch { /* ignore non-URL requests */ }
 return response
}
export const supabase = supabaseConfigured ? createClient(url, key, { global: { fetch: trackedFetch }, auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null
export async function loadProfile(userId) {
 const { data, error } = await withDataRequestTimeout((signal) => supabase.from('profiles').select('user_id, company_id, role, full_name, companies(name)').eq('user_id', userId).single().abortSignal(signal), 'Profil pengguna')
 if (error) throw new Error('Profil pengguna belum disiapkan. Minta direktur mengatur role akun ini di Supabase.')
 return { ...data, companyName: data.companies?.name || 'KUATEST MEGA TAMA' }
}
