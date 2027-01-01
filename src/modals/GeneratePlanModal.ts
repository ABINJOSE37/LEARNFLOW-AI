import { App, Modal, setIcon } from "obsidian";
import { LearningGoal } from "../types";
import { PdfAttachment, readPdfFileAsAttachment } from "../utils/pdfHelpers";

export type GeneratePlanMode = "goal" | "pdf";

export interface GeneratePlanModalOptions {
	goal: LearningGoal;
	hasExistingPlan: boolean;
	initialMode?: GeneratePlanMode;
	onSubmitGoalMode: (extraInstructions?: string) => Promise<void> | void;
	onSubmitPdfMode: (attachment: PdfAttachment) => Promise<void> | void;
}

function formatFileSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export class GeneratePlanModal extends Modal {
	private options: GeneratePlanModalOptions;
	private mode: GeneratePlanMode;
	private extraInstructions = "";
	private selectedFile: File | null = null;
	private selectedAttachment: PdfAttachment | null = null;
	private pdfError: string | null = null;
	private isReadingPdf = false;
	private isSubmitting = false;

	constructor(app: App, options: GeneratePlanModalOptions) {
		super(app);
		this.options = options;
		this.mode = options.initialMode ?? "goal";
	}

	onOpen(): void {
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("learnflow-modal");
		contentEl.addClass("learnflow-gen-modal");

		// Header
		contentEl.createEl("h2", {
			text: "Generate Learning Plan with AI",
			cls: "modal-title learnflow-gen-title",
		});
		contentEl.createEl("p", {
			text: this.options.goal.name,
			cls: "learnflow-gen-subtitle",
		});

		// Mode selector (2 clickable cards)
		const modesGrid = contentEl.createDiv({
			cls: "learnflow-gen-modes",
			attr: { role: "radiogroup", "aria-label": "Plan generation source" },
		});

		this.renderModeCard(
			modesGrid,
			"goal",
			"sparkles",
			"From Goal & Topic (AI)",
			"Generate a structured syllabus and study plan using your goal title, description, and daily hours."
		);

		this.renderModeCard(
			modesGrid,
			"pdf",
			"file-up",
			"From Syllabus PDF (AI)",
			"Upload your syllabus PDF and let Gemini AI extract topics and build your study schedule."
		);

		// Mode-specific panel
		const panel = contentEl.createDiv({ cls: "learnflow-gen-panel" });

		if (this.mode === "goal") {
			panel.createEl("label", {
				text: "Extra Focus / Instructions (optional)",
				cls: "learnflow-gen-label",
				attr: { for: "learnflow-gen-extra-instructions" },
			});
			const textarea = panel.createEl("textarea", {
				cls: "learnflow-gen-textarea",
				attr: {
					id: "learnflow-gen-extra-instructions",
					rows: "3",
					placeholder:
						"e.g., Focus on practical coding exercises, exam-relevant topics, or specific tools/frameworks...",
				},
			});
			textarea.value = this.extraInstructions;
			textarea.addEventListener("input", () => {
				this.extraInstructions = textarea.value;
			});
		} else {
			this.renderPdfPanel(panel);
		}

		// Footer actions
		const actions = contentEl.createDiv({ cls: "learnflow-modal-actions" });

		const cancelBtn = actions.createEl("button", {
			text: "Cancel",
			cls: "learnflow-btn",
			attr: { type: "button" },
		});
		cancelBtn.disabled = this.isSubmitting;
		cancelBtn.addEventListener("click", () => this.close());

		const submitBtn = actions.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: { type: "button" },
		});
		const submitIcon = submitBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(submitIcon, this.options.hasExistingPlan ? "refresh-cw" : "sparkles");
		submitBtn.createSpan({
			text: this.isSubmitting
				? "Generating..."
				: this.options.hasExistingPlan
				? "Generate Plan"
				: "Generate Plan",
		});

		const pdfNotReady =
			this.mode === "pdf" &&
			(!this.selectedAttachment || this.isReadingPdf || Boolean(this.pdfError));
		submitBtn.disabled = this.isSubmitting || pdfNotReady;

		submitBtn.addEventListener("click", () => {
			void this.handleSubmit();
		});
	}

	private renderModeCard(
		parent: HTMLElement,
		targetMode: GeneratePlanMode,
		iconName: string,
		title: string,
		description: string
	): void {
		const isSelected = this.mode === targetMode;
		const card = parent.createEl("button", {
			cls: isSelected
				? "learnflow-gen-mode-card is-selected"
				: "learnflow-gen-mode-card",
			attr: {
				type: "button",
				role: "radio",
				"aria-checked": String(isSelected),
			},
		});

		const top = card.createDiv({ cls: "learnflow-gen-mode-top" });
		const iconEl = top.createSpan({ cls: "learnflow-gen-mode-icon" });
		setIcon(iconEl, iconName);
		top.createSpan({ text: title, cls: "learnflow-gen-mode-title" });

		card.createEl("p", {
			text: description,
			cls: "learnflow-gen-mode-desc",
		});

		card.addEventListener("click", () => {
			if (this.mode !== targetMode) {
				this.mode = targetMode;
				this.render();
			}
		});
	}

	private renderPdfPanel(panel: HTMLElement): void {
		const fileInput = panel.createEl("input", {
			attr: {
				type: "file",
				accept: ".pdf,application/pdf",
				"aria-hidden": "true",
				tabindex: "-1",
			},
		});
		fileInput.style.display = "none";

		fileInput.addEventListener("change", () => {
			const file = fileInput.files?.[0];
			fileInput.value = "";
			if (!file) {
				return;
			}
			void this.handleFileSelection(file);
		});

		const pickerRow = panel.createDiv({ cls: "learnflow-gen-pdf-picker" });
		const chooseBtn = pickerRow.createEl("button", {
			cls: "learnflow-btn",
			attr: { type: "button" },
		});
		const chooseIcon = chooseBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(chooseIcon, "upload");
		chooseBtn.createSpan({
			text: this.selectedFile ? "Replace PDF" : "Choose Syllabus PDF",
		});
		chooseBtn.disabled = this.isReadingPdf || this.isSubmitting;
		chooseBtn.addEventListener("click", () => {
			fileInput.value = "";
			fileInput.click();
		});

		pickerRow.createSpan({
			text: "PDF up to 10 MB (native Gemini PDF processing)",
			cls: "learnflow-gen-hint",
		});

		if (this.isReadingPdf) {
			panel.createEl("p", {
				text: "Validating and reading PDF...",
				cls: "learnflow-gen-hint",
			});
		}

		if (this.selectedFile && !this.pdfError) {
			const preview = panel.createDiv({ cls: "learnflow-gen-pdf-preview" });
			const info = preview.createDiv({ cls: "learnflow-gen-pdf-info" });
			const fileIcon = info.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(fileIcon, "file-text");
			const textWrap = info.createDiv({ cls: "learnflow-gen-pdf-text" });
			textWrap.createDiv({
				text: this.selectedFile.name,
				cls: "learnflow-gen-pdf-name",
			});
			textWrap.createDiv({
				text: formatFileSize(this.selectedFile.size),
				cls: "learnflow-gen-hint",
			});

			const removeBtn = preview.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button", "aria-label": "Remove selected PDF" },
			});
			removeBtn.createSpan({ text: "Remove" });
			removeBtn.addEventListener("click", () => {
				this.selectedFile = null;
				this.selectedAttachment = null;
				this.pdfError = null;
				this.render();
			});
		}

		if (this.pdfError) {
			panel.createEl("p", {
				text: this.pdfError,
				cls: "learnflow-gen-error",
				attr: { role: "alert" },
			});
		}
	}

	private async handleFileSelection(file: File): Promise<void> {
		this.selectedFile = file;
		this.selectedAttachment = null;
		this.pdfError = null;
		this.isReadingPdf = true;
		this.render();

		try {
			this.selectedAttachment = await readPdfFileAsAttachment(file);
		} catch (err: unknown) {
			this.selectedAttachment = null;
			this.pdfError =
				err instanceof Error
					? err.message
					: "Could not read the selected PDF file.";
		} finally {
			this.isReadingPdf = false;
			this.render();
		}
	}

	private async handleSubmit(): Promise<void> {
		if (this.isSubmitting) {
			return;
		}
		if (this.mode === "pdf") {
			if (!this.selectedAttachment) {
				this.pdfError = "Please select a valid PDF syllabus file first.";
				this.render();
				return;
			}
			const attachment = this.selectedAttachment;
			this.isSubmitting = true;
			this.close();
			await this.options.onSubmitPdfMode(attachment);
			return;
		}

		const trimmedExtra = this.extraInstructions.trim() || undefined;
		this.isSubmitting = true;
		this.close();
		await this.options.onSubmitGoalMode(trimmedExtra);
	}
}
