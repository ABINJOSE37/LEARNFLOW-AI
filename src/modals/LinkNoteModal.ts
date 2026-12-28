import { App, Modal, TFile, setIcon } from "obsidian";

export interface LinkNoteModalOptions {
	topicTitle: string;
	alreadyLinkedPaths: string[];
	onSelectNote: (notePath: string) => Promise<void>;
}

export class LinkNoteModal extends Modal {
	private options: LinkNoteModalOptions;

	constructor(app: App, options: LinkNoteModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("learnflow-modal");

		contentEl.createEl("h2", {
			text: "Link Existing Obsidian Note",
			cls: "learnflow-modal-title",
		});
		contentEl.createEl("p", {
			text: `Choose a Markdown note from your vault to link to "${this.options.topicTitle}".`,
			cls: "learnflow-confirm-message",
		});

		const searchInput = contentEl.createEl("input", {
			type: "text",
			cls: "learnflow-note-search",
			attr: {
				placeholder: "Search notes by title or folder path...",
				"aria-label": "Search vault notes",
			},
		});

		const listContainer = contentEl.createDiv({
			cls: "learnflow-note-picker-list",
		});

		const linkedSet = new Set(this.options.alreadyLinkedPaths);
		const allFiles: TFile[] = this.app.vault
			.getMarkdownFiles()
			.sort((a, b) => a.path.localeCompare(b.path));

		const renderList = (query: string): void => {
			listContainer.empty();
			const q = query.trim().toLowerCase();
			const filtered = q
				? allFiles.filter(
						(file) =>
							file.path.toLowerCase().includes(q) ||
							file.basename.toLowerCase().includes(q)
				  )
				: allFiles;

			if (filtered.length === 0) {
				listContainer.createEl("p", {
					text:
						allFiles.length === 0
							? "No Markdown notes found in your vault."
							: "No matching notes found.",
					cls: "learnflow-muted-text",
				});
				return;
			}

			for (const file of filtered.slice(0, 50)) {
				const isLinked = linkedSet.has(file.path);
				const itemBtn = listContainer.createEl("button", {
					cls: isLinked
						? "learnflow-note-picker-item is-linked"
						: "learnflow-note-picker-item",
					attr: { type: "button" },
				});
				itemBtn.disabled = isLinked;

				const left = itemBtn.createDiv({ cls: "learnflow-note-picker-left" });
				const iconEl = left.createSpan({ cls: "learnflow-btn-icon" });
				setIcon(iconEl, "file-text");
				const textWrap = left.createDiv({ cls: "learnflow-note-picker-text" });
				textWrap.createDiv({
					text: file.basename,
					cls: "learnflow-note-picker-title",
				});
				textWrap.createDiv({
					text: file.path,
					cls: "learnflow-note-picker-path",
				});

				if (isLinked) {
					itemBtn.createSpan({
						text: "Linked",
						cls: "learnflow-status-pill is-active",
					});
				} else {
					itemBtn.addEventListener("click", () => {
						itemBtn.disabled = true;
						void this.options
							.onSelectNote(file.path)
							.then(() => this.close())
							.catch(() => {
								itemBtn.disabled = false;
							});
					});
				}
			}
		};

		renderList("");
		searchInput.addEventListener("input", () => {
			renderList(searchInput.value);
		});

		const actions = contentEl.createDiv({ cls: "learnflow-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: "Cancel",
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const win = this.contentEl.ownerDocument?.defaultView ?? window;
		win.setTimeout(() => {
			try {
				searchInput.focus();
			} catch {
				// Ignore focus errors
			}
		}, 10);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
