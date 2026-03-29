import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import Tesseract from 'tesseract.js';

// Configure PDF.js worker
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

export async function parseFile(file: File, onProgress?: (msg: string) => void): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    onProgress?.('Lecture du fichier Excel...');
    return parseExcel(file);
  } else if (ext === 'pdf') {
    onProgress?.('Extraction du texte PDF...');
    return parsePDF(file, onProgress);
  } else {
    throw new Error('Format de fichier non supporté. Veuillez utiliser PDF ou Excel.');
  }
}

async function parseExcel(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target?.result, { type: 'binary' });
        let fullCsv = '';
        for (const sheetName of wb.SheetNames) {
          const sheet = wb.Sheets[sheetName];
          fullCsv += `\n--- Feuille: ${sheetName} ---\n`;
          fullCsv += XLSX.utils.sheet_to_csv(sheet);
        }
        resolve(fullCsv);
      } catch (err) {
        reject(new Error('Erreur lors de la lecture du fichier Excel.'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier.'));
    reader.readAsBinaryString(file);
  });
}

async function parsePDF(file: File, onProgress?: (msg: string) => void): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';
  
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item: any) => item.str).join(' ');
    fullText += pageText + '\n';
  }

  // If text is too short on average per page, it might be a scanned PDF. Trigger OCR.
  if (fullText.trim().length < pdf.numPages * 100) {
    onProgress?.("Texte insuffisant ou document scanné. Démarrage de l'OCR (Scan)...");
    fullText = await performOCR(pdf, onProgress);
  }

  return fullText;
}

async function performOCR(pdf: pdfjsLib.PDFDocumentProxy, onProgress?: (msg: string) => void): Promise<string> {
  let fullText = '';
  
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress?.(`OCR Page ${i}/${pdf.numPages}...`);
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2.0 }); // Higher scale for better OCR
    
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) continue;
    
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    
    await page.render({ canvasContext: context, viewport: viewport }).promise;
    
    const { data: { text } } = await Tesseract.recognize(canvas, 'fra', {
      logger: m => {
        if (m.status === 'recognizing text') {
          onProgress?.(`OCR Page ${i}/${pdf.numPages} (${Math.round(m.progress * 100)}%)`);
        }
      }
    });
    
    fullText += text + '\n';
  }
  
  return fullText;
}
