import { invoiceCss, quotationCss, receiptCss } from './pdfStyles.js'
import { normalizeDocumentItems } from './documentData.js'

const h = (value = '') => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character])
const rupiah = (value) => Number(value || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })
const dateLong = (value) => value ? new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`)) : '-'
const companyName = (value) => String(value || '').replace(/Megatama/gi, 'Mega Tama')
const cssString = (value) => `"${Array.from(String(value ?? ''), (character) => /[\\"<>\r\n]/.test(character) ? `\\${character.codePointAt(0).toString(16)} ` : character).join('')}"`
const POINTS_PER_CM = 28.35
const POINTS_PER_MM = POINTS_PER_CM / 10
const PAGE_HEIGHT_PT = 841.92
const PAGE_HEIGHT_MM = 297
const PAGE_TOP_MARGIN_MM = 15
const PAGE_SIDE_MARGIN_MM = 15
const CSS_PIXELS_PER_PT = 96 / 72
const SIGNATURE_GAP_CM = 0.54
const SIGNATURE_BLOCK_HEIGHT_PT = 127
const SIGNATURE_RENDER_TOLERANCE_CM = 0.5
const SIGNATURE_RESERVED_HEIGHT_PT = SIGNATURE_BLOCK_HEIGHT_PT + SIGNATURE_RENDER_TOLERANCE_CM * POINTS_PER_CM
const FOOTER_GAP_CM = 0.5
const QUOTATION_TERMS_TOP_GAP_MM = 5
const QUOTATION_TERMS_TITLE_GAP_MM = 0.8
const QUOTATION_TERMS_SECTION_GAP_MM = 4.5
const QUOTATION_CLOSING_GAP_MM = 3
const SIGNATURE_COMPACTION_LEVELS = Object.freeze([
  { placementGapMm: 3.4, customerSpaceMm: 27, signatureArtMm: 24, stampMaxHeightMm: 32, stampMaxWidthMm: 68, termsTopGapMm: 4 },
  { placementGapMm: 3, customerSpaceMm: 24, signatureArtMm: 22, stampMaxHeightMm: 30, stampMaxWidthMm: 64, termsTopGapMm: 4 },
  { placementGapMm: 3, customerSpaceMm: 20, signatureArtMm: 20, stampMaxHeightMm: 28, stampMaxWidthMm: 60, termsTopGapMm: 4 },
  { placementGapMm: 3, customerSpaceMm: 20, signatureArtMm: 20, stampMaxHeightMm: 28, stampMaxWidthMm: 60, termsTopGapMm: 3, termsSectionGapMm: 3, closingGapMm: 3 },
])
const FOOTER_BOX_HEIGHT_MM = 20
const FOOTER_TEXT_BOTTOM_PADDING_MM = 1
const FOOTER_ADDRESS_LINE_HEIGHT_MM = 5
const QUOTATION_FOOTER_BLUE_HEIGHT_RATIO = 0.78
const DEFAULT_FOOTER_BLUE_HEIGHT_RATIO = 0.6
const FOOTER_HEIGHT_PT = FOOTER_BOX_HEIGHT_MM * POINTS_PER_MM * QUOTATION_FOOTER_BLUE_HEIGHT_RATIO
const FOOTER_TOP_PT = PAGE_HEIGHT_PT - FOOTER_HEIGHT_PT
const SIGNATURE_GAP_PT = SIGNATURE_GAP_CM * POINTS_PER_CM
const FOOTER_GAP_PT = FOOTER_GAP_CM * POINTS_PER_CM
const CONTENT_BOTTOM_PT = FOOTER_TOP_PT - FOOTER_GAP_PT
const CONTENT_BOTTOM_MARGIN_MM = (PAGE_HEIGHT_PT - CONTENT_BOTTOM_PT) / POINTS_PER_MM
const INVOICE_CONTENT_HEIGHT_PT = PAGE_HEIGHT_PT - (PAGE_TOP_MARGIN_MM + 20) * POINTS_PER_MM
const QUOTATION_FOOTER_BOX_HEIGHT_MM = CONTENT_BOTTOM_MARGIN_MM
const QUOTATION_FOOTER_TRANSPARENT_RATIO = 100 - (FOOTER_HEIGHT_PT / (QUOTATION_FOOTER_BOX_HEIGHT_MM * POINTS_PER_MM)) * 100
const QUOTATION_FOOTER_TEXT_BOTTOM_PADDING_MM = (FOOTER_HEIGHT_PT / POINTS_PER_MM - 2 * FOOTER_ADDRESS_LINE_HEIGHT_MM) / 2
const PAGE_CONTENT_HEIGHT_PT = CONTENT_BOTTOM_PT - PAGE_TOP_MARGIN_MM * POINTS_PER_MM
const PAGE_CONTENT_HEIGHT_MM = PAGE_CONTENT_HEIGHT_PT / POINTS_PER_MM
const SIGNATURE_MAX_BOTTOM_PT = CONTENT_BOTTOM_PT
export const quotationPdfLayout = Object.freeze({
  PAGE_WIDTH_PT: 595.92,
  PAGE_HEIGHT_PT,
  PAGE_HEIGHT_MM,
  POINTS_PER_CM,
  PAGE_TOP_MARGIN_MM,
  PAGE_SIDE_MARGIN_MM,
  CSS_PIXELS_PER_PT,
  QUOTATION_FOOTER_BLUE_HEIGHT_RATIO,
  FOOTER_HEIGHT_PT,
  CONTENT_BOTTOM_PT,
  CONTENT_BOTTOM_MARGIN_MM,
  INVOICE_CONTENT_HEIGHT_PT,
  PAGE_CONTENT_HEIGHT_PT,
  PAGE_CONTENT_HEIGHT_MM,
  SIGNATURE_GAP_CM,
  SIGNATURE_GAP_PT,
  SIGNATURE_BLOCK_HEIGHT_PT,
  SIGNATURE_RENDER_TOLERANCE_CM,
  SIGNATURE_RESERVED_HEIGHT_PT,
  FOOTER_TOP_PT,
  FOOTER_GAP_CM,
  FOOTER_GAP_PT,
  FOOTER_BOX_HEIGHT_MM,
  QUOTATION_FOOTER_BOX_HEIGHT_MM,
  QUOTATION_FOOTER_TRANSPARENT_RATIO,
  QUOTATION_FOOTER_TEXT_BOTTOM_PADDING_MM,
  FOOTER_TEXT_BOTTOM_PADDING_MM,
  FOOTER_ADDRESS_LINE_HEIGHT_MM,
  SIGNATURE_MAX_BOTTOM_PT,
  QUOTATION_TERMS_TOP_GAP_MM,
  QUOTATION_TERMS_TITLE_GAP_MM,
  QUOTATION_TERMS_SECTION_GAP_MM,
  QUOTATION_CLOSING_GAP_MM,
  SIGNATURE_COMPACTION_LEVELS,
})
const quotationPaginationCss = `<style>
  @page { margin-bottom: ${quotationPdfLayout.CONTENT_BOTTOM_MARGIN_MM}mm; }
  .quotation-document { display: block; min-height: ${quotationPdfLayout.PAGE_CONTENT_HEIGHT_MM}mm; padding-bottom: 0; }
  .quotation-document .items { break-inside: auto; page-break-inside: auto; }
  .quotation-document .items tbody { break-inside: auto; page-break-inside: auto; }
  .quotation-document .items tr { break-inside: avoid; page-break-inside: avoid; }
  .quotation-document .items .quotation-summary-group { break-inside: avoid; page-break-inside: avoid; }
  .quotation-document:not(.has-adjustments) .items + .terms { margin-top: ${quotationPdfLayout.QUOTATION_TERMS_TOP_GAP_MM}mm; }
  .quotation-document.has-adjustments .items + .terms { margin-top: ${quotationPdfLayout.QUOTATION_TERMS_TOP_GAP_MM}mm; }
  .quotation-document .terms + .terms { margin-top: ${quotationPdfLayout.QUOTATION_TERMS_SECTION_GAP_MM}mm; }
  .quotation-document .terms-title { margin-bottom: ${quotationPdfLayout.QUOTATION_TERMS_TITLE_GAP_MM}mm; }
  .quotation-document .terms.payment-terms { margin-top: ${quotationPdfLayout.QUOTATION_TERMS_SECTION_GAP_MM}mm; }
  .quotation-document .closing { margin-top: ${quotationPdfLayout.QUOTATION_CLOSING_GAP_MM}mm; }
  .quotation-document.has-adjustments .closing { margin-top: ${quotationPdfLayout.QUOTATION_CLOSING_GAP_MM}mm; }
  .quotation-document .quotation-closing-signature { break-inside: avoid; page-break-inside: avoid; }
  .quotation-document .terms-title { break-after: avoid; page-break-after: avoid; }
  .quotation-document .term-line { break-inside: avoid; page-break-inside: avoid; }
  .quotation-document .closing { break-inside: avoid; page-break-inside: avoid; }
  .quotation-signature-placement { margin-top: ${quotationPdfLayout.SIGNATURE_GAP_PT}pt; break-inside: avoid; page-break-inside: avoid; }
  .quotation-closing-signature.keep-closing-signature-on-current-page { break-before: avoid-page !important; page-break-before: avoid !important; }
  .quotation-document .quotation-signature-placement .signatures { position: static; left: auto; margin: 0 auto; }
  .quotation-document .quotation-signature-placement .signature-art { top: auto; margin-top: -1mm; }
  .quotation-document .quotation-signature-placement .signatory-name { position: static; margin-top: -7mm; }
  .quotation-document .quotation-signature-placement .customer-signatory-line { position: static; margin-top: -6mm; }
  .quotation-document .quotation-signature-placement .signature-note { position: static; margin-top: 1mm; }
  .quotation-document.quotation-compact-level-1 .items + .terms { margin-top: ${SIGNATURE_COMPACTION_LEVELS[0].termsTopGapMm}mm !important; }
  .quotation-document.quotation-compact-level-2 .items + .terms { margin-top: ${SIGNATURE_COMPACTION_LEVELS[1].termsTopGapMm}mm !important; }
  .quotation-document.quotation-compact-level-3 .items + .terms { margin-top: ${SIGNATURE_COMPACTION_LEVELS[2].termsTopGapMm}mm !important; }
  .quotation-document.quotation-compact-level-4 .items + .terms { margin-top: ${SIGNATURE_COMPACTION_LEVELS[3].termsTopGapMm}mm !important; }
  .quotation-document.quotation-compact-level-4 .terms + .terms { margin-top: ${SIGNATURE_COMPACTION_LEVELS[3].termsSectionGapMm}mm !important; }
  .quotation-document.quotation-compact-level-4 .closing,
  .quotation-document.quotation-compact-level-4.has-adjustments .closing { margin-top: ${SIGNATURE_COMPACTION_LEVELS[3].closingGapMm}mm !important; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-1 { margin-top: ${SIGNATURE_COMPACTION_LEVELS[0].placementGapMm}mm !important; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-2 { margin-top: ${SIGNATURE_COMPACTION_LEVELS[1].placementGapMm}mm !important; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-3 { margin-top: ${SIGNATURE_COMPACTION_LEVELS[2].placementGapMm}mm !important; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-4 { margin-top: ${SIGNATURE_COMPACTION_LEVELS[3].placementGapMm}mm !important; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-1 .customer-sign-space { height: ${SIGNATURE_COMPACTION_LEVELS[0].customerSpaceMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-2 .customer-sign-space { height: ${SIGNATURE_COMPACTION_LEVELS[1].customerSpaceMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-3 .customer-sign-space { height: ${SIGNATURE_COMPACTION_LEVELS[2].customerSpaceMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-4 .customer-sign-space { height: ${SIGNATURE_COMPACTION_LEVELS[3].customerSpaceMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-1 .signature-art { height: ${SIGNATURE_COMPACTION_LEVELS[0].signatureArtMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-2 .signature-art { height: ${SIGNATURE_COMPACTION_LEVELS[1].signatureArtMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-3 .signature-art { height: ${SIGNATURE_COMPACTION_LEVELS[2].signatureArtMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-4 .signature-art { height: ${SIGNATURE_COMPACTION_LEVELS[3].signatureArtMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-1 .signature-stamp-image { max-height: ${SIGNATURE_COMPACTION_LEVELS[0].stampMaxHeightMm}mm; max-width: ${SIGNATURE_COMPACTION_LEVELS[0].stampMaxWidthMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-2 .signature-stamp-image { max-height: ${SIGNATURE_COMPACTION_LEVELS[1].stampMaxHeightMm}mm; max-width: ${SIGNATURE_COMPACTION_LEVELS[1].stampMaxWidthMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-3 .signature-stamp-image { max-height: ${SIGNATURE_COMPACTION_LEVELS[2].stampMaxHeightMm}mm; max-width: ${SIGNATURE_COMPACTION_LEVELS[2].stampMaxWidthMm}mm; }
  .quotation-document .quotation-signature-placement.quotation-compact-level-4 .signature-stamp-image { max-height: ${SIGNATURE_COMPACTION_LEVELS[3].stampMaxHeightMm}mm; max-width: ${SIGNATURE_COMPACTION_LEVELS[3].stampMaxWidthMm}mm; }
</style>`
const footerPageCss = (address) => `@page { margin-bottom: ${quotationPdfLayout.CONTENT_BOTTOM_MARGIN_MM}mm; @bottom-center { content: ${cssString(`Office : ${address || ''}`)}; width: 210mm; height: ${quotationPdfLayout.QUOTATION_FOOTER_BOX_HEIGHT_MM}mm; background: linear-gradient(to bottom, transparent ${quotationPdfLayout.QUOTATION_FOOTER_TRANSPARENT_RATIO}%, #1f4e79 ${quotationPdfLayout.QUOTATION_FOOTER_TRANSPARENT_RATIO}%); color: #fff; font: 700 10pt Arial, Helvetica, sans-serif; line-height: ${quotationPdfLayout.FOOTER_ADDRESS_LINE_HEIGHT_MM}mm; text-align: center; padding: 0 5mm ${quotationPdfLayout.QUOTATION_FOOTER_TEXT_BOTTOM_PADDING_MM}mm; box-sizing: border-box; vertical-align: bottom; white-space: normal; } }`
const sharedLetterheadCss = `<style>
  .invoice-page, .receipt-page { min-height: ${quotationPdfLayout.PAGE_CONTENT_HEIGHT_MM}mm; }
  .company-header { display: flex; justify-content: center; align-items: stretch; gap: 16px; width: 100%; box-sizing: border-box; }
  .company-logo { display: flex; flex: 0 0 auto; align-self: stretch; align-items: stretch; justify-content: center; width: auto; padding: 0 !important; text-align: center; }
  .company-logo:empty { display: none; }
  .company-header .logo { display: block; flex-shrink: 0; width: auto; height: 100%; max-width: 100px; object-fit: contain; }
  .company-identity { display: flex; flex: 0 1 auto; flex-direction: column; align-items: center; width: max-content; max-width: calc(100% - 111px); min-width: 0; text-align: center; font-size: 10.5pt; font-weight: 700; line-height: 1.25; color: #111; word-spacing: -0.4pt; }
  .company-identity .company-name { color: #123eaa; font-family: 'Enter Sansman', Montserrat, Arial, Helvetica, sans-serif; font-size: 22pt; font-weight: 800; letter-spacing: 0.5mm; line-height: 1.1; text-transform: uppercase; margin-bottom: 0.6mm; }
  .company-identity .company-description, .company-identity .company-meta, .company-identity .company-website { font-size: 10.5pt; }
  .company-identity .company-name, .company-identity .company-description, .company-identity .company-meta, .company-identity .company-contact, .company-identity .company-website { display: block; width: 100%; max-width: 100%; text-align: center; overflow-wrap: anywhere; }
  .company-identity .company-description { margin-top: 0.35mm; letter-spacing: -0.1pt; word-spacing: -0.5pt; }
  .company-identity .company-meta { margin-top: 0.35mm; }
  .company-identity .company-contact { white-space: normal; }
  .company-identity .company-website { margin-top: 0.3mm; }
  .company-identity a { color: #123eaa; text-decoration: underline; }
  .company-rule { display: block; width: 100%; height: 1.1mm; position: relative; margin: 4mm 0 3mm; flex: 0 0 auto; }
  .company-rule span { display: block; position: absolute; left: 0; right: 0; border-top: 0.2mm solid #111; }
  .company-rule span:nth-child(1) { top: 0; }
  .company-rule span:nth-child(2) { top: 0.25mm; border-top-width: 0.6mm; }
  .company-rule span:nth-child(3) { top: 0.9mm; }
  h1 { margin: 0 0 2mm; font-size: 11.5pt; font-style: normal; font-weight: 700; text-align: center; }
  .receipt-page h1 { font-size: 11.5pt; font-style: normal; font-weight: 700; }
  .receipt-page .receipt-details .words { font-size: 10.5pt; font-weight: 700; }
  table.recipient, table.invoice-info, table.receipt-details, table.delivery-details, table.goods-receipt-details {
    width: 100%;
    margin: 0 0 5mm;
    font-size: 10.5pt;
  }
  .delivery-details th:nth-child(5), .goods-receipt-details th:nth-child(5) { padding-left: 0; padding-right: 0; text-align: left; }
  .delivery-details td:nth-child(6), .goods-receipt-details td:nth-child(6) { text-align: left; }
  .delivery-details, .goods-receipt-details { table-layout: auto; }
  .recipient td, .invoice-info td, .receipt-details td, .delivery-details th, .delivery-details td,
  .goods-receipt-details th, .goods-receipt-details td {
    padding-top: 1mm;
    padding-bottom: 1mm;
    line-height: 1.2;
    vertical-align: middle;
  }
  table.items, table.delivery-items, table.goods-receipt-items {
    width: 100%;
    margin-left: 0;
    margin-right: 0;
  }
</style>`
const withoutLegacyLetterheadCss = (css) => css.replace(/([^{}]+)\{[^{}]*\}/g, (rule, selector) => /\.(?:company-header|company-logo|logo|company-identity|company-name|company-description|company-meta|company-contact|company-website|company-rule)\b/.test(selector) ? '' : rule)
const cssDocument = (css, footerAddress = null, quotation = false) => `<style>${withoutLegacyLetterheadCss(css)}${footerAddress === null ? '' : footerPageCss(footerAddress)}
  .invoice-page .items .summary td[colspan="4"] { border: 0; }
  .invoice-page .items .summary .label { text-align: right; }
  .invoice-page .items .summary .settlement-payment-label { white-space: nowrap; font-size: 9pt; }
  .invoice-page .items .summary .settlement-payment-amount { font-size: 11pt; font-weight: 700; }
  .invoice-info .label, .invoice-info .right-label { width: 14%; }
  .invoice-info .colon { width: 1%; }
  .invoice-info .value { width: 30%; padding-left: .5mm; padding-right: 1mm; }
  .invoice-info .spacer { width: 4%; }
  .invoice-info .right-value { width: 36%; padding-left: .5mm; }
  .invoice-info .address .value { width: auto; }
  .recipient .colon { width: 1%; }
  .recipient .value { padding-left: .5mm; padding-right: 1mm; }
</style>${sharedLetterheadCss}${quotation ? quotationPaginationCss : ''}`
const lineTotal = (item) => Number(item.total ?? Number(item.quantity || 0) * Number(item.price || 0))
const itemSubtotal = (items) => items.reduce((sum, item) => sum + lineTotal(item), 0)

function companyLetterhead(company, logo) {
  return `<header>
    <div class="company-header">
      <div class="company-logo">${logo ? `<img class="logo" src="${h(logo)}" alt="Logo perusahaan">` : ''}</div>
      <div class="company-identity">
        <div class="company-name">${h(companyName(company.name))}</div>
        <div class="company-description">${h(company.description)}</div>
        <div class="company-meta">SK Menkumham ${h(company.legal_number)} | NIB : ${h(company.business_number)}</div>
        <div class="company-meta company-contact">${company.contactLabel || 'Contact'} : ${h(company.phone)} | Email : <a href="mailto:${h(company.email)}">${h(company.email)}</a></div>
        <div class="company-website">Website : <a href="https://${h(company.website)}">${h(company.website)}</a></div>
      </div>
    </div>
    <div class="company-rule"><span></span><span></span><span></span></div>
  </header>`
}

function imageHtml(source, className, alt) {
  return source ? `<img class="${className}" src="${h(source)}" alt="${h(alt)}">` : ''
}

function signImages(settings, document) {
  const combined = document.signatureStamp || settings.signatureStamp
  if (combined) return imageHtml(combined, 'signature-stamp-image', 'Cap dan tanda tangan perusahaan')
  return ''
}

function itemRows(document) {
  return (document.items || []).map((item, index) => `<tr>
    <td>${index + 1}</td><td class="name">${h(item.name)}</td><td class="spec">${h(item.specification || 'N/a')}</td>
    <td class="quantity">${qty(item.quantity)}</td><td class="unit">${h(item.unit)}</td>
    <td class="amount"><div class="money"><span>Rp</span><span class="number">${rupiah(item.price)}</span></div></td>
    <td class="amount"><div class="money"><span>Rp</span><span class="number">${rupiah(lineTotal(item))}</span></div></td>
  </tr>`)
}

function quoteRows(document) {
  const items = document.items || []
  const subtotal = itemSubtotal(items)
  const total = Number(document.total ?? Math.max(0, subtotal + Number(document.shippingFee || 0) - Number(document.discount || 0)))
  const vatRate = Number(document.vatRate || document.pphRate || 0)
  const vat = vatRate > 0 ? total * vatRate / 100 : Number(document.vatAmount ?? document.pph ?? 0)
  const grandTotal = Number(document.grandTotal ?? (total + vat))
  const adjustments = Number(document.shippingFee || 0) > 0 || Number(document.discount || 0) > 0 || vat > 0 || vatRate > 0
  const quantity = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
  const money = (amount, bold = true) => `<div class="money${bold ? ' total-money' : ''}"><span>Rp</span><span class="number">${rupiah(amount)}</span></div>`
  const itemsRows = itemRows(document)
  const finalItemRow = itemsRows.pop() || ''
  let summaryRows = `<tr><td colspan="3" class="summary-label">Jumlah</td><td class="summary-quantity">${qty(quantity)}</td><td class="summary-quantity">Item</td><td class="summary-label">Total</td><td class="amount">${money(subtotal)}</td></tr>`
  if (Number(document.shippingFee || 0) > 0) summaryRows += `<tr><td class="summary-spacer" colspan="5"></td><td class="total-label">Ongkir :</td><td class="amount">${money(document.shippingFee)}</td></tr>`
  if (Number(document.discount || 0) > 0) summaryRows += `<tr><td class="summary-spacer" colspan="5"></td><td class="total-label">Diskon :</td><td class="amount">${money(document.discount)}</td></tr>`
  if (vat > 0) summaryRows += `<tr><td class="summary-spacer" colspan="5"></td><td class="total-label">PPN${vatRate > 0 ? ` ${qty(vatRate)}%` : ''} :</td><td class="amount">${money(vat)}</td></tr>`
  if (adjustments) summaryRows += `<tr class="grand-total"><td class="summary-spacer" colspan="5"></td><td class="total-label">Grand Total :</td><td class="amount">${money(grandTotal)}</td></tr>`
  const hasDownPayment = document.downPaymentAmount !== null && document.downPaymentAmount !== undefined && document.downPaymentAmount !== ''
  if (document.billingStage === 'dp' || hasDownPayment) {
    const dp = hasDownPayment
      ? Math.min(grandTotal, Math.max(0, Number(document.downPaymentAmount)))
      : Math.round(grandTotal * Number(document.billingPercentage || 0) / 100 * 100) / 100
    const label = hasDownPayment ? 'Uang Muka' : document.billingLabel || `Uang Muka ${qty(document.billingPercentage)}%`
    summaryRows += `<tr class="dp-billing"><td class="summary-spacer" colspan="5"></td><td class="total-label">${h(label)} :</td><td class="amount">${money(dp)}</td></tr>`
    summaryRows += `<tr class="sisa-billing"><td class="summary-spacer" colspan="5"></td><td class="total-label">Sisa Tagihan :</td><td class="amount">${money(Math.max(0, Math.round((grandTotal - dp) * 100) / 100))}</td></tr>`
  }
  return `${itemsRows.length ? `<tbody>${itemsRows.join('')}</tbody>` : ''}<tbody class="quotation-summary-group">${finalItemRow}${summaryRows}</tbody>`
}

function invoiceRows(document) {
  const items = (document.items || []).filter((item) => String(item.name || '').trim())
  const subtotal = itemSubtotal(items)
  const shipping = Number(document.shippingFee || 0)
  const discount = Number(document.discount || 0)
  const taxable = Number(document.total ?? Math.max(0, subtotal + shipping - discount))
  const vat = Number(document.vatAmount ?? taxable * Number(document.vatRate || 0) / 100)
  const grandTotal = Number(document.grandTotal ?? taxable + vat)
  const settlementInvoice = document.invoicePurpose === 'pelunasan' || document.billingStage === 'pelunasan' || Boolean(document.relatedInvoiceId)
  const hasDownPayment = document.downPaymentAmount !== null && document.downPaymentAmount !== undefined && document.downPaymentAmount !== ''
  const isDp = !settlementInvoice && (document.billingStage === 'dp' || hasDownPayment)
  const summaryLabel = (text) => `${text}:`
  let rows = items.map((item, index) => `<tr>
    <td class="index">${index + 1}</td>
    <td class="description"><div class="item-name">${h(item.name)}</div>${item.specification && item.specification !== 'N/A' ? `<div class="item-specification">${h(item.specification)}</div>` : ''}</td>
    <td class="quantity">${qty(item.quantity)}</td><td class="unit">${h(item.unit)}</td>
    <td class="amount">Rp ${rupiah(item.price)}</td><td class="amount">Rp ${rupiah(lineTotal(item))}</td>
  </tr>`).join('')
  if (shipping > 0 || discount > 0 || vat > 0) {
    rows += `<tr class="summary"><td colspan="4"></td><td class="label">${summaryLabel('Total')}</td><td class="amount">Rp ${rupiah(subtotal)}</td></tr>`
    if (shipping > 0) rows += `<tr class="summary"><td colspan="4"></td><td class="label">${summaryLabel('Ongkir')}</td><td class="amount">Rp ${rupiah(shipping)}</td></tr>`
    if (discount > 0) rows += `<tr class="summary"><td colspan="4"></td><td class="label">${summaryLabel('Diskon')}</td><td class="amount">Rp ${rupiah(discount)}</td></tr><tr class="summary emphasis"><td colspan="4"></td><td class="label">${summaryLabel('Harga Setelah Diskon')}</td><td class="amount">Rp ${rupiah(taxable)}</td></tr>`
    if (vat > 0) rows += `<tr class="summary"><td colspan="4"></td><td class="label">${summaryLabel(`PPN${Number(document.vatRate || 0) > 0 ? ` (${qty(document.vatRate)}%)` : ''}`)}</td><td class="amount">Rp ${rupiah(vat)}</td></tr>`
    rows += `<tr class="summary billing"><td colspan="4"></td><td class="label">${summaryLabel('Grand Total')}</td><td class="amount">Rp ${rupiah(grandTotal)}</td></tr>`
  } else {
    rows += `<tr class="summary billing"><td colspan="4"></td><td class="label">${summaryLabel('Total')}</td><td class="amount">Rp ${rupiah(subtotal)}</td></tr>`
  }
  if (settlementInvoice) {
    const downPayment = Math.min(grandTotal, Math.max(0, Number(document.originalDownPaymentAmount || 0)))
    const settlement = Math.min(grandTotal, Math.max(0, Number(document.downPaymentAmount || 0)))
    rows += `<tr class="summary"><td colspan="4"></td><td class="label settlement-payment-label">${summaryLabel('Pembayaran Uang Muka')}</td><td class="amount settlement-payment-amount">Rp ${rupiah(downPayment)}</td></tr><tr class="summary"><td colspan="4"></td><td class="label settlement-payment-label">${summaryLabel('Pembayaran Pelunasan')}</td><td class="amount settlement-payment-amount">Rp ${rupiah(settlement)}</td></tr>`
  } else if (isDp) {
    const percentage = document.billingStage === 'dp' ? Number(document.billingPercentage || 0) : 100
    const dp = hasDownPayment
      ? Math.min(grandTotal, Math.max(0, Number(document.downPaymentAmount)))
      : Math.round(grandTotal * percentage / 100 * 100) / 100
    const remaining = Math.max(0, Math.round((grandTotal - dp) * 100) / 100)
    const label = document.billingStage === 'dp' ? 'Tagihan Uang Muka' : h(document.billingLabel || 'Tagihan Penuh')
    rows += `<tr class="summary"><td colspan="4"></td><td class="label">${summaryLabel(label)}</td><td class="amount">Rp ${rupiah(dp)}</td></tr><tr class="summary sisa"><td colspan="4"></td><td class="label">${summaryLabel('Sisa Tagihan')}</td><td class="amount">Rp ${rupiah(remaining)}</td></tr>`
  }
  return rows
}

const equipmentPages = (document) => (document.items || []).filter((item) => item.image).map((item) => `<section class="equipment-page"><img src="${h(item.image)}" alt="Gambar alat"></section>`).join('')

function agreementTerms(value, title, className = '') {
  if (!String(value || '').trim()) return ''
  const lines = String(value).split(/\r\n|\r|\n/).map((line) => line.trim().replace(/^-\s*/, '')).filter(Boolean)
  return lines.length ? `<div class="terms${className ? ` ${className}` : ''}"><div class="terms-title">${title}</div>${lines.map((line) => `<div class="term-line">&bull; &nbsp;${h(line)}</div>`).join('')}</div>` : ''
}

export function documentPdf(document, company, fileName = '') {
  document = { ...document, items: normalizeDocumentItems(document.items ?? document.lineItems ?? document.products, 'pdf-item') }
  if (document.type === 'delivery_note') return deliveryNotePdf(document, company, fileName)
  if (document.type === 'goods_receipt') return goodsReceiptPdf(document, company, fileName)
  const invoice = document.type === 'invoice'
  const total = (document.items || []).reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.price || 0), 0) + Number(document.shippingFee || 0) - Number(document.discount || 0)
  const hasAdjustments = Number(document.shippingFee || 0) > 0 || Number(document.discount || 0) > 0 || Number(document.vatAmount || document.pph || 0) > 0 || Number(document.vatRate || document.pphRate || 0) > 0
  const invoiceTerms = String(document.paymentTerms || '').trim()
    ? agreementTerms(document.paymentTerms, 'Keterangan:')
    : `<div class="terms"><div class="terms-title">Keterangan:</div><div class="term-line">&bull; &nbsp;Pembayaran Ditransfer Melalui Bank ${h(company.bank_name)}</div><div class="term-line">&bull; &nbsp;No. Rek : ${h(company.bank_account)} Atas Nama : ${h(String(company.bank_account_name || '').toUpperCase())}</div></div>`
  const body = invoice
    ? `<section class="invoice-page">${companyLetterhead(company, company.logo)}
      <h1>INVOICE</h1>
      <table class="invoice-info"><colgroup><col style="width:14%"><col style="width:1%"><col style="width:30%"><col style="width:4%"><col style="width:14%"><col style="width:1%"><col style="width:36%"></colgroup>
        <tr><td class="label">Kepada</td><td class="colon">:</td><td class="value">${h(document.recipientName)}</td><td class="spacer"></td><td class="right-label">No. Invoice</td><td class="colon">:</td><td class="right-value">${h(document.number)}</td></tr>
        <tr><td class="label">Perusahaan</td><td class="colon">:</td><td class="value">${h(document.companyName)}</td><td class="spacer"></td><td class="right-label">Tanggal Terbit</td><td class="colon">:</td><td class="right-value">${dateLong(document.date)}</td></tr>
        <tr><td class="label">No. PO/QUO</td><td class="colon">:</td><td class="value">${h(document.quotationNumber || '-')}</td><td class="spacer"></td><td class="right-label">Jatuh Tempo</td><td class="colon">:</td><td class="right-value">${dateLong(document.dueDate)}</td></tr>
        <tr><td class="label">Jenis Tagihan</td><td class="colon">:</td><td class="value">${document.invoicePurpose === 'pelunasan' || document.billingStage === 'pelunasan' || document.relatedInvoiceId ? 'Pelunasan' : document.billingStage === 'dp' ? 'Uang Muka' : h(document.billingLabel || 'Tagihan Penuh')}</td><td class="spacer"></td><td class="right-label"></td><td class="colon"></td><td class="right-value"></td></tr>
        <tr class="address"><td class="label">Alamat</td><td class="colon">:</td><td class="value" colspan="5">${h(document.address || '-')}</td></tr>
      </table>
      <table class="items"><colgroup><col style="width:4.5%"><col style="width:33.5%"><col style="width:8%"><col style="width:8%"><col style="width:23%"><col style="width:23%"></colgroup>
        <thead><tr><th>No</th><th>Deskripsi</th><th>Jumlah</th><th>Satuan</th><th>Harga</th><th>Total</th></tr></thead><tbody>${invoiceRows(document)}</tbody></table>
      ${invoiceTerms}
      <div class="invoice-signature-placement"><div class="signatures"><div class="signature"><div>${company.city ? `${h(company.city)}, ` : ''}${dateLong(document.date)}</div><div>Hormat kami,</div><div class="signature-art">${document.includeSignatureStamp ? signImages(company, document) : ''}</div><div class="signatory-name">${h(company.invoice_signatory_name || company.name)}</div><div>Finance</div></div></div></div>
      </section>`
    : `<section class="document-page quotation-document${hasAdjustments ? ' has-adjustments' : ''}">${companyLetterhead(company, company.logo)}
      <h1>QUOTATION</h1>
      <table class="recipient"><colgroup><col style="width:14%"><col style="width:1%"><col style="width:31%"><col style="width:2%"><col style="width:10%"><col style="width:1%"><col style="width:41%"></colgroup>
        <tr><td class="label">Kepada</td><td class="colon">:</td><td class="value">${h(document.recipientName)}</td><td class="spacer"></td><td class="label right-label">Email</td><td class="colon right-colon">:</td><td class="value right-value">${h(document.email)}</td></tr>
        <tr><td class="label">Perusahaan</td><td class="colon">:</td><td class="value">${h(document.companyName)}</td><td class="spacer"></td><td class="label right-label">No Quo</td><td class="colon right-colon">:</td><td class="value right-value">${h(document.number)}</td></tr>
        <tr><td class="label">Tlp / Fax</td><td class="colon">:</td><td class="value">${h(document.phone)}</td><td class="spacer"></td><td class="label right-label">Tanggal</td><td class="colon right-colon">:</td><td class="value right-value">${dateLong(document.date)}</td></tr>
        <tr class="address-row"><td class="label">Alamat</td><td class="colon">:</td><td class="value" colspan="5">${h(document.address)}</td></tr>
      </table>
      <table class="items"><colgroup><col style="width:4.5%"><col style="width:28%"><col style="width:15.5%"><col style="width:6%"><col style="width:6%"><col style="width:20%"><col style="width:20%"></colgroup>
        <thead><tr><th>No</th><th>Nama Alat</th><th>Spesifikasi</th><th colspan="2">Quantity</th><th>Harga</th><th>Total</th></tr></thead>${quoteRows(document)}</table>
      ${agreementTerms(document.workConditions, 'Kondisi Perjanjian Kerja :')}${agreementTerms(document.paymentTerms, 'Cara Pembayaran :', 'payment-terms')}
      <div class="quotation-closing-signature"><p class="closing">Demikian penawaran ini kami sampaikan. Atas kepercayaan dan kerjasamanya yang baik kami ucapkan terimakasih</p>
      <div class="quotation-signature-placement"><div class="signatures"><div class="signature"><div class="signature-title">Hormat kami,</div><div class="signature-art">${signImages(company, document)}</div><div class="signatory-space"></div><div class="signatory-name">${h(company.signatory_name || company.name)}</div></div>
      <div class="signature"><div class="signature-title">Konfirmasi Persetujuan Customer</div><div class="customer-sign-space"></div><div class="customer-signatory-line">(..................................)</div><div class="signature-note">Note : Mohon ditanda tangan, stempel / Email jika disetujui atau kirim PO.</div></div></div></div></div>
      </section>${equipmentPages(document)}`

  const pdfTitle = fileName || `${document.number}.pdf`
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">${cssDocument(invoice ? invoiceCss : quotationCss, company.address, !invoice)}<title>${h(pdfTitle)}</title></head><body>${body}</body></html>`
}

function logisticsItemRows(items, withSpecification = false) {
  return (items || []).map((item, index) => `<tr><td class="index">${index + 1}</td><td>${h(item.name)}</td>${withSpecification ? `<td>${h(item.specification || '')}</td>` : ''}<td class="quantity">${qty(item.quantity)} ${h(item.unit || '')}</td>${withSpecification ? `<td>${h(item.note || '')}</td>` : ''}</tr>`).join('')
}

export function deliveryNotePdf(document, company, fileName = '') {
  const rows = logisticsItemRows(document.items)
  const body = `<section class="delivery-note-page">${companyLetterhead(company, company.logo)}
    <h1>SURAT JALAN</h1>
    <table class="delivery-details"><colgroup><col style="width:14%"><col style="width:1%"><col style="width:31%"><col style="width:2%"><col style="width:10%"><col style="width:1%"><col style="width:41%"></colgroup><tr><th>No. Invoice</th><td>:</td><td>${h(document.sourceInvoiceNumber || '-')}</td><td class="details-gutter"></td><th>Tanggal</th><td>:</td><td>${dateLong(document.date)}</td></tr><tr><th>Nama Perusahaan</th><td>:</td><td>${h(document.companyName || document.recipientName || '')}</td><td class="details-gutter"></td><th>No. Surat Jalan</th><td>:</td><td>${h(document.number || '-')}</td></tr><tr><th>Alamat</th><td>:</td><td colspan="5">${h(document.address || '')}</td></tr></table>
    <p class="delivery-items-intro">Bersama ini kami mengirimkan barang sebagai berikut:</p>
    <table class="delivery-items"><thead><tr><th>No.</th><th>Nama Alat / Barang</th><th>Jumlah</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="delivery-closing">Demikian Surat Jalan ini dibuat sebagai bukti pengiriman barang.</p>
    <div class="delivery-signature"><div>${dateLong(document.date)}</div><div>Hormat kami,</div><div class="delivery-signature-art">${signImages(company, document)}</div><div class="signatory-name">${h(company.signatory_name || company.name)}</div></div>
  </section>`
  const css = `@page { size: A4; margin: 15mm 0 20mm; } * { box-sizing:border-box; } body { margin:0; color:#111; font:10.5pt Arial,Helvetica,sans-serif; } .delivery-note-page { width:180mm; min-height:${quotationPdfLayout.PAGE_CONTENT_HEIGHT_MM}mm; margin:0 15mm; display:flex; flex-direction:column; } h1 { margin:0 0 5mm; text-align:center; font-size:14pt; } p { line-height:1.35; } .delivery-details { width:100%; margin:0 0 5mm; border-collapse:collapse; table-layout:fixed; } .delivery-details th,.delivery-details td { padding:2mm 1mm; text-align:left; vertical-align:top; font-weight:400; } .delivery-details th { white-space:nowrap; } .delivery-details td:nth-child(2),.delivery-details td:nth-child(6) { text-align:center; } .delivery-details td:nth-child(3),.delivery-details td:nth-child(7) { border-bottom:.7px solid #222; } .delivery-details .details-gutter { padding:0; } .delivery-details th:nth-child(5) { padding-left:0; padding-right:1mm; text-align:right; } .delivery-items-intro { margin:0 0 3mm; } .delivery-items { width:100%; border-collapse:collapse; table-layout:fixed; } .delivery-items th,.delivery-items td { border:.7px solid #111; padding:2mm; } .delivery-items th { background:#ffc000; text-align:center; } .delivery-items td { text-align:center; } .delivery-items th:first-child,.delivery-items td:first-child { width:7%; text-align:center; } .delivery-items th:last-child,.delivery-items td:last-child { width:23%; text-align:center; } .delivery-items tr { break-inside:avoid; page-break-inside:avoid; } .delivery-closing { margin:3mm 0 0; } .delivery-signature { width:73mm; margin:7mm 0 0 auto; text-align:center; line-height:1.35; break-inside:avoid; page-break-inside:avoid; } .delivery-signature-art { height:25mm; position:relative; margin:1mm auto 0; } .delivery-signature-art .signature-stamp-image { max-height:28mm; max-width:65mm; } .delivery-signature .signatory-name { display:inline-block; margin-top:0; font-weight:700; text-decoration:underline; text-underline-offset:1mm; }`
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">${cssDocument(css, company.address)}<title>${h(fileName || `${document.number}.pdf`)}</title></head><body>${body}</body></html>`
}

export function goodsReceiptPdf(document, company, fileName = '') {
  const rows = (document.items || []).map((item, index) => `<tr><td>${index + 1}</td><td>${h(item.name)}</td><td>${h(item.specification || '')}</td><td>${qty(item.quantity)} ${h(item.unit || '')}</td><td>${h(item.note || '')}</td></tr>`)
  const body = `<section class="goods-receipt-page">${companyLetterhead(company, company.logo)}<h1>TANDA TERIMA</h1>
    <table class="goods-receipt-details"><colgroup><col style="width:14%"><col style="width:1%"><col style="width:31%"><col style="width:2%"><col style="width:10%"><col style="width:1%"><col style="width:41%"></colgroup><tr><th>No. Surat Jalan</th><td>:</td><td>${h(document.sourceDeliveryNoteNumber || '-')}</td><td class="details-gutter"></td><th>Tanggal</th><td>:</td><td>${dateLong(document.date)}</td></tr><tr><th>Nama Perusahaan</th><td>:</td><td>${h(document.companyName || '')}</td><td class="details-gutter"></td><th>No. Tanda Terima</th><td>:</td><td>${h(document.number || '-')}</td></tr><tr><th>Alamat</th><td>:</td><td colspan="5">${h(document.address || '')}</td></tr></table>
    <table class="goods-receipt-items"><thead><tr><th>No.</th><th>Nama</th><th>Spesifikasi</th><th>Jumlah</th><th>Keterangan</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <p class="goods-receipt-instruction">Mohon periksa kesesuaian barang dan jumlahnya. Jika sudah sesuai, mohon tanda tangan pada kolom penerima.</p>
    <div class="goods-receipt-signatures"><section><strong>Diterima oleh</strong><div><b>Tanda Tangan :</b><span></span></div><div><b>Nama :</b><span></span></div><div><b>Perusahaan :</b><span></span></div></section><section class="goods-receipt-note"><strong>Catatan :</strong><div>${h(document.note || '')}</div></section><section><strong>Diserahkan oleh</strong><div><b>Tanda Tangan :</b><span></span></div><div><b>Nama :</b><span></span></div><div><b>Perusahaan :</b><span></span></div></section></div>
  </section>`
  const css = `@page { size:A4; margin:15mm 0 20mm; } * { box-sizing:border-box; } body { margin:0; color:#111; font:10.5pt Arial,Helvetica,sans-serif; } .goods-receipt-page { width:180mm; min-height:${quotationPdfLayout.PAGE_CONTENT_HEIGHT_MM}mm; margin:0 15mm; } h1 { margin:0 0 5mm; text-align:center; font-size:14pt; } .goods-receipt-details { width:100%; margin-bottom:5mm; border-collapse:collapse; table-layout:fixed; } .goods-receipt-details th,.goods-receipt-details td { padding:2mm 1mm; text-align:left; vertical-align:top; } .goods-receipt-details th { white-space:nowrap; font-weight:400; } .goods-receipt-details td:nth-child(2),.goods-receipt-details td:nth-child(6) { text-align:center; } .goods-receipt-details td:nth-child(3),.goods-receipt-details td:nth-child(7) { border-bottom:.7px solid #222; } .goods-receipt-details .details-gutter { padding:0; } .goods-receipt-details th:nth-child(5) { padding-left:0; padding-right:1mm; text-align:right; } .goods-receipt-details tr:first-child td:nth-child(3),.goods-receipt-details tr:first-child td:last-child { border-bottom:.7px solid #222; } .goods-receipt-items { width:100%; border-collapse:collapse; table-layout:fixed; font-size:10pt; } .goods-receipt-items th,.goods-receipt-items td { border:.7px solid #111; padding:1.7mm 1.2mm; vertical-align:middle; overflow-wrap:anywhere; } .goods-receipt-items th { background:#ffc000; text-align:center; } .goods-receipt-items td { text-align:center; } .goods-receipt-items th:first-child { width:5%; } .goods-receipt-items th:nth-child(2) { width:28%; } .goods-receipt-items th:nth-child(3) { width:28%; } .goods-receipt-items th:nth-child(4) { width:9%; } .goods-receipt-items th:last-child { width:30%; } .goods-receipt-items td:first-child { text-align:center; } .goods-receipt-items td:nth-child(4) { text-align:center; } .goods-receipt-items tbody tr { break-inside:avoid; page-break-inside:avoid; } .goods-receipt-instruction { margin:3mm 0 0; line-height:1.35; } .goods-receipt-signatures { display:grid; grid-template-columns:1fr .55fr 1fr; gap:5mm; margin-top:3mm; } .goods-receipt-signatures section { min-height:45mm; border:.7px solid #111; } .goods-receipt-signatures section > strong { display:block; padding:1.5mm 2mm; border-bottom:.7px solid #111; text-align:center; } .goods-receipt-signatures section > div { display:flex; align-items:end; gap:2mm; padding:4mm 2mm 1mm; min-height:10mm; } .goods-receipt-signatures section > div > b { font-weight:400; } .goods-receipt-signatures section > div span { flex:1; border-bottom:.7px solid #222; height:6mm; } .goods-receipt-note > div { min-height:39mm; }`
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">${cssDocument(css, company.address)}<title>${h(fileName || `${document.number}.pdf`)}</title></head><body>${body}</body></html>`
}

const words = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas']
function spellNumber(value) {
  const number = Math.floor(Number(value) || 0)
  if (number < 12) return words[number]
  if (number < 20) return `${spellNumber(number - 10)} belas`
  if (number < 100) return `${spellNumber(Math.floor(number / 10))} puluh${number % 10 ? ` ${spellNumber(number % 10)}` : ''}`
  if (number < 200) return `seratus${number > 100 ? ` ${spellNumber(number - 100)}` : ''}`
  if (number < 1000) return `${spellNumber(Math.floor(number / 100))} ratus${number % 100 ? ` ${spellNumber(number % 100)}` : ''}`
  if (number < 2000) return `seribu${number > 1000 ? ` ${spellNumber(number - 1000)}` : ''}`
  if (number < 1000000) return `${spellNumber(Math.floor(number / 1000))} ribu${number % 1000 ? ` ${spellNumber(number % 1000)}` : ''}`
  if (number < 1000000000) return `${spellNumber(Math.floor(number / 1000000))} juta${number % 1000000 ? ` ${spellNumber(number % 1000000)}` : ''}`
  if (number < 1000000000000) return `${spellNumber(Math.floor(number / 1000000000))} miliar${number % 1000000000 ? ` ${spellNumber(number % 1000000000)}` : ''}`
  return `${spellNumber(Math.floor(number / 1000000000000))} triliun${number % 1000000000000 ? ` ${spellNumber(number % 1000000000000)}` : ''}`
}

export const amountInWords = (amount) => {
  const cents = Math.round(Math.abs(Number(amount) || 0) * 100)
  const rupiahAmount = Math.floor(cents / 100)
  const sen = cents % 100
  let result = spellNumber(rupiahAmount)
  if (sen > 0) result += ` koma ${spellNumber(sen)} sen`
  return `${result.charAt(0).toUpperCase()}${result.slice(1)} rupiah`
}

export function paymentPurpose(invoice) {
  if (!invoice) return 'Pilih invoice terlebih dahulu.'
  const settlementInvoice = invoice.invoicePurpose === 'pelunasan' || invoice.billingStage === 'pelunasan' || Boolean(invoice.relatedInvoiceId)
  const stage = settlementInvoice
    ? 'Pembayaran Pelunasan Alat/Barang'
    : invoice.billingStage === 'dp'
    ? 'Pembayaran Uang Muka Alat/Barang'
      : invoice.billingStage === 'penuh'
        ? 'Pembayaran Penuh Barang/Jasa'
        : 'Pembayaran Invoice'
  return `${stage} No. ${invoice.number}`
}

function receiptStatement(receipt, company) {
  const date = dateLong(receipt.date)
  if (receipt.method === 'tunai') return `Telah diterima secara tunai oleh ${h(companyStatementName(company.name))} pada tanggal ${date}.`
  if (receipt.method === 'transfer') return `Pembayaran telah diterima melalui transfer ${h(company.bank_name)} No. Rek ${h(company.bank_account)} a.n. ${h(String(company.bank_account_name || '').toUpperCase())}.`
  return `Pembayaran telah diterima pada tanggal ${date}.`
}

function companyStatementName(value) {
  const name = String(value || '')
  const match = name.match(/^PT[.\s]+(.+)$/i)
  if (!match) return companyName(name).replace(/Megatama/gi, 'Mega Tama')
  const readable = match[1].replace(/Megatama/gi, 'Mega Tama').toLocaleLowerCase('id-ID').replace(/(^|\s)\S/g, (letter) => letter.toLocaleUpperCase('id-ID'))
  return `PT ${readable}`
}

export function receiptPdf(receipt, invoice, company, fileName = '') {
  const body = `<section class="receipt-page">${companyLetterhead(company, company.logo)}
    <h1>KWITANSI</h1>
    <table class="receipt-details">
      <tr><td class="label">Nomor Kwitansi</td><td class="colon">:</td><td class="value">${h(receipt.number)}</td></tr>
      <tr><td class="label">Telah Terima Dari</td><td class="colon">:</td><td class="value">${h(receipt.receivedFrom || invoice.companyName)}</td></tr>
      <tr><td class="label">Uang Sejumlah</td><td class="colon">:</td><td class="value words">${h(receipt.amountWords || amountInWords(receipt.amount))}</td></tr>
      <tr><td class="label">Untuk Pembayaran</td><td class="colon">:</td><td class="value">${h(String(receipt.description || paymentPurpose(invoice)).replace(/Pembayaran Penuh Alat\/Barang/g, "Pembayaran Penuh Barang/Jasa"))}</td></tr>
    </table>
    <div class="bank-details"><div>${receiptStatement(receipt, company)}</div></div>
    <div class="amount"><div class="amount-band"></div><table><tr><td class="currency">Rp.</td><td class="number">${rupiah(receipt.amount)}</td></tr></table></div>
    <div class="signatures"><div class="signature"><div>${company.city ? `${h(company.city)}, ` : ''}${dateLong(receipt.date)}</div><div>Hormat kami,</div><div class="signature-art"></div><div class="signatory-name">${h(company.invoice_signatory_name || company.name)}</div><div>Finance</div></div></div>
    </section>`
  const pdfTitle = fileName || `${receipt.number}.pdf`
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">${cssDocument(receiptCss, company.address)}<title>${h(pdfTitle)}</title></head><body>${body}</body></html>`
}

async function compactPdfImage(value, maxDimension, quality) {
  if (typeof value !== 'string' || !value.startsWith('data:image/')) return value
  let blob
  try { blob = await (await fetch(value)).blob() } catch { return value }
  let source
  let releaseSource = () => {}
  try {
    source = await createImageBitmap(blob)
    releaseSource = () => source.close()
  } catch {
    try {
      const objectUrl = URL.createObjectURL(blob)
      source = await new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = reject
        image.src = objectUrl
      })
      releaseSource = () => URL.revokeObjectURL(objectUrl)
    } catch { return value }
  }
  const scale = Math.min(1, maxDimension / Math.max(source.width, source.height))
  if (scale === 1 && blob.size < 40_000) { releaseSource(); return value }
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * scale))
  canvas.height = Math.max(1, Math.round(source.height * scale))
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height)
  releaseSource()
  const compressed = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
  if (!compressed || (scale === 1 && compressed.size >= blob.size)) return value
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => resolve(value)
    reader.readAsDataURL(compressed)
  })
}

async function compactPdfPayload(payload, maxDimension, quality) {
  const copy = JSON.parse(JSON.stringify(payload))
  const imageCache = new Map()
  const visit = async (value) => {
    if (typeof value === 'string' && value.startsWith('data:image/')) {
      if (!imageCache.has(value)) imageCache.set(value, compactPdfImage(value, maxDimension, quality))
      return imageCache.get(value)
    }
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) value[index] = await visit(value[index])
      return value
    }
    if (value && typeof value === 'object') {
      for (const key of Object.keys(value)) value[key] = await visit(value[key])
    }
    return value
  }
  return visit(copy)
}

async function renderPdf(payload, fileName) {
  const { supabase } = await import('./supabase.js')
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Silakan masuk kembali untuk membuat PDF.')
  let preparedPayload = { ...payload, fileName }
  let requestBody = ''
  for (const [maxDimension, quality] of [[1200, 0.72], [960, 0.58], [760, 0.46], [600, 0.36]]) {
    preparedPayload = await compactPdfPayload(preparedPayload, maxDimension, quality)
    requestBody = JSON.stringify(preparedPayload)
    if (new TextEncoder().encode(requestBody).byteLength <= 3_500_000) break
  }
  if (new TextEncoder().encode(requestBody).byteLength > 3_500_000) {
    throw new Error('Ukuran data dokumen melebihi batas PDF Vercel.')
  }
  const response = await fetch('/api/render-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: requestBody,
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) {
    const result = await response.json().catch(() => null)
    throw new Error(result?.error || 'PDF gagal dibuat.')
  }
  const file = await response.blob()
  if (await file.slice(0, 5).text() !== '%PDF-') {
    throw new Error('Server tidak mengirim file PDF yang valid. Coba lagi setelah aplikasi berhasil di-deploy ke Vercel.')
  }
  return file
}

export async function previewPdf(payload, fileName) {
  const file = await renderPdf(payload, fileName)
  return URL.createObjectURL(file)
}

export async function downloadPdf(payload, fileName) {
  const file = await renderPdf(payload, fileName)
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.hidden = true
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
