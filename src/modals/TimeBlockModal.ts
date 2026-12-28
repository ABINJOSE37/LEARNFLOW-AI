import { App, Modal } from "obsidian";
import {
	LearningGoal,
	LearningPlan,
	TimeBlock,
	TimeBlockInput,
} from "../types";
import {
	addOneHour,
	formatDurationMinutes,
	getTimeBlockDurationMinutes,
	toDateKey,
	validateTimeBlockInput,
} from "../utils/timeBlockHelpers";

export interface TimeBlockModalOptions {
	goals: LearningGoal[];
	plans: Record<string, LearningPlan>;
	existingBlocks: TimeBlock[];
	existingBlock?: TimeBlock;
	defaultDate?: string;
	defaultStartTime: string;
	defaultGoalId?: string;
	defaultTopicId?: string;
	onSubmit: (input: TimeBlockInput) => Promise<void>;
}

export class TimeBlockModal extends Modal {
	private options: TimeBlockModalOptions;

	constructor(app: App, options: TimeBlockModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("learnflow-modal");

		const {
			goals,
			plans,
			existingBlocks,
			existingBlock,
			defaultDate,
			defaultStartTime,
			defaultGoalId,
			defaultTopicId,
			onSubmit,
		} = this.options;

		const isEdit = Boolean(existingBlock);
		contentEl.createEl("h2", {
			text: isEdit ? "Edit Study Time Block" : "Create Study Time Block",
			cls: "learnflow-modal-title",
		});

		const selectableGoals = goals.filter(
			(g) => g.status === "Active" || g.id === existingBlock?.goalId
		);

		if (selectableGoals.length === 0) {
			contentEl.createEl("p", {
				text: "Please create and activate at least one Learning Goal with a generated Learning Plan before scheduling a time block.",
				cls: "learnflow-confirm-message",
			});
			const actions = contentEl.createDiv({ cls: "learnflow-modal-actions" });
			const closeBtn = actions.createEl("button", {
				text: "Close",
				attr: { type: "button" },
			});
			closeBtn.addEventListener("click", () => this.close());
			return;
		}

		const form = contentEl.createEl("form", { cls: "learnflow-form" });

		// 1. Learning Goal dropdown
		const goalGroup = form.createDiv({ cls: "learnflow-form-group" });
		goalGroup.createEl("label", {
			text: "Learning Goal *",
			attr: { for: "learnflow-tb-goal" },
		});
		const goalSelect = goalGroup.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-tb-goal" },
		});

		for (const goal of selectableGoals) {
			const hasPlan = Boolean(plans[goal.id]);
			goalSelect.createEl("option", {
				text: hasPlan ? goal.name : `${goal.name} (No plan yet)`,
				value: goal.id,
			});
		}

		const initialGoalId =
			existingBlock?.goalId ??
			defaultGoalId ??
			selectableGoals.find((g) => Boolean(plans[g.id]))?.id ??
			selectableGoals[0].id;
		goalSelect.value = initialGoalId;

		// 2. Learning Topic dropdown (populated dynamically by selected goal)
		const topicGroup = form.createDiv({ cls: "learnflow-form-group" });
		topicGroup.createEl("label", {
			text: "Learning Topic *",
			attr: { for: "learnflow-tb-topic" },
		});
		const topicSelect = topicGroup.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-tb-topic" },
		});
		const topicHint = topicGroup.createEl("div", {
			cls: "learnflow-muted-text is-hidden",
		});

		const populateTopics = (goalId: string, preferredTopicId?: string): void => {
			topicSelect.empty();
			const plan = plans[goalId];
			if (!plan || plan.modules.length === 0) {
				topicSelect.disabled = true;
				topicSelect.createEl("option", {
					text: "No topics available — generate a learning plan first",
					value: "",
				});
				topicHint.setText(
					"Generate a Learning Plan for this goal in the Learning Goals tab to schedule its topics."
				);
				topicHint.removeClass("is-hidden");
				return;
			}

			topicSelect.disabled = false;
			topicHint.addClass("is-hidden");

			const allOptions: string[] = [];
			for (const mod of plan.modules) {
				for (const topic of mod.topics) {
					topicSelect.createEl("option", {
						text: `M${mod.order}: ${topic.title}`,
						value: topic.id,
					});
					allOptions.push(topic.id);
				}
			}

			if (preferredTopicId && allOptions.includes(preferredTopicId)) {
				topicSelect.value = preferredTopicId;
			} else if (allOptions.length > 0) {
				topicSelect.value = allOptions[0];
			}
		};

		populateTopics(
			goalSelect.value,
			existingBlock?.topicId ?? defaultTopicId
		);

		goalSelect.addEventListener("change", () => {
			populateTopics(goalSelect.value);
		});

		// 3. Date Selection
		const dateGroup = form.createDiv({ cls: "learnflow-form-group" });
		dateGroup.createEl("label", {
			text: "Study Date *",
			attr: { for: "learnflow-tb-date" },
		});
		const dateInput = dateGroup.createEl("input", {
			type: "date",
			attr: { id: "learnflow-tb-date" },
		});
		dateInput.value =
			existingBlock?.date ?? defaultDate ?? toDateKey(new Date());

		// 4. Start Time and End Time
		const timeRow = form.createDiv({ cls: "learnflow-form-row" });

		const startGroup = timeRow.createDiv({ cls: "learnflow-form-group" });
		startGroup.createEl("label", {
			text: "Start Time *",
			attr: { for: "learnflow-tb-start" },
		});
		const startInput = startGroup.createEl("input", {
			type: "time",
			attr: { id: "learnflow-tb-start" },
		});
		const initialStart = existingBlock?.startTime ?? defaultStartTime;
		startInput.value = initialStart;

		const endGroup = timeRow.createDiv({ cls: "learnflow-form-group" });
		endGroup.createEl("label", {
			text: "End Time *",
			attr: { for: "learnflow-tb-end" },
		});
		const endInput = endGroup.createEl("input", {
			type: "time",
			attr: { id: "learnflow-tb-end" },
		});
		endInput.value = existingBlock?.endTime ?? addOneHour(initialStart);

		// 5. Calculated Duration Display
		const durationPreview = form.createDiv({
			cls: "learnflow-tb-duration-preview",
		});
		const updateDurationPreview = (): void => {
			const mins = getTimeBlockDurationMinutes(startInput.value, endInput.value);
			if (mins > 0) {
				durationPreview.setText(`Duration: ${formatDurationMinutes(mins)}`);
				durationPreview.removeClass("is-invalid");
			} else {
				durationPreview.setText(
					"Duration: End time must be later than start time"
				);
				durationPreview.addClass("is-invalid");
			}
		};
		updateDurationPreview();
		startInput.addEventListener("input", updateDurationPreview);
		endInput.addEventListener("input", updateDurationPreview);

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
			text: isEdit ? "Save Time Block" : "Create Time Block",
			cls: "mod-cta",
			attr: { type: "submit" },
		});

		form.addEventListener("submit", (event) => {
			event.preventDefault();

			const input: TimeBlockInput = {
				goalId: goalSelect.value,
				topicId: topicSelect.value,
				date: dateInput.value,
				startTime: startInput.value,
				endTime: endInput.value,
			};

			const validationError = validateTimeBlockInput(
				input,
				existingBlocks,
				existingBlock?.id
			);
			if (validationError) {
				errorEl.setText(validationError);
				errorEl.removeClass("is-hidden");
				return;
			}

			errorEl.addClass("is-hidden");
			submitBtn.disabled = true;

			void onSubmit(input)
				.then(() => {
					this.close();
				})
				.catch((err: unknown) => {
					const message =
						err instanceof Error
							? err.message
							: "Failed to save time block.";
					errorEl.setText(message);
					errorEl.removeClass("is-hidden");
					submitBtn.disabled = false;
				});
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
