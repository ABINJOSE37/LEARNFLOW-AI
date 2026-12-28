import { Modal, Notice, setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import type { LearningTopic, TimeBlock, TopicStatus } from "../types";
import { getNoteDisplayName } from "../utils/noteHelpers";
import { getTopicStatus } from "../utils/progressHelpers";
import {
	formatDurationMinutes,
	getTimeBlockDurationMinutes,
	getTimeBlocksForDate,
	minutesToHours,
	toDateKey,
} from "../utils/timeBlockHelpers";

interface CalendarTask {
	dateKey: string;
	goalName: string;
	goalId: string;
	moduleTitle: string;
	topicTitle: string;
	hours: number;
	topic: LearningTopic;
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

function resolveBlockDetails(
	plugin: LearnFlowPlugin,
	block: TimeBlock
): {
	goalName: string;
	topicTitle: string;
	linkedNotes: string[];
	topic: LearningTopic | null;
	moduleTitle: string;
} {
	const goal = plugin.data.goals.find((g) => g.id === block.goalId);
	const plan = plugin.data.plans[block.goalId];
	let topic: LearningTopic | null = null;
	let moduleTitle = "";

	if (plan) {
		for (const mod of plan.modules) {
			const found = mod.topics.find((t) => t.id === block.topicId);
			if (found) {
				topic = found;
				moduleTitle = mod.title;
				break;
			}
		}
	}

	return {
		goalName: goal?.name ?? "Unknown Goal",
		topicTitle: topic?.title ?? "Unknown Topic",
		linkedNotes: topic?.linkedNotes ?? [],
		topic,
		moduleTitle,
	};
}

/**
 * Opens a popup containing complete learning topic details, progress, and linked notes.
 */
function openTopicDetails(plugin: LearnFlowPlugin, task: CalendarTask): void {
	try {
		const modal = new Modal(plugin.app);
		modal.titleEl.setText("Learning Topic Details");

		const renderModalContent = (): void => {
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

			// Progress Status Control (Step 8)
			const statusRow = content.createDiv({
				cls: "learnflow-modal-status-row",
			});
			statusRow.createEl("label", {
				text: "Progress Status:",
				cls: "learnflow-topic-col-label",
				attr: { for: "learnflow-modal-topic-status" },
			});
			const statusSelect = statusRow.createEl("select", {
				cls: "dropdown",
				attr: { id: "learnflow-modal-topic-status" },
			});
			const statuses: TopicStatus[] = [
				"Not Started",
				"In Progress",
				"Completed",
			];
			for (const st of statuses) {
				statusSelect.createEl("option", { text: st, value: st });
			}
			statusSelect.value = getTopicStatus(task.topic);
			statusSelect.addEventListener("change", () => {
				void plugin
					.updateTopicStatus(
						task.goalId,
						task.topic.id,
						statusSelect.value as TopicStatus
					)
					.then(() => renderModalContent());
			});

			const scheduleBtn = statusRow.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm mod-cta",
				attr: { type: "button" },
			});
			const schedIcon = scheduleBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(schedIcon, "clock");
			scheduleBtn.createSpan({ text: "Schedule Time Block" });
			scheduleBtn.addEventListener("click", () => {
				modal.close();
				plugin.openCreateTimeBlockModal(
					task.dateKey,
					task.goalId,
					task.topic.id
				);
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
				const list = content.createEl("ul", { cls: "learnflow-topic-list" });
				for (const name of prerequisiteNames) {
					list.createEl("li", { text: name });
				}
			} else {
				content.createEl("p", {
					text: "No prerequisites selected.",
					cls: "learnflow-muted-text",
				});
			}

			// Linked Notes (Step 7)
			content.createEl("h3", { text: "Linked Learning Notes" });
			const linkedNotes = task.topic.linkedNotes ?? [];
			const notesActions = content.createDiv({
				cls: "learnflow-notes-actions",
			});

			const createBtn = notesActions.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button" },
			});
			const createIcon = createBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(createIcon, "file-plus");
			createBtn.createSpan({ text: "Create Note" });
			createBtn.addEventListener("click", () => {
				modal.close();
				void plugin.createLearningNoteForTopic(task.goalId, task.topic.id);
			});

			const linkBtn = notesActions.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button" },
			});
			const linkIcon = linkBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(linkIcon, "link");
			linkBtn.createSpan({ text: "Link Existing" });
			linkBtn.addEventListener("click", () => {
				modal.close();
				plugin.openLinkExistingNoteModal(task.goalId, task.topic.id);
			});

			if (linkedNotes.length > 0) {
				const notesList = content.createDiv({
					cls: "learnflow-linked-notes-list",
				});
				for (const notePath of linkedNotes) {
					const row = notesList.createDiv({ cls: "learnflow-linked-note-row" });
					row.createSpan({
						text: getNoteDisplayName(notePath),
						cls: "learnflow-linked-note-name",
					});
					const rowBtns = row.createDiv({
						cls: "learnflow-linked-note-actions",
					});
					const openBtn = rowBtns.createEl("button", {
						text: "Open",
						cls: "learnflow-btn learnflow-btn-sm mod-cta",
						attr: { type: "button" },
					});
					openBtn.addEventListener("click", () => {
						modal.close();
						void plugin.openLinkedNote(notePath);
					});
					const unlinkBtn = rowBtns.createEl("button", {
						text: "Unlink",
						cls: "learnflow-btn learnflow-btn-sm learnflow-btn-danger",
						attr: { type: "button" },
					});
					unlinkBtn.addEventListener("click", () => {
						void plugin
							.unlinkNoteFromTopic(task.goalId, task.topic.id, notePath)
							.then(() => renderModalContent());
					});
				}
			} else {
				content.createEl("p", {
					text: "No Linked Note",
					cls: "learnflow-muted-text",
				});
			}
		};

		renderModalContent();
		modal.open();
	} catch (err: unknown) {
		console.error("LearnFlow AI: Failed to open topic details", err);
		new Notice("Could not open topic details.");
	}
}

/**
 * Opens a popup listing all planned topics for a clicked calendar summary / '+N more' button.
 */
function openDayTopicsPopup(
	plugin: LearnFlowPlugin,
	date: Date,
	dayTasks: CalendarTask[]
): void {
	try {
		const modal = new Modal(plugin.app);
		const dateLabel = date.toLocaleDateString(undefined, {
			weekday: "short",
			month: "long",
			day: "numeric",
			year: "numeric",
		});
		modal.titleEl.setText(`Topics on ${dateLabel}`);

		const content = modal.contentEl;
		content.empty();
		content.addClass("learnflow-topic-modal");

		if (dayTasks.length === 0) {
			content.createEl("p", {
				text: "No planned topics for this date.",
				cls: "learnflow-muted-text",
			});
		} else {
			content.createEl("p", {
				text: "Click any topic below to view full details, linked notes, and progress:",
				cls: "learnflow-muted-text",
			});
			const list = content.createDiv({ cls: "learnflow-day-popup-list" });
			for (const task of dayTasks) {
				const btn = list.createEl("button", {
					cls: "learnflow-calendar-task-card",
					attr: { type: "button" },
				});
				const top = btn.createDiv({ cls: "learnflow-calendar-task-top" });
				top.createEl("strong", { text: task.topicTitle });
				top.createSpan({
					text: `${task.hours}h · ${getTopicStatus(task.topic)}`,
					cls: "learnflow-meta-chip",
				});
				btn.createDiv({
					text: `${task.goalName} · ${task.moduleTitle}`,
					cls: "learnflow-muted-text",
				});
				btn.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					modal.close();
					openTopicDetails(plugin, task);
				});
			}
		}

		modal.open();
	} catch (err: unknown) {
		console.error("LearnFlow AI: Failed to open day topics popup", err);
		new Notice("Could not open day topics summary.");
	}
}

export function renderCalendarSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	selectedDate: Date,
	onDateChange: (date: Date) => void
): void {
	const tasks = buildCalendarTasks(plugin);
	const allTimeBlocks = plugin.data.timeBlocks;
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
		text: "Smart Learning Calendar & Schedule",
		cls: "learnflow-section-title",
	});

	titleGroup.createEl("p", {
		text: "View planned topics and manage your daily study time blocks across all active goals.",
		cls: "learnflow-muted-text",
	});

	const addBlockHeaderBtn = header.createEl("button", {
		cls: "learnflow-btn mod-cta",
		attr: {
			type: "button",
			"aria-label": "Create study time block",
		},
	});
	const addBlockIcon = addBlockHeaderBtn.createSpan({
		cls: "learnflow-btn-icon",
	});
	setIcon(addBlockIcon, "plus");
	addBlockHeaderBtn.createSpan({ text: "Add Time Block" });
	addBlockHeaderBtn.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		plugin.openCreateTimeBlockModal(selectedKey);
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

	// Legend for compact / mobile calendar indicators
	const legend = parent.createDiv({ cls: "learnflow-calendar-legend" });
	const blockLegend = legend.createSpan({ cls: "learnflow-legend-item" });
	blockLegend.createSpan({ cls: "learnflow-cal-dot is-block" });
	blockLegend.createSpan({ text: "Scheduled Time Block" });
	const topicLegend = legend.createSpan({ cls: "learnflow-legend-item" });
	topicLegend.createSpan({ cls: "learnflow-cal-dot is-topic" });
	topicLegend.createSpan({ text: "Planned Goal Topic" });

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
		const dayBlocks = getTimeBlocksForDate(allTimeBlocks, key);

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

		if (dayBlocks.length > 0 || dayTasks.length > 0) {
			const dotsRow = cell.createDiv({
				cls: "learnflow-calendar-mobile-dots",
				attr: { "aria-hidden": "true" },
			});
			if (dayBlocks.length > 0) {
				dotsRow.createSpan({ cls: "learnflow-cal-dot is-block" });
			}
			if (dayTasks.length > 0) {
				dotsRow.createSpan({ cls: "learnflow-cal-dot is-topic" });
			}
		}

		// Compact Time Block summary in calendar cell (Step 6.10)
		if (dayBlocks.length > 0) {
			const totalBlockMinutes = dayBlocks.reduce(
				(sum, block) =>
					sum + getTimeBlockDurationMinutes(block.startTime, block.endTime),
				0
			);
			const blockHours = minutesToHours(totalBlockMinutes);
			const blockBadgeBtn = cell.createEl("button", {
				cls: "learnflow-calendar-block-summary",
				text: `${dayBlocks.length} session${
					dayBlocks.length === 1 ? "" : "s"
				} · ${blockHours}h`,
				attr: {
					type: "button",
					title: "View daily schedule for this date",
				},
			});
			blockBadgeBtn.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				onDateChange(date);
			});
		}

		if (dayTasks.length > 0) {
			const totalHours = dayTasks.reduce(
				(sum, task) => sum + task.hours,
				0
			);

			const countBtn = cell.createEl("button", {
				cls: "learnflow-calendar-count-btn",
				text: `${dayTasks.length} topic${dayTasks.length === 1 ? "" : "s"} · ${
					Math.round(totalHours * 10) / 10
				}h`,
				attr: {
					type: "button",
					title: "Click to view all topics for this day",
				},
			});
			countBtn.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				openDayTopicsPopup(plugin, date, dayTasks);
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
					event.preventDefault();
					event.stopPropagation();
					openTopicDetails(plugin, task);
				});
			});

			if (dayTasks.length > 2) {
				const moreBtn = cell.createEl("button", {
					cls: "learnflow-calendar-more-btn",
					text: `+${dayTasks.length - 2} more`,
					attr: {
						type: "button",
						title: "View all topics for this day",
					},
				});
				moreBtn.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					openDayTopicsPopup(plugin, date, dayTasks);
				});
			}
		}
	}

	// Selected Date Details: Daily Time Block Schedule + Planned Topics
	const daySection = parent.createDiv({
		cls: "learnflow-calendar-day-details",
	});

	const dayHeader = daySection.createDiv({ cls: "learnflow-day-details-header" });
	dayHeader.createEl("h3", {
		text: selectedDate.toLocaleDateString(undefined, {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		}),
		cls: "learnflow-section-title",
	});

	const addDayBlockBtn = dayHeader.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm mod-cta",
		attr: { type: "button" },
	});
	const addDayIcon = addDayBlockBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(addDayIcon, "plus");
	addDayBlockBtn.createSpan({ text: "Add Time Block" });
	addDayBlockBtn.addEventListener("click", () => {
		plugin.openCreateTimeBlockModal(selectedKey);
	});

	// 1. Daily Schedule (Time Blocks) - Step 6.9
	const scheduleBlock = daySection.createDiv({
		cls: "learnflow-daily-schedule-section",
	});
	scheduleBlock.createEl("h4", {
		text: "Daily Study Schedule (Time Blocks)",
		cls: "learnflow-subsection-title",
	});

	const selectedBlocks = getTimeBlocksForDate(allTimeBlocks, selectedKey);
	if (selectedBlocks.length === 0) {
		const emptySchedule = scheduleBlock.createDiv({
			cls: "learnflow-empty-state learnflow-empty-compact",
		});
		emptySchedule.createEl("p", {
			text: "No study time blocks scheduled for this date. Click Add Time Block to schedule a session.",
			cls: "learnflow-muted-text",
		});
	} else {
		const scheduleList = scheduleBlock.createDiv({
			cls: "learnflow-timeblock-list",
		});
		for (const block of selectedBlocks) {
			const details = resolveBlockDetails(plugin, block);
			const durationMins = getTimeBlockDurationMinutes(
				block.startTime,
				block.endTime
			);

			const row = scheduleList.createDiv({
				cls: block.completed
					? "learnflow-timeblock-card is-completed"
					: "learnflow-timeblock-card",
			});

			const mainCol = row.createDiv({ cls: "learnflow-timeblock-main" });

			const timeRow = mainCol.createDiv({ cls: "learnflow-timeblock-time-row" });
			timeRow.createSpan({
				text: `${block.startTime} – ${block.endTime}`,
				cls: "learnflow-timeblock-time",
			});
			timeRow.createSpan({
				text: formatDurationMinutes(durationMins),
				cls: "learnflow-meta-chip",
			});
			timeRow.createSpan({
				text: block.date,
				cls: "learnflow-meta-chip",
			});
			timeRow.createSpan({
				text: block.completed ? "Completed" : "Scheduled",
				cls: block.completed
					? "learnflow-status-pill is-active"
					: "learnflow-status-pill is-inactive",
			});

			mainCol.createEl("div", {
				text: details.topicTitle,
				cls: "learnflow-timeblock-topic",
			});
			mainCol.createEl("div", {
				text: details.moduleTitle
					? `${details.goalName} · ${details.moduleTitle}`
					: details.goalName,
				cls: "learnflow-muted-text",
			});

			const actionsCol = row.createDiv({ cls: "learnflow-timeblock-actions" });

			const completeBtn = actionsCol.createEl("button", {
				cls: block.completed
					? "learnflow-btn learnflow-btn-sm"
					: "learnflow-btn learnflow-btn-sm mod-cta",
				attr: { type: "button" },
			});
			const completeIcon = completeBtn.createSpan({
				cls: "learnflow-btn-icon",
			});
			setIcon(completeIcon, block.completed ? "rotate-ccw" : "check");
			completeBtn.createSpan({
				text: block.completed ? "Mark Pending" : "Mark Completed",
			});
			completeBtn.addEventListener("click", () => {
				void plugin.toggleTimeBlockCompleted(block.id);
			});

			if (details.linkedNotes.length > 0) {
				const openNoteBtn = actionsCol.createEl("button", {
					cls: "learnflow-btn learnflow-btn-sm",
					attr: { type: "button" },
				});
				const noteIcon = openNoteBtn.createSpan({
					cls: "learnflow-btn-icon",
				});
				setIcon(noteIcon, "file-text");
				openNoteBtn.createSpan({ text: "Open Note" });
				openNoteBtn.addEventListener("click", () => {
					void plugin.openLinkedNote(details.linkedNotes[0]);
				});
			}

			const editBtn = actionsCol.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button" },
			});
			const editIcon = editBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(editIcon, "pencil");
			editBtn.createSpan({ text: "Edit" });
			editBtn.addEventListener("click", () => {
				plugin.openEditTimeBlockModal(block);
			});

			const deleteBtn = actionsCol.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm learnflow-btn-danger",
				attr: { type: "button" },
			});
			const deleteIcon = deleteBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(deleteIcon, "trash-2");
			deleteBtn.createSpan({ text: "Delete" });
			deleteBtn.addEventListener("click", () => {
				plugin.openDeleteTimeBlockModal(block);
			});
		}
	}

	// 2. Planned Goal Topics for the selected date
	const plannedBlock = daySection.createDiv({
		cls: "learnflow-planned-topics-section",
	});
	plannedBlock.createEl("h4", {
		text: "Suggested Goal Topics for This Date",
		cls: "learnflow-subsection-title",
	});

	const selectedTasks = tasks.filter(
		(task) => task.dateKey === selectedKey
	);

	if (selectedTasks.length === 0) {
		const empty = plannedBlock.createDiv({
			cls: "learnflow-empty-state learnflow-empty-compact",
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
		const card = plannedBlock.createEl("button", {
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

		const chipGroup = top.createDiv({ cls: "learnflow-topic-badges" });
		chipGroup.createSpan({
			text: getTopicStatus(task.topic),
			cls: "learnflow-meta-chip",
		});
		chipGroup.createSpan({
			text: `${task.hours}h`,
			cls: "learnflow-meta-chip",
		});

		card.createDiv({
			text: `${task.goalName} · ${task.moduleTitle}`,
			cls: "learnflow-muted-text",
		});

		card.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			openTopicDetails(plugin, task);
		});
	});
}
