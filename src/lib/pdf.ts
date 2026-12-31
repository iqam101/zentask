import { native, saveInApp } from './native';

// PDF export of the on-screen document. html2pdf is loaded on demand (it's large).
const options = (filename: string) => ({
  margin: 0,
  filename,
  image: { type: 'jpeg', quality: 0.95 },
  html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 794 },
  jsPDF: { unit: 'px', format: [794, 1123], orientation: 'portrait', hotfixes: ['px_scaling'] },
  pagebreak: { mode: ['css', 'legacy'] },
});

async function lib() {
  return (await import('html2pdf.js')).default;
}

export async function downloadPdf(el: HTMLElement, filename: string) {
  if (native) {
    await saveInApp(await pdfBlob(el, filename), filename);
    return;
  }
  const html2pdf = await lib();
  await html2pdf().set(options(filename)).from(el).save();
}

/** The rendered PDF as a file, for saving to Google Drive. */
export async function pdfBlob(el: HTMLElement, filename: string): Promise<Blob> {
  const html2pdf = await lib();
  return html2pdf().set(options(filename)).from(el).outputPdf('blob');
}

/** Base64 (no data: prefix) of the rendered PDF, for email attachments. */
export async function pdfBase64(el: HTMLElement, filename: string): Promise<string> {
  const html2pdf = await lib();
  const uri: string = await html2pdf().set(options(filename)).from(el).outputPdf('datauristring');
  return uri.slice(uri.indexOf(',') + 1);
}
