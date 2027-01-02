import { ItemView, Notice, WorkspaceLeaf, setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import { extractTextFromPdfBuffer } from "../services/pdfService";
import type { LearningGoal, LearningModule, LearningTopic } from "../types";
import {
	buildHeatmapDays,
	buildMonSunWeeklyStats,
	calculateStudyStreaks,
	getCombinedActivityMap,
	getNextStreakMilestone,
	getTotalLoggedHours,
} from "../utils/activityHelpers";
import { getGoalStats } from "../utils/goalHelpers";
import {
	getOverallProgressSummary,
	getTopicStatus,
} from "../utils/progressHelpers";
import { buildCascadingSchedule } from "../utils/schedulerHelpers";
import {
	formatDurationMinutes,
	getTimeBlockDurationMinutes,
	getTimeBlocksForDate,
	toDateKey,
} from "../utils/timeBlockHelpers";
import {
	CalendarViewMode,
	renderCalendarSection,
} from "../components/CalendarSection";
import { GoalFilter, renderGoalsSection } from "../components/GoalsSection";
import { renderPlanSection } from "../components/PlanSection";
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

const SVG_NS = "http://www.w3.org/2000/svg";
const HEATMAP_WEEKS = 30;

interface TodayChecklistItem {
	key: string;
	title: string;
	subtitle: string;
	completed: boolean;
	onToggle: (nextChecked: boolean) => void;
}

function formatTimerHms(totalMs: number): string {
	const totalSeconds = Math.max(0, Math.floor(totalMs / 1000));
	const hrs = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
	const mins = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
	const secs = String(totalSeconds % 60).padStart(2, "0");
	return `${hrs}:${mins}:${secs}`;
}

function createSvgProgressRing(
	percentage: number,
	size: number,
	strokeWidth: number,
	ringClass: string,
	trackClass: string,
	fillClass: string,
	ariaLabel: string
): SVGSVGElement {
	const clamped = Math.max(0, Math.min(100, percentage));
	const radius = (size - strokeWidth) / 2;
	const circumference = 2 * Math.PI * radius;
	const dashOffset = circumference - (clamped / 100) * circumference;

	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
	svg.setAttribute("width", String(size));
	svg.setAttribute("height", String(size));
	svg.setAttribute("class", ringClass);
	svg.setAttribute("role", "img");
	svg.setAttribute("aria-label", ariaLabel);

	const track = document.createElementNS(SVG_NS, "circle");
	track.setAttribute("cx", String(size / 2));
	track.setAttribute("cy", String(size / 2));
	track.setAttribute("r", String(radius));
	track.setAttribute("stroke-width", String(strokeWidth));
	track.setAttribute("class", trackClass);
	svg.appendChild(track);

	const fill = document.createElementNS(SVG_NS, "circle");
	fill.setAttribute("cx", String(size / 2));
	fill.setAttribute("cy", String(size / 2));
	fill.setAttribute("r", String(radius));
	fill.setAttribute("stroke-width", String(strokeWidth));
	fill.setAttribute("stroke-dasharray", String(circumference));
	fill.setAttribute("stroke-dashoffset", String(dashOffset));
	fill.setAttribute("class", fillClass);
	svg.appendChild(fill);

	return svg;
}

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

	// Live working session timer state (preserved across tab switches & re-renders)
	private sessionElapsedMs = 0;
	private sessionStartedAt: number | null = null;
	private sessionIntervalId: number | null = null;
	private timerTextEl: HTMLElement | null = null;

	// Track planned topics checked off today so they remain visible in Today's Tasks & donut
	private trackedTodayDateKey = "";
	private checkedTodayTopics: Set<string> = new Set();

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
		this.stopSessionInterval();
		this.timerTextEl = null;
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

	private triggerPdfUploadModal(): void {
		const targetGoal =
			this.plugin.data.goals.find((g) => g.status === "Active") ??
			this.plugin.data.goals[0];
		if (targetGoal) {
			this.plugin.openGeneratePlanModal(targetGoal, "pdf");
		} else {
			this.openSyllabusUpload();
		}
	}

	private getSessionTotalMs(): number {
		if (this.sessionStartedAt === null) {
			return this.sessionElapsedMs;
		}
		return this.sessionElapsedMs + (Date.now() - this.sessionStartedAt);
	}

	private startSessionInterval(): void {
		if (this.sessionIntervalId !== null) {
			return;
		}
		this.sessionIntervalId = window.setInterval(() => {
			if (this.timerTextEl) {
				this.timerTextEl.setText(`Session: ${formatTimerHms(this.getSessionTotalMs())}`);
			}
		}, 1000);
	}

	private stopSessionInterval(): void {
		if (this.sessionIntervalId !== null) {
			window.clearInterval(this.sessionIntervalId);
			this.sessionIntervalId = null;
		}
	}

	private toggleSessionTimer(): void {
		if (this.sessionStartedAt !== null) {
			// Pause timer
			this.sessionElapsedMs = this.getSessionTotalMs();
			this.sessionStartedAt = null;
			this.stopSessionInterval();
		} else {
			// Start / resume timer
			this.sessionStartedAt = Date.now();
			this.startSessionInterval();
		}
		this.render();
	}

	private resetSessionTimer(): void {
		this.sessionElapsedMs = 0;
		this.sessionStartedAt = null;
		this.stopSessionInterval();
		this.render();
	}

	render(): void {
		const container = this.contentEl;
		container.empty();
		container.addClass("learnflow-dashboard");
		this.timerTextEl = null;

		const shell = container.createDiv({ cls: "lf-shell" });

		this.renderTopBar(shell);

		const scrollArea = shell.createDiv({ cls: "lf-workspace-scroll" });
		const wrapper = scrollArea.createDiv({ cls: "lf-workspace-inner" });

		if (this.activeTab === "goals") {
			this.renderSubViewHeader(
				wrapper,
				"Goals & Plans",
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
			this.renderSubViewHeader(
				wrapper,
				"Calendar & Schedule",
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

		this.renderTodayWorkspace(wrapper);
	}

	private renderTopBar(parent: HTMLElement): void {
		const bar = parent.createEl("header", {
			cls: "lf-topbar",
			attr: { "aria-label": "LearnFlow AI header navigation" },
		});

		// Left: Brand icon badge, title, subtitle
		const brand = bar.createDiv({ cls: "lf-topbar-brand" });
		const logoBadge = brand.createSpan({ cls: "lf-topbar-logo" });
		setIcon(logoBadge, "learnflow-brand");

		const brandText = brand.createDiv({ cls: "lf-topbar-brand-text" });
		const titleEl = brandText.createDiv({ cls: "lf-topbar-title" });
		titleEl.createSpan({ text: "LEARNFLOW-" });
		titleEl.createSpan({ text: "AI", cls: "lf-brand-ai" });
		brandText.createDiv({
			text: "AI-Powered Study Companion & Obsidian Plugin",
			cls: "lf-topbar-subtitle",
		});

		// Center: Primary tab navigation
		const nav = bar.createEl("nav", {
			cls: "lf-topbar-nav",
			attr: { role: "tablist", "aria-label": "Dashboard views" },
		});

		const navItems: Array<{ tab: DashboardTab; label: string; icon: string }> = [
			{ tab: "today", label: "Today", icon: "home" },
			{ tab: "goals", label: "Goals & Plans", icon: "check-circle" },
			{ tab: "calendar", label: "Calendar & Schedule", icon: "calendar-days" },
		];

		for (const item of navItems) {
			const isActive = this.activeTab === item.tab;
			const tabBtn = nav.createEl("button", {
				cls: isActive ? "lf-topbar-tab is-active" : "lf-topbar-tab",
				attr: {
					type: "button",
					role: "tab",
					"aria-selected": String(isActive),
				},
			});
			const iconEl = tabBtn.createSpan({ cls: "lf-topbar-tab-icon" });
			setIcon(iconEl, item.icon);
			tabBtn.createSpan({ text: item.label, cls: "lf-topbar-tab-label" });
			tabBtn.addEventListener("click", () => this.setActiveTab(item.tab));
		}

		// Right: Emerald Upload Syllabus PDF CTA + Side Panel + Settings
		const actions = bar.createDiv({ cls: "lf-topbar-actions" });

		const uploadBtn = actions.createEl("button", {
			cls: "lf-emerald-btn",
			attr: {
				type: "button",
				"aria-label": "Upload Syllabus PDF to generate AI learning plan",
			},
		});
		const uploadIcon = uploadBtn.createSpan({ cls: "lf-btn-icon" });
		setIcon(uploadIcon, "file-up");
		uploadBtn.createSpan({ text: "Upload Syllabus PDF" });
		uploadBtn.addEventListener("click", () => this.triggerPdfUploadModal());

		const sidePanelBtn = actions.createEl("button", {
			cls: "lf-icon-btn",
			attr: {
				type: "button",
				title: "Open Study Side Panel",
				"aria-label": "Open LearnFlow Study Side Panel",
			},
		});
		setIcon(sidePanelBtn, "panel-right");
		sidePanelBtn.addEventListener("click", () => {
			void this.plugin.activateSidePanelView();
		});

		const settingsBtn = actions.createEl("button", {
			cls: "lf-icon-btn",
			attr: {
				type: "button",
				title: "LearnFlow AI Settings",
				"aria-label": "Open LearnFlow AI Settings",
			},
		});
		setIcon(settingsBtn, "settings");
		settingsBtn.addEventListener("click", () => {
			this.plugin.openPluginSettings();
		});
	}

	private renderSubViewHeader(
		parent: HTMLElement,
		heading: string,
		subNavItems: Array<{ key: string; label: string }>,
		activeKey: string,
		onSelect: (key: string) => void,
		ariaLabel: string
	): void {
		const row = parent.createDiv({ cls: "lf-view-subbar" });
		const left = row.createDiv({ cls: "lf-view-subbar-left" });
		left.createEl("h2", { text: heading, cls: "lf-view-subbar-title" });

		const subNav = left.createDiv({
			cls: "learnflow-subnav lf-subnav-inline",
			attr: { role: "tablist", "aria-label": ariaLabel },
		});
		for (const item of subNavItems) {
			const isActive = item.key === activeKey;
			const btn = subNav.createEl("button", {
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

		const right = row.createDiv({ cls: "lf-view-subbar-actions" });
		const addGoalBtn = right.createEl("button", {
			cls: "learnflow-btn learnflow-btn-sm mod-cta",
			attr: { type: "button", "aria-label": "Add new learning goal" },
		});
		const addIcon = addGoalBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(addIcon, "plus");
		addGoalBtn.createSpan({ text: "Add Goal" });
		addGoalBtn.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			this.plugin.openCreateGoalModal();
		});

		const refreshBtn = right.createEl("button", {
			cls: "learnflow-btn learnflow-btn-sm",
			attr: { type: "button", "aria-label": "Refresh LearnFlow AI Dashboard" },
		});
		const refreshIcon = refreshBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(refreshIcon, "refresh-cw");
		refreshBtn.createSpan({ text: "Refresh" });
		refreshBtn.addEventListener("click", () => this.render());
	}

	private renderTodayWorkspace(parent: HTMLElement): void {
		const today = new Date();
		const todayKey = toDateKey(today);
		if (this.trackedTodayDateKey !== todayKey) {
			this.trackedTodayDateKey = todayKey;
			this.checkedTodayTopics.clear();
		}

		const goalStats = getGoalStats(this.plugin.data.goals);
		const overall = getOverallProgressSummary(
			this.plugin.data.goals,
			this.plugin.data.plans,
			this.plugin.data.timeBlocks,
			todayKey,
			today
		);
		const activityMap = getCombinedActivityMap(this.plugin.data);
		const streaks = calculateStudyStreaks(activityMap, today);
		const weeklyStats = buildMonSunWeeklyStats(activityMap, today);
		const totalLoggedHours = getTotalLoggedHours(activityMap);
		const todayEntry = activityMap[todayKey];
		const completedTodayCount = Math.max(
			overall.todayActivity.completedSessions,
			todayEntry?.completedItems ?? 0
		);

		const layout = parent.createDiv({ cls: "lf-today-layout" });

		// Left Main Column
		const mainCol = layout.createDiv({ cls: "lf-today-main" });

		// 1. Top Stat Row (3 Cards)
		this.renderTopStatRow(
			mainCol,
			goalStats.active,
			goalStats.total,
			overall,
			streaks.currentStreak,
			completedTodayCount
		);

		// 2. Study Activity Heatmap Card
		this.renderHeatmapCard(
			mainCol,
			activityMap,
			totalLoggedHours,
			streaks.totalActiveDays,
			today
		);

		// 3. Bottom Split Row: Weekly Study Activity + AI-Generated Study Plan
		const bottomSplit = mainCol.createDiv({ cls: "lf-bottom-split" });
		this.renderWeeklyBarChartCard(bottomSplit, weeklyStats);
		this.renderFeaturedStudyPlanCard(bottomSplit);

		// Right Column: Live Progress & Today's Checklist
		const checklistItems = this.buildTodayChecklistItems(todayKey);
		this.renderRightChecklistRail(
			layout,
			checklistItems,
			streaks.currentStreak,
			overall,
			goalStats.active
		);
	}

	private renderTopStatRow(
		parent: HTMLElement,
		activeGoals: number,
		totalGoals: number,
		overall: ReturnType<typeof getOverallProgressSummary>,
		currentStreak: number,
		completedTodayCount: number
	): void {
		const row = parent.createDiv({ cls: "lf-stat-row" });

		// Card 1: Active Goals + mini emerald circular ring
		const goalsCard = row.createDiv({
			cls: "lf-card lf-stat-card is-clickable",
			attr: { role: "button", tabindex: "0" },
		});
		const goalsBody = goalsCard.createDiv({ cls: "lf-stat-goals-layout" });
		const goalsText = goalsBody.createDiv({ cls: "lf-stat-goals-info" });
		goalsText.createDiv({ text: "Active Goals", cls: "lf-stat-label" });
		goalsText.createDiv({
			text: `${activeGoals} ${activeGoals === 1 ? "Goal" : "Goals"}`,
			cls: "lf-stat-value",
		});

		const activeGoalsWithPlan = overall.goalProgressList.filter(
			(g) => g.hasPlan
		).length;
		const goalsRingPct =
			activeGoals > 0
				? Math.round((activeGoalsWithPlan / activeGoals) * 100)
				: totalGoals > 0
				? Math.round((activeGoals / totalGoals) * 100)
				: 0;

		const miniRingWrap = goalsBody.createDiv({ cls: "lf-mini-ring-wrap" });
		miniRingWrap.appendChild(
			createSvgProgressRing(
				goalsRingPct,
				48,
				4.5,
				"lf-mini-ring",
				"lf-ring-track",
				"lf-ring-fill-emerald",
				`${activeGoalsWithPlan} of ${activeGoals} active goals have plans`
			)
		);

		const inProgressGoals = overall.goalProgressList.filter(
			(g) => g.inProgressTopics > 0 || (g.completedTopics > 0 && g.percentage < 100)
		).length;
		goalsCard.createDiv({
			text: `${inProgressGoals} in progress · ${completedTodayCount} completed today`,
			cls: "lf-stat-hint",
		});

		const openGoals = () => this.openGoalsSubView("list");
		goalsCard.addEventListener("click", openGoals);
		goalsCard.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				openGoals();
			}
		});

		// Card 2: Overall Completion + emerald progress bar
		const compCard = row.createDiv({
			cls: "lf-card lf-stat-card is-clickable",
			attr: { role: "button", tabindex: "0" },
		});
		compCard.createDiv({ text: "Overall Completion", cls: "lf-stat-label" });
		compCard.createDiv({
			text: `${overall.overallPercentage}%`,
			cls: "lf-stat-value",
		});

		const compTrack = compCard.createDiv({ cls: "lf-progress-track" });
		const compFill = compTrack.createDiv({ cls: "lf-progress-fill-emerald" });
		compFill.style.width = `${Math.max(0, Math.min(100, overall.overallPercentage))}%`;

		compCard.createDiv({
			text:
				overall.totalTopics > 0
					? `${overall.completedTopics} of ${overall.totalTopics} topics completed`
					: "Generate a plan to start tracking",
			cls:
				overall.completedTopics > 0
					? "lf-stat-hint is-emerald"
					: "lf-stat-hint",
		});

		const openPlan = () => this.openGoalsSubView("plan");
		compCard.addEventListener("click", openPlan);
		compCard.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				openPlan();
			}
		});

		// Card 3: Study Streak + fire icon milestone
		const streakCard = row.createDiv({
			cls: "lf-card lf-stat-card is-clickable",
			attr: { role: "button", tabindex: "0" },
		});
		streakCard.createDiv({ text: "Study Streak", cls: "lf-stat-label" });
		streakCard.createDiv({
			text: `${currentStreak} ${currentStreak === 1 ? "Day" : "Days"}`,
			cls: "lf-stat-value",
		});

		const milestone = getNextStreakMilestone(currentStreak);
		const streakHint = streakCard.createDiv({ cls: "lf-stat-hint lf-streak-hint" });
		const flameEl = streakHint.createSpan({ cls: "lf-flame-icon" });
		setIcon(flameEl, "flame");
		streakHint.createSpan({
			text:
				currentStreak > 0
					? `Milestone in ${milestone.daysRemaining} ${
							milestone.daysRemaining === 1 ? "day" : "days"
					  }`
					: `First milestone: ${milestone.target} days`,
		});

		const openCalendar = () => this.openCalendarSubView("calendar");
		streakCard.addEventListener("click", openCalendar);
		streakCard.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				openCalendar();
			}
		});
	}

	private renderHeatmapCard(
		parent: HTMLElement,
		activityMap: ReturnType<typeof getCombinedActivityMap>,
		totalLoggedHours: number,
		totalActiveDays: number,
		today: Date
	): void {
		const card = parent.createDiv({ cls: "lf-card lf-heatmap-card" });

		const header = card.createDiv({ cls: "lf-card-header" });
		const titleWrap = header.createDiv({ cls: "lf-card-title-group" });
		titleWrap.createEl("h3", {
			text: "Study Activity Heatmap",
			cls: "lf-card-title",
		});
		titleWrap.createDiv({
			text: `${totalLoggedHours} total study ${
				totalLoggedHours === 1 ? "hour" : "hours"
			} logged · Daily learning consistency`,
			cls: "lf-card-sub",
		});

		header.createSpan({
			text: `${totalActiveDays} active ${
				totalActiveDays === 1 ? "day" : "days"
			}`,
			cls: "lf-pill",
		});

		const days = buildHeatmapDays(activityMap, HEATMAP_WEEKS, today);

		// Compute month labels aligned to week columns (7 days per column)
		const monthMarkers: Array<{ colIndex: number; label: string }> = [];
		let lastMonth = -1;
		for (let col = 0; col < HEATMAP_WEEKS; col += 1) {
			const day = days[col * 7];
			if (!day) continue;
			const [year, month, dateNum] = day.date.split("-").map(Number);
			const monthIndex = month - 1;
			if (monthIndex !== lastMonth) {
				// Avoid cramping first label if only 1 column before next month starts
				if (col === 0 || dateNum <= 7) {
					const label = new Date(year, monthIndex, 1).toLocaleDateString(
						undefined,
						{ month: "short" }
					);
					monthMarkers.push({ colIndex: col, label });
					lastMonth = monthIndex;
				}
			}
		}

		const scrollWrap = card.createDiv({ cls: "lf-heatmap-scroll" });
		const board = scrollWrap.createDiv({ cls: "lf-heatmap-board" });

		// Weekday labels column (Mon, Wed, Fri)
		const weekdayCol = board.createDiv({
			cls: "lf-heatmap-weekdays",
			attr: { "aria-hidden": "true" },
		});
		const weekdayRows = ["", "Mon", "", "Wed", "", "Fri", ""];
		for (const label of weekdayRows) {
			weekdayCol.createDiv({
				text: label,
				cls: "lf-heatmap-weekday-label",
			});
		}

		// Right side: grid + month labels row
		const gridWrap = board.createDiv({ cls: "lf-heatmap-grid-wrap" });
		const grid = gridWrap.createDiv({
			cls: "lf-heatmap-grid",
			attr: {
				role: "grid",
				"aria-label": `${HEATMAP_WEEKS}-week study activity heatmap`,
			},
		});
		grid.style.setProperty("--lf-hm-cols", String(HEATMAP_WEEKS));

		for (const day of days) {
			const classes = ["lf-hm-cell", `level-${day.level}`];
			if (day.isToday) classes.push("is-today");
			if (day.isFuture) classes.push("is-future");
			grid.createDiv({
				cls: classes.join(" "),
				attr: {
					role: "gridcell",
					title: day.tooltip,
					"aria-label": day.tooltip,
				},
			});
		}

		const footerRow = gridWrap.createDiv({ cls: "lf-heatmap-footer" });
		const monthsBar = footerRow.createDiv({ cls: "lf-heatmap-months" });
		monthsBar.style.setProperty("--lf-hm-cols", String(HEATMAP_WEEKS));

		for (const marker of monthMarkers) {
			const labelEl = monthsBar.createSpan({
				text: marker.label,
				cls: "lf-heatmap-month-label",
			});
			labelEl.style.gridColumn = String(marker.colIndex + 1);
		}

		const legend = footerRow.createDiv({ cls: "lf-heatmap-legend" });
		legend.createSpan({ text: "Less", cls: "lf-heatmap-legend-text" });
		for (let lvl = 0; lvl <= 4; lvl += 1) {
			legend.createDiv({
				cls: `lf-hm-cell level-${lvl} is-legend`,
				attr: { "aria-hidden": "true" },
			});
		}
		legend.createSpan({ text: "More", cls: "lf-heatmap-legend-text" });
	}

	private renderWeeklyBarChartCard(
		parent: HTMLElement,
		weeklyStats: ReturnType<typeof buildMonSunWeeklyStats>
	): void {
		const card = parent.createDiv({ cls: "lf-card lf-weekly-card" });

		const header = card.createDiv({ cls: "lf-card-header" });
		header.createEl("h3", {
			text: "Weekly Study Activity",
			cls: "lf-card-title",
		});

		const totalBadge = header.createDiv({ cls: "lf-weekly-badge" });
		totalBadge.createDiv({
			text: `${weeklyStats.totalHours} hrs`,
			cls: "lf-weekly-badge-val",
		});
		totalBadge.createDiv({
			text: "this week",
			cls: "lf-weekly-badge-sub",
		});

		const maxScore = Math.max(
			1,
			...weeklyStats.days.map((d) =>
				d.minutes > 0 ? d.minutes : d.completedItems * 15
			)
		);

		const chart = card.createDiv({
			cls: "lf-weekly-chart",
			attr: {
				role: "img",
				"aria-label": "Weekly study activity bar chart Monday through Sunday",
			},
		});

		for (const day of weeklyStats.days) {
			const rawScore =
				day.minutes > 0 ? day.minutes : day.completedItems * 15;
			const barPct =
				rawScore > 0 ? Math.max(10, Math.round((rawScore / maxScore) * 100)) : 5;
			const tooltip =
				day.completedItems === 0 && day.minutes === 0
					? `${day.date}: No study activity`
					: `${day.date}: ${day.completedItems} ${
							day.completedItems === 1 ? "activity" : "activities"
					  }${day.minutes > 0 ? ` (${day.minutes}m)` : ""}`;

			const col = chart.createDiv({
				cls: day.isToday ? "lf-weekly-col is-today" : "lf-weekly-col",
				attr: { title: tooltip, "aria-label": tooltip },
			});
			const barTrack = col.createDiv({ cls: "lf-weekly-track" });
			const barFill = barTrack.createDiv({
				cls: rawScore > 0 ? "lf-weekly-bar is-active" : "lf-weekly-bar",
			});
			barFill.style.height = `${barPct}%`;
			col.createSpan({ text: day.dayLabel, cls: "lf-weekly-label" });
		}
	}

	private findFeaturedGoalWithPlan(): {
		goal: LearningGoal;
		modules: LearningModule[];
	} | null {
		const activeGoals = this.plugin.data.goals.filter(
			(g) => g.status === "Active" && Boolean(this.plugin.data.plans[g.id])
		);
		const candidates =
			activeGoals.length > 0
				? activeGoals
				: this.plugin.data.goals.filter((g) =>
						Boolean(this.plugin.data.plans[g.id])
				  );

		if (candidates.length === 0) {
			return null;
		}

		// Prefer a goal that still has incomplete topics so the card stays actionable
		const withPending =
			candidates.find((g) => {
				const plan = this.plugin.data.plans[g.id];
				return plan?.modules.some((m) =>
					m.topics.some((t) => getTopicStatus(t) !== "Completed")
				);
			}) ?? candidates[0];

		const plan = this.plugin.data.plans[withPending.id];
		if (!plan) return null;

		const orderedModules = [...plan.modules].sort((a, b) => a.order - b.order);
		const incomplete = orderedModules.filter((m) =>
			m.topics.some((t) => getTopicStatus(t) !== "Completed")
		);
		const featured =
			incomplete.length > 0 ? incomplete.slice(0, 2) : orderedModules.slice(0, 2);

		return { goal: withPending, modules: featured };
	}

	private renderFeaturedStudyPlanCard(parent: HTMLElement): void {
		const card = parent.createDiv({ cls: "lf-card lf-plan-preview-card" });
		const featured = this.findFeaturedGoalWithPlan();

		const header = card.createDiv({ cls: "lf-card-header" });
		const titleRow = header.createDiv({ cls: "lf-plan-preview-title-row" });
		const sparkEl = titleRow.createSpan({ cls: "lf-spark-icon" });
		setIcon(sparkEl, "sparkles");
		titleRow.createEl("h3", {
			text: featured
				? `AI-Generated Study Plan: ${featured.goal.name}`
				: "AI-Generated Study Plan",
			cls: "lf-card-title lf-plan-preview-heading",
		});

		if (featured) {
			const openBtn = header.createEl("button", {
				text: "View Full Plan",
				cls: "lf-link-btn",
				attr: { type: "button" },
			});
			openBtn.addEventListener("click", () =>
				this.openPlanForGoal(featured.goal.id)
			);
		}

		if (!featured) {
			const empty = card.createDiv({ cls: "lf-inline-empty" });
			empty.createEl("p", {
				text: "Create a learning goal and generate an AI study plan (or upload a syllabus PDF) to see your modules here.",
				cls: "lf-card-sub",
			});
			const btnRow = empty.createDiv({ cls: "lf-inline-empty-actions" });
			const addBtn = btnRow.createEl("button", {
				cls: "learnflow-btn learnflow-btn-sm mod-cta",
				attr: { type: "button" },
			});
			addBtn.createSpan({ text: "Add Learning Goal" });
			addBtn.addEventListener("click", () => this.plugin.openCreateGoalModal());

			const firstGoal = this.plugin.data.goals[0];
			if (firstGoal) {
				const genBtn = btnRow.createEl("button", {
					cls: "learnflow-btn learnflow-btn-sm",
					attr: { type: "button" },
				});
				genBtn.createSpan({ text: "Generate Plan with AI" });
				genBtn.addEventListener("click", () =>
					this.plugin.openGeneratePlanModal(firstGoal)
				);
			}
			return;
		}

		const list = card.createDiv({ cls: "lf-plan-preview-modules" });
		for (const mod of featured.modules) {
			const totalTopics = mod.topics.length;
			const completedTopics = mod.topics.filter(
				(t) => getTopicStatus(t) === "Completed"
			).length;
			const modPct =
				totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

			const modBox = list.createDiv({ cls: "lf-preview-module" });
			const modTop = modBox.createDiv({ cls: "lf-preview-module-top" });
			const modLeft = modTop.createDiv({ cls: "lf-preview-module-meta" });
			const modTitleBtn = modLeft.createEl("button", {
				text: `Module ${mod.order}: ${mod.title}`,
				cls: "lf-preview-module-title",
				attr: { type: "button" },
			});
			modTitleBtn.addEventListener("click", () =>
				this.openPlanForGoal(featured.goal.id)
			);
			modLeft.createDiv({
				text: `${completedTopics}/${totalTopics} tasks complete`,
				cls: "lf-preview-module-sub",
			});

			const modRight = modTop.createDiv({ cls: "lf-preview-module-progress" });
			modRight.createSpan({
				text: `${modPct}%`,
				cls: "lf-preview-module-pct",
			});
			const barTrack = modRight.createDiv({ cls: "lf-progress-track is-slim" });
			const barFill = barTrack.createDiv({ cls: "lf-progress-fill-emerald" });
			barFill.style.width = `${modPct}%`;

			const topicsList = modBox.createDiv({ cls: "lf-preview-topics" });
			for (const topic of mod.topics.slice(0, 3)) {
				this.renderInteractiveCheckboxRow(
					topicsList,
					topic,
					featured.goal.id
				);
			}
		}
	}

	private renderInteractiveCheckboxRow(
		parent: HTMLElement,
		topic: LearningTopic,
		goalId: string
	): void {
		const isDone = getTopicStatus(topic) === "Completed";
		const row = parent.createEl("label", {
			cls: isDone ? "lf-check-row is-checked" : "lf-check-row",
		});
		const checkbox = row.createEl("input", {
			cls: "lf-checkbox",
			attr: {
				type: "checkbox",
				"aria-label": `Mark ${topic.title} completed`,
			},
		});
		checkbox.checked = isDone;
		checkbox.addEventListener("change", () => {
			void this.plugin.updateTopicStatus(
				goalId,
				topic.id,
				checkbox.checked ? "Completed" : "In Progress"
			);
		});
		row.createSpan({ text: topic.title, cls: "lf-check-label" });
	}

	private buildTodayChecklistItems(todayKey: string): TodayChecklistItem[] {
		const items: TodayChecklistItem[] = [];
		const seenTopicKeys = new Set<string>();

		// 1. Today's scheduled Time Blocks
		const todayBlocks = getTimeBlocksForDate(
			this.plugin.data.timeBlocks,
			todayKey
		);
		for (const block of todayBlocks) {
			const goal = this.plugin.data.goals.find((g) => g.id === block.goalId);
			const plan = this.plugin.data.plans[block.goalId];
			const topic = plan?.modules
				.flatMap((m) => m.topics)
				.find((t) => t.id === block.topicId);
			const durationLabel = formatDurationMinutes(
				getTimeBlockDurationMinutes(block.startTime, block.endTime)
			);
			seenTopicKeys.add(`${block.goalId}::${block.topicId}`);

			items.push({
				key: `block:${block.id}`,
				title: topic?.title ?? goal?.name ?? "Study Session",
				subtitle: `${block.startTime}–${block.endTime} · ${durationLabel}`,
				completed: block.completed,
				onToggle: () => {
					void this.plugin.toggleTimeBlockCompleted(block.id);
				},
			});
		}

		// 2. Today's auto-cascaded planned topics (excluding ones already shown as time blocks)
		const schedule = buildCascadingSchedule(this.plugin.data, todayKey);
		const plannedToday = schedule.byDate[todayKey] ?? [];
		for (const planned of plannedToday) {
			const compound = `${planned.goalId}::${planned.topicId}`;
			if (seenTopicKeys.has(compound)) continue;
			seenTopicKeys.add(compound);

			const isDone = getTopicStatus(planned.topic) === "Completed";
			items.push({
				key: `topic:${compound}`,
				title: planned.topicTitle,
				subtitle: `${planned.topic.importance} priority · ${planned.hours}h`,
				completed: isDone,
				onToggle: (nextChecked) => {
					if (nextChecked) {
						this.checkedTodayTopics.add(compound);
					} else {
						this.checkedTodayTopics.delete(compound);
					}
					void this.plugin.updateTopicStatus(
						planned.goalId,
						planned.topicId,
						nextChecked ? "Completed" : "In Progress"
					);
				},
			});
		}

		// 3. Keep topics that the user checked off during this session visible in Today's Tasks
		for (const compound of this.checkedTodayTopics) {
			if (seenTopicKeys.has(compound)) continue;
			const [goalId, topicId] = compound.split("::");
			const ctx = this.plugin.findTopicByIds(goalId, topicId);
			if (!ctx) continue;
			seenTopicKeys.add(compound);
			items.push({
				key: `topic:${compound}`,
				title: ctx.topic.title,
				subtitle: `${ctx.topic.importance} priority · ${ctx.topic.estimatedHours}h`,
				completed: getTopicStatus(ctx.topic) === "Completed",
				onToggle: (nextChecked) => {
					if (!nextChecked) {
						this.checkedTodayTopics.delete(compound);
					}
					void this.plugin.updateTopicStatus(
						goalId,
						topicId,
						nextChecked ? "Completed" : "In Progress"
					);
				},
			});
		}

		return items;
	}

	private computeAiInsight(
		currentStreak: number,
		completedTasks: number,
		totalTasks: number,
		overall: ReturnType<typeof getOverallProgressSummary>,
		activeGoalsCount: number
	): string {
		if (!this.plugin.data.settings.geminiApiKey.trim()) {
			return "Add your Google Gemini API key in Settings to generate personalized study plans and syllabus breakdowns.";
		}
		if (activeGoalsCount === 0) {
			return "Create your first active goal or upload a syllabus PDF to unlock automated study scheduling and daily tracking.";
		}
		if (totalTasks > 0 && completedTasks === totalTasks) {
			return `All ${totalTasks} tasks done today! You're maintaining a ${currentStreak}-day streak — take a well-earned break.`;
		}
		if (totalTasks > 0 && completedTasks > 0) {
			const remaining = totalTasks - completedTasks;
			return `${completedTasks} of ${totalTasks} tasks complete today. Finish ${remaining} more to hit 100% daily completion.`;
		}
		if (overall.todayActivity.totalSessions > 0) {
			return `You have ${overall.todayActivity.totalSessions} session${
				overall.todayActivity.totalSessions === 1 ? "" : "s"
			} (${overall.todayActivity.allocatedHours}h) scheduled today. Start the focus timer when ready.`;
		}
		if (overall.totalTopics > 0) {
			return `${overall.overallPercentage}% overall progress across ${activeGoalsCount} active goal${
				activeGoalsCount === 1 ? "" : "s"
			}. Check off topics below or schedule a focus block.`;
		}
		return "Upload a syllabus PDF or generate a learning plan to populate your daily checklist automatically.";
	}

	private renderRightChecklistRail(
		parent: HTMLElement,
		items: TodayChecklistItem[],
		currentStreak: number,
		overall: ReturnType<typeof getOverallProgressSummary>,
		activeGoalsCount: number
	): void {
		const rail = parent.createDiv({ cls: "lf-card lf-today-rail" });

		rail.createEl("h3", {
			text: "Live Progress & Today's Checklist",
			cls: "lf-card-title lf-rail-title",
		});

		const totalCount = items.length;
		const doneCount = items.filter((i) => i.completed).length;
		const dailyPct =
			totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

		// Large Purple SVG Circular Progress Donut
		const donutWrap = rail.createDiv({ cls: "lf-donut-wrap" });
		donutWrap.appendChild(
			createSvgProgressRing(
				dailyPct,
				176,
				14,
				"lf-donut-svg",
				"lf-donut-track",
				"lf-donut-fill-purple",
				`Daily completion ${dailyPct} percent, ${doneCount} of ${totalCount} tasks done`
			)
		);
		const donutCenter = donutWrap.createDiv({ cls: "lf-donut-center" });
		donutCenter.createDiv({ text: `${dailyPct}%`, cls: "lf-donut-pct" });
		donutCenter.createDiv({ text: "Complete", cls: "lf-donut-sub" });
		donutCenter.createDiv({
			text:
				totalCount > 0
					? `${doneCount} of ${totalCount} tasks done`
					: "No tasks queued yet",
			cls: "lf-donut-count",
		});

		// Working Session Timer + Pause / Focus toggle button
		const timerBox = rail.createDiv({ cls: "lf-timer-box" });
		this.timerTextEl = timerBox.createDiv({
			text: `Session: ${formatTimerHms(this.getSessionTotalMs())}`,
			cls: "lf-timer-readout",
		});

		const timerControls = timerBox.createDiv({ cls: "lf-timer-controls" });
		const isRunning = this.sessionStartedAt !== null;
		const toggleBtn = timerControls.createEl("button", {
			text: isRunning ? "Pause" : this.sessionElapsedMs > 0 ? "Focus" : "Pause / Focus",
			cls: isRunning ? "lf-timer-btn is-running" : "lf-timer-btn",
			attr: {
				type: "button",
				"aria-label": isRunning ? "Pause focus timer" : "Start focus timer",
			},
		});
		toggleBtn.addEventListener("click", () => this.toggleSessionTimer());

		if (!isRunning && this.sessionElapsedMs > 0) {
			const resetBtn = timerControls.createEl("button", {
				cls: "lf-timer-reset-btn",
				attr: {
					type: "button",
					title: "Reset timer",
					"aria-label": "Reset focus timer",
				},
			});
			setIcon(resetBtn, "rotate-ccw");
			resetBtn.addEventListener("click", () => this.resetSessionTimer());
		}

		// Today's Tasks interactive checklist
		const tasksSection = rail.createDiv({ cls: "lf-today-tasks-section" });
		const tasksHead = tasksSection.createDiv({ cls: "lf-today-tasks-head" });
		tasksHead.createEl("h4", {
			text: "Today's Tasks",
			cls: "lf-today-tasks-title",
		});
		const addTaskBtn = tasksHead.createEl("button", {
			cls: "lf-link-btn",
			text: "+ Add",
			attr: { type: "button", title: "Schedule a study time block for today" },
		});
		addTaskBtn.addEventListener("click", () => {
			this.plugin.openCreateTimeBlockModal(toDateKey(new Date()));
		});

		if (items.length === 0) {
			const empty = tasksSection.createDiv({ cls: "lf-rail-empty" });
			empty.createEl("p", {
				text: "No tasks scheduled for today yet. Add a time block or generate a learning plan.",
				cls: "lf-card-sub",
			});
		} else {
			const list = tasksSection.createDiv({ cls: "lf-today-tasks-list" });
			for (const item of items.slice(0, 8)) {
				const row = list.createEl("label", {
					cls: item.completed ? "lf-check-row is-checked" : "lf-check-row",
				});
				const checkbox = row.createEl("input", {
					cls: "lf-checkbox",
					attr: {
						type: "checkbox",
						"aria-label": `Mark ${item.title} completed`,
					},
				});
				checkbox.checked = item.completed;
				checkbox.addEventListener("change", () => {
					item.onToggle(checkbox.checked);
				});

				const textWrap = row.createDiv({ cls: "lf-check-content" });
				textWrap.createSpan({ text: item.title, cls: "lf-check-label" });
				textWrap.createSpan({ text: item.subtitle, cls: "lf-check-meta" });
			}
			if (items.length > 8) {
				const moreNote = tasksSection.createDiv({
					text: `+${items.length - 8} more tasks in Calendar & Schedule`,
					cls: "lf-card-sub lf-more-tasks-link",
				});
				moreNote.addEventListener("click", () =>
					this.openCalendarSubView("calendar")
				);
			}
		}

		// Bottom AI Insight Callout Card
		const insightCard = rail.createDiv({ cls: "lf-ai-insight" });
		const insightIcon = insightCard.createSpan({ cls: "lf-ai-insight-icon" });
		setIcon(insightIcon, "lightbulb");
		const insightBody = insightCard.createDiv({ cls: "lf-ai-insight-text" });
		insightBody.createEl("strong", { text: "AI Insight: " });
		insightBody.createSpan({
			text: this.computeAiInsight(
				currentStreak,
				doneCount,
				totalCount,
				overall,
				activeGoalsCount
			),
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
}
