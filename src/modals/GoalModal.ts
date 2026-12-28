import { App, Modal } from "obsidian";
import {
	DurationUnit,
	GoalInput,
	GoalStatus,
	KnowledgeLevel,
	LearningGoal,
} from "../types";
import { validateGoalInput } from "../utils/goalHelpers";

export interface GoalModalOptions {
	existingGoal?: LearningGoal;
	defaultDailyHours: number;
	onSubmit: (input: GoalInput) => Promise<void>;
}

export class GoalModal extends Modal {
	private existingGoal?: LearningGoal;
	private defaultDailyHours: number;
	private onSubmit: (input: GoalInput) => Promise<void>;

	constructor(app: App, options: GoalModalOptions) {
		super(app);
		this.existingGoal = options.existingGoal;
		this.defaultDailyHours = options.defaultDailyHours;
		this.onSubmit = options.onSubmit;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("learnflow-modal");

		const isEdit = Boolean(this.existingGoal);
		contentEl.createEl("h2", {
			text: isEdit ? "Edit Learning Goal" : "Create Learning Goal",
			cls: "learnflow-modal-title",
		});

		const form = contentEl.createEl("form", { cls: "learnflow-form" });

		// 1. Goal Name
		const nameGroup = form.createDiv({ cls: "learnflow-form-group" });
		nameGroup.createEl("label", {
			text: "Goal Name *",
			attr: { for: "learnflow-goal-name" },
		});
		const nameInput = nameGroup.createEl("input", {
			type: "text",
			attr: {
				id: "learnflow-goal-name",
				placeholder: "e.g., Master TypeScript & Obsidian Plugins",
				maxlength: "120",
			},
		});
		nameInput.value = this.existingGoal?.name ?? "";

		// 2. Description
		const descGroup = form.createDiv({ cls: "learnflow-form-group" });
		descGroup.createEl("label", {
			text: "Description",
			attr: { for: "learnflow-goal-desc" },
		});
		const descInput = descGroup.createEl("textarea", {
			attr: {
				id: "learnflow-goal-desc",
				rows: "3",
				placeholder:
					"Briefly describe what you want to learn and achieve...",
			},
		});
		descInput.value = this.existingGoal?.description ?? "";

		// 3. Current Knowledge Level & Status row
		const topRow = form.createDiv({ cls: "learnflow-form-row" });

		const levelGroup = topRow.createDiv({ cls: "learnflow-form-group" });
		levelGroup.createEl("label", {
			text: "Current Knowledge Level",
			attr: { for: "learnflow-goal-level" },
		});
		const levelSelect = levelGroup.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-goal-level" },
		});
		const levels: KnowledgeLevel[] = [
			"Beginner",
			"Intermediate",
			"Advanced",
		];
		for (const level of levels) {
			levelSelect.createEl("option", { text: level, value: level });
		}
		levelSelect.value = this.existingGoal?.knowledgeLevel ?? "Beginner";

		const statusGroup = topRow.createDiv({ cls: "learnflow-form-group" });
		statusGroup.createEl("label", {
			text: "Goal Status",
			attr: { for: "learnflow-goal-status" },
		});
		const statusSelect = statusGroup.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-goal-status" },
		});
		const statuses: GoalStatus[] = ["Active", "Inactive"];
		for (const status of statuses) {
			statusSelect.createEl("option", { text: status, value: status });
		}
		statusSelect.value = this.existingGoal?.status ?? "Active";

		// 4. Target Duration & Daily Study Hours row
		const scheduleRow = form.createDiv({ cls: "learnflow-form-row" });

		const durationGroup = scheduleRow.createDiv({
			cls: "learnflow-form-group",
		});
		durationGroup.createEl("label", {
			text: "Target Duration *",
			attr: { for: "learnflow-goal-duration" },
		});
		const durationPair = durationGroup.createDiv({
			cls: "learnflow-duration-pair",
		});
		const durationInput = durationPair.createEl("input", {
			type: "number",
			attr: {
				id: "learnflow-goal-duration",
				min: "1",
				max: "500",
				step: "1",
			},
		});
		durationInput.value = String(this.existingGoal?.durationValue ?? 4);

		const unitSelect = durationPair.createEl("select", {
			cls: "dropdown",
			attr: {
				id: "learnflow-goal-unit",
				"aria-label": "Duration unit",
			},
		});
		const units: { label: string; value: DurationUnit }[] = [
			{ label: "Weeks", value: "weeks" },
			{ label: "Days", value: "days" },
		];
		for (const unit of units) {
			unitSelect.createEl("option", {
				text: unit.label,
				value: unit.value,
			});
		}
		unitSelect.value = this.existingGoal?.durationUnit ?? "weeks";

		const hoursGroup = scheduleRow.createDiv({
			cls: "learnflow-form-group",
		});
		hoursGroup.createEl("label", {
			text: "Daily Study Hours *",
			attr: { for: "learnflow-goal-hours" },
		});
		const hoursInput = hoursGroup.createEl("input", {
			type: "number",
			attr: {
				id: "learnflow-goal-hours",
				min: "0.25",
				max: "16",
				step: "0.25",
			},
		});
		hoursInput.value = String(
			this.existingGoal?.dailyHours ?? this.defaultDailyHours
		);

		// Validation error banner
		const errorEl = form.createDiv({
			cls: "learnflow-form-error is-hidden",
			attr: { role: "alert" },
		});

		// Footer actions
		const actions = form.createDiv({ cls: "learnflow-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: "Cancel",
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const submitBtn = actions.createEl("button", {
			text: isEdit ? "Save Changes" : "Create Goal",
			cls: "mod-cta",
			attr: { type: "submit" },
		});

		form.addEventListener("submit", (event) => {
			event.preventDefault();

			const input: GoalInput = {
				name: nameInput.value,
				description: descInput.value,
				knowledgeLevel: levelSelect.value as KnowledgeLevel,
				durationValue: Number(durationInput.value),
				durationUnit: unitSelect.value as DurationUnit,
				dailyHours: Number(hoursInput.value),
				status: statusSelect.value as GoalStatus,
			};

			const validationError = validateGoalInput(input);
			if (validationError) {
				errorEl.setText(validationError);
				errorEl.removeClass("is-hidden");
				return;
			}

			errorEl.addClass("is-hidden");
			submitBtn.disabled = true;

			void this.onSubmit(input)
				.then(() => {
					this.close();
				})
				.catch((err: unknown) => {
					const message =
						err instanceof Error
							? err.message
							: "Failed to save learning goal.";
					errorEl.setText(message);
					errorEl.removeClass("is-hidden");
					submitBtn.disabled = false;
				});
		});

		// Focus the name input when modal opens (safe across main and popout windows)
		const win = this.contentEl.ownerDocument?.defaultView ?? window;
		win.setTimeout(() => {
			try {
				nameInput.focus();
			} catch {
				// Ignore focus errors if modal was closed immediately
			}
		}, 10);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
