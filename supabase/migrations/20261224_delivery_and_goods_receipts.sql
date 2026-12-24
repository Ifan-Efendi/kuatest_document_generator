-- Extend the existing document store for delivery notes and goods receipts.
-- Payloads remain protected by the same company-scoped RLS policies.
alter table public.documents
  drop constraint if exists documents_document_type_check;

alter table public.documents
  add constraint documents_document_type_check
  check (document_type in ('quotation', 'invoice', 'delivery_note', 'goods_receipt'));
