import { App, Modal } from "obsidian";

export interface ConfirmModalOptions {
	title: string;
	message: string;
	confirmText?: string;
	onConfirm: () => Promise<void>;
}

export class ConfirmModal extends Modal {
	private titleText: string;
	private message: string;
	private confirmText: string;
	private onConfirm: () => Promise<void>;

	constructor(app: App, options: ConfirmModalOptions) {
		super(app);
		this.titleText = options.title;
		this.message = options.message;
		this.confirmText = options.confirmText ?? "Delete";
		this.onConfirm = options.onConfirm;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("learnflow-modal");

		contentEl.createEl("h2", {
			text: this.titleText,
			cls: "learnflow-modal-title",
		});

		contentEl.createEl("p", {
			text: this.message,
			cls: "learnflow-confirm-message",
		});

		const actions = contentEl.createDiv({ cls: "learnflow-modal-actions" });

		const cancelBtn = actions.createEl("button", {
			text: "Cancel",
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const confirmBtn = actions.createEl("button", {
			text: this.confirmText,
			cls: "mod-warning",
			attr: { type: "button" },
		});
		confirmBtn.addEventListener("click", () => {
			confirmBtn.disabled = true;
			void this.onConfirm()
				.then(() => {
					this.close();
				})
				.catch(() => {
					confirmBtn.disabled = false;
				});
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
