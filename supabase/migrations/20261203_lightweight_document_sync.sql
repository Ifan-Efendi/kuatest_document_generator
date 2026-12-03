-- Keep list and Realtime traffic small when document item photos are embedded
-- as data URLs in payload JSON. Full payloads remain available on-demand from
-- the base tables when a user opens, edits, backs up, or renders a PDF.
create or replace function public.strip_document_images(value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case jsonb_typeof(value)
    when 'object' then coalesce((
      select jsonb_object_agg(entry.key, public.strip_document_images(entry.value))
      from jsonb_each(value) as entry
      where entry.key not in ('image', 'imageData', 'photo', 'photoData')
    ), '{}'::jsonb)
    when 'array' then coalesce((
      select jsonb_agg(public.strip_document_images(item.value) order by item.ordinality)
      from jsonb_array_elements(value) with ordinality as item(value, ordinality)
    ), '[]'::jsonb)
    else value
  end;
$$;

grant execute on function public.strip_document_images(jsonb) to authenticated;

create or replace view public.document_summaries
with (security_invoker = true)
as
select id, company_id, public.strip_document_images(payload) as payload
from public.documents;

create or replace view public.receipt_summaries
with (security_invoker = true)
as
select id, company_id, public.strip_document_images(payload) as payload
from public.receipts;

grant select on public.document_summaries, public.receipt_summaries to authenticated;

-- Broadcast only a small invalidation message. Postgres Changes would include
-- the full payload (and under REPLICA IDENTITY FULL, the old row as well).
create or replace function public.broadcast_workspace_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed_row jsonb;
  company_id_value uuid;
begin
  if tg_op = 'DELETE' then
    changed_row := to_jsonb(old);
  else
    changed_row := to_jsonb(new);
  end if;

  company_id_value := (changed_row ->> 'company_id')::uuid;

  perform realtime.send(
    jsonb_build_object(
      'table', tg_table_name,
      'id', changed_row ->> 'id',
      'company_id', company_id_value,
      'operation', tg_op
    ),
    'workspace-change',
    'company-documents-' || company_id_value::text,
    true
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists broadcast_documents_change on public.documents;
create trigger broadcast_documents_change
after insert or update or delete on public.documents
for each row execute function public.broadcast_workspace_change();

drop trigger if exists broadcast_receipts_change on public.receipts;
create trigger broadcast_receipts_change
after insert or update or delete on public.receipts
for each row execute function public.broadcast_workspace_change();

drop trigger if exists broadcast_company_settings_change on public.company_settings;
create trigger broadcast_company_settings_change
after insert or update or delete on public.company_settings
for each row execute function public.broadcast_workspace_change();

drop policy if exists "company members receive workspace broadcasts" on realtime.messages;
create policy "company members receive workspace broadcasts"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and (select realtime.topic()) = 'company-documents-' || (select public.my_company_id())::text
);
