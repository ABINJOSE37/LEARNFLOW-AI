export interface PdfAttachment {
	fileName: string;
	base64: string;
}

export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const BASE64_CHUNK_SIZE = 0x8000; // 32 KB chunks avoid call-stack limits

function isPdfFile(file: File): boolean {
	return (
		file.type === "application/pdf" ||
		file.name.trim().toLowerCase().endsWith(".pdf")
	);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	const chunks: string[] = [];

	for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
		const slice = bytes.subarray(offset, offset + BASE64_CHUNK_SIZE);
		let binary = "";
		for (let i = 0; i < slice.length; i++) {
			binary += String.fromCharCode(slice[i]);
		}
		chunks.push(binary);
	}

	return btoa(chunks.join(""));
}

export async function readPdfFileAsAttachment(
	file: File
): Promise<PdfAttachment> {
	if (!file) {
		throw new Error("No PDF file was selected.");
	}

	if (!isPdfFile(file)) {
		throw new Error(
			"Please select a valid PDF file (.pdf). Other file types are not supported."
		);
	}

	if (file.size <= 0) {
		throw new Error(
			`The selected file "${file.name}" is empty. Please choose a valid syllabus PDF.`
		);
	}

	if (file.size > MAX_PDF_SIZE_BYTES) {
		const maxMb = MAX_PDF_SIZE_BYTES / (1024 * 1024);
		throw new Error(
			`The selected PDF "${file.name}" exceeds the ${maxMb} MB size limit. Please upload a smaller file.`
		);
	}

	const buffer = await file.arrayBuffer();
	const base64 = arrayBufferToBase64(buffer);

	return {
		fileName: file.name,
		base64,
	};
}
