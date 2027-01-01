import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
// @ts-expect-error pdfjs-dist does not publish TypeScript declarations for the worker module
import * as pdfjsWorker from "pdfjs-dist/legacy/build/pdf.worker.mjs";

export interface ExtractedPdfSyllabus {
	fileName: string;
	fileSize: number;
	pageCount: number;
	text: string;
	wordCount: number;
	extractedAt: string;
}

export function formatFileSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) {
		return "0 B";
	}
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function countWords(text: string): number {
	const trimmed = text.trim();
	if (!trimmed) {
		return 0;
	}
	return trimmed.split(/\s+/).length;
}

export function isLikelyImageOnlyText(text: string): boolean {
	const alnum = text.replace(/[^a-zA-Z0-9\u00C0-\u024F\u0400-\u04FF]/g, "");
	return alnum.length < 20;
}

function hasPdfSignature(bytes: Uint8Array): boolean {
	if (bytes.length < 5) {
		return false;
	}
	// Look for %PDF- within the first 1024 bytes (some PDFs have leading whitespace/BOM)
	const limit = Math.min(bytes.length - 4, 1024);
	for (let i = 0; i <= limit; i += 1) {
		if (
			bytes[i] === 0x25 && // %
			bytes[i + 1] === 0x50 && // P
			bytes[i + 2] === 0x44 && // D
			bytes[i + 3] === 0x46 && // F
			bytes[i + 4] === 0x2d // -
		) {
			return true;
		}
	}
	return false;
}

function ensureInProcessPdfWorker(): void {
	const globalObj = globalThis as unknown as { pdfjsWorker?: unknown };
	if (!globalObj.pdfjsWorker) {
		globalObj.pdfjsWorker = pdfjsWorker;
	}
}

export async function extractTextFromPdfBuffer(
	buffer: ArrayBuffer,
	fileName: string,
	fileSize: number,
	onProgress?: (currentPage: number, totalPages: number) => void
): Promise<ExtractedPdfSyllabus> {
	if (!buffer || buffer.byteLength === 0) {
		throw new Error(
			"The selected PDF file is empty (0 bytes). Please choose a valid syllabus PDF."
		);
	}

	const bytes = new Uint8Array(buffer);
	if (!hasPdfSignature(bytes)) {
		throw new Error(
			`"${fileName}" does not appear to be a valid PDF file. Please select a valid .pdf document.`
		);
	}

	ensureInProcessPdfWorker();

	let loadingTask: ReturnType<typeof getDocument> | null = null;
	let pdfDoc: Awaited<ReturnType<typeof getDocument>["promise"]> | null = null;
	try {
		loadingTask = getDocument({
			data: bytes,
			useSystemFonts: true,
			disableFontFace: true,
		});
		pdfDoc = await loadingTask.promise;

		const totalPages = pdfDoc.numPages;
		if (totalPages <= 0) {
			throw new Error("The selected PDF contains no pages.");
		}

		const pageTexts: string[] = [];
		for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
			onProgress?.(pageNum, totalPages);
			const page = await pdfDoc.getPage(pageNum);
			const content = await page.getTextContent();

			const lines: string[] = [];
			let currentLine = "";
			for (const item of content.items) {
				if (
					item &&
					typeof item === "object" &&
					"str" in item &&
					typeof item.str === "string"
				) {
					const chunk = item.str;
					if (currentLine && chunk && !currentLine.endsWith(" ") && !chunk.startsWith(" ")) {
						currentLine += " ";
					}
					currentLine += chunk;
					if ("hasEOL" in item && item.hasEOL) {
						if (currentLine.trim()) {
							lines.push(currentLine.trim());
						}
						currentLine = "";
					}
				}
			}
			if (currentLine.trim()) {
				lines.push(currentLine.trim());
			}

			const pageText = lines.join("\n").trim();
			if (pageText) {
				pageTexts.push(`--- Page ${pageNum} ---\n${pageText}`);
			}
		}

		const combinedText = pageTexts.join("\n\n").trim();
		if (!combinedText || isLikelyImageOnlyText(combinedText)) {
			throw new Error(
				"No selectable text could be extracted from this PDF. It appears to be a scanned image-only PDF, and OCR is not supported. Please upload a PDF with selectable text."
			);
		}

		return {
			fileName,
			fileSize,
			pageCount: totalPages,
			text: combinedText,
			wordCount: countWords(combinedText),
			extractedAt: new Date().toISOString(),
		};
	} catch (err: unknown) {
		if (err instanceof Error) {
			const msg = err.message || "";
			if (
				msg.includes("scanned image-only") ||
				msg.includes("valid PDF") ||
				msg.includes("empty") ||
				msg.includes("no pages")
			) {
				throw err;
			}
			if (
				err.name === "PasswordException" ||
				msg.toLowerCase().includes("password")
			) {
				throw new Error(
					`"${fileName}" is password-protected. Please unlock the PDF and upload it again.`
				);
			}
			if (
				err.name === "InvalidPDFException" ||
				msg.toLowerCase().includes("invalid pdf")
			) {
				throw new Error(
					`"${fileName}" appears to be corrupted or is not a readable PDF file.`
				);
			}
			throw new Error(`Could not read PDF "${fileName}": ${msg}`);
		}
		throw new Error(`Could not read PDF "${fileName}".`);
	} finally {
		if (pdfDoc) {
			try {
				await pdfDoc.cleanup();
			} catch {
				// Ignore cleanup errors
			}
		}
		if (loadingTask && !loadingTask.destroyed) {
			try {
				await loadingTask.destroy();
			} catch {
				// Ignore destroy errors
			}
		}
	}
}
