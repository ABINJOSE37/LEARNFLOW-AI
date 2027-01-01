import { setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import { LearningTopic, TimeBlock } from "../types";
import { getNoteDisplayName } from "../utils/noteHelpers";
import { getOverallProgressSummary, getTopicStatus } from "../utils/progressHelpers";
import {
	formatDurationMinutes,
	getTimeBlockDurationMinutes,
	sortTimeBlocks,
	toDateKey,
} from "../utils/timeBlockHelpers";

function resolveTopicInfo(
	plugin: LearnFlowPlugin,
	goalId: string,
	topicId: string
): { goalName: string; moduleTitle: string; topicTitle: string; linkedNotes: string[] } {
	const goal = plugin.data.goals.find((g) => g.id === goalId);
	const plan = plugin.data.plans[goalId];
	let topic: LearningTopic | undefined;
	let moduleTitle = "";
	if (plan) {
		for (const mod of plan.modules) {
			const found = mod.topics.find((t) => t.id === topicId);
			if (found) {
				topic = found;
				moduleTitle = mod.title;
				break;
			}
		}
	}
	return {
		goalName: goal?.name ?? "Unknown Goal",
		moduleTitle,
		topicTitle: topic?.title ?? "Unknown Topic",
		linkedNotes: topic?.linkedNotes ?? [],
	};
}

export function renderTimeBlocksSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	onOpenCalendar: () => void
): void {
	const header = parent.createDiv({ cls: "learnflow-section-header" });
	const titleGroup = header.createDiv({ cls: "learnflow-section-title-group" });
	titleGroup.createEl("h2", {
		text: "Time Blocks",
		cls: "learnflow-section-title",
	});
	titleGroup.createEl("p", {
		text: "Manage all scheduled study sessions across your learning goals.",
		cls: "learnflow-muted-text",
	});

	const headerActions = header.createDiv({ cls: "learnflow-header-actions" });
	const calBtn = headerActions.createEl("button", {
		cls: "learnflow-btn",
		attr: { type: "button" },
	});
	const calIcon = calBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(calIcon, "calendar-days");
	calBtn.createSpan({ text: "Open Calendar" });
	calBtn.addEventListener("click", onOpenCalendar);

	const addBtn = headerActions.createEl("button", {
		cls: "learnflow-btn mod-cta",
		attr: { type: "button" },
	});
	const addIcon = addBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(addIcon, "plus");
	addBtn.createSpan({ text: "Add Time Block" });
	addBtn.addEventListener("click", () => {
		plugin.openCreateTimeBlockModal(toDateKey(new Date()));
	});

	const blocks: TimeBlock[] = sortTimeBlocks(plugin.data.timeBlocks);
	if (blocks.length === 0) {
		const empty = parent.createDiv({ cls: "learnflow-empty-state" });
		const emptyIcon = empty.createDiv({ cls: "learnflow-empty-icon" });
		setIcon(emptyIcon, "clock");
		empty.createEl("h3", {
			text: "No study time blocks scheduled",
			cls: "learnflow-empty-title",
		});
		empty.createEl("p", {
			text: "Create a time block to allocate focused study hours for any topic in your learning plans.",
			cls: "learnflow-muted-text",
		});
		const firstBtn = empty.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: { type: "button" },
		});
		const firstIcon = firstBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(firstIcon, "plus");
		firstBtn.createSpan({ text: "Create Time Block" });
		firstBtn.addEventListener("click", () => {
			plugin.openCreateTimeBlockModal(toDateKey(new Date()));
		});
		return;
	}

	const list = parent.createDiv({ cls: "learnflow-timeblock-list" });
	for (const block of blocks) {
		const info = resolveTopicInfo(plugin, block.goalId, block.topicId);
		const durationMins = getTimeBlockDurationMinutes(
			block.startTime,
			block.endTime
		);

		const card = list.createDiv({
			cls: block.completed
				? "learnflow-timeblock-card is-completed"
				: "learnflow-timeblock-card",
		});

		const main = card.createDiv({ cls: "learnflow-timeblock-main" });
		const timeRow = main.createDiv({ cls: "learnflow-timeblock-time-row" });
		timeRow.createSpan({
			text: `${block.date} · ${block.startTime} – ${block.endTime}`,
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

		main.createDiv({
			text: info.topicTitle,
			cls: "learnflow-timeblock-topic",
		});
		main.createDiv({
			text: info.moduleTitle
				? `${info.goalName} · ${info.moduleTitle}`
				: info.goalName,
			cls: "learnflow-muted-text",
		});

		const actions = card.createDiv({ cls: "learnflow-timeblock-actions" });
		const toggleBtn = actions.createEl("button", {
			cls: block.completed
				? "learnflow-btn learnflow-btn-sm"
				: "learnflow-btn learnflow-btn-sm mod-cta",
			attr: { type: "button" },
		});
		const toggleIcon = toggleBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(toggleIcon, block.completed ? "rotate-ccw" : "check");
		toggleBtn.createSpan({
			text: block.completed ? "Mark Pending" : "Mark Completed",
		});
		toggleBtn.addEventListener("click", () => {
			void plugin.toggleTimeBlockCompleted(block.id);
		});

		if (info.linkedNotes.length > 0) {
			const noteBtn = actions.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button" },
			});
			const noteIcon = noteBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(noteIcon, "file-text");
			noteBtn.createSpan({ text: "Open Note" });
			noteBtn.addEventListener("click", () => {
				void plugin.openLinkedNote(info.linkedNotes[0]);
			});
		}

		const editBtn = actions.createEl("button", {
			cls: "learnflow-btn learnflow-btn-sm",
			attr: { type: "button" },
		});
		const editIcon = editBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(editIcon, "pencil");
		editBtn.createSpan({ text: "Edit" });
		editBtn.addEventListener("click", () => {
			plugin.openEditTimeBlockModal(block);
		});

		const delBtn = actions.createEl("button", {
			cls: "learnflow-btn learnflow-btn-sm learnflow-btn-danger",
			attr: { type: "button" },
		});
		const delIcon = delBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(delIcon, "trash-2");
		delBtn.createSpan({ text: "Delete" });
		delBtn.addEventListener("click", () => {
			plugin.openDeleteTimeBlockModal(block);
		});
	}
}

export function renderLinkedNotesSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	onOpenPlans: () => void
): void {
	const header = parent.createDiv({ cls: "learnflow-section-header" });
	const titleGroup = header.createDiv({ cls: "learnflow-section-title-group" });
	titleGroup.createEl("h2", {
		text: "Linked Learning Notes",
		cls: "learnflow-section-title",
	});
	titleGroup.createEl("p", {
		text: "Create, link, and open Obsidian study notes connected to your learning topics.",
		cls: "learnflow-muted-text",
	});

	const plans = Object.values(plugin.data.plans);
	if (plans.length === 0) {
		const empty = parent.createDiv({ cls: "learnflow-empty-state" });
		const emptyIcon = empty.createDiv({ cls: "learnflow-empty-icon" });
		setIcon(emptyIcon, "file-text");
		empty.createEl("h3", {
			text: "No learning plans yet",
			cls: "learnflow-empty-title",
		});
		empty.createEl("p", {
			text: "Generate a learning plan for a goal first to create and link Obsidian notes to its topics.",
			cls: "learnflow-muted-text",
		});
		const goBtn = empty.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: { type: "button" },
		});
		goBtn.createSpan({ text: "Go to Learning Plans" });
		goBtn.addEventListener("click", onOpenPlans);
		return;
	}

	for (const goal of plugin.data.goals) {
		const plan = plugin.data.plans[goal.id];
		if (!plan) continue;

		const group = parent.createDiv({ cls: "learnflow-goal-group" });
		const groupHeader = group.createDiv({ cls: "learnflow-goal-group-header" });
		groupHeader.createEl("h3", {
			text: goal.name,
			cls: "learnflow-goal-group-title",
		});

		const topics = plan.modules.flatMap((m) => m.topics);
		const linkedTopicCount = topics.filter(
			(t) => (t.linkedNotes?.length ?? 0) > 0
		).length;
		groupHeader.createSpan({
			text: `${linkedTopicCount}/${topics.length} linked`,
			cls: "learnflow-goal-group-count",
		});

		const list = group.createDiv({ cls: "learnflow-linked-notes-directory" });
		for (const topic of topics) {
			const linked = topic.linkedNotes ?? [];
			const card = list.createDiv({ cls: "learnflow-topic-card" });

			const top = card.createDiv({ cls: "learnflow-topic-top" });
			top.createEl("h4", {
				text: topic.title,
				cls: "learnflow-topic-title",
			});

			const right = top.createDiv({ cls: "learnflow-topic-badges" });
			right.createSpan({
				text: linked.length > 0 ? `Note Linked (${linked.length})` : "No Linked Note",
				cls:
					linked.length > 0
						? "learnflow-status-pill is-active"
						: "learnflow-status-pill is-inactive",
			});

			const createBtn = right.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button" },
			});
			const createIcon = createBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(createIcon, "file-plus");
			createBtn.createSpan({ text: "Create Note" });
			createBtn.addEventListener("click", () => {
				void plugin.createLearningNoteForTopic(goal.id, topic.id);
			});

			const linkBtn = right.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button" },
			});
			const linkIcon = linkBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(linkIcon, "link");
			linkBtn.createSpan({ text: "Link Existing" });
			linkBtn.addEventListener("click", () => {
				plugin.openLinkExistingNoteModal(goal.id, topic.id);
			});

			if (linked.length > 0) {
				const notesList = card.createDiv({ cls: "learnflow-linked-notes-list" });
				for (const notePath of linked) {
					const row = notesList.createDiv({ cls: "learnflow-linked-note-row" });
					const info = row.createDiv({ cls: "learnflow-linked-note-info" });
					const fileIcon = info.createSpan({ cls: "learnflow-meta-icon" });
					setIcon(fileIcon, "file-text");
					info.createSpan({
						text: getNoteDisplayName(notePath),
						cls: "learnflow-linked-note-name",
					});
					info.createSpan({
						text: notePath,
						cls: "learnflow-linked-note-path",
					});

					const rowActions = row.createDiv({
						cls: "learnflow-linked-note-actions",
					});
					const openBtn = rowActions.createEl("button", {
						cls: "learnflow-btn learnflow-btn-sm mod-cta",
						attr: { type: "button" },
					});
					const openIcon = openBtn.createSpan({ cls: "learnflow-btn-icon" });
					setIcon(openIcon, "external-link");
					openBtn.createSpan({ text: "Open Note" });
					openBtn.addEventListener("click", () => {
						void plugin.openLinkedNote(notePath);
					});

					const unlinkBtn = rowActions.createEl("button", {
						cls: "learnflow-btn learnflow-btn-sm learnflow-btn-danger",
						attr: { type: "button" },
					});
					const unlinkIcon = unlinkBtn.createSpan({
						cls: "learnflow-btn-icon",
					});
					setIcon(unlinkIcon, "unlink");
					unlinkBtn.createSpan({ text: "Unlink" });
					unlinkBtn.addEventListener("click", () => {
						void plugin.unlinkNoteFromTopic(goal.id, topic.id, notePath);
					});
				}
			}
		}
	}
}

export function renderProgressTrackingSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	onOpenPlanForGoal: (goalId: string) => void
): void {
	const header = parent.createDiv({ cls: "learnflow-section-header" });
	const titleGroup = header.createDiv({ cls: "learnflow-section-title-group" });
	titleGroup.createEl("h2", {
		text: "Progress Tracking",
		cls: "learnflow-section-title",
	});
	titleGroup.createEl("p", {
		text: "Track topic completion across all active learning goals and compare scheduled vs completed study hours.",
		cls: "learnflow-muted-text",
	});

	const todayKey = toDateKey(new Date());
	const overall = getOverallProgressSummary(
		plugin.data.goals,
		plugin.data.plans,
		plugin.data.timeBlocks,
		todayKey
	);

	const statsGrid = parent.createDiv({ cls: "learnflow-stats-grid" });
	const cards = [
		{
			label: "Total Topics",
			val: String(overall.totalTopics),
			hint: `${overall.activeGoalsCount} active goals`,
			icon: "layers",
		},
		{
			label: "Completed Topics",
			val: String(overall.completedTopics),
			hint: `${overall.overallPercentage}% overall`,
			icon: "check-circle",
		},
		{
			label: "In Progress",
			val: String(overall.inProgressTopics),
			hint: `${overall.notStartedTopics} not started`,
			icon: "loader",
		},
		{
			label: "Weekly Study Hours",
			val: `${overall.weeklyActivity.completedHours}h`,
			hint: `of ${overall.weeklyActivity.allocatedHours}h scheduled`,
			icon: "clock",
		},
	];
	for (const c of cards) {
		const card = statsGrid.createDiv({ cls: "learnflow-stat-card" });
		const top = card.createDiv({ cls: "learnflow-stat-top" });
		top.createSpan({ text: c.label, cls: "learnflow-stat-label" });
		const iconEl = top.createSpan({ cls: "learnflow-stat-icon" });
		setIcon(iconEl, c.icon);
		card.createDiv({ text: c.val, cls: "learnflow-stat-value" });
		card.createDiv({ text: c.hint, cls: "learnflow-stat-hint" });
	}

	const panel = parent.createDiv({ cls: "learnflow-panel" });
	panel.createEl("h3", {
		text: "Active Goals Breakdown",
		cls: "learnflow-panel-title",
	});

	if (overall.goalProgressList.length === 0) {
		panel.createEl("p", {
			text: "No active learning goals found.",
			cls: "learnflow-muted-text",
		});
		return;
	}

	const list = panel.createDiv({ cls: "learnflow-goal-progress-list" });
	for (const gp of overall.goalProgressList) {
		const item = list.createDiv({ cls: "learnflow-goal-progress-item" });
		const top = item.createDiv({ cls: "learnflow-goal-progress-top" });
		const btn = top.createEl("button", {
			text: gp.goalName,
			cls: "learnflow-goal-progress-name",
			attr: { type: "button" },
		});
		btn.addEventListener("click", () => onOpenPlanForGoal(gp.goalId));
		top.createSpan({
			text: gp.hasPlan ? `${gp.percentage}%` : "No plan",
			cls: "learnflow-progress-pct",
		});

		if (gp.hasPlan) {
			const track = item.createDiv({ cls: "learnflow-progress-track" });
			const fill = track.createDiv({ cls: "learnflow-progress-fill" });
			fill.style.width = `${gp.percentage}%`;

			const plan = plugin.data.plans[gp.goalId];
			const topics = plan?.modules.flatMap((m) => m.topics) ?? [];
			const countsRow = item.createDiv({ cls: "learnflow-goal-progress-counts" });
			countsRow.createSpan({
				text: `${gp.totalTopics} total`,
				cls: "learnflow-meta-chip",
			});
			countsRow.createSpan({
				text: `${gp.completedTopics} completed`,
				cls: "learnflow-meta-chip is-completed-chip",
			});
			countsRow.createSpan({
				text: `${gp.inProgressTopics} in progress`,
				cls: "learnflow-meta-chip",
			});
			countsRow.createSpan({
				text: `${gp.notStartedTopics} not started`,
				cls: "learnflow-meta-chip",
			});

			const topicPills = item.createDiv({ cls: "learnflow-goal-progress-counts" });
			for (const t of topics.slice(0, 6)) {
				const st = getTopicStatus(t);
				topicPills.createSpan({
					text: `${t.title}: ${st}`,
					cls:
						st === "Completed"
							? "learnflow-meta-chip is-completed-chip"
							: "learnflow-meta-chip",
				});
			}
		}
	}
}
