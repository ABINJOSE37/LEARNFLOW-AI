import { App, Modal } from "obsidian";
import { LearningPlan, LearningTopic } from "../types";
import { wouldCreatePrerequisiteCycle } from "../utils/planHelpers";

export interface PrerequisiteModalOptions {
	plan: LearningPlan;
	topic: LearningTopic;
	onSave: (prerequisiteIds: string[]) => Promise<void>;
}

export class PrerequisiteModal extends Modal {
	private plan: LearningPlan;
	private topic: LearningTopic;
	private onSave: (prerequisiteIds: string[]) => Promise<void>;

	constructor(app: App, options: PrerequisiteModalOptions) {
		super(app);
		this.plan = options.plan;
		this.topic = options.topic;
		this.onSave = options.onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("learnflow-modal");
		contentEl.createEl("h2", {
			text: "Manage Prerequisites",
			cls: "learnflow-modal-title",
		});
		contentEl.createEl("p", {
			text: `Select the topics that should be completed before “${this.topic.title}”.`,
			cls: "learnflow-confirm-message",
		});

		const allTopics = this.plan.modules.flatMap((module) => module.topics);
		const current = new Set(this.topic.prerequisites ?? []);
		const checkboxList = contentEl.createDiv({ cls: "learnflow-prerequisite-options" });
		const checkboxes: Array<{ id: string; input: HTMLInputElement }> = [];

		for (const candidate of allTopics) {
			if (candidate.id === this.topic.id) continue;
			const label = checkboxList.createEl("label", { cls: "learnflow-prerequisite-option" });
			const input = label.createEl("input", { attr: { type: "checkbox" } });
			input.checked = current.has(candidate.id);
			label.createSpan({ text: candidate.title });
			checkboxes.push({ id: candidate.id, input });
		}

		if (checkboxes.length === 0) {
			checkboxList.createEl("p", {
				text: "There are no other topics in this learning plan yet.",
				cls: "learnflow-muted-text",
			});
		}

		const errorEl = contentEl.createDiv({
			cls: "learnflow-form-error is-hidden",
			attr: { role: "alert" },
		});
		const actions = contentEl.createDiv({ cls: "learnflow-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: "Cancel",
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = actions.createEl("button", {
			text: "Save Prerequisites",
			cls: "mod-cta",
			attr: { type: "button" },
		});
		saveBtn.addEventListener("click", () => {
			const selected = checkboxes.filter((item) => item.input.checked).map((item) => item.id);
			if (wouldCreatePrerequisiteCycle(this.plan, this.topic.id, selected)) {
				errorEl.setText("These selections create a circular prerequisite dependency. Adjust the selections and try again.");
				errorEl.removeClass("is-hidden");
				return;
			}
			errorEl.addClass("is-hidden");
			saveBtn.disabled = true;
			void this.onSave(selected)
				.then(() => this.close())
				.catch((error: unknown) => {
					errorEl.setText(error instanceof Error ? error.message : "Could not save prerequisites.");
					errorEl.removeClass("is-hidden");
					saveBtn.disabled = false;
				});
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
