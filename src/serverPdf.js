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

  return ['quotation', 'invoice'].includes(payload.document?.type)
    ? documentPdf(payload.document, company, payload.fileName)
    : null
}

export async function measureQuotationSignaturePlacement(page) {
  return page.evaluate((layout) => {
    const closing = document.querySelector('.quotation-document .closing')
    const placement = document.querySelector('.quotation-document .quotation-signature-placement')
    const documentPage = document.querySelector('.quotation-document')
    if (!closing || !placement || !documentPage) return { fits: true, measured: false }

    const pxToPt = 1 / layout.CSS_PIXELS_PER_PT
    const documentTop = documentPage.getBoundingClientRect().top + window.scrollY
    const closingBottomPx = closing.getBoundingClientRect().bottom + window.scrollY - documentTop
    const placementRect = placement.getBoundingClientRect()
    const placementTopPx = placementRect.top + window.scrollY - documentTop
    const placementHeightPx = Math.max(placementRect.height, layout.SIGNATURE_BLOCK_HEIGHT_PT * layout.CSS_PIXELS_PER_PT)
    const bodyTopPt = layout.PAGE_TOP_MARGIN_MM * layout.POINTS_PER_CM / 10
    const pageContentHeightPt = layout.PAGE_CONTENT_HEIGHT_PT
    const flowTopPt = placementTopPx * pxToPt
    const pageOffsetPt = ((flowTopPt % pageContentHeightPt) + pageContentHeightPt) % pageContentHeightPt
    const signatureTopOnPagePt = bodyTopPt + pageOffsetPt
    const signatureHeightPt = placementHeightPx * pxToPt
    const signatureBottomOnPagePt = signatureTopOnPagePt + signatureHeightPt
    const closingBottomPt = closingBottomPx * pxToPt
    return {
      fits: signatureBottomOnPagePt <= layout.SIGNATURE_MAX_BOTTOM_PT,
      measured: true,
      closingToSignatureGapPt: flowTopPt - closingBottomPt,
      signatureHeightPt,
      signatureTopOnPagePt,
      signatureBottomOnPagePt,
      pageIndex: Math.floor(flowTopPt / pageContentHeightPt),
    }
  }, quotationPdfLayout)
}

export async function applyQuotationSignaturePagination(page) {
  const measurement = await measureQuotationSignaturePlacement(page)
  if (!measurement.fits) {
    await page.evaluate(() => document.querySelector('.quotation-signature-placement')?.classList.add('signature-next-page'))
  }
  return measurement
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
    const isQuotation = payload.document?.type === 'quotation'
    await page.setJavaScriptEnabled(isQuotation)
    await page.setRequestInterception(true)
    page.on('request', (outgoing) => {
      const url = outgoing.url()
      if (url.startsWith('data:') || url === 'about:blank') outgoing.continue()
      else outgoing.abort()
    })

    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 15_000 })
    await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete), { timeout: 5_000 }).catch(() => {})
    if (isQuotation) await applyQuotationSignaturePagination(page)
    return await page.pdf({
      format: 'A4',
      margin: {
        top: `${quotationPdfLayout.PAGE_TOP_MARGIN_MM}mm`, right: `${quotationPdfLayout.PAGE_SIDE_MARGIN_MM}mm`,
        bottom: isQuotation ? `${quotationPdfLayout.PAGE_BOTTOM_MARGIN_MM}mm` : '20mm',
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
