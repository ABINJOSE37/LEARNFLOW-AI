
import { Modal, setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import type { LearningTopic } from "../types";

interface CalendarTask {
	dateKey: string;
	goalName: string;
	goalId: string;
	moduleTitle: string;
	topicTitle: string;
	hours: number;
	topic: LearningTopic;
}

function toDateKey(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
	const result = startOfDay(date);
	result.setDate(result.getDate() + days);
	return result;
}

function buildCalendarTasks(plugin: LearnFlowPlugin): CalendarTask[] {
	const tasks: CalendarTask[] = [];
	const startDate = startOfDay(new Date());

	for (const goal of plugin.data.goals) {
		if (goal.status !== "Active") continue;

		const plan = plugin.data.plans[goal.id];
		if (!plan) continue;

		const dailyCapacity = Number(goal.dailyHours);
		if (!Number.isFinite(dailyCapacity) || dailyCapacity <= 0) continue;

		let dayOffset = 0;
		let remainingDailyHours = dailyCapacity;

		for (const module of plan.modules) {
			for (const topic of module.topics) {
				let remainingTopicHours = Number(topic.estimatedHours);

				if (!Number.isFinite(remainingTopicHours) || remainingTopicHours <= 0) continue;

				while (remainingTopicHours > 0.0001) {
					if (remainingDailyHours <= 0.0001) {
						dayOffset += 1;
						remainingDailyHours = dailyCapacity;
					}

					const allocatedHours = Math.min(remainingTopicHours, remainingDailyHours);
					const scheduledDate = addDays(startDate, dayOffset);

					tasks.push({
						dateKey: toDateKey(scheduledDate),
						goalName: goal.name,
						goalId: goal.id,
						moduleTitle: module.title,
						topicTitle: topic.title,
						hours: Math.round(allocatedHours * 10) / 10,
						topic,
					});

					remainingTopicHours = Math.max(
						0,
						Math.round((remainingTopicHours - allocatedHours) * 10) / 10
					);

					remainingDailyHours = Math.max(
						0,
						Math.round((remainingDailyHours - allocatedHours) * 10) / 10
					);
				}
			}
		}
	}

	return tasks;
}

/**
 * Opens a popup containing complete learning topic details.
 */
function openTopicDetails(plugin: LearnFlowPlugin, task: CalendarTask): void {
	const modal = new Modal(plugin.app);
	modal.titleEl.setText("Learning Topic Details");

	const content = modal.contentEl;
	content.empty();
	content.addClass("learnflow-topic-modal");

	content.createEl("h2", {
		text: task.topicTitle,
		cls: "learnflow-topic-title",
	});

	content.createEl("p", {
		text: task.goalName,
		cls: "learnflow-muted-text",
	});

	content.createEl("p", {
		text: `Module: ${task.moduleTitle}`,
		cls: "learnflow-muted-text",
	});

	const meta = content.createDiv({ cls: "learnflow-goal-meta" });

	meta.createSpan({
		text: `${task.hours} Study Hours`,
		cls: "learnflow-meta-chip",
	});

	meta.createSpan({
		text: `${task.topic.importance} Importance`,
		cls: `learnflow-importance-pill importance-${task.topic.importance.toLowerCase()}`,
	});

	meta.createSpan({
		text: task.topic.difficulty,
		cls: `learnflow-level-pill level-${task.topic.difficulty.toLowerCase()}`,
	});

	// Subtopics
	content.createEl("h3", { text: "Subtopics" });

	const subtopics = task.topic.subtopics ?? [];

	if (subtopics.length > 0) {
		const list = content.createEl("ul", { cls: "learnflow-topic-list" });
		for (const item of subtopics) {
			list.createEl("li", { text: item });
		}
	} else {
		content.createEl("p", {
			text: "No subtopics available.",
			cls: "learnflow-muted-text",
		});
	}

	// Suggested Activities
	content.createEl("h3", { text: "Suggested Learning Activities" });

	const activities = task.topic.activities ?? [];

	if (activities.length > 0) {
		const list = content.createEl("ul", { cls: "learnflow-activity-list" });
		for (const activity of activities) {
			const item = list.createEl("li", {
				cls: "learnflow-activity-item",
			});
			const icon = item.createSpan({ cls: "learnflow-activity-icon" });
			setIcon(icon, "book-open");
			item.createSpan({ text: activity });
		}
	} else {
		content.createEl("p", {
			text: "No suggested activities available.",
			cls: "learnflow-muted-text",
		});
	}

	// Prerequisites
	content.createEl("h3", { text: "Prerequisites" });

	const plan = plugin.data.plans[task.goalId];
	const allTopics = plan?.modules.flatMap((module) => module.topics) ?? [];

	const prerequisiteNames = (task.topic.prerequisites ?? [])
		.map((id) => allTopics.find((item) => item.id === id)?.title)
		.filter((name): name is string => Boolean(name));

	if (prerequisiteNames.length > 0) {
		const list = content.createEl("ul");
		for (const name of prerequisiteNames) {
			list.createEl("li", { text: name });
		}
	} else {
		content.createEl("p", {
			text: "No prerequisites selected.",
			cls: "learnflow-muted-text",
		});
	}

	modal.open();
}

export function renderCalendarSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	selectedDate: Date,
	onDateChange: (date: Date) => void
): void {
	const tasks = buildCalendarTasks(plugin);
	const todayKey = toDateKey(new Date());
	const selectedKey = toDateKey(selectedDate);

	const monthStart = new Date(
		selectedDate.getFullYear(),
		selectedDate.getMonth(),
		1
	);

	const gridStart = addDays(monthStart, -monthStart.getDay());

	const monthLabel = selectedDate.toLocaleDateString(undefined, {
		month: "long",
		year: "numeric",
	});

	const header = parent.createDiv({ cls: "learnflow-section-header" });
	const titleGroup = header.createDiv({ cls: "learnflow-section-title-group" });

	titleGroup.createEl("h2", {
		text: "Smart Learning Calendar",
		cls: "learnflow-section-title",
	});

	titleGroup.createEl("p", {
		text: "A combined monthly view of planned topics from all active learning goals.",
		cls: "learnflow-muted-text",
	});

	// Calendar Controls
	const controls = parent.createDiv({ cls: "learnflow-calendar-controls" });

	const previousButton = controls.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		text: "Previous",
		attr: { type: "button" },
	});

	previousButton.addEventListener("click", () => {
		onDateChange(
			new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1)
		);
	});

	controls.createEl("strong", {
		text: monthLabel,
		cls: "learnflow-calendar-month-label",
	});

	const nextButton = controls.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		text: "Next",
		attr: { type: "button" },
	});

	nextButton.addEventListener("click", () => {
		onDateChange(
			new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 1)
		);
	});

	const todayButton = controls.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		text: "Today",
		attr: { type: "button" },
	});

	todayButton.addEventListener("click", () => onDateChange(new Date()));

	// Calendar Grid
	const calendar = parent.createDiv({
		cls: "learnflow-calendar-grid",
		attr: {
			role: "grid",
			"aria-label": `Calendar for ${monthLabel}`,
		},
	});

	["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach((day) => {
		calendar.createDiv({
			cls: "learnflow-calendar-weekday",
			text: day,
			attr: { role: "columnheader" },
		});
	});

	for (let index = 0; index < 42; index += 1) {
		const date = addDays(gridStart, index);
		const key = toDateKey(date);

		const dayTasks = tasks.filter((task) => task.dateKey === key);

		const cell = calendar.createDiv({
			cls: "learnflow-calendar-day",
			attr: { role: "gridcell" },
		});

		if (date.getMonth() !== selectedDate.getMonth()) {
			cell.addClass("is-outside-month");
		}

		if (key === todayKey) cell.addClass("is-today");
		if (key === selectedKey) cell.addClass("is-selected");

		const dateButton = cell.createEl("button", {
			cls: "learnflow-calendar-date",
			text: String(date.getDate()),
			attr: {
				type: "button",
				"aria-label": date.toDateString(),
			},
		});

		dateButton.addEventListener("click", () => onDateChange(date));

		if (dayTasks.length > 0) {
			const totalHours = dayTasks.reduce(
				(sum, task) => sum + task.hours,
				0
			);

			cell.createDiv({
				cls: "learnflow-calendar-count",
				text: `${dayTasks.length} topic${dayTasks.length === 1 ? "" : "s"} · ${Math.round(totalHours * 10) / 10}h`,
			});

			dayTasks.slice(0, 2).forEach((task) => {
				const preview = cell.createEl("button", {
					cls: "learnflow-calendar-task-preview",
					text: task.topicTitle,
					attr: {
						type: "button",
						title: `${task.goalName}: ${task.topicTitle}`,
					},
				});

				preview.addEventListener("click", (event) => {
					event.stopPropagation();
					openTopicDetails(plugin, task);
				});
			});

			if (dayTasks.length > 2) {
				cell.createDiv({
					cls: "learnflow-calendar-more",
					text: `+${dayTasks.length - 2} more`,
				});
			}
		}
	}

	// Selected Date Details
	const daySection = parent.createDiv({
		cls: "learnflow-calendar-day-details",
	});

	daySection.createEl("h3", {
		text: selectedDate.toLocaleDateString(undefined, {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		}),
		cls: "learnflow-section-title",
	});

	const selectedTasks = tasks.filter(
		(task) => task.dateKey === selectedKey
	);

	if (selectedTasks.length === 0) {
		const empty = daySection.createDiv({
			cls: "learnflow-empty-state",
		});

		const icon = empty.createDiv({
			cls: "learnflow-empty-icon",
		});

		setIcon(icon, "calendar-check");

		empty.createEl("h3", {
			text: "No learning topics scheduled",
		});

		empty.createEl("p", {
			text: "No topics are planned for this date. Generate a learning plan for an active goal, or select another date.",
			cls: "learnflow-muted-text",
		});

		return;
	}

	selectedTasks.forEach((task) => {
		const card = daySection.createEl("button", {
			cls: "learnflow-calendar-task-card",
			attr: {
				type: "button",
				"aria-label": `View details for ${task.topicTitle}`,
			},
		});

		const top = card.createDiv({
			cls: "learnflow-calendar-task-top",
		});

		top.createEl("strong", {
			text: task.topicTitle,
		});

		top.createSpan({
			text: `${task.hours}h`,
			cls: "learnflow-meta-chip",
		});

		card.createDiv({
			text: `${task.goalName} · ${task.moduleTitle}`,
			cls: "learnflow-muted-text",
		});

		card.addEventListener("click", () => {
			openTopicDetails(plugin, task);
		});
	});
}
