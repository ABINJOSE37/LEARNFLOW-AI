import { ItemView, Notice, WorkspaceLeaf, setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import { extractTextFromPdfBuffer } from "../services/pdfService";
import { getGoalStats } from "../utils/goalHelpers";
import { getOverallProgressSummary } from "../utils/progressHelpers";
import { toDateKey } from "../utils/timeBlockHelpers";
import {
	CalendarViewMode,
	renderCalendarSection,
} from "../components/CalendarSection";
import { GoalFilter, renderGoalsSection } from "../components/GoalsSection";
import { renderPlanSection } from "../components/PlanSection";
import { renderStudyVisualsSection } from "../components/StudyVisualsSection";
import {
	SyllabusViewState,
	createInitialSyllabusState,
	renderSyllabusSection,
	validateSyllabusGoalState,
} from "../components/SyllabusSection";
import {
	renderLinkedNotesSection,
	renderTimeBlocksSection,
} from "../components/WorkspaceSections";

export const VIEW_TYPE_LEARNFLOW_DASHBOARD = "learnflow-dashboard-view";

export type DashboardTab = "today" | "goals" | "calendar";
export type GoalsSubView = "list" | "plan" | "notes";
export type CalendarSubView = "calendar" | "timeblocks";

type InternalGoalsSubView = GoalsSubView | "syllabus";

export class DashboardView extends ItemView {
	plugin: LearnFlowPlugin;
	private activeTab: DashboardTab = "today";
	private goalsSubView: InternalGoalsSubView = "list";
	private calendarSubView: CalendarSubView = "calendar";
	private goalFilter: GoalFilter = "All";
	private selectedPlanGoalId: string | null = null;
	private collapsedModules: Set<string> = new Set();
	private calendarDate: Date = new Date();
	private calendarViewMode: CalendarViewMode = "month";
	private syllabusState: SyllabusViewState | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: LearnFlowPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_LEARNFLOW_DASHBOARD;
	}

	getDisplayText(): string {
		return "LearnFlow AI Dashboard";
	}

	getIcon(): string {
		return "learnflow-brand";
	}

	async onOpen(): Promise<void> {
		await super.onOpen();
		this.render();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
		await super.onClose();
	}

	setActiveTab(tab: DashboardTab): void {
		this.activeTab = tab;
		this.render();
	}

	openGoalsSubView(subView: GoalsSubView): void {
		this.activeTab = "goals";
		this.goalsSubView = subView;
		this.render();
	}

	openCalendarSubView(subView: CalendarSubView): void {
		this.activeTab = "calendar";
		this.calendarSubView = subView;
		this.render();
	}

	openPlanForGoal(goalId: string): void {
		this.selectedPlanGoalId = goalId;
		this.activeTab = "goals";
		this.goalsSubView = "plan";
		this.render();
	}

	openSyllabusUpload(goalId?: string): void {
		this.syllabusState = createInitialSyllabusState(this.plugin, goalId);
		this.activeTab = "goals";
		this.goalsSubView = "syllabus";
		this.render();
	}

	render(): void {
		const container = this.contentEl;
		container.empty();
		container.addClass("learnflow-dashboard");

		const shell = container.createDiv({ cls: "learnflow-app-shell" });

		this.renderSidebar(shell);

		const main = shell.createDiv({ cls: "learnflow-main" });
		const wrapper = main.createDiv({ cls: "learnflow-container" });

		this.renderHeader(wrapper);

		if (this.activeTab === "goals") {
			this.renderSubNav(
				wrapper,
				[
					{ key: "list", label: "All Goals" },
					{ key: "plan", label: "Learning Plan" },
					{ key: "notes", label: "Linked Notes" },
				],
				this.goalsSubView === "syllabus" ? "plan" : this.goalsSubView,
				(key) => this.openGoalsSubView(key as GoalsSubView),
				"Goals and plans sections"
			);

			if (this.goalsSubView === "plan") {
				renderPlanSection(
					wrapper,
					this.plugin,
					this.selectedPlanGoalId,
					this.collapsedModules,
					{
						onSelectGoal: (goalId) => {
							this.selectedPlanGoalId = goalId;
							this.render();
						},
						onBackToGoals: () => {
							this.openGoalsSubView("list");
						},
						onToggleModule: (moduleKey) => {
							if (this.collapsedModules.has(moduleKey)) {
								this.collapsedModules.delete(moduleKey);
							} else {
								this.collapsedModules.add(moduleKey);
							}
							this.render();
						},
						onExpandAll: (moduleKeys) => {
							for (const key of moduleKeys) {
								this.collapsedModules.delete(key);
							}
							this.render();
						},
						onCollapseAll: (moduleKeys) => {
							for (const key of moduleKeys) {
								this.collapsedModules.add(key);
							}
							this.render();
						},
					}
				);
				return;
			}

			if (this.goalsSubView === "notes") {
				renderLinkedNotesSection(wrapper, this.plugin, () =>
					this.openGoalsSubView("plan")
				);
				return;
			}

			if (this.goalsSubView === "syllabus") {
				if (!this.syllabusState) {
					this.syllabusState = createInitialSyllabusState(
						this.plugin,
						this.selectedPlanGoalId
					);
				}
				const currentState = this.syllabusState;
				renderSyllabusSection(wrapper, this.plugin, currentState, {
					onBack: () => this.openGoalsSubView("plan"),
					onStateChange: () => this.render(),
					onRemoveFile: () => {
						this.syllabusState = createInitialSyllabusState(
							this.plugin,
							currentState.selectedGoalId || this.selectedPlanGoalId
						);
						this.render();
					},
					onFileSelected: (file) => {
						void this.handleSyllabusFileSelected(file, currentState);
					},
					onGeneratePlan: () => {
						void this.handleSyllabusPlanGeneration(currentState);
					},
				});
				return;
			}

			renderGoalsSection(
				wrapper,
				this.plugin,
				this.goalFilter,
				(nextFilter) => {
					this.goalFilter = nextFilter;
					this.render();
				}
			);
			return;
		}

		if (this.activeTab === "calendar") {
			this.renderSubNav(
				wrapper,
				[
					{ key: "calendar", label: "Calendar" },
					{ key: "timeblocks", label: "All Time Blocks" },
				],
				this.calendarSubView,
				(key) => this.openCalendarSubView(key as CalendarSubView),
				"Calendar and schedule sections"
			);

			if (this.calendarSubView === "timeblocks") {
				renderTimeBlocksSection(wrapper, this.plugin, () =>
					this.openCalendarSubView("calendar")
				);
				return;
			}

			renderCalendarSection(
				wrapper,
				this.plugin,
				this.calendarDate,
				(date) => {
					this.calendarDate = date;
					this.render();
				},
				this.calendarViewMode,
				(mode) => {
					this.calendarViewMode = mode;
					this.render();
				}
			);
			return;
		}

		const visualsSlot = wrapper.createDiv({
			cls: "learnflow-visuals-slot",
			attr: { id: "learnflow-visuals-slot" },
		});
		renderStudyVisualsSection(visualsSlot, this.plugin);
		this.renderSummaryCards(wrapper);
		this.renderProgressAndActivitySection(wrapper);
		this.renderWelcomeSection(wrapper);
	}

	private renderSubNav(
		parent: HTMLElement,
		items: Array<{ key: string; label: string }>,
		activeKey: string,
		onSelect: (key: string) => void,
		ariaLabel: string
	): void {
		const bar = parent.createDiv({
			cls: "learnflow-subnav",
			attr: { role: "tablist", "aria-label": ariaLabel },
		});
		for (const item of items) {
			const isActive = item.key === activeKey;
			const btn = bar.createEl("button", {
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
			btn.addEventListener("click", () => onSelect(item.key));
		}
	}

	private renderSidebar(parent: HTMLElement): void {
		const stats = getGoalStats(this.plugin.data.goals);
		const blockCount = this.plugin.data.timeBlocks.length;

		const sidebar = parent.createEl("aside", {
			cls: "learnflow-sidebar",
			attr: { "aria-label": "LearnFlow AI navigation" },
		});

		const brand = sidebar.createDiv({ cls: "learnflow-brand" });
		const brandLeft = brand.createDiv({ cls: "learnflow-brand-left" });
		const logoEl = brandLeft.createSpan({ cls: "learnflow-logo-icon" });
		setIcon(logoEl, "graduation-cap");

		const brandText = brandLeft.createDiv({ cls: "learnflow-brand-text" });
		brandText.createEl("div", {
			text: "LearnFlow AI",
			cls: "learnflow-brand-name",
		});
		brandText.createEl("div", {
			text: "Study Planner",
			cls: "learnflow-brand-sub",
		});

		const mobileSettingsBtn = brand.createEl("button", {
			cls: "learnflow-btn learnflow-btn-sm learnflow-mobile-settings-btn",
			attr: {
				type: "button",
				"aria-label": "Open LearnFlow AI Settings",
			},
		});
		const mobileSettingsIcon = mobileSettingsBtn.createSpan({
			cls: "learnflow-btn-icon",
		});
		setIcon(mobileSettingsIcon, "settings");
		mobileSettingsBtn.createSpan({ text: "Settings" });
		mobileSettingsBtn.addEventListener("click", () => {
			this.plugin.openPluginSettings();
		});

		const nav = sidebar.createEl("nav", {
			cls: "learnflow-sidebar-nav",
			attr: { role: "tablist", "aria-label": "Dashboard sections" },
		});

		const navItems: Array<{
			tab: DashboardTab;
			label: string;
			icon: string;
			badge?: string;
		}> = [
			{ tab: "today", label: "Today", icon: "layout-dashboard" },
			{
				tab: "goals",
				label: "Goals & Plans",
				icon: "target",
				badge: String(stats.total),
			},
			{
				tab: "calendar",
				label: "Calendar & Schedule",
				icon: "calendar-days",
				badge: String(blockCount),
			},
		];

		for (const item of navItems) {
			const isActive = this.activeTab === item.tab;
			const btn = nav.createEl("button", {
				cls: isActive ? "learnflow-nav-item is-active" : "learnflow-nav-item",
				attr: {
					type: "button",
					role: "tab",
					"aria-selected": String(isActive),
				},
			});

			const iconWrap = btn.createSpan({ cls: "learnflow-nav-icon" });
			setIcon(iconWrap, item.icon);
			btn.createSpan({ text: item.label, cls: "learnflow-nav-label" });

			if (item.badge !== undefined) {
				btn.createSpan({ text: item.badge, cls: "learnflow-nav-badge" });
			}

			btn.addEventListener("click", () => this.setActiveTab(item.tab));
		}

		const footer = sidebar.createDiv({ cls: "learnflow-sidebar-footer" });
		const settingsBtn = footer.createEl("button", {
			cls: "learnflow-nav-item",
			attr: {
				type: "button",
				"aria-label": "Open LearnFlow AI Settings",
			},
		});
		const settingsIcon = settingsBtn.createSpan({ cls: "learnflow-nav-icon" });
		setIcon(settingsIcon, "settings");
		settingsBtn.createSpan({ text: "Settings", cls: "learnflow-nav-label" });
		settingsBtn.addEventListener("click", () => {
			this.plugin.openPluginSettings();
		});
	}

	private renderHeader(parent: HTMLElement): void {
		const header = parent.createDiv({ cls: "learnflow-header" });

		const titleGroup = header.createDiv({ cls: "learnflow-title-group" });
		const todayLabel = new Date().toLocaleDateString(undefined, {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		});

		titleGroup.createEl("h1", {
			text:
				this.activeTab === "today"
					? "Welcome back to LearnFlow"
					: this.getTabHeading(this.activeTab),
			cls: "learnflow-title",
		});

		titleGroup.createEl("p", {
			text: todayLabel,
			cls: "learnflow-subtitle",
		});

		const actions = header.createDiv({ cls: "learnflow-header-actions" });

		const addGoalBtn = actions.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: {
				type: "button",
				"aria-label": "Add new learning goal",
			},
		});
		const addIcon = addGoalBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(addIcon, "plus");
		addGoalBtn.createSpan({ text: "Add Goal" });
		addGoalBtn.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			this.plugin.openCreateGoalModal();
		});

		const refreshBtn = actions.createEl("button", {
			cls: "learnflow-btn",
			attr: {
				type: "button",
				"aria-label": "Refresh LearnFlow AI Dashboard",
			},
		});
		const refreshIcon = refreshBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(refreshIcon, "refresh-cw");
		refreshBtn.createSpan({ text: "Refresh" });
		refreshBtn.addEventListener("click", () => this.render());

		const sidePanelBtn = actions.createEl("button", {
			cls: "learnflow-btn",
			attr: {
				type: "button",
				"aria-label": "Open LearnFlow Study Side Panel",
			},
		});
		const sidePanelIcon = sidePanelBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(sidePanelIcon, "panel-right");
		sidePanelBtn.createSpan({ text: "Side Panel" });
		sidePanelBtn.addEventListener("click", () => {
			void this.plugin.activateSidePanelView();
		});
	}

	private getTabHeading(tab: DashboardTab): string {
		switch (tab) {
			case "goals":
				return "Goals & Plans";
			case "calendar":
				return "Calendar & Schedule";
			default:
				return "Today";
		}
	}

	private renderSummaryCards(parent: HTMLElement): void {
		const stats = getGoalStats(this.plugin.data.goals);
		const todayKey = toDateKey(new Date());
		const overall = getOverallProgressSummary(
			this.plugin.data.goals,
			this.plugin.data.plans,
			this.plugin.data.timeBlocks,
			todayKey
		);
		const grid = parent.createDiv({ cls: "learnflow-stats-grid" });

		this.createStatCard(
			grid,
			"Active Learning Goals",
			String(stats.active),
			`${stats.total} total (${stats.inactive} inactive)`,
			"target",
			() => this.openGoalsSubView("list")
		);
		this.createStatCard(
			grid,
			"Learning Topics",
			`${overall.completedTopics} / ${overall.totalTopics}`,
			`${overall.inProgressTopics} in progress · ${overall.notStartedTopics} not started`,
			"book-open",
			() => this.openGoalsSubView("plan")
		);
		this.createStatCard(
			grid,
			"Today's Study Sessions",
			`${overall.todayActivity.completedSessions} / ${overall.todayActivity.totalSessions}`,
			`${overall.todayActivity.completedHours}h / ${overall.todayActivity.allocatedHours}h completed`,
			"clock",
			() => this.openCalendarSubView("calendar")
		);
		this.createStatCard(
			grid,
			"Overall Learning Progress",
			`${overall.overallPercentage}%`,
			`${overall.completedTopics} of ${overall.totalTopics} topics completed`,
			"trending-up",
			() => this.openGoalsSubView("plan")
		);
	}

	private renderProgressAndActivitySection(parent: HTMLElement): void {
		const todayKey = toDateKey(new Date());
		const overall = getOverallProgressSummary(
			this.plugin.data.goals,
			this.plugin.data.plans,
			this.plugin.data.timeBlocks,
			todayKey
		);

		const grid = parent.createDiv({ cls: "learnflow-panels-grid" });

		// Left panel: Goal-Wise Progress
		const goalPanel = grid.createDiv({ cls: "learnflow-panel" });
		const goalHeader = goalPanel.createDiv({
			cls: "learnflow-panel-header-row",
		});
		goalHeader.createEl("h2", {
			text: "Goal-Wise Progress",
			cls: "learnflow-panel-title",
		});
		const goalsLinkBtn = goalHeader.createEl("button", {
			text: "Manage Goals",
			cls: "learnflow-btn learnflow-btn-sm",
			attr: { type: "button" },
		});
		goalsLinkBtn.addEventListener("click", () => this.openGoalsSubView("list"));

		if (overall.goalProgressList.length === 0) {
			goalPanel.createEl("p", {
				text: "No active learning goals yet. Create or activate a goal to track topic progress here.",
				cls: "learnflow-muted-text",
			});
		} else {
			const list = goalPanel.createDiv({
				cls: "learnflow-goal-progress-list",
			});
			for (const gp of overall.goalProgressList) {
				const item = list.createDiv({ cls: "learnflow-goal-progress-item" });

				const topRow = item.createDiv({
					cls: "learnflow-goal-progress-top",
				});
				const nameBtn = topRow.createEl("button", {
					text: gp.goalName,
					cls: "learnflow-goal-progress-name",
					attr: { type: "button" },
				});
				nameBtn.addEventListener("click", () =>
					this.openPlanForGoal(gp.goalId)
				);

				topRow.createSpan({
					text: gp.hasPlan ? `${gp.percentage}%` : "No plan",
					cls: "learnflow-progress-pct",
				});

				if (gp.hasPlan) {
					const track = item.createDiv({ cls: "learnflow-progress-track" });
					const fill = track.createDiv({ cls: "learnflow-progress-fill" });
					fill.style.width = `${gp.percentage}%`;

					const countsRow = item.createDiv({
						cls: "learnflow-goal-progress-counts",
					});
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
				} else {
					item.createEl("p", {
						text: "Generate a learning plan to track topics for this goal.",
						cls: "learnflow-muted-text",
					});
				}
			}
		}

		// Right panel: Daily & Weekly Learning Activity
		const activityPanel = grid.createDiv({ cls: "learnflow-panel" });
		const actHeader = activityPanel.createDiv({
			cls: "learnflow-panel-header-row",
		});
		actHeader.createEl("h2", {
			text: "Daily & Weekly Learning Activity",
			cls: "learnflow-panel-title",
		});
		const calBtn = actHeader.createEl("button", {
			text: "Open Calendar",
			cls: "learnflow-btn learnflow-btn-sm",
			attr: { type: "button" },
		});
		calBtn.addEventListener("click", () => this.openCalendarSubView("calendar"));

		// Today's Activity
		const todayBox = activityPanel.createDiv({ cls: "learnflow-activity-box" });
		todayBox.createEl("h3", {
			text: "Today's Scheduled vs Completed",
			cls: "learnflow-activity-box-title",
		});
		const todayGrid = todayBox.createDiv({
			cls: "learnflow-activity-metrics-grid",
		});
		this.createActivityMetric(
			todayGrid,
			"Scheduled Sessions",
			String(overall.todayActivity.totalSessions)
		);
		this.createActivityMetric(
			todayGrid,
			"Completed Sessions",
			String(overall.todayActivity.completedSessions)
		);
		this.createActivityMetric(
			todayGrid,
			"Allocated Hours",
			`${overall.todayActivity.allocatedHours}h`
		);
		this.createActivityMetric(
			todayGrid,
			"Completed Hours",
			`${overall.todayActivity.completedHours}h`
		);

		const todayPct =
			overall.todayActivity.allocatedHours > 0
				? Math.min(
						100,
						Math.round(
							(overall.todayActivity.completedHours /
								overall.todayActivity.allocatedHours) *
								100
						)
				  )
				: 0;
		const todayTrack = todayBox.createDiv({ cls: "learnflow-progress-track" });
		const todayFill = todayTrack.createDiv({ cls: "learnflow-progress-fill" });
		todayFill.style.width = `${todayPct}%`;

		// Weekly Activity
		const weekBox = activityPanel.createDiv({ cls: "learnflow-activity-box" });
		weekBox.createEl("h3", {
			text: "This Week's Learning Summary",
			cls: "learnflow-activity-box-title",
		});
		const weekGrid = weekBox.createDiv({
			cls: "learnflow-activity-metrics-grid",
		});
		this.createActivityMetric(
			weekGrid,
			"Study Sessions",
			`${overall.weeklyActivity.completedSessions}/${overall.weeklyActivity.totalSessions}`
		);
		this.createActivityMetric(
			weekGrid,
			"Allocated Hours",
			`${overall.weeklyActivity.allocatedHours}h`
		);
		this.createActivityMetric(
			weekGrid,
			"Completed Hours",
			`${overall.weeklyActivity.completedHours}h`
		);
		this.createActivityMetric(
			weekGrid,
			"Topics Worked On",
			String(overall.weeklyActivity.topicsWorkedOnCount)
		);
	}

	private createActivityMetric(
		parent: HTMLElement,
		label: string,
		value: string
	): void {
		const cell = parent.createDiv({ cls: "learnflow-activity-metric" });
		cell.createDiv({ text: value, cls: "learnflow-activity-metric-val" });
		cell.createDiv({ text: label, cls: "learnflow-activity-metric-lbl" });
	}

	private createStatCard(
		parent: HTMLElement,
		label: string,
		value: string,
		hint: string,
		iconName: string,
		onClick?: () => void
	): void {
		const card = parent.createDiv({
			cls: onClick
				? "learnflow-stat-card is-clickable"
				: "learnflow-stat-card",
		});

		if (onClick) {
			card.setAttribute("role", "button");
			card.setAttribute("tabindex", "0");
			card.addEventListener("click", onClick);
			card.addEventListener("keydown", (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					onClick();
				}
			});
		}

		const cardTop = card.createDiv({ cls: "learnflow-stat-top" });
		cardTop.createSpan({ text: label, cls: "learnflow-stat-label" });

		const iconSpan = cardTop.createSpan({ cls: "learnflow-stat-icon" });
		setIcon(iconSpan, iconName);

		card.createDiv({ text: value, cls: "learnflow-stat-value" });
		card.createDiv({ text: hint, cls: "learnflow-stat-hint" });
	}

	private renderWelcomeSection(parent: HTMLElement): void {
		const grid = parent.createDiv({ cls: "learnflow-panels-grid" });

		const statusPanel = grid.createDiv({ cls: "learnflow-panel" });
		statusPanel.createEl("h2", {
			text: "Workspace Status",
			cls: "learnflow-panel-title",
		});

		const list = statusPanel.createEl("ul", { cls: "learnflow-status-list" });

		this.addStatusItem(
			list,
			true,
			`Local storage ready (Default study time: ${this.plugin.data.settings.defaultDailyHours}h/day)`
		);

		const stats = getGoalStats(this.plugin.data.goals);
		this.addStatusItem(
			list,
			stats.total > 0,
			stats.total > 0
				? `${stats.total} learning goal${stats.total === 1 ? "" : "s"} saved (${stats.active} active)`
				: "No learning goals created yet (click Add Goal to start)"
		);

		const planCount = Object.keys(this.plugin.data.plans).length;
		this.addStatusItem(
			list,
			planCount > 0,
			planCount > 0
				? `${planCount} AI learning plan${planCount === 1 ? "" : "s"} generated`
				: "No AI learning plans generated yet"
		);

		const hasApiKey = this.plugin.data.settings.geminiApiKey.length > 0;
		this.addStatusItem(
			list,
			hasApiKey,
			hasApiKey
				? "Google Gemini API key configured"
				: "Google Gemini API key not set yet (configure in Settings)"
		);

		const quickPanel = grid.createDiv({ cls: "learnflow-panel" });
		quickPanel.createEl("h2", {
			text: "Quick Actions",
			cls: "learnflow-panel-title",
		});
		quickPanel.createEl("p", {
			text: "Jump directly to your most common study planning tasks:",
			cls: "learnflow-muted-text",
		});

		const quickActions = quickPanel.createDiv({
			cls: "learnflow-quick-actions",
		});

		const newGoalBtn = quickActions.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: { type: "button" },
		});
		const gIcon = newGoalBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(gIcon, "plus");
		newGoalBtn.createSpan({ text: "New Goal" });
		newGoalBtn.addEventListener("click", () => this.plugin.openCreateGoalModal());

		const newBlockBtn = quickActions.createEl("button", {
			cls: "learnflow-btn",
			attr: { type: "button" },
		});
		const bIcon = newBlockBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(bIcon, "clock");
		newBlockBtn.createSpan({ text: "Schedule Time Block" });
		newBlockBtn.addEventListener("click", () =>
			this.plugin.openCreateTimeBlockModal(toDateKey(new Date()))
		);

		const viewCalBtn = quickActions.createEl("button", {
			cls: "learnflow-btn",
			attr: { type: "button" },
		});
		const cIcon = viewCalBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(cIcon, "calendar-days");
		viewCalBtn.createSpan({ text: "Open Calendar" });
		viewCalBtn.addEventListener("click", () => this.openCalendarSubView("calendar"));

		const uploadPdfQuickBtn = quickActions.createEl("button", {
			cls: "learnflow-btn",
			attr: { type: "button" },
		});
		const pIcon = uploadPdfQuickBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(pIcon, "file-up");
		uploadPdfQuickBtn.createSpan({ text: "Upload Syllabus PDF" });
		uploadPdfQuickBtn.addEventListener("click", () => {
			const targetGoal =
				this.plugin.data.goals.find((g) => g.status === "Active") ??
				this.plugin.data.goals[0];
			if (targetGoal) {
				this.plugin.openGeneratePlanModal(targetGoal, "pdf");
			} else {
				this.openSyllabusUpload();
			}
		});
	}

	private async handleSyllabusFileSelected(
		file: File,
		state: SyllabusViewState
	): Promise<void> {
		state.selectedFileName = file.name;
		state.selectedFileSize = file.size;
		state.isExtracting = true;
		state.extractProgressPage = 0;
		state.extractProgressTotal = 0;
		state.extractError = null;
		state.extracted = null;
		state.reviewedText = "";
		state.generateError = null;
		this.render();

		try {
			const buffer = await file.arrayBuffer();
			const extracted = await extractTextFromPdfBuffer(
				buffer,
				file.name,
				file.size,
				(currentPage, totalPages) => {
					state.extractProgressPage = currentPage;
					state.extractProgressTotal = totalPages;
					this.render();
				}
			);
			state.extracted = extracted;
			state.reviewedText = extracted.text;
			if (!state.newGoalName.trim()) {
				state.newGoalName = file.name.replace(/\.pdf$/i, "").trim().slice(0, 120);
			}
		} catch (err: unknown) {
			state.extractError =
				err instanceof Error
					? err.message
					: "Failed to extract text from the selected PDF.";
		} finally {
			state.isExtracting = false;
			this.render();
		}
	}

	private async handleSyllabusPlanGeneration(
		state: SyllabusViewState
	): Promise<void> {
		if (state.isAnalyzing) {
			return;
		}
		const check = validateSyllabusGoalState(state);
		if (check.error) {
			state.generateError = check.error;
			this.render();
			return;
		}

		state.isAnalyzing = true;
		state.generateError = null;
		this.render();

		try {
			let targetGoalId = state.selectedGoalId;
			if (state.goalMode === "new" && check.newGoalInput) {
				const created = await this.plugin.addGoal(check.newGoalInput);
				targetGoalId = created.id;
			}

			await this.plugin.generatePlanFromSyllabus(
				targetGoalId,
				state.reviewedText,
				state.selectedFileName || "syllabus.pdf"
			);

			this.syllabusState = null;
			this.openPlanForGoal(targetGoalId);
		} catch (err: unknown) {
			const msg =
				err instanceof Error
					? err.message
					: "Failed to generate learning plan from syllabus.";
			state.generateError = msg;
			new Notice(msg, 6000);
		} finally {
			state.isAnalyzing = false;
			this.render();
		}
	}

	private addStatusItem(
		list: HTMLElement,
		ok: boolean,
		message: string
	): void {
		const li = list.createEl("li", { cls: "learnflow-status-item" });
		const badge = li.createSpan({
			cls: ok
				? "learnflow-badge learnflow-badge-ok"
				: "learnflow-badge learnflow-badge-warn",
		});
		setIcon(badge, ok ? "check" : "alert-circle");
		li.createSpan({ text: message, cls: "learnflow-status-text" });
	}
}
