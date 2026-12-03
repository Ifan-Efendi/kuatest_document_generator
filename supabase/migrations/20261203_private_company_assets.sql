-- Store company logos, signature stamps, and product photos outside JSONB.
-- Run this once in the target Supabase project's SQL Editor.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'company-assets',
  'company-assets',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "company members read company assets" on storage.objects;
create policy "company members read company assets"
on storage.objects for select to authenticated
using (
  bucket_id = 'company-assets'
  and (storage.foldername(name))[1] = (select public.my_company_id())::text
);

drop policy if exists "company members upload company assets" on storage.objects;
create policy "company members upload company assets"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'company-assets'
  and (storage.foldername(name))[1] = (select public.my_company_id())::text
);

drop policy if exists "company members update company assets" on storage.objects;
create policy "company members update company assets"
on storage.objects for update to authenticated
using (
  bucket_id = 'company-assets'
  and (storage.foldername(name))[1] = (select public.my_company_id())::text
)
with check (
  bucket_id = 'company-assets'
  and (storage.foldername(name))[1] = (select public.my_company_id())::text
);

drop policy if exists "directors delete company assets" on storage.objects;
create policy "directors delete company assets"
on storage.objects for delete to authenticated
using (
  bucket_id = 'company-assets'
  and (storage.foldername(name))[1] = (select public.my_company_id())::text
  and (select public.my_role()) = 'director'
);
