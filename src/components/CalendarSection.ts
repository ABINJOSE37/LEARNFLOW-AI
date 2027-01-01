import { Modal, Notice, setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import type { LearningTopic, TimeBlock, TopicStatus } from "../types";
import { getNoteDisplayName } from "../utils/noteHelpers";
import { getTopicStatus } from "../utils/progressHelpers";
import {
	ScheduledTopicItem,
	buildCascadingSchedule,
	getTotalEffectiveCapacityForDate,
	isOffDayDate,
} from "../utils/schedulerHelpers";
import {
	formatDurationMinutes,
	getTimeBlockDurationMinutes,
	getTimeBlocksForDate,
	minutesToHours,
	parseTimeToMinutes,
	toDateKey,
} from "../utils/timeBlockHelpers";

export type CalendarViewMode = "month" | "week" | "day";

const TIMELINE_START_HOUR = 6;
const TIMELINE_END_HOUR = 23; // 06:00 to 23:00 inclusive (last row ends at 24:00)
const HOUR_HEIGHT_PX = 56;
const DRAG_MIME_TYPE = "application/x-learnflow-drag";

interface DragPayload {
	kind: "timeblock" | "topic";
	blockId?: string;
	goalId?: string;
	topicId?: string;
}

// Module-level fallback so dragover/drop work reliably across WebView environments
// where dataTransfer.getData() may be restricted during drag events.
let activeDragPayload: DragPayload | null = null;

function setDragPayload(event: DragEvent, payload: DragPayload): void {
	activeDragPayload = payload;
	if (event.dataTransfer) {
		event.dataTransfer.effectAllowed = "move";
		try {
			event.dataTransfer.setData(DRAG_MIME_TYPE, JSON.stringify(payload));
			event.dataTransfer.setData("text/plain", JSON.stringify(payload));
		} catch {
			// Fallback to activeDragPayload in memory
		}
	}
}

function readDragPayload(event: DragEvent): DragPayload | null {
	if (event.dataTransfer) {
		const raw =
			event.dataTransfer.getData(DRAG_MIME_TYPE) ||
			event.dataTransfer.getData("text/plain");
		if (raw) {
			try {
				const parsed = JSON.parse(raw) as DragPayload;
				if (parsed && (parsed.kind === "timeblock" || parsed.kind === "topic")) {
					return parsed;
				}
			} catch {
				// Fallback below
			}
		}
	}
	return activeDragPayload;
}

function clearDragPayload(): void {
	activeDragPayload = null;
}

function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
	const result = startOfDay(date);
	result.setDate(result.getDate() + days);
	return result;
}

function formatHour(hour: number): string {
	return `${String(hour).padStart(2, "0")}:00`;
}

function getGoalColorIndex(plugin: LearnFlowPlugin, goalId: string): number {
	const idx = plugin.data.goals.findIndex((g) => g.id === goalId);
	return idx >= 0 ? idx % 5 : 0;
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
 * Opens a popup containing complete learning topic details, progress, pinning, and linked notes.
 */
function openTopicDetails(
	plugin: LearnFlowPlugin,
	task: ScheduledTopicItem
): void {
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

			if (task.topic.pinnedDate) {
				meta.createSpan({
					text: `Pinned: ${task.topic.pinnedDate}`,
					cls: "learnflow-meta-chip learnflow-pinned-chip",
				});
			}

			meta.createSpan({
				text: `${task.topic.importance} Importance`,
				cls: `learnflow-importance-pill importance-${task.topic.importance.toLowerCase()}`,
			});

			meta.createSpan({
				text: task.topic.difficulty,
				cls: `learnflow-level-pill level-${task.topic.difficulty.toLowerCase()}`,
			});

			// Progress Status & Actions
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

			if (task.topic.pinnedDate) {
				const unpinBtn = statusRow.createEl("button", {
					cls: "learnflow-btn learnflow-btn-sm",
					attr: { type: "button" },
				});
				const unpinIcon = unpinBtn.createSpan({ cls: "learnflow-btn-icon" });
				setIcon(unpinIcon, "pin-off");
				unpinBtn.createSpan({ text: "Unpin Date" });
				unpinBtn.addEventListener("click", () => {
					void plugin
						.pinTopicToDate(task.goalId, task.topic.id, null)
						.then(() => renderModalContent());
				});
			}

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

			// Linked Notes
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

function openDayTopicsPopup(
	plugin: LearnFlowPlugin,
	date: Date,
	dayTasks: ScheduledTopicItem[]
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
				top.createEl("strong", {
					text: task.isPinned ? `Pinned: ${task.topicTitle}` : task.topicTitle,
				});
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

function attachDayDropTarget(
	element: HTMLElement,
	targetDateKey: string,
	plugin: LearnFlowPlugin
): void {
	element.addEventListener("dragover", (event) => {
		event.preventDefault();
		if (event.dataTransfer) {
			event.dataTransfer.dropEffect = "move";
		}
		element.addClass("is-drop-target");
	});
	element.addEventListener("dragleave", (event) => {
		const related = event.relatedTarget as Node | null;
		if (!related || !element.contains(related)) {
			element.removeClass("is-drop-target");
		}
	});
	element.addEventListener("drop", (event) => {
		event.preventDefault();
		event.stopPropagation();
		element.removeClass("is-drop-target");
		const payload = readDragPayload(event);
		clearDragPayload();
		if (!payload) {
			return;
		}
		if (payload.kind === "timeblock" && payload.blockId) {
			void plugin.moveTimeBlock(payload.blockId, targetDateKey);
		} else if (payload.kind === "topic" && payload.goalId && payload.topicId) {
			void plugin.pinTopicToDate(payload.goalId, payload.topicId, targetDateKey);
		}
	});
}

function getRangeLabel(selectedDate: Date, mode: CalendarViewMode): string {
	if (mode === "day") {
		return selectedDate.toLocaleDateString(undefined, {
			weekday: "short",
			month: "long",
			day: "numeric",
			year: "numeric",
		});
	}
	if (mode === "week") {
		const weekStart = addDays(selectedDate, -selectedDate.getDay());
		const weekEnd = addDays(weekStart, 6);
		const startLabel = weekStart.toLocaleDateString(undefined, {
			month: "short",
			day: "numeric",
		});
		const endLabel = weekEnd.toLocaleDateString(undefined, {
			month: "short",
			day: "numeric",
			year: "numeric",
		});
		return `${startLabel} – ${endLabel}`;
	}
	return selectedDate.toLocaleDateString(undefined, {
		month: "long",
		year: "numeric",
	});
}

export function renderCalendarSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	selectedDate: Date,
	onDateChange: (date: Date) => void,
	viewMode: CalendarViewMode = "month",
	onViewModeChange?: (mode: CalendarViewMode) => void
): void {
	const schedule = buildCascadingSchedule(plugin.data);
	const allTimeBlocks = plugin.data.timeBlocks;
	const todayKey = toDateKey(new Date());
	const selectedKey = toDateKey(selectedDate);
	const selectedCapacity = getTotalEffectiveCapacityForDate(
		plugin.data,
		selectedKey
	);

	// Section header
	const header = parent.createDiv({ cls: "learnflow-section-header" });
	const titleGroup = header.createDiv({ cls: "learnflow-section-title-group" });
	titleGroup.createEl("h2", {
		text: "Smart Learning Calendar & Schedule",
		cls: "learnflow-section-title",
	});
	titleGroup.createEl("p", {
		text: "Drag sessions or planned topics to reschedule. Off-days and capacity overrides auto-cascade pending topics.",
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

	// Top Toolbar: View Switcher | Navigation | Bulk Shift
	const toolbar = parent.createDiv({ cls: "learnflow-cal-toolbar" });

	const viewSwitcher = toolbar.createDiv({
		cls: "learnflow-cal-view-switcher",
		attr: { role: "tablist", "aria-label": "Calendar view mode" },
	});
	const modes: Array<{ mode: CalendarViewMode; label: string }> = [
		{ mode: "month", label: "Month" },
		{ mode: "week", label: "Week" },
		{ mode: "day", label: "Day" },
	];
	for (const item of modes) {
		const isActive = viewMode === item.mode;
		const btn = viewSwitcher.createEl("button", {
			text: item.label,
			cls: isActive
				? "learnflow-subnav-btn is-active"
				: "learnflow-subnav-btn",
			attr: {
				type: "button",
				role: "tab",
				"aria-selected": String(isActive),
			},
		});
		btn.addEventListener("click", () => {
			onViewModeChange?.(item.mode);
		});
	}

	const navGroup = toolbar.createDiv({ cls: "learnflow-cal-nav-group" });
	const prevBtn = navGroup.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button", "aria-label": "Previous period" },
	});
	const prevIcon = prevBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(prevIcon, "chevron-left");
	prevBtn.createSpan({ text: "Prev" });
	prevBtn.addEventListener("click", () => {
		if (viewMode === "day") {
			onDateChange(addDays(selectedDate, -1));
		} else if (viewMode === "week") {
			onDateChange(addDays(selectedDate, -7));
		} else {
			onDateChange(
				new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1)
			);
		}
	});

	const todayBtn = navGroup.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		text: "Today",
		attr: { type: "button" },
	});
	todayBtn.addEventListener("click", () => onDateChange(new Date()));

	const nextBtn = navGroup.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button", "aria-label": "Next period" },
	});
	nextBtn.createSpan({ text: "Next" });
	const nextIcon = nextBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(nextIcon, "chevron-right");
	nextBtn.addEventListener("click", () => {
		if (viewMode === "day") {
			onDateChange(addDays(selectedDate, 1));
		} else if (viewMode === "week") {
			onDateChange(addDays(selectedDate, 7));
		} else {
			onDateChange(
				new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 1)
			);
		}
	});

	navGroup.createEl("strong", {
		text: getRangeLabel(selectedDate, viewMode),
		cls: "learnflow-calendar-month-label",
	});

	const shiftGroup = toolbar.createDiv({ cls: "learnflow-cal-shift-group" });
	const shift1dBtn = shiftGroup.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: {
			type: "button",
			title: `Shift all pending sessions on or after ${selectedKey} forward by 1 day`,
		},
	});
	shift1dBtn.createSpan({ text: "Shift +1d" });
	shift1dBtn.addEventListener("click", () => {
		void plugin.shiftPendingTimeBlocks(selectedKey, 1);
	});

	const shift1wBtn = shiftGroup.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: {
			type: "button",
			title: `Shift all pending sessions on or after ${selectedKey} forward by 7 days`,
		},
	});
	shift1wBtn.createSpan({ text: "Shift +1w" });
	shift1wBtn.addEventListener("click", () => {
		void plugin.shiftPendingTimeBlocks(selectedKey, 7);
	});

	// Selected Day Control Strip (Tour Mode & Leave Day Capacity Override)
	const controlStrip = parent.createDiv({ cls: "learnflow-day-control-strip" });
	const stripInfo = controlStrip.createDiv({ cls: "learnflow-day-strip-info" });
	stripInfo.createSpan({
		text: selectedDate.toLocaleDateString(undefined, {
			weekday: "short",
			month: "short",
			day: "numeric",
		}),
		cls: "learnflow-day-strip-date",
	});
	stripInfo.createSpan({
		text: selectedCapacity.isOffDay
			? "Off-Day (0h capacity)"
			: selectedCapacity.hasOverride
			? `${selectedCapacity.hours}h override (default ${selectedCapacity.defaultHours}h)`
			: `${selectedCapacity.hours}h daily capacity`,
		cls: selectedCapacity.isOffDay
			? "learnflow-status-pill is-offday"
			: "learnflow-meta-chip",
	});

	const activeGoalEnds = plugin.data.goals
		.filter((g) => g.status === "Active" && schedule.projectedEndByGoal[g.id])
		.map((g) => `${g.name}: ${schedule.projectedEndByGoal[g.id]}`);
	if (activeGoalEnds.length > 0) {
		stripInfo.createSpan({
			text: `Est. completion — ${activeGoalEnds[0]}${
				activeGoalEnds.length > 1 ? ` (+${activeGoalEnds.length - 1} more)` : ""
			}`,
			cls: "learnflow-day-strip-proj",
		});
	}

	const stripControls = controlStrip.createDiv({
		cls: "learnflow-day-strip-controls",
	});

	const offDayBtn = stripControls.createEl("button", {
		cls: selectedCapacity.isOffDay
			? "learnflow-btn learnflow-btn-sm mod-cta"
			: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button" },
	});
	const offIcon = offDayBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(offIcon, selectedCapacity.isOffDay ? "calendar-check" : "plane");
	offDayBtn.createSpan({
		text: selectedCapacity.isOffDay ? "Remove Off-Day" : "Mark Off-Day (Tour)",
	});
	offDayBtn.addEventListener("click", () => {
		void plugin.toggleOffDay(selectedKey);
	});

	const capGroup = stripControls.createDiv({ cls: "learnflow-cap-override-group" });
	capGroup.createEl("label", {
		text: "Day Capacity (hrs)",
		cls: "learnflow-cap-label",
		attr: { for: "learnflow-day-capacity-input" },
	});
	const capInput = capGroup.createEl("input", {
		cls: "learnflow-cap-input",
		attr: {
			id: "learnflow-day-capacity-input",
			type: "number",
			min: "0",
			max: "24",
			step: "0.5",
			placeholder: String(selectedCapacity.defaultHours),
		},
	});
	capInput.disabled = selectedCapacity.isOffDay;
	capInput.value = selectedCapacity.hasOverride
		? String(plugin.data.dailyCapacityOverrides?.[selectedKey] ?? "")
		: "";

	const applyCapBtn = capGroup.createEl("button", {
		text: "Apply",
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button" },
	});
	applyCapBtn.disabled = selectedCapacity.isOffDay;
	applyCapBtn.addEventListener("click", () => {
		const raw = capInput.value.trim();
		if (!raw) {
			void plugin.setDailyCapacityOverride(selectedKey, null);
			return;
		}
		const parsed = Number(raw);
		if (Number.isNaN(parsed) || parsed < 0 || parsed > 24) {
			new Notice("Please enter a capacity between 0 and 24 hours.");
			return;
		}
		void plugin.setDailyCapacityOverride(selectedKey, parsed);
	});

	if (selectedCapacity.hasOverride) {
		const resetCapBtn = capGroup.createEl("button", {
			text: "Reset",
			cls: "learnflow-btn learnflow-btn-sm",
			attr: { type: "button" },
		});
		resetCapBtn.addEventListener("click", () => {
			void plugin.setDailyCapacityOverride(selectedKey, null);
		});
	}

	// Render active view mode
	if (viewMode === "week") {
		const weekStart = addDays(selectedDate, -selectedDate.getDay());
		const weekDates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
		renderHourlyTimelineView(
			parent,
			plugin,
			weekDates,
			schedule.byDate,
			allTimeBlocks,
			todayKey,
			selectedKey,
			onDateChange
		);
	} else if (viewMode === "day") {
		renderHourlyTimelineView(
			parent,
			plugin,
			[startOfDay(selectedDate)],
			schedule.byDate,
			allTimeBlocks,
			todayKey,
			selectedKey,
			onDateChange
		);
	} else {
		renderMonthGridView(
			parent,
			plugin,
			selectedDate,
			schedule.byDate,
			allTimeBlocks,
			todayKey,
			selectedKey,
			onDateChange
		);
	}

	// Selected Date Details below the calendar
	renderSelectedDateDetails(
		parent,
		plugin,
		selectedDate,
		selectedKey,
		schedule.byDate[selectedKey] ?? [],
		getTimeBlocksForDate(allTimeBlocks, selectedKey)
	);
}

function renderMonthGridView(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	selectedDate: Date,
	tasksByDate: Record<string, ScheduledTopicItem[]>,
	allTimeBlocks: TimeBlock[],
	todayKey: string,
	selectedKey: string,
	onDateChange: (date: Date) => void
): void {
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

	// Legend
	const legend = parent.createDiv({ cls: "learnflow-calendar-legend" });
	const blockLegend = legend.createSpan({ cls: "learnflow-legend-item" });
	blockLegend.createSpan({ cls: "learnflow-cal-dot is-block" });
	blockLegend.createSpan({ text: "Scheduled Time Block" });
	const topicLegend = legend.createSpan({ cls: "learnflow-legend-item" });
	topicLegend.createSpan({ cls: "learnflow-cal-dot is-topic" });
	topicLegend.createSpan({ text: "Planned Goal Topic (draggable)" });
	const offLegend = legend.createSpan({ cls: "learnflow-legend-item" });
	offLegend.createSpan({ cls: "learnflow-cal-dot is-offday" });
	offLegend.createSpan({ text: "Off-Day (Tour)" });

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
		const dayTasks = tasksByDate[key] ?? [];
		const dayBlocks = getTimeBlocksForDate(allTimeBlocks, key);
		const offDay = isOffDayDate(plugin.data, key);
		const capInfo = getTotalEffectiveCapacityForDate(plugin.data, key);

		const cell = calendar.createDiv({
			cls: "learnflow-calendar-day",
			attr: { role: "gridcell", "data-date": key },
		});

		if (date.getMonth() !== selectedDate.getMonth()) {
			cell.addClass("is-outside-month");
		}
		if (key === todayKey) cell.addClass("is-today");
		if (key === selectedKey) cell.addClass("is-selected");
		if (offDay) cell.addClass("is-offday");

		attachDayDropTarget(cell, key, plugin);

		const cellTop = cell.createDiv({ cls: "learnflow-calendar-cell-top" });
		const dateButton = cellTop.createEl("button", {
			cls: "learnflow-calendar-date",
			text: String(date.getDate()),
			attr: {
				type: "button",
				"aria-label": date.toDateString(),
			},
		});
		dateButton.addEventListener("click", () => onDateChange(date));

		if (offDay) {
			cellTop.createSpan({
				text: "OFF",
				cls: "learnflow-cal-offday-badge",
				attr: { title: "Tour / Off-Day (0h capacity)" },
			});
		} else if (capInfo.hasOverride) {
			cellTop.createSpan({
				text: `${capInfo.hours}h`,
				cls: "learnflow-cal-cap-badge",
				attr: { title: `Custom capacity: ${capInfo.hours}h` },
			});
		}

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

		// Draggable time blocks summary & chips
		if (dayBlocks.length > 0) {
			const totalBlockMinutes = dayBlocks.reduce(
				(sum, block) =>
					sum + getTimeBlockDurationMinutes(block.startTime, block.endTime),
				0
			);
			const blockHours = minutesToHours(totalBlockMinutes);
			const firstBlock = dayBlocks[0];
			const firstDetails = resolveBlockDetails(plugin, firstBlock);
			const blockBadgeBtn = cell.createEl("button", {
				cls: "learnflow-calendar-block-summary",
				text:
					dayBlocks.length === 1
						? `${firstBlock.startTime} ${firstDetails.topicTitle}`
						: `${dayBlocks.length} sessions · ${blockHours}h`,
				attr: {
					type: "button",
					draggable: "true",
					title: "Drag to reschedule or click to view daily schedule",
				},
			});
			blockBadgeBtn.addEventListener("dragstart", (event) => {
				event.stopPropagation();
				setDragPayload(event, { kind: "timeblock", blockId: firstBlock.id });
				blockBadgeBtn.addClass("is-dragging");
			});
			blockBadgeBtn.addEventListener("dragend", () => {
				blockBadgeBtn.removeClass("is-dragging");
				clearDragPayload();
			});
			blockBadgeBtn.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				onDateChange(date);
			});
		}

		// Draggable planned topics
		if (dayTasks.length > 0) {
			const totalHours = dayTasks.reduce((sum, task) => sum + task.hours, 0);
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
					cls: task.isPinned
						? "learnflow-calendar-task-preview is-pinned"
						: "learnflow-calendar-task-preview",
					text: task.topicTitle,
					attr: {
						type: "button",
						draggable: "true",
						title: `${task.goalName}: ${task.topicTitle}${
							task.isPinned ? " (Pinned — drag to move)" : " (Drag to pin date)"
						}`,
					},
				});

				preview.addEventListener("dragstart", (event) => {
					event.stopPropagation();
					setDragPayload(event, {
						kind: "topic",
						goalId: task.goalId,
						topicId: task.topicId,
					});
					preview.addClass("is-dragging");
				});
				preview.addEventListener("dragend", () => {
					preview.removeClass("is-dragging");
					clearDragPayload();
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
}

function renderHourlyTimelineView(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	dates: Date[],
	tasksByDate: Record<string, ScheduledTopicItem[]>,
	allTimeBlocks: TimeBlock[],
	todayKey: string,
	selectedKey: string,
	onDateChange: (date: Date) => void
): void {
	const hoursCount = TIMELINE_END_HOUR - TIMELINE_START_HOUR + 1;
	const totalGridHeight = hoursCount * HOUR_HEIGHT_PX;
	const isSingleDay = dates.length === 1;

	const timelineShell = parent.createDiv({
		cls: isSingleDay
			? "learnflow-timeline-shell is-day-mode"
			: "learnflow-timeline-shell is-week-mode",
	});

	const inner = timelineShell.createDiv({ cls: "learnflow-timeline-inner" });
	inner.style.setProperty("--lf-timeline-cols", String(dates.length));

	// Column headers (day names + dates)
	const headerRow = inner.createDiv({ cls: "learnflow-timeline-header-row" });
	headerRow.createDiv({
		cls: "learnflow-timeline-gutter-head",
		text: "Time",
	});

	for (const date of dates) {
		const key = toDateKey(date);
		const isToday = key === todayKey;
		const isSelected = key === selectedKey;
		const isOffDay = isOffDayDate(plugin.data, key);
		const cap = getTotalEffectiveCapacityForDate(plugin.data, key);

		const colHead = headerRow.createEl("button", {
			cls: [
				"learnflow-timeline-col-head",
				isToday ? "is-today" : "",
				isSelected ? "is-selected" : "",
				isOffDay ? "is-offday" : "",
			]
				.filter(Boolean)
				.join(" "),
			attr: { type: "button" },
		});
		colHead.createSpan({
			text: date.toLocaleDateString(undefined, { weekday: "short" }),
			cls: "learnflow-timeline-weekday",
		});
		colHead.createSpan({
			text: String(date.getDate()),
			cls: "learnflow-timeline-daynum",
		});
		if (isOffDay) {
			colHead.createSpan({ text: "OFF", cls: "learnflow-cal-offday-badge" });
		} else if (cap.hasOverride) {
			colHead.createSpan({
				text: `${cap.hours}h`,
				cls: "learnflow-cal-cap-badge",
			});
		}
		colHead.addEventListener("click", () => onDateChange(date));
	}

	// All-Day / Planned Topics strip
	const allDayRow = inner.createDiv({ cls: "learnflow-timeline-allday-row" });
	allDayRow.createDiv({
		cls: "learnflow-timeline-gutter-allday",
		text: "Planned",
	});

	for (const date of dates) {
		const key = toDateKey(date);
		const dayTasks = tasksByDate[key] ?? [];
		const isOffDay = isOffDayDate(plugin.data, key);
		const cell = allDayRow.createDiv({
			cls: isOffDay
				? "learnflow-timeline-allday-cell is-offday"
				: "learnflow-timeline-allday-cell",
		});
		attachDayDropTarget(cell, key, plugin);

		if (dayTasks.length === 0) {
			cell.createSpan({
				text: isOffDay ? "Tour / Off-Day" : "—",
				cls: "learnflow-timeline-allday-empty",
			});
		} else {
			for (const task of dayTasks) {
				const chip = cell.createEl("button", {
					cls: task.isPinned
						? "learnflow-timeline-topic-chip is-pinned"
						: "learnflow-timeline-topic-chip",
					attr: {
						type: "button",
						draggable: "true",
						title: `${task.goalName}: ${task.topicTitle} (${task.hours}h) — drag across days to pin`,
					},
				});
				chip.createSpan({
					text: task.topicTitle,
					cls: "learnflow-timeline-chip-title",
				});
				chip.createSpan({
					text: `${task.hours}h`,
					cls: "learnflow-timeline-chip-hrs",
				});
				chip.addEventListener("dragstart", (event) => {
					event.stopPropagation();
					setDragPayload(event, {
						kind: "topic",
						goalId: task.goalId,
						topicId: task.topicId,
					});
					chip.addClass("is-dragging");
				});
				chip.addEventListener("dragend", () => {
					chip.removeClass("is-dragging");
					clearDragPayload();
				});
				chip.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					openTopicDetails(plugin, task);
				});
			}
		}
	}

	// Scrollable vertical hourly grid (06:00–23:00)
	const bodyRow = inner.createDiv({ cls: "learnflow-timeline-body" });
	bodyRow.style.height = `${totalGridHeight}px`;

	const timeAxis = bodyRow.createDiv({ cls: "learnflow-timeline-axis" });
	for (let hour = TIMELINE_START_HOUR; hour <= TIMELINE_END_HOUR; hour += 1) {
		const slot = timeAxis.createDiv({ cls: "learnflow-timeline-axis-label" });
		slot.style.height = `${HOUR_HEIGHT_PX}px`;
		slot.createSpan({ text: formatHour(hour) });
	}

	const now = new Date();
	const nowMinutes = now.getHours() * 60 + now.getMinutes();
	const timelineStartMin = TIMELINE_START_HOUR * 60;
	const timelineEndMin = (TIMELINE_END_HOUR + 1) * 60;

	for (const date of dates) {
		const key = toDateKey(date);
		const isToday = key === todayKey;
		const isOffDay = isOffDayDate(plugin.data, key);
		const dayBlocks = getTimeBlocksForDate(allTimeBlocks, key);

		const dayCol = bodyRow.createDiv({
			cls: isOffDay
				? "learnflow-timeline-day-col is-offday"
				: "learnflow-timeline-day-col",
			attr: { "data-date": key },
		});
		dayCol.style.height = `${totalGridHeight}px`;

		// Hour slots (clickable to create, drop targets for drag & drop)
		for (let hour = TIMELINE_START_HOUR; hour <= TIMELINE_END_HOUR; hour += 1) {
			const startTimeStr = formatHour(hour);
			const slot = dayCol.createDiv({
				cls: "learnflow-timeline-hour-slot",
				attr: {
					"data-date": key,
					"data-hour": startTimeStr,
					title: `Click to add time block at ${startTimeStr}`,
				},
			});
			slot.style.height = `${HOUR_HEIGHT_PX}px`;

			slot.addEventListener("click", () => {
				plugin.openCreateTimeBlockModal(key, undefined, undefined, startTimeStr);
			});

			slot.addEventListener("dragover", (event) => {
				event.preventDefault();
				if (event.dataTransfer) {
					event.dataTransfer.dropEffect = "move";
				}
				slot.addClass("is-drop-target");
			});
			slot.addEventListener("dragleave", () => {
				slot.removeClass("is-drop-target");
			});
			slot.addEventListener("drop", (event) => {
				event.preventDefault();
				event.stopPropagation();
				slot.removeClass("is-drop-target");
				const payload = readDragPayload(event);
				clearDragPayload();
				if (!payload) return;
				if (payload.kind === "timeblock" && payload.blockId) {
					void plugin.moveTimeBlock(payload.blockId, key, startTimeStr);
				} else if (
					payload.kind === "topic" &&
					payload.goalId &&
					payload.topicId
				) {
					void plugin.pinTopicToDate(payload.goalId, payload.topicId, key);
				}
			});
		}

		// Positioned Time Blocks
		for (const block of dayBlocks) {
			const startMin = parseTimeToMinutes(block.startTime);
			const endMin = parseTimeToMinutes(block.endTime);
			if (startMin === null || endMin === null || endMin <= startMin) {
				continue;
			}
			const clampedStart = Math.max(timelineStartMin, startMin);
			const clampedEnd = Math.min(timelineEndMin, endMin);
			if (clampedEnd <= clampedStart) {
				continue;
			}

			const topPx = ((clampedStart - timelineStartMin) / 60) * HOUR_HEIGHT_PX;
			const heightPx = Math.max(
				28,
				((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT_PX - 2
			);
			const details = resolveBlockDetails(plugin, block);
			const colorIdx = getGoalColorIndex(plugin, block.goalId);

			const blockEl = dayCol.createDiv({
				cls: [
					"learnflow-timeline-block",
					`goal-color-${colorIdx}`,
					block.completed ? "is-completed" : "",
				]
					.filter(Boolean)
					.join(" "),
				attr: {
					draggable: "true",
					title: `${block.startTime}–${block.endTime} · ${details.topicTitle} (${details.goalName})`,
				},
			});
			blockEl.style.top = `${topPx}px`;
			blockEl.style.height = `${heightPx}px`;

			blockEl.addEventListener("dragstart", (event) => {
				event.stopPropagation();
				setDragPayload(event, { kind: "timeblock", blockId: block.id });
				blockEl.addClass("is-dragging");
			});
			blockEl.addEventListener("dragend", () => {
				blockEl.removeClass("is-dragging");
				clearDragPayload();
			});
			blockEl.addEventListener("click", (event) => {
				event.stopPropagation();
				plugin.openEditTimeBlockModal(block);
			});

			const topLine = blockEl.createDiv({ cls: "learnflow-timeline-block-top" });
			topLine.createSpan({
				text: `${block.startTime}–${block.endTime}`,
				cls: "learnflow-timeline-block-time",
			});

			if (!block.completed) {
				const postponeBtn = topLine.createEl("button", {
					cls: "learnflow-timeline-postpone-btn",
					attr: {
						type: "button",
						title: "Postpone to next available day",
						"aria-label": `Postpone ${details.topicTitle} to tomorrow`,
					},
				});
				const pIcon = postponeBtn.createSpan({
					cls: "learnflow-timeline-postpone-icon",
				});
				setIcon(pIcon, "arrow-right");
				postponeBtn.addEventListener("click", (event) => {
					event.stopPropagation();
					void plugin.postponeTimeBlock(block.id);
				});
			}

			blockEl.createDiv({
				text: details.topicTitle,
				cls: "learnflow-timeline-block-title",
			});
			if (heightPx >= 48) {
				blockEl.createDiv({
					text: details.goalName,
					cls: "learnflow-timeline-block-goal",
				});
			}
		}

		// Current Time Indicator horizontal line across today's column
		if (isToday && nowMinutes >= timelineStartMin && nowMinutes <= timelineEndMin) {
			const nowTopPx = ((nowMinutes - timelineStartMin) / 60) * HOUR_HEIGHT_PX;
			const nowLine = dayCol.createDiv({
				cls: "learnflow-current-time-line",
				attr: { "aria-hidden": "true" },
			});
			nowLine.style.top = `${nowTopPx}px`;
			nowLine.createSpan({ cls: "learnflow-current-time-dot" });
		}
	}
}

function renderSelectedDateDetails(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	selectedDate: Date,
	selectedKey: string,
	selectedTasks: ScheduledTopicItem[],
	selectedBlocks: TimeBlock[]
): void {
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

	// 1. Daily Schedule (Time Blocks)
	const scheduleBlock = daySection.createDiv({
		cls: "learnflow-daily-schedule-section",
	});
	scheduleBlock.createEl("h4", {
		text: "Daily Study Schedule (Time Blocks)",
		cls: "learnflow-subsection-title",
	});

	if (selectedBlocks.length === 0) {
		const emptySchedule = scheduleBlock.createDiv({
			cls: "learnflow-empty-state learnflow-empty-compact",
		});
		emptySchedule.createEl("p", {
			text: "No study time blocks scheduled for this date. Click Add Time Block or click an hour slot in Week/Day view.",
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

			if (!block.completed) {
				const postponeBtn = actionsCol.createEl("button", {
					cls: "learnflow-btn learnflow-btn-sm",
					attr: { type: "button", title: "Postpone to next available day" },
				});
				const pIcon = postponeBtn.createSpan({ cls: "learnflow-btn-icon" });
				setIcon(pIcon, "arrow-right");
				postponeBtn.createSpan({ text: "Postpone" });
				postponeBtn.addEventListener("click", () => {
					void plugin.postponeTimeBlock(block.id);
				});
			}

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

	if (selectedTasks.length === 0) {
		const empty = plannedBlock.createDiv({
			cls: "learnflow-empty-state learnflow-empty-compact",
		});
		const icon = empty.createDiv({ cls: "learnflow-empty-icon" });
		setIcon(icon, "calendar-check");
		empty.createEl("h3", {
			text: isOffDayDate(plugin.data, selectedKey)
				? "Off-Day (Tour) — No study topics scheduled"
				: "No learning topics scheduled",
		});
		empty.createEl("p", {
			text: isOffDayDate(plugin.data, selectedKey)
				? "Pending topics have automatically cascaded to subsequent available days."
				: "No topics are planned for this date. Generate a learning plan for an active goal, or select another date.",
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

		const top = card.createDiv({ cls: "learnflow-calendar-task-top" });
		top.createEl("strong", {
			text: task.topicTitle,
		});

		const chipGroup = top.createDiv({ cls: "learnflow-topic-badges" });
		if (task.isPinned) {
			chipGroup.createSpan({
				text: "Pinned",
				cls: "learnflow-meta-chip learnflow-pinned-chip",
			});
		}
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
