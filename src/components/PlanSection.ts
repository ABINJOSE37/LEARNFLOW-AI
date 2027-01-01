import { setIcon } from "obsidian";
import { PrerequisiteModal } from "../modals/PrerequisiteModal";
import type LearnFlowPlugin from "../main";
import {
	LearningGoal,
	LearningModule,
	LearningPlan,
	LearningTopic,
	TopicStatus,
} from "../types";
import { formatDailyHours, formatDuration } from "../utils/goalHelpers";
import { getNoteDisplayName } from "../utils/noteHelpers";
import { getModuleTotalHours, getPlanStats } from "../utils/planHelpers";
import { getGoalProgressSummary, getTopicStatus } from "../utils/progressHelpers";

export interface PlanSectionCallbacks {
	onSelectGoal: (goalId: string) => void;
	onBackToGoals: () => void;
	onToggleModule: (moduleKey: string) => void;
	onExpandAll: (moduleKeys: string[]) => void;
	onCollapseAll: (moduleKeys: string[]) => void;
}

export function renderPlanSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	selectedGoalId: string | null,
	collapsedModules: Set<string>,
	callbacks: PlanSectionCallbacks
): void {
	const goals = plugin.data.goals;

	if (goals.length === 0) {
		const emptyCard = parent.createDiv({ cls: "learnflow-empty-state" });
		const emptyIcon = emptyCard.createDiv({ cls: "learnflow-empty-icon" });
		setIcon(emptyIcon, "sparkles");
		emptyCard.createEl("h3", {
			text: "Create a learning goal first",
			cls: "learnflow-empty-title",
		});
		emptyCard.createEl("p", {
			text: "Add a learning goal with your knowledge level, duration, and daily study hours to generate an AI learning plan.",
			cls: "learnflow-muted-text",
		});
		const addBtn = emptyCard.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: { type: "button" },
		});
		const addIcon = addBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(addIcon, "plus");
		addBtn.createSpan({ text: "Add Learning Goal" });
		addBtn.addEventListener("click", () => plugin.openCreateGoalModal());

		const pdfEmptyBtn = emptyCard.createEl("button", {
			cls: "learnflow-btn",
			attr: { type: "button" },
		});
		const pdfEmptyIcon = pdfEmptyBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(pdfEmptyIcon, "file-up");
		pdfEmptyBtn.createSpan({ text: "Upload Syllabus PDF" });
		pdfEmptyBtn.addEventListener("click", () => {
			void plugin.openSyllabusUpload();
		});
		return;
	}

	const goal =
		goals.find((g) => g.id === selectedGoalId) ??
		goals.find((g) => g.status === "Active") ??
		goals[0];

	const savedPlan = plugin.data.plans[goal.id];
	const isGenerating = plugin.isGeneratingPlan(goal.id);
	const errorMessage = plugin.getPlanError(goal.id);

	renderPlanHeader(parent, goals, goal, savedPlan, isGenerating, plugin, callbacks);

	if (errorMessage) {
		renderPlanErrorBanner(parent, errorMessage, isGenerating, goal, plugin);
	}

	if (isGenerating) {
		renderPlanLoadingState(parent, goal);
		return;
	}

	if (!savedPlan) {
		renderNoPlanState(parent, goal, isGenerating, plugin);
		return;
	}

	renderSavedPlan(parent, savedPlan, collapsedModules, callbacks, plugin);
}

function renderPlanHeader(
	parent: HTMLElement,
	allGoals: LearningGoal[],
	goal: LearningGoal,
	savedPlan: LearningPlan | undefined,
	isGenerating: boolean,
	plugin: LearnFlowPlugin,
	callbacks: PlanSectionCallbacks
): void {
	const topBar = parent.createDiv({ cls: "learnflow-plan-topbar" });

	const backBtn = topBar.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button" },
	});
	const backIcon = backBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(backIcon, "arrow-left");
	backBtn.createSpan({ text: "Back to Goals" });
	backBtn.addEventListener("click", callbacks.onBackToGoals);

	if (allGoals.length > 1) {
		const switcher = topBar.createDiv({ cls: "learnflow-plan-switcher" });
		switcher.createEl("label", {
			text: "Goal:",
			cls: "learnflow-plan-switcher-label",
			attr: { for: "learnflow-plan-goal-select" },
		});
		const select = switcher.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-plan-goal-select" },
		});
		for (const item of allGoals) {
			const hasPlanMark = plugin.data.plans[item.id] ? " (Plan ready)" : "";
			select.createEl("option", {
				text: `${item.name}${hasPlanMark}`,
				value: item.id,
			});
		}
		select.value = goal.id;
		select.addEventListener("change", () => {
			callbacks.onSelectGoal(select.value);
		});
	}

	const headerCard = parent.createDiv({ cls: "learnflow-plan-header-card" });
	const headerMain = headerCard.createDiv({ cls: "learnflow-plan-header-main" });
	headerMain.createEl("h2", {
		text: goal.name,
		cls: "learnflow-plan-goal-title",
	});
	if (goal.description) {
		headerMain.createEl("p", {
			text: goal.description,
			cls: "learnflow-muted-text",
		});
	}

	const metaRow = headerMain.createDiv({ cls: "learnflow-goal-meta" });
	metaRow.createSpan({
		text: goal.knowledgeLevel,
		cls: `learnflow-level-pill level-${goal.knowledgeLevel.toLowerCase()}`,
	});
	metaRow.createSpan({
		text: formatDuration(goal.durationValue, goal.durationUnit),
		cls: "learnflow-meta-chip",
	});
	metaRow.createSpan({
		text: formatDailyHours(goal.dailyHours),
		cls: "learnflow-meta-chip",
	});
	metaRow.createSpan({
		text: goal.status,
		cls:
			goal.status === "Active"
				? "learnflow-status-pill is-active"
				: "learnflow-status-pill is-inactive",
	});

	const headerActions = headerCard.createDiv({ cls: "learnflow-plan-header-actions" });
	const actionBtn = headerActions.createEl("button", {
		cls: "learnflow-btn mod-cta",
		attr: {
			type: "button",
			"aria-label": savedPlan
				? `Regenerate learning plan for ${goal.name}`
				: `Generate learning plan for ${goal.name}`,
		},
	});
	actionBtn.disabled = isGenerating;
	const actionIcon = actionBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(actionIcon, savedPlan ? "refresh-cw" : "sparkles");
	actionBtn.createSpan({
		text: isGenerating
			? "Generating..."
			: savedPlan
			? "Regenerate Plan"
			: "Generate Learning Plan",
	});
	actionBtn.addEventListener("click", () => {
		plugin.openGeneratePlanModal(goal);
	});
}

function renderPlanErrorBanner(
	parent: HTMLElement,
	message: string,
	isGenerating: boolean,
	goal: LearningGoal,
	plugin: LearnFlowPlugin
): void {
	const banner = parent.createDiv({
		cls: "learnflow-error-banner",
		attr: { role: "alert" },
	});

	const content = banner.createDiv({ cls: "learnflow-error-content" });
	const iconEl = content.createSpan({ cls: "learnflow-error-icon" });
	setIcon(iconEl, "alert-triangle");

	const textGroup = content.createDiv({ cls: "learnflow-error-text-group" });
	textGroup.createEl("strong", { text: "Could not generate learning plan" });
	textGroup.createEl("p", { text: message, cls: "learnflow-error-message" });

	const actions = banner.createDiv({ cls: "learnflow-error-actions" });
	if (message.toLowerCase().includes("api key") || message.toLowerCase().includes("settings")) {
		const settingsBtn = actions.createEl("button", {
			text: "Open Settings",
			cls: "learnflow-btn learnflow-btn-sm",
			attr: { type: "button" },
		});
		settingsBtn.addEventListener("click", () => plugin.openPluginSettings());
	}

	const retryBtn = actions.createEl("button", {
		text: "Try Again",
		cls: "learnflow-btn learnflow-btn-sm mod-cta",
		attr: { type: "button" },
	});
	retryBtn.disabled = isGenerating;
	retryBtn.addEventListener("click", () => {
		plugin.openGeneratePlanModal(goal);
	});
}

function renderPlanLoadingState(parent: HTMLElement, goal: LearningGoal): void {
	const card = parent.createDiv({ cls: "learnflow-loading-card" });
	card.createDiv({ cls: "learnflow-spinner", attr: { "aria-hidden": "true" } });
	card.createEl("h3", {
		text: "Generating your personalised learning plan...",
		cls: "learnflow-loading-title",
	});
	card.createEl("p", {
		text: `Analyzing "${goal.name}" (${goal.knowledgeLevel}, ${formatDuration(
			goal.durationValue,
			goal.durationUnit
		)}, ${formatDailyHours(goal.dailyHours)}) with Gemini AI.`,
		cls: "learnflow-muted-text",
	});
}

function renderNoPlanState(
	parent: HTMLElement,
	goal: LearningGoal,
	isGenerating: boolean,
	plugin: LearnFlowPlugin
): void {
	const emptyCard = parent.createDiv({ cls: "learnflow-empty-state" });
	const emptyIcon = emptyCard.createDiv({ cls: "learnflow-empty-icon" });
	setIcon(emptyIcon, "sparkles");
	emptyCard.createEl("h3", {
		text: "No learning plan generated yet",
		cls: "learnflow-empty-title",
	});
	emptyCard.createEl("p", {
		text: `Generate a structured curriculum for "${goal.name}" including ordered modules, topics, subtopics, importance, difficulty, time estimates, and study activities.`,
		cls: "learnflow-muted-text",
	});
	const noPlanBtns = emptyCard.createDiv({ cls: "learnflow-empty-actions" });
	const genBtn = noPlanBtns.createEl("button", {
		cls: "learnflow-btn mod-cta",
		attr: { type: "button" },
	});
	genBtn.disabled = isGenerating;
	const genIcon = genBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(genIcon, "sparkles");
	genBtn.createSpan({ text: "Generate Learning Plan" });
	genBtn.addEventListener("click", () => {
		plugin.openGeneratePlanModal(goal);
	});
}

function renderSavedPlan(
	parent: HTMLElement,
	plan: LearningPlan,
	collapsedModules: Set<string>,
	callbacks: PlanSectionCallbacks,
	plugin: LearnFlowPlugin
): void {
	const stats = getPlanStats(plan);
	const goalObj = plugin.data.goals.find((g) => g.id === plan.goalId);
	const goalProgress = goalObj
		? getGoalProgressSummary(goalObj, plan)
		: null;
	const moduleKeys = plan.modules.map((mod) => getModuleKey(plan.goalId, mod.id));

	// Summary bar
	const summaryCard = parent.createDiv({ cls: "learnflow-plan-summary-card" });
	summaryCard.createEl("p", {
		text: plan.summary,
		cls: "learnflow-plan-summary-text",
	});

	if (goalProgress) {
		const progressRow = summaryCard.createDiv({
			cls: "learnflow-plan-progress-row",
		});
		const progressHeader = progressRow.createDiv({
			cls: "learnflow-progress-header",
		});
		progressHeader.createSpan({
			text: `Goal Progress: ${goalProgress.completedTopics} of ${goalProgress.totalTopics} topics completed`,
			cls: "learnflow-progress-label",
		});
		progressHeader.createSpan({
			text: `${goalProgress.percentage}%`,
			cls: "learnflow-progress-pct",
		});
		const barTrack = progressRow.createDiv({ cls: "learnflow-progress-track" });
		const barFill = barTrack.createDiv({ cls: "learnflow-progress-fill" });
		barFill.style.width = `${goalProgress.percentage}%`;
	}

	const metricsBar = summaryCard.createDiv({ cls: "learnflow-plan-metrics-bar" });
	const metrics = metricsBar.createDiv({ cls: "learnflow-plan-metrics" });
	metrics.createSpan({
		text: `${stats.moduleCount} ${stats.moduleCount === 1 ? "Module" : "Modules"}`,
		cls: "learnflow-meta-chip",
	});
	metrics.createSpan({
		text: `${stats.topicCount} ${stats.topicCount === 1 ? "Topic" : "Topics"}`,
		cls: "learnflow-meta-chip",
	});
	metrics.createSpan({
		text: `${stats.totalHours} Est. Hours`,
		cls: "learnflow-meta-chip",
	});
	const generatedDate = formatGeneratedDate(plan.generatedAt);
	if (generatedDate) {
		metrics.createSpan({
			text: `Generated ${generatedDate}`,
			cls: "learnflow-meta-chip",
		});
	}

	const collapseControls = metricsBar.createDiv({
		cls: "learnflow-plan-collapse-controls",
	});
	const expandAllBtn = collapseControls.createEl("button", {
		text: "Expand All",
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button" },
	});
	expandAllBtn.addEventListener("click", () => callbacks.onExpandAll(moduleKeys));

	const collapseAllBtn = collapseControls.createEl("button", {
		text: "Collapse All",
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button" },
	});
	collapseAllBtn.addEventListener("click", () =>
		callbacks.onCollapseAll(moduleKeys)
	);

	// Modules list
	const modulesList = parent.createDiv({ cls: "learnflow-modules-list" });
	for (const mod of plan.modules) {
		renderModuleCard(
			modulesList,
			plan.goalId,
			mod,
			collapsedModules,
			callbacks.onToggleModule,
			plan,
			plugin
		);
	}
}

function renderModuleCard(
	parent: HTMLElement,
	goalId: string,
	mod: LearningModule,
	collapsedModules: Set<string>,
	onToggleModule: (moduleKey: string) => void,
	plan: LearningPlan,
	plugin: LearnFlowPlugin
): void {
	const moduleKey = getModuleKey(goalId, mod.id);
	const isExpanded = !collapsedModules.has(moduleKey);
	const moduleHours = getModuleTotalHours(mod);

	const card = parent.createDiv({ cls: "learnflow-module-card" });

	const toggleBtn = card.createEl("button", {
		cls: "learnflow-module-header",
		attr: {
			type: "button",
			"aria-expanded": String(isExpanded),
		},
	});

	const leftGroup = toggleBtn.createDiv({ cls: "learnflow-module-header-left" });
	const chevron = leftGroup.createSpan({ cls: "learnflow-module-chevron" });
	setIcon(chevron, isExpanded ? "chevron-down" : "chevron-right");

	const titleWrap = leftGroup.createDiv({ cls: "learnflow-module-title-wrap" });
	const titleLine = titleWrap.createDiv({ cls: "learnflow-module-title-line" });
	titleLine.createSpan({
		text: `Module ${mod.order}`,
		cls: "learnflow-module-order",
	});
	titleLine.createEl("h3", {
		text: mod.title,
		cls: "learnflow-module-title",
	});
	titleWrap.createEl("p", {
		text: mod.description,
		cls: "learnflow-module-desc",
	});

	const rightMeta = toggleBtn.createDiv({ cls: "learnflow-module-header-meta" });
	rightMeta.createSpan({
		text: `${mod.topics.length} ${mod.topics.length === 1 ? "topic" : "topics"} · ${moduleHours}h`,
		cls: "learnflow-meta-chip",
	});

	toggleBtn.addEventListener("click", () => onToggleModule(moduleKey));

	if (!isExpanded) {
		return;
	}

	const body = card.createDiv({ cls: "learnflow-module-body" });
	for (const topic of mod.topics) {
		renderTopicCard(body, topic, plan, plugin);
	}
}

function renderTopicCard(parent: HTMLElement, topic: LearningTopic, plan: LearningPlan, plugin: LearnFlowPlugin): void {
	const topicCard = parent.createDiv({ cls: "learnflow-topic-card" });

	const topRow = topicCard.createDiv({ cls: "learnflow-topic-top" });
	topRow.createEl("h4", {
		text: topic.title,
		cls: "learnflow-topic-title",
	});

	const badges = topRow.createDiv({ cls: "learnflow-topic-badges" });
	badges.createSpan({
		text: `${topic.importance} Importance`,
		cls: `learnflow-importance-pill importance-${topic.importance.toLowerCase()}`,
	});
	badges.createSpan({
		text: topic.difficulty,
		cls: `learnflow-level-pill level-${topic.difficulty.toLowerCase()}`,
	});

	const timeChip = badges.createSpan({ cls: "learnflow-meta-chip" });
	const timeIcon = timeChip.createSpan({ cls: "learnflow-meta-icon" });
	setIcon(timeIcon, "clock");
	timeChip.createSpan({
		text: `${topic.estimatedHours} ${topic.estimatedHours === 1 ? "hr" : "hrs"}`,
	});

	const currentStatus = getTopicStatus(topic);
	const statusWrap = badges.createDiv({ cls: "learnflow-topic-status-wrap" });
	const statusSelect = statusWrap.createEl("select", {
		cls: `dropdown learnflow-topic-status-select status-${currentStatus
			.toLowerCase()
			.replace(/\s+/g, "-")}`,
		attr: {
			"aria-label": `Progress status for ${topic.title}`,
		},
	});
	const statuses: TopicStatus[] = ["Not Started", "In Progress", "Completed"];
	for (const st of statuses) {
		statusSelect.createEl("option", { text: st, value: st });
	}
	statusSelect.value = currentStatus;
	statusSelect.addEventListener("change", () => {
		void plugin.updateTopicStatus(
			plan.goalId,
			topic.id,
			statusSelect.value as TopicStatus
		);
	});

	const prerequisiteSection = topicCard.createDiv({ cls: "learnflow-prerequisite-section" });
	const prerequisiteHeader = prerequisiteSection.createDiv({ cls: "learnflow-prerequisite-header" });
	prerequisiteHeader.createEl("span", {
		text: "Prerequisites",
		cls: "learnflow-topic-col-label",
	});
	const manageBtn = prerequisiteHeader.createEl("button", {
		text: "Manage",
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button" },
	});
	manageBtn.addEventListener("click", () => {
		new PrerequisiteModal(plugin.app, {
			plan,
			topic,
			onSave: (prerequisiteIds) => plugin.updateTopicPrerequisites(plan.goalId, topic.id, prerequisiteIds),
		}).open();
	});
	const prerequisiteNames = (topic.prerequisites ?? [])
		.map((id) => plan.modules.flatMap((module) => module.topics).find((item) => item.id === id)?.title)
		.filter((name): name is string => Boolean(name));
	if (prerequisiteNames.length > 0) {
		const prerequisiteTags = prerequisiteSection.createDiv({ cls: "learnflow-prerequisite-tags" });
		for (const name of prerequisiteNames) prerequisiteTags.createSpan({ text: name, cls: "learnflow-prerequisite-tag" });
	} else {
		prerequisiteSection.createEl("p", { text: "No prerequisites selected.", cls: "learnflow-prerequisite-empty" });
	}

	// Linked Learning Notes (Step 7)
	const notesSection = topicCard.createDiv({ cls: "learnflow-notes-section" });
	const notesHeader = notesSection.createDiv({ cls: "learnflow-prerequisite-header" });
	const notesTitleGroup = notesHeader.createDiv({ cls: "learnflow-notes-title-group" });
	notesTitleGroup.createEl("span", {
		text: "Linked Notes",
		cls: "learnflow-topic-col-label",
	});
	const linkedNotes = topic.linkedNotes ?? [];
	notesTitleGroup.createSpan({
		text: linkedNotes.length > 0 ? `Note Linked (${linkedNotes.length})` : "No Linked Note",
		cls:
			linkedNotes.length > 0
				? "learnflow-status-pill is-active"
				: "learnflow-status-pill is-inactive",
	});

	const noteActions = notesHeader.createDiv({ cls: "learnflow-notes-actions" });

	const createNoteBtn = noteActions.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: {
			type: "button",
			"aria-label": `Create learning note for ${topic.title}`,
		},
	});
	const createNoteIcon = createNoteBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(createNoteIcon, "file-plus");
	createNoteBtn.createSpan({ text: "Create Note" });
	createNoteBtn.addEventListener("click", () => {
		void plugin.createLearningNoteForTopic(plan.goalId, topic.id);
	});

	const linkNoteBtn = noteActions.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: {
			type: "button",
			"aria-label": `Link existing note to ${topic.title}`,
		},
	});
	const linkNoteIcon = linkNoteBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(linkNoteIcon, "link");
	linkNoteBtn.createSpan({ text: "Link Existing" });
	linkNoteBtn.addEventListener("click", () => {
		plugin.openLinkExistingNoteModal(plan.goalId, topic.id);
	});

	if (linkedNotes.length > 0) {
		const notesList = notesSection.createDiv({ cls: "learnflow-linked-notes-list" });
		for (const notePath of linkedNotes) {
			const row = notesList.createDiv({ cls: "learnflow-linked-note-row" });
			const nameGroup = row.createDiv({ cls: "learnflow-linked-note-info" });
			const fileIcon = nameGroup.createSpan({ cls: "learnflow-meta-icon" });
			setIcon(fileIcon, "file-text");
			nameGroup.createSpan({
				text: getNoteDisplayName(notePath),
				cls: "learnflow-linked-note-name",
			});
			nameGroup.createSpan({
				text: notePath,
				cls: "learnflow-linked-note-path",
			});

			const rowActions = row.createDiv({ cls: "learnflow-linked-note-actions" });
			const openBtn = rowActions.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm mod-cta",
				attr: {
					type: "button",
					"aria-label": `Open note ${notePath}`,
				},
			});
			const openIcon = openBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(openIcon, "external-link");
			openBtn.createSpan({ text: "Open Note" });
			openBtn.addEventListener("click", () => {
				void plugin.openLinkedNote(notePath);
			});

			const unlinkBtn = rowActions.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm learnflow-btn-danger",
				attr: {
					type: "button",
					"aria-label": `Remove link to ${notePath}`,
				},
			});
			const unlinkIcon = unlinkBtn.createSpan({ cls: "learnflow-btn-icon" });
			setIcon(unlinkIcon, "unlink");
			unlinkBtn.createSpan({ text: "Unlink" });
			unlinkBtn.addEventListener("click", () => {
				void plugin.unlinkNoteFromTopic(plan.goalId, topic.id, notePath);
			});
		}
	}

	const detailsGrid = topicCard.createDiv({ cls: "learnflow-topic-details" });

	// Subtopics
	const subtopicsCol = detailsGrid.createDiv({ cls: "learnflow-topic-col" });
	subtopicsCol.createEl("div", {
		text: "Subtopics",
		cls: "learnflow-topic-col-label",
	});
	const subList = subtopicsCol.createEl("ul", { cls: "learnflow-topic-list" });
	for (const sub of topic.subtopics) {
		subList.createEl("li", { text: sub });
	}

	// Suggested Learning Activities
	const activitiesCol = detailsGrid.createDiv({ cls: "learnflow-topic-col" });
	activitiesCol.createEl("div", {
		text: "Suggested Learning Activities",
		cls: "learnflow-topic-col-label",
	});
	const actList = activitiesCol.createEl("ul", {
		cls: "learnflow-activity-list",
	});
	for (const activity of topic.activities) {
		const li = actList.createEl("li", { cls: "learnflow-activity-item" });
		const iconSpan = li.createSpan({ cls: "learnflow-activity-icon" });
		setIcon(iconSpan, "book-open");
		li.createSpan({ text: activity });
	}
}

function getModuleKey(goalId: string, moduleId: string): string {
	return `${goalId}::${moduleId}`;
}

function formatGeneratedDate(isoString: string): string {
	const date = new Date(isoString);
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	return date.toLocaleDateString(undefined, {
		year: "numeric",
		month: "short",
		day: "numeric",
	});
}
