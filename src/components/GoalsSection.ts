import { setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import { LearningGoal } from "../types";
import {
	formatDailyHours,
	formatDuration,
	getGoalStats,
} from "../utils/goalHelpers";
import { getPlanStats } from "../utils/planHelpers";

export type GoalFilter = "All" | "Active" | "Inactive";

export function renderGoalsSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	currentFilter: GoalFilter,
	onFilterChange: (filter: GoalFilter) => void
): void {
	const goals = plugin.data.goals;
	const stats = getGoalStats(goals);

	// Header row for Learning Goals section
	const header = parent.createDiv({ cls: "learnflow-section-header" });
	const headerText = header.createDiv({ cls: "learnflow-section-title-group" });
	headerText.createEl("h2", {
		text: "Learning Goals",
		cls: "learnflow-section-title",
	});
	headerText.createEl("p", {
		text: "Create, edit, and organize each learning goal with its duration, level, and daily study time.",
		cls: "learnflow-muted-text",
	});

	const headerActions = header.createDiv({ cls: "learnflow-header-actions" });
	const uploadPdfBtn = headerActions.createEl("button", {
		cls: "learnflow-btn",
		attr: {
			type: "button",
			"aria-label": "Upload syllabus PDF",
		},
	});
	const uploadPdfIcon = uploadPdfBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(uploadPdfIcon, "file-up");
	uploadPdfBtn.createSpan({ text: "Upload Syllabus PDF" });
	uploadPdfBtn.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		void plugin.openSyllabusUpload();
	});

	const addBtn = headerActions.createEl("button", {
		cls: "learnflow-btn mod-cta",
		attr: {
			type: "button",
			"aria-label": "Add new learning goal",
		},
	});
	const addIcon = addBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(addIcon, "plus");
	addBtn.createSpan({ text: "Add Goal" });
	addBtn.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		plugin.openCreateGoalModal();
	});

	// Empty state when no goals exist at all
	if (goals.length === 0) {
		const emptyCard = parent.createDiv({ cls: "learnflow-empty-state" });
		const emptyIcon = emptyCard.createDiv({ cls: "learnflow-empty-icon" });
		setIcon(emptyIcon, "target");
		emptyCard.createEl("h3", {
			text: "No learning goals yet",
			cls: "learnflow-empty-title",
		});
		emptyCard.createEl("p", {
			text: "Start by adding your first learning goal with your target duration, knowledge level, and daily study hours.",
			cls: "learnflow-muted-text",
		});
		const firstBtn = emptyCard.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: { type: "button" },
		});
		const firstIcon = firstBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(firstIcon, "plus");
		firstBtn.createSpan({ text: "Add Your First Goal" });
		firstBtn.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			plugin.openCreateGoalModal();
		});
		return;
	}

	// Filter bar
	const filterBar = parent.createDiv({
		cls: "learnflow-filter-bar",
		attr: { role: "group", "aria-label": "Filter learning goals by status" },
	});

	const filters: { key: GoalFilter; label: string; count: number }[] = [
		{ key: "All", label: "All", count: stats.total },
		{ key: "Active", label: "Active", count: stats.active },
		{ key: "Inactive", label: "Inactive", count: stats.inactive },
	];

	for (const f of filters) {
		const btn = filterBar.createEl("button", {
			cls:
				currentFilter === f.key
					? "learnflow-filter-pill is-active"
					: "learnflow-filter-pill",
			attr: { type: "button" },
		});
		btn.createSpan({ text: f.label });
		btn.createSpan({
			text: String(f.count),
			cls: "learnflow-filter-count",
		});
		btn.addEventListener("click", () => onFilterChange(f.key));
	}

	const activeGoals = goals.filter((g) => g.status === "Active");
	const inactiveGoals = goals.filter((g) => g.status === "Inactive");

	if (currentFilter === "All") {
		if (activeGoals.length > 0) {
			renderGoalGroup(parent, "Active Goals", activeGoals, plugin);
		}
		if (inactiveGoals.length > 0) {
			renderGoalGroup(parent, "Inactive Goals", inactiveGoals, plugin);
		}
		return;
	}

	const filtered = currentFilter === "Active" ? activeGoals : inactiveGoals;
	if (filtered.length === 0) {
		const emptyFilter = parent.createDiv({ cls: "learnflow-empty-state" });
		emptyFilter.createEl("p", {
			text: `No ${currentFilter.toLowerCase()} learning goals found.`,
			cls: "learnflow-muted-text",
		});
		return;
	}

	renderGoalGroup(parent, `${currentFilter} Goals`, filtered, plugin);
}

function renderGoalGroup(
	parent: HTMLElement,
	heading: string,
	goals: LearningGoal[],
	plugin: LearnFlowPlugin
): void {
	const section = parent.createDiv({ cls: "learnflow-goal-group" });

	const groupHeader = section.createDiv({ cls: "learnflow-goal-group-header" });
	groupHeader.createEl("h3", {
		text: heading,
		cls: "learnflow-goal-group-title",
	});
	groupHeader.createSpan({
		text: String(goals.length),
		cls: "learnflow-goal-group-count",
	});

	const grid = section.createDiv({ cls: "learnflow-goals-grid" });
	for (const goal of goals) {
		renderGoalCard(grid, goal, plugin);
	}
}

function renderGoalCard(
	parent: HTMLElement,
	goal: LearningGoal,
	plugin: LearnFlowPlugin
): void {
	const isActive = goal.status === "Active";
	const card = parent.createDiv({
		cls: isActive
			? "learnflow-goal-card"
			: "learnflow-goal-card is-inactive",
	});

	// Top row: Name + Status badge
	const topRow = card.createDiv({ cls: "learnflow-goal-card-top" });
	topRow.createEl("h4", {
		text: goal.name,
		cls: "learnflow-goal-name",
	});

	topRow.createSpan({
		text: goal.status,
		cls: isActive
			? "learnflow-status-pill is-active"
			: "learnflow-status-pill is-inactive",
	});

	// Description
	card.createEl("p", {
		text: goal.description || "No description provided.",
		cls: goal.description
			? "learnflow-goal-desc"
			: "learnflow-goal-desc is-empty",
	});

	// Metadata badges row
	const metaRow = card.createDiv({ cls: "learnflow-goal-meta" });

	const levelClass = `learnflow-level-pill level-${goal.knowledgeLevel.toLowerCase()}`;
	metaRow.createSpan({
		text: goal.knowledgeLevel,
		cls: levelClass,
	});

	const durationChip = metaRow.createSpan({ cls: "learnflow-meta-chip" });
	const durationIcon = durationChip.createSpan({ cls: "learnflow-meta-icon" });
	setIcon(durationIcon, "calendar");
	durationChip.createSpan({
		text: formatDuration(goal.durationValue, goal.durationUnit),
	});

	const hoursChip = metaRow.createSpan({ cls: "learnflow-meta-chip" });
	const hoursIcon = hoursChip.createSpan({ cls: "learnflow-meta-icon" });
	setIcon(hoursIcon, "clock");
	hoursChip.createSpan({
		text: formatDailyHours(goal.dailyHours),
	});

	const savedPlan = plugin.data.plans[goal.id];
	if (savedPlan) {
		const planStats = getPlanStats(savedPlan);
		const planChip = metaRow.createSpan({
			cls: "learnflow-meta-chip learnflow-plan-ready-chip",
		});
		const planIcon = planChip.createSpan({ cls: "learnflow-meta-icon" });
		setIcon(planIcon, "sparkles");
		planChip.createSpan({
			text: `${planStats.moduleCount} modules · ${planStats.totalHours}h plan`,
		});
	}

	// Actions footer
	const actions = card.createDiv({ cls: "learnflow-goal-actions" });

	const leftActions = actions.createDiv({ cls: "learnflow-goal-actions-left" });

	const isGenerating = plugin.isGeneratingPlan(goal.id);
	const planBtn = leftActions.createEl("button", {
		cls: savedPlan
			? "learnflow-btn learnflow-btn-sm"
			: "learnflow-btn learnflow-btn-sm mod-cta",
		attr: {
			type: "button",
			"aria-label": savedPlan
				? `View learning plan for ${goal.name}`
				: `Generate learning plan for ${goal.name}`,
		},
	});
	planBtn.disabled = isGenerating;
	const planBtnIcon = planBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(planBtnIcon, savedPlan ? "book-open" : "sparkles");
	planBtn.createSpan({
		text: isGenerating
			? "Generating..."
			: savedPlan
			? "View Plan"
			: "Generate Learning Plan",
	});
	planBtn.addEventListener("click", () => {
		if (savedPlan) {
			void plugin.openGoalPlan(goal.id, false);
		} else {
			plugin.openGeneratePlanModal(goal);
		}
	});

	const toggleBtn = leftActions.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: {
			type: "button",
			"aria-label": isActive
				? `Mark ${goal.name} as inactive`
				: `Mark ${goal.name} as active`,
		},
	});
	const toggleIcon = toggleBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(toggleIcon, isActive ? "pause-circle" : "play-circle");
	toggleBtn.createSpan({ text: isActive ? "Set Inactive" : "Set Active" });
	toggleBtn.addEventListener("click", () => {
		void plugin.toggleGoalStatus(goal.id);
	});

	const rightActions = actions.createDiv({ cls: "learnflow-goal-actions-right" });

	const editBtn = rightActions.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: {
			type: "button",
			"aria-label": `Edit ${goal.name}`,
		},
	});
	const editIcon = editBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(editIcon, "pencil");
	editBtn.createSpan({ text: "Edit" });
	editBtn.addEventListener("click", () => {
		plugin.openEditGoalModal(goal);
	});

	const deleteBtn = rightActions.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm learnflow-btn-danger",
		attr: {
			type: "button",
			"aria-label": `Delete ${goal.name}`,
		},
	});
	const deleteIcon = deleteBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(deleteIcon, "trash-2");
	deleteBtn.createSpan({ text: "Delete" });
	deleteBtn.addEventListener("click", () => {
		plugin.openDeleteGoalModal(goal);
	});
}
