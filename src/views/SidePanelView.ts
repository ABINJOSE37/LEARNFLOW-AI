import { ItemView, WorkspaceLeaf, setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import {
	LearningGoal,
	LearningModule,
	LearningTopic,
	TopicStatus,
} from "../types";
import {
	calculateStudyStreaks,
	getCombinedActivityMap,
} from "../utils/activityHelpers";
import { getTopicStatus } from "../utils/progressHelpers";
import {
	formatDurationMinutes,
	getTimeBlockDurationMinutes,
	getTimeBlocksForDate,
	toDateKey,
} from "../utils/timeBlockHelpers";

export const VIEW_TYPE_LEARNFLOW_SIDEPANEL = "learnflow-sidepanel-view";

const TOPIC_STATUSES: TopicStatus[] = [
	"Not Started",
	"In Progress",
	"Completed",
];

function calculateTopicChecklistProgress(
	topic: LearningTopic,
	status: TopicStatus
): { completedCount: number; totalCount: number; percentage: number } {
	const completedSubtopicsSet = new Set(topic.completedSubtopics ?? []);
	const completedActivitiesSet = new Set(topic.completedActivities ?? []);

	const subtopics = topic.subtopics ?? [];
	const activities = topic.activities ?? [];
	const totalCount = subtopics.length + activities.length;

	const completedSubCount = subtopics.filter((item) =>
		completedSubtopicsSet.has(item)
	).length;
	const completedActCount = activities.filter((item) =>
		completedActivitiesSet.has(item)
	).length;
	const completedCount = completedSubCount + completedActCount;

	if (status === "Completed") {
		return { completedCount, totalCount, percentage: 100 };
	}

	const percentage =
		totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

	return { completedCount, totalCount, percentage };
}

function formatReadableToday(date: Date): string {
	return date.toLocaleDateString(undefined, {
		weekday: "short",
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

export class SidePanelView extends ItemView {
	private plugin: LearnFlowPlugin;

	constructor(leaf: WorkspaceLeaf, plugin: LearnFlowPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_LEARNFLOW_SIDEPANEL;
	}

	getDisplayText(): string {
		return "LearnFlow Study Panel";
	}

	getIcon(): string {
		return "learnflow-brand";
	}

	async onOpen(): Promise<void> {
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				this.render();
			})
		);
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.render();
			})
		);
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				const activeFile = this.app.workspace.getActiveFile();
				if (activeFile && file.path === activeFile.path) {
					this.render();
				}
			})
		);
		this.render();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	render(): void {
		const container = this.contentEl;
		container.empty();
		container.addClass("learnflow-sidepanel");

		const now = new Date();
		const todayKey = toDateKey(now);
		const todayBlocks = getTimeBlocksForDate(
			this.plugin.data.timeBlocks,
			todayKey
		);
		const completedToday = todayBlocks.filter((b) => b.completed).length;
		const streaks = calculateStudyStreaks(
			getCombinedActivityMap(this.plugin.data),
			now
		);

		const statusStrip = container.createDiv({ cls: "learnflow-sp-status-strip" });
		const streakPill = statusStrip.createSpan({
			cls:
				streaks.currentStreak > 0
					? "learnflow-sp-streak-pill is-active"
					: "learnflow-sp-streak-pill",
		});
		streakPill.setText(`🔥 ${streaks.currentStreak}d`);
		statusStrip.createSpan({
			text: `${completedToday}/${todayBlocks.length} today`,
			cls: "learnflow-sp-today-pill",
		});

		const activeFile = this.app.workspace.getActiveFile();
		const linkedContext = activeFile
			? this.plugin.findTopicByNotePath(activeFile.path)
			: null;

		if (linkedContext) {
			this.renderActiveStudyMode(
				container,
				linkedContext.goal,
				linkedContext.module,
				linkedContext.topic
			);
			return;
		}

		this.renderTodayAssistantMode(container);
	}

	private renderActiveStudyMode(
		container: HTMLElement,
		goal: LearningGoal,
		mod: LearningModule,
		topic: LearningTopic
	): void {
		const status = getTopicStatus(topic);
		const progress = calculateTopicChecklistProgress(topic, status);
		const todayKey = toDateKey(new Date());

		// Header & Breadcrumbs
		const header = container.createDiv({ cls: "learnflow-sp-header" });
		const badge = header.createDiv({ cls: "learnflow-sp-mode-badge" });
		const badgeIcon = badge.createSpan({ cls: "learnflow-sp-mode-icon" });
		setIcon(badgeIcon, "book-open");
		badge.createSpan({ text: "Active Study Note" });

		const breadcrumbs = header.createDiv({ cls: "learnflow-sp-breadcrumbs" });
		breadcrumbs.createSpan({
			text: goal.name,
			cls: "learnflow-sp-breadcrumb-item",
		});
		breadcrumbs.createSpan({
			text: "/",
			cls: "learnflow-sp-breadcrumb-sep",
			attr: { "aria-hidden": "true" },
		});
		breadcrumbs.createSpan({
			text: `Module ${mod.order}: ${mod.title}`,
			cls: "learnflow-sp-breadcrumb-item",
		});

		header.createEl("h2", {
			text: topic.title,
			cls: "learnflow-sp-title",
		});

		// Progress Card
		const progressCard = container.createDiv({ cls: "learnflow-sp-card" });
		const progressMeta = progressCard.createDiv({
			cls: "learnflow-sp-progress-meta",
		});
		const countText =
			progress.totalCount > 0
				? `${progress.completedCount}/${progress.totalCount} items`
				: "Topic progress";
		progressMeta.createSpan({
			text: countText,
			cls: "learnflow-sp-muted",
		});
		progressMeta.createSpan({
			text: `${progress.percentage}%`,
			cls: "learnflow-sp-progress-pct",
		});

		const track = progressCard.createDiv({
			cls: "learnflow-sp-progress-track",
		});
		const fill = track.createDiv({ cls: "learnflow-sp-progress-fill" });
		fill.style.width = `${progress.percentage}%`;

		// Status Dropdown
		const statusRow = progressCard.createDiv({ cls: "learnflow-sp-status-row" });
		statusRow.createEl("label", {
			text: "Status",
			cls: "learnflow-sp-label",
			attr: { for: "learnflow-sp-status-select" },
		});
		const statusSelect = statusRow.createEl("select", {
			cls: "dropdown learnflow-sp-select",
			attr: {
				id: "learnflow-sp-status-select",
				"aria-label": `Progress status for ${topic.title}`,
			},
		});
		for (const item of TOPIC_STATUSES) {
			statusSelect.createEl("option", { text: item, value: item });
		}
		statusSelect.value = status;
		statusSelect.addEventListener("change", () => {
			void this.plugin.updateTopicStatus(
				goal.id,
				topic.id,
				statusSelect.value as TopicStatus
			);
		});

		// Subtopics Checklist
		this.renderChecklistSection(
			container,
			"Subtopics",
			topic.subtopics ?? [],
			topic.completedSubtopics ?? [],
			"No subtopics listed for this topic.",
			(item) => {
				void this.plugin.toggleTopicSubtopic(goal.id, topic.id, item);
			}
		);

		// Suggested Activities Checklist
		this.renderChecklistSection(
			container,
			"Suggested Activities",
			topic.activities ?? [],
			topic.completedActivities ?? [],
			"No activities listed for this topic.",
			(item) => {
				void this.plugin.toggleTopicActivity(goal.id, topic.id, item);
			}
		);

		// Quick Actions
		const actions = container.createDiv({ cls: "learnflow-sp-actions" });

		const scheduleBtn = actions.createEl("button", {
			cls: "learnflow-sp-btn mod-cta",
			attr: { type: "button" },
		});
		const scheduleIcon = scheduleBtn.createSpan({ cls: "learnflow-sp-btn-icon" });
		setIcon(scheduleIcon, "calendar-plus");
		scheduleBtn.createSpan({ text: "Schedule Time Block" });
		scheduleBtn.addEventListener("click", () => {
			this.plugin.openCreateTimeBlockModal(todayKey, goal.id, topic.id);
		});

		const openDashBtn = actions.createEl("button", {
			cls: "learnflow-sp-btn",
			attr: { type: "button" },
		});
		const dashIcon = openDashBtn.createSpan({ cls: "learnflow-sp-btn-icon" });
		setIcon(dashIcon, "layout-dashboard");
		openDashBtn.createSpan({ text: "Open in Dashboard" });
		openDashBtn.addEventListener("click", () => {
			void this.plugin.openGoalPlan(goal.id);
		});
	}

	private renderChecklistSection(
		container: HTMLElement,
		heading: string,
		items: string[],
		completedItems: string[],
		emptyText: string,
		onToggle: (item: string) => void
	): void {
		const section = container.createDiv({ cls: "learnflow-sp-card" });
		const completedSet = new Set(completedItems);
		const doneCount = items.filter((item) => completedSet.has(item)).length;

		const sectionHeader = section.createDiv({
			cls: "learnflow-sp-section-header",
		});
		sectionHeader.createEl("h3", {
			text: heading,
			cls: "learnflow-sp-section-title",
		});
		if (items.length > 0) {
			sectionHeader.createSpan({
				text: `${doneCount}/${items.length}`,
				cls: "learnflow-sp-count-pill",
			});
		}

		if (items.length === 0) {
			section.createEl("p", {
				text: emptyText,
				cls: "learnflow-sp-muted",
			});
			return;
		}

		const list = section.createDiv({ cls: "learnflow-sp-checklist" });
		for (const item of items) {
			const isChecked = completedSet.has(item);
			const row = list.createEl("label", {
				cls: isChecked
					? "learnflow-sp-check-item is-checked"
					: "learnflow-sp-check-item",
			});
			const checkbox = row.createEl("input", {
				cls: "learnflow-sp-checkbox",
				attr: { type: "checkbox" },
			});
			checkbox.checked = isChecked;
			checkbox.addEventListener("change", () => {
				onToggle(item);
			});
			row.createSpan({
				text: item,
				cls: "learnflow-sp-check-text",
			});
		}
	}

	private renderTodayAssistantMode(container: HTMLElement): void {
		const now = new Date();
		const todayKey = toDateKey(now);
		const todayBlocks = getTimeBlocksForDate(
			this.plugin.data.timeBlocks,
			todayKey
		);

		const header = container.createDiv({ cls: "learnflow-sp-header" });
		const badge = header.createDiv({ cls: "learnflow-sp-mode-badge" });
		const badgeIcon = badge.createSpan({ cls: "learnflow-sp-mode-icon" });
		setIcon(badgeIcon, "calendar");
		badge.createSpan({ text: "Study Assistant" });

		header.createEl("h2", {
			text: "Today's Study Plan",
			cls: "learnflow-sp-title",
		});
		header.createEl("p", {
			text: formatReadableToday(now),
			cls: "learnflow-sp-muted",
		});

		if (todayBlocks.length === 0) {
			const emptyCard = container.createDiv({ cls: "learnflow-sp-empty" });
			const emptyIcon = emptyCard.createDiv({ cls: "learnflow-sp-empty-icon" });
			setIcon(emptyIcon, "clock");
			emptyCard.createEl("p", {
				text: "No study sessions scheduled for today.",
				cls: "learnflow-sp-muted",
			});
			const scheduleBtn = emptyCard.createEl("button", {
				cls: "learnflow-sp-btn mod-cta",
				attr: { type: "button" },
			});
			const scheduleIcon = scheduleBtn.createSpan({
				cls: "learnflow-sp-btn-icon",
			});
			setIcon(scheduleIcon, "calendar-plus");
			scheduleBtn.createSpan({ text: "Schedule Time Block" });
			scheduleBtn.addEventListener("click", () => {
				this.plugin.openCreateTimeBlockModal(todayKey);
			});
		} else {
			const listCard = container.createDiv({ cls: "learnflow-sp-card" });
			const completedCount = todayBlocks.filter((b) => b.completed).length;

			const listHeader = listCard.createDiv({
				cls: "learnflow-sp-section-header",
			});
			listHeader.createEl("h3", {
				text: "Scheduled Sessions",
				cls: "learnflow-sp-section-title",
			});
			listHeader.createSpan({
				text: `${completedCount}/${todayBlocks.length}`,
				cls: "learnflow-sp-count-pill",
			});

			const sessionList = listCard.createDiv({
				cls: "learnflow-sp-session-list",
			});

			for (const block of todayBlocks) {
				const goal = this.plugin.data.goals.find((g) => g.id === block.goalId);
				const plan = this.plugin.data.plans[block.goalId];
				const topic = plan?.modules
					.flatMap((m) => m.topics)
					.find((t) => t.id === block.topicId);
				const durationLabel = formatDurationMinutes(
					getTimeBlockDurationMinutes(block.startTime, block.endTime)
				);

				const sessionRow = sessionList.createDiv({
					cls: block.completed
						? "learnflow-sp-session-item is-completed"
						: "learnflow-sp-session-item",
				});

				const checkbox = sessionRow.createEl("input", {
					cls: "learnflow-sp-checkbox",
					attr: {
						type: "checkbox",
						"aria-label": `Mark session ${block.startTime}–${block.endTime} completed`,
					},
				});
				checkbox.checked = block.completed;
				checkbox.addEventListener("change", () => {
					void this.plugin.toggleTimeBlockCompleted(block.id);
				});

				const info = sessionRow.createDiv({ cls: "learnflow-sp-session-info" });
				const timeLine = info.createDiv({ cls: "learnflow-sp-session-time" });
				timeLine.createSpan({ text: `${block.startTime}–${block.endTime}` });
				timeLine.createSpan({
					text: durationLabel,
					cls: "learnflow-sp-duration-pill",
				});
				info.createDiv({
					text: topic?.title ?? "Untitled Topic",
					cls: "learnflow-sp-session-topic",
				});
				info.createDiv({
					text: goal?.name ?? "Learning Goal",
					cls: "learnflow-sp-session-goal",
				});

				if (!block.completed) {
					const postponeBtn = sessionRow.createEl("button", {
						cls: "learnflow-sp-postpone-btn",
						attr: {
							type: "button",
							title: "Postpone to tomorrow",
							"aria-label": `Postpone ${
								topic?.title ?? "session"
							} to tomorrow`,
						},
					});
					const postponeIcon = postponeBtn.createSpan({
						cls: "learnflow-sp-postpone-icon",
					});
					setIcon(postponeIcon, "arrow-right");
					postponeBtn.addEventListener("click", () => {
						void this.plugin.postponeTimeBlock(block.id);
					});
				}
			}
		}

		// Footer
		const footer = container.createDiv({ cls: "learnflow-sp-footer" });
		const openDashBtn = footer.createEl("button", {
			cls: "learnflow-sp-btn",
			attr: { type: "button" },
		});
		const dashIcon = openDashBtn.createSpan({ cls: "learnflow-sp-btn-icon" });
		setIcon(dashIcon, "layout-dashboard");
		openDashBtn.createSpan({ text: "Open Full Dashboard" });
		openDashBtn.addEventListener("click", () => {
			void this.plugin.activateDashboardView("today");
		});
	}
}
