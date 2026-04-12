import { readFile } from '@tauri-apps/plugin-fs';
import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import ExcelJS from 'exceljs';

// Setup pdf.js worker using absolute HTTPS path, as protocol-relative // fails in Tauri custom protocols
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;

export const extractTextFromPdf = async (buffer: Uint8Array): Promise<string> => {
    const loadingTask = pdfjsLib.getDocument(buffer);
    const pdf = await loadingTask.promise;
    let fullText = '';
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map((item: any) => item.str).join(' ');
        fullText += pageText + '\n\n';
    }
    return fullText.trim();
};

export const extractTextFromDocx = async (buffer: Uint8Array): Promise<string> => {
    // ArrayBuffer is required by Mammoth. Uint8Array.buffer provides the underlying ArrayBuffer.
    const result = await mammoth.extractRawText({ arrayBuffer: buffer.buffer });
    return result.value.trim();
};

export const extractTextFromXlsx = async (buffer: Uint8Array): Promise<string> => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const chunks: string[] = [];
    workbook.eachSheet(sheet => {
        chunks.push(`--- Sheet: ${sheet.name} ---`);
        sheet.eachRow((row, rowNumber) => {
            const rowText = row.values
                .map(v => (typeof v === 'object' && v && 'text' in v ? (v as any).text : v))
                .filter(v => v !== null && v !== undefined && String(v).trim() !== '')
                .map(v => String(v).trim())
                .join(' | ');
            if (rowText) chunks.push(`Row ${rowNumber}: ${rowText}`);
        });
    });
    return chunks.join('\n');
};

import { invoke } from '@tauri-apps/api/core';

export const extractTextFromFilePath = async (filePath: string): Promise<string | null> => {
    try {
        const lower = filePath.toLowerCase();
        
        if (lower.endsWith('.pdf')) {
            // PDF: use the local Python sidecar for lossless MD extraction
            const resultJson = await invoke<string>('extract_pdf_sidecar', { pdfPath: filePath });
            try {
                const data = JSON.parse(resultJson);
                if (!data.success) {
                    throw new Error(data.error || "Unknown sidecar error");
                }
                
                let fullText = '';
                for (const p of data.pages) {
                    fullText += `\n\n[==== PAGE ${p.page} ====]\n\n` + p.text;
                }
                return fullText.trim();
            } catch (je) {
                console.error("Sidecar JSON Parse Error", je, resultJson);
                throw new Error("Failed to parse sidecar output: " + String(je));
            }
        } 
        
        // Other formats still run local in-memory
        const data = await readFile(filePath);
        if (lower.endsWith('.docx')) {
            return await extractTextFromDocx(data);
        } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
            return await extractTextFromXlsx(data);
        } else if (lower.endsWith('.txt') || lower.endsWith('.md')) {
            const decoder = new TextDecoder('utf-8');
            return decoder.decode(data);
        }
        return null; // Not supported
    } catch (e: any) {
        console.error("Failed to extract text from:", filePath, e);
        throw e;
    }
};
