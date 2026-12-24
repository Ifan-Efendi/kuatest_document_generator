import puppeteer from 'puppeteer-core'
import { documentPdf, quotationPdfLayout, receiptPdf } from './pdfTemplates.js'

export const maxPdfRequestBytes = 3_500_000

export function pdfPayloadHtml(payload) {
  const company = payload?.company
  if (!company) return null

  if (payload.kind === 'receipt') {
    return payload.receipt && payload.invoice
      ? receiptPdf(payload.receipt, payload.invoice, company, payload.fileName)
      : null
  }

  return ['quotation', 'invoice', 'delivery_note', 'goods_receipt'].includes(payload.document?.type)
    ? documentPdf(payload.document, company, payload.fileName)
    : null
}

export async function measureQuotationFlow(page) {
  return page.evaluate((layout) => {
    const quotationDocument = document.querySelector('.quotation-document')
    const documentPage = quotationDocument || document.querySelector('.invoice-page')
    if (!documentPage) return { measured: false, itemRows: [], summaryHeightPt: 0, signatureHeightPt: 0 }

    const pxToPt = 1 / layout.CSS_PIXELS_PER_PT
    const rows = Array.from(documentPage.querySelectorAll('.items tbody tr'))
    const summaryGroup = documentPage.querySelector('.items .quotation-summary-group')
    const signature = documentPage.querySelector('.quotation-signature-placement, .invoice-signature-placement')
    const closingSignatureGroup = quotationDocument
      ? quotationDocument.querySelector('.quotation-closing-signature')
      : null
    const closing = documentPage.querySelector('.closing')
    const contentHeightPt = quotationDocument ? layout.PAGE_CONTENT_HEIGHT_PT : layout.INVOICE_CONTENT_HEIGHT_PT
    const rectHeightPt = (element) => element ? element.getBoundingClientRect().height * pxToPt : 0
    const signatureFlowGroup = closingSignatureGroup || signature
    const getSignatureBottomPt = () => signatureFlowGroup
      ? (signatureFlowGroup.getBoundingClientRect().bottom - documentPage.getBoundingClientRect().top) * pxToPt
      : null
    let signatureBottomPt = getSignatureBottomPt()
    let signatureCompactionLevel = 0
    while (quotationDocument && signatureBottomPt !== null
      && signatureBottomPt > contentHeightPt
      && signatureCompactionLevel < layout.SIGNATURE_COMPACTION_LEVELS.length) {
      signatureCompactionLevel += 1
      const compactClass = `quotation-compact-level-${signatureCompactionLevel}`
      quotationDocument.classList.add(compactClass)
      signature.classList.add(compactClass)
      signatureBottomPt = getSignatureBottomPt()
    }
    const closingToSignatureGapPt = closing && signature
      ? (signature.getBoundingClientRect().top - closing.getBoundingClientRect().bottom) * pxToPt
      : null

    const signatureFitsOnFirstPage = signatureBottomPt !== null
      && signatureBottomPt <= contentHeightPt
    if (signatureFitsOnFirstPage && closingSignatureGroup) {
      closingSignatureGroup.classList.add('keep-closing-signature-on-current-page')
    }

    return {
      measured: true,
      itemRows: rows.map((row, index) => ({
        index: index + 1,
        heightPt: rectHeightPt(row),
        fitsOnFreshPage: rectHeightPt(row) <= contentHeightPt,
        isSummary: row.closest('.quotation-summary-group') !== null,
      })),
      summaryHeightPt: rectHeightPt(summaryGroup),
      signatureHeightPt: Math.max(rectHeightPt(signature), layout.SIGNATURE_BLOCK_HEIGHT_PT),
      signatureFitsOnFreshPage: Math.max(rectHeightPt(signature), layout.SIGNATURE_BLOCK_HEIGHT_PT) <= contentHeightPt,
      signatureBottomPt,
      signatureFitsOnFirstPage,
      signatureCompactionLevel,
      closingToSignatureGapPt,
      closingSignatureHeightPt: rectHeightPt(closingSignatureGroup),
      contentBottomPt: layout.CONTENT_BOTTOM_PT,
    }
  }, quotationPdfLayout)
}

export async function renderPdfPayload(payload, launchOptions) {
  const html = pdfPayloadHtml(payload)
  if (!html) throw new Error('Data dokumen tidak lengkap.')

  const browser = await puppeteer.launch({
    ...launchOptions,
    args: await puppeteer.defaultArgs({ args: launchOptions.args || [], headless: launchOptions.headless || 'shell' }),
    defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1 },
  })

  try {
    const page = await browser.newPage()
    page.setDefaultNavigationTimeout(15_000)
    const isQuotation = ['quotation', 'delivery_note'].includes(payload.document?.type)
    const isDocument = ['quotation', 'invoice', 'delivery_note', 'goods_receipt'].includes(payload.document?.type)
    await page.setJavaScriptEnabled(isDocument)
    await page.setRequestInterception(true)
    page.on('request', (outgoing) => {
      const url = outgoing.url()
      if (url.startsWith('data:') || url === 'about:blank') outgoing.continue()
      else outgoing.abort()
    })

    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 15_000 })
    await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete), { timeout: 5_000 }).catch(() => {})
    if (isDocument) {
      await page.emulateMediaType('print')
      await measureQuotationFlow(page)
    }
    return await page.pdf({
      format: 'A4',
      margin: {
        top: `${quotationPdfLayout.PAGE_TOP_MARGIN_MM}mm`, right: `${quotationPdfLayout.PAGE_SIDE_MARGIN_MM}mm`,
        bottom: isQuotation ? `${quotationPdfLayout.CONTENT_BOTTOM_MARGIN_MM}mm` : '20mm',
        left: `${quotationPdfLayout.PAGE_SIDE_MARGIN_MM}mm`,
      },
      printBackground: true,
    })
  } finally {
    await browser.close().catch(() => {})
  }
}

export function sanitizePdfFileName(value) {
  return String(value || 'dokumen.pdf').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 140)
}
