import { ItemView, WorkspaceLeaf, setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import { getGoalStats } from "../utils/goalHelpers";
import { GoalFilter, renderGoalsSection } from "./GoalsSection";
import { renderPlanSection } from "./PlanSection";
import { renderCalendarSection } from "./CalendarSection";

export const VIEW_TYPE_LEARNFLOW_DASHBOARD = "learnflow-dashboard-view";

export type DashboardTab = "overview" | "goals" | "plan" | "calendar";

export class DashboardView extends ItemView {
	plugin: LearnFlowPlugin;
	private activeTab: DashboardTab = "overview";
	private goalFilter: GoalFilter = "All";
	private selectedPlanGoalId: string | null = null;
	private collapsedModules: Set<string> = new Set();
	private calendarDate: Date = new Date();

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
		return "graduation-cap";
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

	openPlanForGoal(goalId: string): void {
		this.selectedPlanGoalId = goalId;
		this.activeTab = "plan";
		this.render();
	}

	render(): void {
		const container = this.contentEl;
		container.empty();
		container.addClass("learnflow-dashboard");

		const wrapper = container.createDiv({ cls: "learnflow-container" });

		this.renderHeader(wrapper);
		this.renderNavTabs(wrapper);

		if (this.activeTab === "goals") {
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
			renderCalendarSection(wrapper, this.plugin, this.calendarDate, (date) => {
				this.calendarDate = date;
				this.render();
			});
			return;
		}

		if (this.activeTab === "plan") {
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
						this.setActiveTab("goals");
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

		this.renderSummaryCards(wrapper);
		this.renderWelcomeSection(wrapper);
	}

	private renderHeader(parent: HTMLElement): void {
		const header = parent.createDiv({ cls: "learnflow-header" });

		const titleGroup = header.createDiv({ cls: "learnflow-title-group" });
		const titleRow = titleGroup.createDiv({ cls: "learnflow-title-row" });

		const iconEl = titleRow.createSpan({ cls: "learnflow-logo-icon" });
		setIcon(iconEl, "graduation-cap");

		titleRow.createEl("h1", {
			text: "LearnFlow AI",
			cls: "learnflow-title",
		});

		titleGroup.createEl("p", {
			text: "Intelligent Learning Planner & Multi-Goal Management",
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

		const settingsBtn = actions.createEl("button", {
			cls: "learnflow-btn",
			attr: {
				type: "button",
				"aria-label": "Open LearnFlow AI Settings",
			},
		});
		const settingsIcon = settingsBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(settingsIcon, "settings");
		settingsBtn.createSpan({ text: "Settings" });
		settingsBtn.addEventListener("click", () => {
			this.plugin.openPluginSettings();
		});
	}

	private renderNavTabs(parent: HTMLElement): void {
		const stats = getGoalStats(this.plugin.data.goals);
		const planCount = Object.keys(this.plugin.data.plans).length;
		const nav = parent.createDiv({
			cls: "learnflow-nav-tabs",
			attr: { role: "tablist", "aria-label": "Dashboard sections" },
		});

		const overviewTab = nav.createEl("button", {
			cls:
				this.activeTab === "overview"
					? "learnflow-nav-tab is-active"
					: "learnflow-nav-tab",
			attr: {
				type: "button",
				role: "tab",
				"aria-selected": String(this.activeTab === "overview"),
			},
		});
		const overviewIcon = overviewTab.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(overviewIcon, "layout-dashboard");
		overviewTab.createSpan({ text: "Overview" });
		overviewTab.addEventListener("click", () => this.setActiveTab("overview"));

		const goalsTab = nav.createEl("button", {
			cls:
				this.activeTab === "goals"
					? "learnflow-nav-tab is-active"
					: "learnflow-nav-tab",
			attr: {
				type: "button",
				role: "tab",
				"aria-selected": String(this.activeTab === "goals"),
			},
		});
		const goalsIcon = goalsTab.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(goalsIcon, "target");
		goalsTab.createSpan({ text: "Learning Goals" });
		goalsTab.createSpan({
			text: String(stats.total),
			cls: "learnflow-nav-badge",
		});
		goalsTab.addEventListener("click", () => this.setActiveTab("goals"));

		const planTab = nav.createEl("button", {
			cls:
				this.activeTab === "plan"
					? "learnflow-nav-tab is-active"
					: "learnflow-nav-tab",
			attr: {
				type: "button",
				role: "tab",
				"aria-selected": String(this.activeTab === "plan"),
			},
		});
		const planIcon = planTab.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(planIcon, "sparkles");
		planTab.createSpan({ text: "Learning Plans" });
		planTab.createSpan({
			text: String(planCount),
			cls: "learnflow-nav-badge",
		});
		planTab.addEventListener("click", () => this.setActiveTab("plan"));

		const calendarTab = nav.createEl("button", {
			cls: this.activeTab === "calendar" ? "learnflow-nav-tab is-active" : "learnflow-nav-tab",
			attr: { type: "button", role: "tab", "aria-selected": String(this.activeTab === "calendar") },
		});
		const calendarIcon = calendarTab.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(calendarIcon, "calendar-days");
		calendarTab.createSpan({ text: "Calendar" });
		calendarTab.addEventListener("click", () => this.setActiveTab("calendar"));
	}

	private renderSummaryCards(parent: HTMLElement): void {
		const stats = getGoalStats(this.plugin.data.goals);
		const grid = parent.createDiv({ cls: "learnflow-stats-grid" });

		this.createStatCard(
			grid,
			"Total Learning Goals",
			String(stats.total),
			`${stats.active} active · ${stats.inactive} inactive`,
			"layers",
			() => this.setActiveTab("goals")
		);
		this.createStatCard(
			grid,
			"Active Learning Goals",
			String(stats.active),
			stats.active > 0
				? `${stats.totalActiveDailyHours} hrs/day planned`
				: "No active goals yet",
			"target",
			() => this.setActiveTab("goals")
		);
		this.createStatCard(
			grid,
			"Today's Tasks",
			"0",
			"Scheduled for today",
			"check-square"
		);
		this.createStatCard(
			grid,
			"Overall Progress",
			"0%",
			"Across all goals",
			"trending-up"
		);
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
			text: "Environment Status",
			cls: "learnflow-panel-title",
		});

		const list = statusPanel.createEl("ul", { cls: "learnflow-status-list" });

		this.addStatusItem(
			list,
			true,
			"Plugin loaded and running inside Obsidian"
		);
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

		const nextPanel = grid.createDiv({ cls: "learnflow-panel" });
		nextPanel.createEl("h2", {
			text: "Development Roadmap",
			cls: "learnflow-panel-title",
		});
		nextPanel.createEl("p", {
			text: "Track your plugin features as we build them step by step:",
			cls: "learnflow-muted-text",
		});

		const stepsList = nextPanel.createEl("ol", { cls: "learnflow-roadmap-list" });
		const roadmap: { label: string; done: boolean }[] = [
			{ label: "Multiple Learning Goal Management", done: true },
			{ label: "AI Learning Plan Generation (Gemini API)", done: true },
			{ label: "Syllabus PDF Upload & Extraction (PDF.js)", done: false },
			{ label: "Prerequisites, Smart Calendar & Time Blocking", done: false },
			{ label: "Linked Obsidian Notes & Progress Tracking", done: false },
		];
		roadmap.forEach((item, index) => {
			const li = stepsList.createEl("li", {
				cls: item.done
					? "learnflow-roadmap-item is-done"
					: "learnflow-roadmap-item",
			});
			const stepBadge = li.createSpan({
				cls: item.done
					? "learnflow-roadmap-step is-done"
					: "learnflow-roadmap-step",
			});
			if (item.done) {
				setIcon(stepBadge, "check");
			} else {
				stepBadge.setText(String(index + 1));
			}
			li.createSpan({ text: item.label, cls: "learnflow-roadmap-text" });
		});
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
