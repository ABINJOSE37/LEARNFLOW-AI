import { Notice, Plugin, TFile, WorkspaceLeaf, addIcon } from "obsidian";
import { ConfirmModal } from "./modals/ConfirmModal";
import { GeneratePlanModal, GeneratePlanMode } from "./modals/GeneratePlanModal";
import { GoalModal } from "./modals/GoalModal";
import { LinkNoteModal } from "./modals/LinkNoteModal";
import { TimeBlockModal } from "./modals/TimeBlockModal";
import {
	generateLearningPlanWithGemini,
	generatePlanFromSyllabusWithGemini,
} from "./services/geminiService";
import { LearnFlowSettingTab } from "./settings";
import {
	DEFAULT_SETTINGS,
	GoalInput,
	LearnFlowData,
	LearnFlowSettings,
	LearningGoal,
	LearningModule,
	LearningPlan,
	LearningTopic,
	TimeBlock,
	TimeBlockInput,
	TopicStatus,
} from "./types";
import {
	createGoalRecord,
	deleteGoalRecord,
	normalizeGoal,
	updateGoalRecord,
} from "./utils/goalHelpers";
import {
	addNoteLinkToList,
	buildDefaultNoteBasename,
	buildLearningNoteContent,
	normalizeFolderPath,
	removeNoteLinkFromList,
} from "./utils/noteHelpers";
import { normalizeStoredPlans } from "./utils/planHelpers";
import type { PdfAttachment } from "./utils/pdfHelpers";
import {
	calculateStudyStreaks,
	getCombinedActivityMap,
	normalizeStudyActivityLog,
	recordStudyActivity,
} from "./utils/activityHelpers";
import {
	moveTimeBlock as moveTimeBlockRecord,
	normalizeDailyCapacityOverrides,
	normalizeOffDays,
	pinTopicToDate as pinTopicToDateRecord,
	postponeTimeBlockToTomorrow,
	setDailyCapacityOverride as setDailyCapacityOverrideRecord,
	shiftPendingTimeBlocks as shiftPendingTimeBlocksRecord,
	toggleOffDay as toggleOffDayRecord,
} from "./utils/schedulerHelpers";
import {
	createTimeBlockRecord,
	deleteTimeBlockRecord,
	getTimeBlockDurationMinutes,
	getTimeBlocksForDate,
	normalizeStoredTimeBlocks,
	parseTimeToMinutes,
	toDateKey,
	updateTimeBlockRecord,
	validateTimeBlockInput,
} from "./utils/timeBlockHelpers";
import {
	DashboardTab,
	DashboardView,
	VIEW_TYPE_LEARNFLOW_DASHBOARD,
} from "./views/DashboardView";
import {
	SidePanelView,
	VIEW_TYPE_LEARNFLOW_SIDEPANEL,
} from "./views/SidePanelView";

export const LEARNFLOW_BRAND_ICON = "learnflow-brand";

const LEARNFLOW_BRAND_SVG = `
<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
	<path d="M12 72 Q31 54 50 70 Q69 54 88 72" />
	<path d="M12 46 Q31 28 50 44 Q69 28 88 46" />
	<line x1="50" y1="44" x2="50" y2="70" />
	<path d="M50 10 L53.5 19.5 L63 23 L53.5 26.5 L50 36 L46.5 26.5 L37 23 L46.5 19.5 Z" fill="currentColor" stroke="none" />
</svg>
`.trim();

export default class LearnFlowPlugin extends Plugin {
	data: LearnFlowData = {
		settings: { ...DEFAULT_SETTINGS },
		goals: [],
		plans: {},
		timeBlocks: [],
		studyActivityLog: {},
		offDays: [],
		dailyCapacityOverrides: {},
	};

	private generatingGoalIds: Set<string> = new Set();
	private planErrors: Map<string, string> = new Map();
	private statusBarEl: HTMLElement | null = null;

	async onload(): Promise<void> {
		addIcon(LEARNFLOW_BRAND_ICON, LEARNFLOW_BRAND_SVG);

		await this.loadPluginData();

		// Register the main LearnFlow AI Dashboard view
		this.registerView(
			VIEW_TYPE_LEARNFLOW_DASHBOARD,
			(leaf) => new DashboardView(leaf, this)
		);

		// Register the context-aware LearnFlow Study Side Panel view
		this.registerView(
			VIEW_TYPE_LEARNFLOW_SIDEPANEL,
			(leaf) => new SidePanelView(leaf, this)
		);

		// Add a sidebar ribbon button to open the dashboard
		this.addRibbonIcon(LEARNFLOW_BRAND_ICON, "Open LearnFlow AI Dashboard", () => {
			void this.activateDashboardView();
		});

		// Add a sidebar ribbon button to open the context-aware Study Side Panel
		this.addRibbonIcon("book-open", "Open LearnFlow Study Side Panel", () => {
			void this.activateSidePanelView();
		});

		// Command Palette: Open Dashboard Today view
		this.addCommand({
			id: "open-learnflow-dashboard",
			name: "Open LearnFlow AI Dashboard",
			callback: () => {
				void this.activateDashboardView("today");
			},
		});

		// Command Palette: Open Goals & Plans (All Goals sub-view)
		this.addCommand({
			id: "open-learnflow-goals",
			name: "Open Learning Goals",
			callback: () => {
				void (async () => {
					const leaf = await this.activateDashboardView("goals");
					if (leaf.view instanceof DashboardView) {
						leaf.view.openGoalsSubView("list");
					}
				})();
			},
		});

		// Command Palette: Open Goals & Plans (Learning Plan sub-view)
		this.addCommand({
			id: "open-learnflow-plans",
			name: "Open Learning Plans",
			callback: () => {
				void (async () => {
					const leaf = await this.activateDashboardView("goals");
					if (leaf.view instanceof DashboardView) {
						leaf.view.openGoalsSubView("plan");
					}
				})();
			},
		});

		// Command Palette: Quick Add Learning Goal
		this.addCommand({
			id: "add-learnflow-goal",
			name: "Add Learning Goal",
			callback: () => {
				this.openCreateGoalModal();
			},
		});

		// Command Palette: Upload Syllabus PDF
		this.addCommand({
			id: "upload-syllabus-pdf",
			name: "Upload Syllabus PDF",
			callback: () => {
				void this.openSyllabusUpload();
			},
		});

		// Command Palette: Open Context-Aware Study Side Panel
		this.addCommand({
			id: "open-learnflow-sidepanel",
			name: "Open LearnFlow Study Side Panel",
			callback: () => {
				void this.activateSidePanelView();
			},
		});

		// Command Palette: Open Calendar & Schedule view
		this.addCommand({
			id: "open-learnflow-calendar",
			name: "Open LearnFlow Calendar & Schedule",
			callback: () => {
				void this.activateDashboardView("calendar");
			},
		});

		// Command Palette: Toggle Today as Off-Day (Tour Mode)
		this.addCommand({
			id: "toggle-today-offday",
			name: "Toggle Today as Off-Day (Tour Mode)",
			callback: () => {
				void this.toggleOffDay(toDateKey(new Date()));
			},
		});

		// Command Palette: Quick Add Study Time Block
		this.addCommand({
			id: "quick-add-time-block",
			name: "Quick Add Study Time Block",
			callback: () => {
				this.openCreateTimeBlockModal(toDateKey(new Date()));
			},
		});

		// Day Planner-Style Live Status Bar Widget
		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.addClass("learnflow-statusbar-item");
		this.statusBarEl.setAttribute("role", "button");
		this.statusBarEl.setAttribute("tabindex", "0");
		this.statusBarEl.setAttribute("title", "Open LearnFlow Calendar & Schedule");
		this.statusBarEl.addEventListener("click", () => {
			void this.activateDashboardView("calendar");
		});
		this.statusBarEl.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				void this.activateDashboardView("calendar");
			}
		});
		this.updateStatusBar();
		this.registerInterval(
			window.setInterval(() => {
				this.updateStatusBar();
			}, 60 * 1000)
		);

		// Register plugin settings tab
		this.addSettingTab(new LearnFlowSettingTab(this.app, this));
	}

	onunload(): void {
		// Obsidian automatically cleans up registered views, ribbon icons, and commands.
	}

	async loadPluginData(): Promise<void> {
		const saved = (await this.loadData()) as Partial<LearnFlowData> | null;
		const savedSettings: Partial<LearnFlowSettings> = saved?.settings ?? {};
		const savedModel =
			typeof savedSettings.geminiModel === "string"
				? savedSettings.geminiModel.trim()
				: "";
		this.data = {
			settings: {
				...DEFAULT_SETTINGS,
				...savedSettings,
				geminiModel: savedModel || DEFAULT_SETTINGS.geminiModel,
			},
			goals: Array.isArray(saved?.goals)
				? saved.goals.map((goal) => normalizeGoal(goal))
				: [],
			plans: normalizeStoredPlans(saved?.plans),
			timeBlocks: normalizeStoredTimeBlocks(saved?.timeBlocks),
			studyActivityLog: normalizeStudyActivityLog(saved?.studyActivityLog),
			offDays: normalizeOffDays(saved?.offDays),
			dailyCapacityOverrides: normalizeDailyCapacityOverrides(
				saved?.dailyCapacityOverrides
			),
		};
	}

	async savePluginData(): Promise<void> {
		await this.saveData(this.data);
		this.updateStatusBar();
	}

	private resolveTopicTitle(goalId: string, topicId: string): string {
		const plan = this.data.plans[goalId];
		if (!plan) {
			return "Study Session";
		}
		for (const mod of plan.modules) {
			const found = mod.topics.find((t) => t.id === topicId);
			if (found) {
				return found.title;
			}
		}
		return "Study Session";
	}

	updateStatusBar(): void {
		if (!this.statusBarEl) {
			return;
		}
		const now = new Date();
		const todayKey = toDateKey(now);
		const nowMinutes = now.getHours() * 60 + now.getMinutes();
		const todayBlocks = getTimeBlocksForDate(this.data.timeBlocks, todayKey);
		const completedCount = todayBlocks.filter((b) => b.completed).length;

		let activeBlock: TimeBlock | null = null;
		let nextBlock: TimeBlock | null = null;

		for (const block of todayBlocks) {
			if (block.completed) {
				continue;
			}
			const startMin = parseTimeToMinutes(block.startTime);
			const endMin = parseTimeToMinutes(block.endTime);
			if (startMin === null || endMin === null) {
				continue;
			}
			if (nowMinutes >= startMin && nowMinutes < endMin) {
				activeBlock = block;
				break;
			}
			if (!nextBlock && startMin > nowMinutes) {
				nextBlock = block;
			}
		}

		if (activeBlock) {
			const title = this.resolveTopicTitle(
				activeBlock.goalId,
				activeBlock.topicId
			);
			this.statusBarEl.setText(
				`📚 Studying: ${title} (until ${activeBlock.endTime})`
			);
			return;
		}

		if (nextBlock) {
			const title = this.resolveTopicTitle(nextBlock.goalId, nextBlock.topicId);
			this.statusBarEl.setText(`📚 Next: ${title} • ${nextBlock.startTime}`);
			return;
		}

		const streaks = calculateStudyStreaks(
			getCombinedActivityMap(this.data),
			now
		);
		this.statusBarEl.setText(
			`📚 LearnFlow • 🔥 ${streaks.currentStreak}d streak (${completedCount}/${todayBlocks.length} today)`
		);
	}

	isGeneratingPlan(goalId: string): boolean {
		return this.generatingGoalIds.has(goalId);
	}

	getPlanError(goalId: string): string | null {
		return this.planErrors.get(goalId) ?? null;
	}

	async generatePlanForGoal(
		goalId: string,
		pdfAttachment?: PdfAttachment,
		extraInstructions?: string
	): Promise<void> {
		if (this.generatingGoalIds.has(goalId)) {
			return;
		}
		const goal = this.data.goals.find((g) => g.id === goalId);
		if (!goal) {
			new Notice("Learning goal not found.");
			return;
		}

		this.generatingGoalIds.add(goalId);
		this.planErrors.delete(goalId);
		this.refreshOpenDashboards();

		try {
			const plan = await generateLearningPlanWithGemini(
				goal,
				this.data.settings.geminiApiKey,
				undefined,
				this.data.settings.geminiModel,
				pdfAttachment,
				extraInstructions
			);
			this.data.plans[goalId] = plan;
			await this.savePluginData();
			new Notice(
				pdfAttachment
					? `Learning plan generated from "${pdfAttachment.fileName}" for "${goal.name}".`
					: `Learning plan generated for "${goal.name}".`
			);
		} catch (err: unknown) {
			const message =
				err instanceof Error
					? err.message
					: "Failed to generate learning plan. Please try again.";
			this.planErrors.set(goalId, message);
			new Notice(message, 6000);
		} finally {
			this.generatingGoalIds.delete(goalId);
			this.refreshOpenDashboards();
		}
	}

	async generatePlanFromSyllabus(
		goalId: string,
		syllabusText: string,
		fileName: string
	): Promise<void> {
		if (this.generatingGoalIds.has(goalId)) {
			throw new Error("A learning plan is already being generated for this goal.");
		}
		const goal = this.data.goals.find((g) => g.id === goalId);
		if (!goal) {
			throw new Error("Learning goal not found.");
		}

		this.generatingGoalIds.add(goalId);
		this.planErrors.delete(goalId);
		this.refreshOpenDashboards();

		try {
			const plan = await generatePlanFromSyllabusWithGemini(
				goal,
				syllabusText,
				fileName,
				this.data.settings.geminiApiKey,
				undefined,
				this.data.settings.geminiModel
			);
			this.data.plans[goalId] = plan;
			await this.savePluginData();
			new Notice(`Syllabus learning plan generated for "${goal.name}".`);
		} finally {
			this.generatingGoalIds.delete(goalId);
			this.refreshOpenDashboards();
		}
	}

	async openSyllabusUpload(goalId?: string): Promise<void> {
		const leaf = await this.activateDashboardView();
		if (leaf.view instanceof DashboardView) {
			leaf.view.openSyllabusUpload(goalId);
		}
	}

	openGeneratePlanModal(
		goal: LearningGoal,
		initialMode: GeneratePlanMode = "goal"
	): void {
		new GeneratePlanModal(this.app, {
			goal,
			hasExistingPlan: Boolean(this.data.plans[goal.id]),
			initialMode,
			onSubmitGoalMode: async (extraInstructions) => {
				await this.openGoalPlan(goal.id, false);
				await this.generatePlanForGoal(goal.id, undefined, extraInstructions);
			},
			onSubmitPdfMode: async (attachment) => {
				await this.openGoalPlan(goal.id, false);
				await this.generatePlanForGoal(goal.id, attachment);
			},
		}).open();
	}

	async openGoalPlan(goalId: string, generateIfMissing = false): Promise<void> {
		const leaf = await this.activateDashboardView();
		if (leaf.view instanceof DashboardView) {
			leaf.view.openPlanForGoal(goalId);
		}
		if (generateIfMissing && !this.data.plans[goalId]) {
			await this.generatePlanForGoal(goalId);
		}
	}

	async updateTopicPrerequisites(
		goalId: string,
		topicId: string,
		prerequisiteIds: string[]
	): Promise<void> {
		const plan = this.data.plans[goalId];
		if (!plan) throw new Error("Learning plan not found.");
		const topic = plan.modules.flatMap((module) => module.topics).find((item) => item.id === topicId);
		if (!topic) throw new Error("Learning topic not found.");
		topic.prerequisites = [...new Set(prerequisiteIds.filter((id) => id !== topicId))];
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Prerequisites updated for "${topic.title}".`);
	}

	private findTopicContext(
		goalId: string,
		topicId: string
	): { goal: LearningGoal; module: LearningModule; topic: LearningTopic } {
		const goal = this.data.goals.find((g) => g.id === goalId);
		if (!goal) {
			throw new Error("Learning goal not found.");
		}
		const plan = this.data.plans[goalId];
		if (!plan) {
			throw new Error("Learning plan not found.");
		}
		for (const mod of plan.modules) {
			const topic = mod.topics.find((item) => item.id === topicId);
			if (topic) {
				return { goal, module: mod, topic };
			}
		}
		throw new Error("Learning topic not found.");
	}

	findTopicByIds(
		goalId: string,
		topicId: string
	): {
		goal: LearningGoal;
		module: LearningModule;
		topic: LearningTopic;
		plan: LearningPlan;
	} | null {
		const goal = this.data.goals.find((g) => g.id === goalId);
		if (!goal) {
			return null;
		}
		const plan = this.data.plans[goal.id];
		if (!plan) {
			return null;
		}
		for (const mod of plan.modules) {
			const topic = mod.topics.find((item) => item.id === topicId);
			if (topic) {
				return { goal, module: mod, topic, plan };
			}
		}
		return null;
	}

	findTopicByNotePath(
		notePath: string
	): {
		goal: LearningGoal;
		module: LearningModule;
		topic: LearningTopic;
		plan: LearningPlan;
	} | null {
		const target = notePath.trim();
		if (!target) {
			return null;
		}
		for (const goal of this.data.goals) {
			const plan = this.data.plans[goal.id];
			if (!plan) {
				continue;
			}
			for (const mod of plan.modules) {
				for (const topic of mod.topics) {
					if ((topic.linkedNotes ?? []).includes(target)) {
						return { goal, module: mod, topic, plan };
					}
				}
			}
		}

		// Fallback: detect renamed/moved LearnFlow notes via YAML frontmatter IDs
		const file = this.app.vault.getAbstractFileByPath(target);
		if (file instanceof TFile && file.extension === "md") {
			const frontmatter = this.app.metadataCache?.getFileCache(file)?.frontmatter;
			const fmGoalId =
				typeof frontmatter?.learnflow_goal_id === "string"
					? frontmatter.learnflow_goal_id.trim()
					: "";
			const fmTopicId =
				typeof frontmatter?.learnflow_topic_id === "string"
					? frontmatter.learnflow_topic_id.trim()
					: "";
			if (fmGoalId && fmTopicId) {
				return this.findTopicByIds(fmGoalId, fmTopicId);
			}
		}

		return null;
	}

	private async syncTopicFrontmatterStatus(
		topic: LearningTopic,
		status: TopicStatus
	): Promise<void> {
		for (const notePath of topic.linkedNotes ?? []) {
			try {
				const file = this.app.vault.getAbstractFileByPath(notePath);
				if (!(file instanceof TFile) || file.extension !== "md") {
					continue;
				}
				await this.app.fileManager.processFrontMatter(
					file,
					(fm: Record<string, unknown>) => {
						fm.status = status;
					}
				);
			} catch (err) {
				console.warn(
					`LearnFlow AI: Could not sync frontmatter status for "${notePath}"`,
					err
				);
			}
		}
	}

	private async toggleTopicChecklistItem(
		goalId: string,
		topicId: string,
		field: "completedSubtopics" | "completedActivities",
		item: string
	): Promise<void> {
		const trimmed = item.trim();
		if (!trimmed) {
			return;
		}
		const { topic } = this.findTopicContext(goalId, topicId);
		const currentList = [...new Set(topic[field] ?? [])];
		const existingIndex = currentList.indexOf(trimmed);
		let statusAutoPromoted = false;

		if (existingIndex >= 0) {
			currentList.splice(existingIndex, 1);
		} else {
			currentList.push(trimmed);
			recordStudyActivity(this.data, 15, 1);
			if (!topic.status || topic.status === "Not Started") {
				topic.status = "In Progress";
				statusAutoPromoted = true;
			}
		}

		topic[field] = currentList;
		await this.savePluginData();
		if (statusAutoPromoted) {
			await this.syncTopicFrontmatterStatus(topic, "In Progress");
		}
		this.refreshOpenDashboards();
	}

	async toggleTopicSubtopic(
		goalId: string,
		topicId: string,
		subtopic: string
	): Promise<void> {
		await this.toggleTopicChecklistItem(
			goalId,
			topicId,
			"completedSubtopics",
			subtopic
		);
	}

	async toggleTopicActivity(
		goalId: string,
		topicId: string,
		activity: string
	): Promise<void> {
		await this.toggleTopicChecklistItem(
			goalId,
			topicId,
			"completedActivities",
			activity
		);
	}

	async updateTopicStatus(
		goalId: string,
		topicId: string,
		status: TopicStatus
	): Promise<void> {
		const { topic } = this.findTopicContext(goalId, topicId);
		const previousStatus = topic.status ?? "Not Started";
		topic.status = status;
		if (status === "Completed" && previousStatus !== "Completed") {
			const estimatedMinutes = Math.max(
				15,
				Math.round((topic.estimatedHours || 0.5) * 60)
			);
			recordStudyActivity(this.data, estimatedMinutes, 1);
		}
		await this.savePluginData();
		await this.syncTopicFrontmatterStatus(topic, status);
		this.refreshOpenDashboards();
		new Notice(`"${topic.title}" marked as ${status}.`);
	}

	private async ensureFolderExists(folderPath: string): Promise<string> {
		const normalized = normalizeFolderPath(folderPath);
		if (!normalized) {
			return "";
		}
		const segments = normalized.split("/");
		let current = "";
		for (const segment of segments) {
			current = current ? `${current}/${segment}` : segment;
			const existing = this.app.vault.getAbstractFileByPath(current);
			if (!existing) {
				await this.app.vault.createFolder(current);
			}
		}
		return normalized;
	}

	async createLearningNoteForTopic(
		goalId: string,
		topicId: string
	): Promise<void> {
		const { goal, module, topic } = this.findTopicContext(goalId, topicId);
		const plan = this.data.plans[goalId];
		const allTopics = plan.modules.flatMap((m) => m.topics);
		const prerequisiteTitles = (topic.prerequisites ?? [])
			.map((id) => allTopics.find((t) => t.id === id)?.title)
			.filter((title): title is string => Boolean(title));

		const folder = await this.ensureFolderExists(
			this.data.settings.notesFolder || DEFAULT_SETTINGS.notesFolder
		);
		const basename = buildDefaultNoteBasename(goal.name, topic.title);

		let candidatePath = folder ? `${folder}/${basename}.md` : `${basename}.md`;
		let suffix = 2;
		while (this.app.vault.getAbstractFileByPath(candidatePath)) {
			candidatePath = folder
				? `${folder}/${basename} (${suffix}).md`
				: `${basename} (${suffix}).md`;
			suffix += 1;
		}

		const content = buildLearningNoteContent({
			goal,
			module,
			topic,
			prerequisiteTitles,
		});

		const createdFile = await this.app.vault.create(candidatePath, content);
		topic.linkedNotes = addNoteLinkToList(topic.linkedNotes, createdFile.path);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Created and linked note "${createdFile.basename}".`);

		const leaf = this.app.workspace.getLeaf("tab");
		await leaf.openFile(createdFile);
	}

	async linkExistingNoteToTopic(
		goalId: string,
		topicId: string,
		notePath: string
	): Promise<void> {
		const { topic } = this.findTopicContext(goalId, topicId);
		topic.linkedNotes = addNoteLinkToList(topic.linkedNotes, notePath);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Linked note "${notePath}" to "${topic.title}".`);
	}

	async unlinkNoteFromTopic(
		goalId: string,
		topicId: string,
		notePath: string
	): Promise<void> {
		const { topic } = this.findTopicContext(goalId, topicId);
		topic.linkedNotes = removeNoteLinkFromList(topic.linkedNotes, notePath);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Removed note link from "${topic.title}".`);
	}

	async openLinkedNote(notePath: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(notePath);
		if (!(file instanceof TFile)) {
			new Notice(
				`Could not find note at "${notePath}". It may have been moved or deleted.`,
				5000
			);
			return;
		}
		const leaf = this.app.workspace.getLeaf("tab");
		await leaf.openFile(file);
	}

	openLinkExistingNoteModal(goalId: string, topicId: string): void {
		try {
			const { topic } = this.findTopicContext(goalId, topicId);
			new LinkNoteModal(this.app, {
				topicTitle: topic.title,
				alreadyLinkedPaths: topic.linkedNotes ?? [],
				onSelectNote: async (notePath) => {
					await this.linkExistingNoteToTopic(goalId, topicId, notePath);
				},
			}).open();
		} catch (err: unknown) {
			const message =
				err instanceof Error ? err.message : "Could not open note picker.";
			new Notice(`LearnFlow AI Error: ${message}`, 5000);
		}
	}

	async addTimeBlock(input: TimeBlockInput): Promise<TimeBlock> {
		const error = validateTimeBlockInput(input, this.data.timeBlocks);
		if (error) {
			throw new Error(error);
		}
		const block = createTimeBlockRecord(input);
		this.data.timeBlocks.push(block);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Scheduled study block (${block.startTime}–${block.endTime}).`);
		return block;
	}

	async updateTimeBlock(
		blockId: string,
		input: TimeBlockInput
	): Promise<void> {
		const index = this.data.timeBlocks.findIndex((b) => b.id === blockId);
		if (index === -1) {
			throw new Error("Time block not found.");
		}
		const error = validateTimeBlockInput(input, this.data.timeBlocks, blockId);
		if (error) {
			throw new Error(error);
		}
		this.data.timeBlocks[index] = updateTimeBlockRecord(
			this.data.timeBlocks[index],
			input
		);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(
			`Updated study block (${input.startTime}–${input.endTime}).`
		);
	}

	async toggleTimeBlockCompleted(blockId: string): Promise<void> {
		const block = this.data.timeBlocks.find((b) => b.id === blockId);
		if (!block) {
			return;
		}
		block.completed = !block.completed;
		block.completedAt = block.completed ? new Date().toISOString() : undefined;
		block.updatedAt = new Date().toISOString();
		if (block.completed) {
			const durationMinutes = getTimeBlockDurationMinutes(
				block.startTime,
				block.endTime
			);
			recordStudyActivity(this.data, durationMinutes, 1, block.date);
		}
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(
			block.completed
				? "Study session marked as completed."
				: "Study session marked as pending."
		);
	}

	async deleteTimeBlock(blockId: string): Promise<void> {
		this.data.timeBlocks = deleteTimeBlockRecord(this.data.timeBlocks, blockId);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice("Deleted study time block.");
	}

	async toggleOffDay(dateStr: string): Promise<void> {
		const { isOffDay, shiftedCount } = toggleOffDayRecord(this.data, dateStr);
		await this.savePluginData();
		this.refreshOpenDashboards();
		if (isOffDay) {
			new Notice(
				shiftedCount > 0
					? `Marked ${dateStr} as Off-Day (Tour). Shifted ${shiftedCount} pending session${
							shiftedCount === 1 ? "" : "s"
					  }.`
					: `Marked ${dateStr} as Off-Day (Tour). Pending topics cascaded forward.`
			);
		} else {
			new Notice(`Removed Off-Day status for ${dateStr}. Schedule recalculated.`);
		}
	}

	async setDailyCapacityOverride(
		dateStr: string,
		hours: number | null
	): Promise<void> {
		setDailyCapacityOverrideRecord(this.data, dateStr, hours);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(
			hours === null
				? `Reset daily capacity for ${dateStr} to default.`
				: `Set capacity for ${dateStr} to ${hours}h. Schedule recalculated.`
		);
	}

	async pinTopicToDate(
		goalId: string,
		topicId: string,
		targetDateStr: string | null
	): Promise<void> {
		const ok = pinTopicToDateRecord(this.data, goalId, topicId, targetDateStr);
		if (!ok) {
			new Notice("Could not reschedule topic.");
			return;
		}
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(
			targetDateStr
				? `Topic pinned to ${targetDateStr}. Dependent topics cascaded.`
				: "Topic returned to automatic schedule."
		);
	}

	async moveTimeBlock(
		blockId: string,
		targetDateStr: string,
		newStartTime?: string,
		newEndTime?: string
	): Promise<void> {
		const result = moveTimeBlockRecord(
			this.data,
			blockId,
			targetDateStr,
			newStartTime,
			newEndTime
		);
		if (!result.ok) {
			new Notice(result.error ?? "Could not move time block.", 5000);
			return;
		}
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(
			newStartTime
				? `Moved study session to ${targetDateStr} at ${newStartTime}.`
				: `Moved study session to ${targetDateStr}.`
		);
	}

	async postponeTimeBlock(blockId: string): Promise<void> {
		const result = postponeTimeBlockToTomorrow(this.data, blockId);
		if (!result.ok) {
			new Notice(result.error ?? "Could not postpone study session.", 5000);
			return;
		}
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Postponed study session to ${result.newDate}.`);
	}

	async shiftPendingTimeBlocks(
		fromDateStr: string,
		daysDelta: number
	): Promise<void> {
		const { shiftedCount, skippedCount } = shiftPendingTimeBlocksRecord(
			this.data,
			fromDateStr,
			daysDelta
		);
		if (shiftedCount === 0 && skippedCount === 0) {
			new Notice(`No pending study sessions found on or after ${fromDateStr}.`);
			return;
		}
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(
			`Shifted ${shiftedCount} pending session${
				shiftedCount === 1 ? "" : "s"
			} by +${daysDelta}d${skippedCount > 0 ? ` (${skippedCount} skipped)` : ""}.`
		);
	}

	openCreateTimeBlockModal(
		defaultDate?: string,
		defaultGoalId?: string,
		defaultTopicId?: string,
		defaultStartTime?: string
	): void {
		try {
			new TimeBlockModal(this.app, {
				goals: this.data.goals,
				plans: this.data.plans,
				existingBlocks: this.data.timeBlocks,
				defaultDate,
				defaultStartTime:
					defaultStartTime ||
					this.data.settings.preferredStudyStartTime ||
					DEFAULT_SETTINGS.preferredStudyStartTime,
				defaultGoalId,
				defaultTopicId,
				onSubmit: async (input) => {
					await this.addTimeBlock(input);
				},
			}).open();
		} catch (err: unknown) {
			const message =
				err instanceof Error ? err.message : "Could not open Time Block modal.";
			new Notice(`LearnFlow AI Error: ${message}`, 5000);
		}
	}

	openEditTimeBlockModal(block: TimeBlock): void {
		try {
			new TimeBlockModal(this.app, {
				goals: this.data.goals,
				plans: this.data.plans,
				existingBlocks: this.data.timeBlocks,
				existingBlock: block,
				defaultStartTime:
					this.data.settings.preferredStudyStartTime ||
					DEFAULT_SETTINGS.preferredStudyStartTime,
				onSubmit: async (input) => {
					await this.updateTimeBlock(block.id, input);
				},
			}).open();
		} catch (err: unknown) {
			const message =
				err instanceof Error ? err.message : "Could not open Edit Time Block modal.";
			new Notice(`LearnFlow AI Error: ${message}`, 5000);
		}
	}

	openDeleteTimeBlockModal(block: TimeBlock): void {
		new ConfirmModal(this.app, {
			title: "Delete Study Time Block",
			message: `Delete the scheduled study block on ${block.date} (${block.startTime}–${block.endTime})?`,
			confirmText: "Delete Time Block",
			onConfirm: async () => {
				await this.deleteTimeBlock(block.id);
			},
		}).open();
	}

	async addGoal(input: GoalInput): Promise<LearningGoal> {
		const newGoal = createGoalRecord(input);
		this.data.goals.push(newGoal);
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Created learning goal "${newGoal.name}".`);
		return newGoal;
	}

	async updateGoal(goalId: string, input: GoalInput): Promise<void> {
		const index = this.data.goals.findIndex((g) => g.id === goalId);
		if (index === -1) {
			throw new Error("Learning goal not found.");
		}
		const updated = updateGoalRecord(this.data.goals[index], input);
		this.data.goals[index] = updated;
		await this.savePluginData();
		this.refreshOpenDashboards();
		new Notice(`Updated learning goal "${updated.name}".`);
	}

	async toggleGoalStatus(goalId: string): Promise<void> {
		const goal = this.data.goals.find((g) => g.id === goalId);
		if (!goal) {
			return;
		}
		const nextStatus = goal.status === "Active" ? "Inactive" : "Active";
		await this.updateGoal(goalId, {
			name: goal.name,
			description: goal.description,
			knowledgeLevel: goal.knowledgeLevel,
			durationValue: goal.durationValue,
			durationUnit: goal.durationUnit,
			dailyHours: goal.dailyHours,
			status: nextStatus,
		});
	}

	async deleteGoal(goalId: string): Promise<void> {
		const target = this.data.goals.find((g) => g.id === goalId);
		this.data.goals = deleteGoalRecord(this.data.goals, goalId);
		delete this.data.plans[goalId];
		this.data.timeBlocks = this.data.timeBlocks.filter(
			(block) => block.goalId !== goalId
		);
		this.planErrors.delete(goalId);
		await this.savePluginData();
		this.refreshOpenDashboards();
		if (target) {
			new Notice(`Deleted learning goal "${target.name}".`);
		}
	}

	private getSafeDefaultDailyHours(): number {
		const hours = Number(this.data?.settings?.defaultDailyHours);
		if (!Number.isNaN(hours) && hours > 0 && hours <= 16) {
			return hours;
		}
		return DEFAULT_SETTINGS.defaultDailyHours;
	}

	openCreateGoalModal(): void {
		try {
			new GoalModal(this.app, {
				defaultDailyHours: this.getSafeDefaultDailyHours(),
				onSubmit: async (input) => {
					await this.addGoal(input);
				},
			}).open();
		} catch (err: unknown) {
			console.error("LearnFlow AI: Failed to open GoalModal", err);
			const message =
				err instanceof Error ? err.message : "Could not open Goal Creation Modal.";
			new Notice(`LearnFlow AI Error: ${message}`, 6000);
		}
	}

	openEditGoalModal(goal: LearningGoal): void {
		try {
			new GoalModal(this.app, {
				existingGoal: goal,
				defaultDailyHours: this.getSafeDefaultDailyHours(),
				onSubmit: async (input) => {
					await this.updateGoal(goal.id, input);
				},
			}).open();
		} catch (err: unknown) {
			console.error("LearnFlow AI: Failed to open Edit GoalModal", err);
			const message =
				err instanceof Error ? err.message : "Could not open Edit Goal Modal.";
			new Notice(`LearnFlow AI Error: ${message}`, 6000);
		}
	}

	openDeleteGoalModal(goal: LearningGoal): void {
		try {
			new ConfirmModal(this.app, {
				title: "Delete Learning Goal",
				message: `Are you sure you want to delete "${goal.name}"? Any generated learning plan for this goal will also be removed.`,
				confirmText: "Delete Goal",
				onConfirm: async () => {
					await this.deleteGoal(goal.id);
				},
			}).open();
		} catch (err: unknown) {
			console.error("LearnFlow AI: Failed to open ConfirmModal", err);
			const message =
				err instanceof Error ? err.message : "Could not open Delete Confirmation Modal.";
			new Notice(`LearnFlow AI Error: ${message}`, 6000);
		}
	}

	async activateDashboardView(tab?: DashboardTab): Promise<WorkspaceLeaf> {
		const { workspace } = this.app;

		let leaf: WorkspaceLeaf | null = null;
		const existingLeaves = workspace.getLeavesOfType(
			VIEW_TYPE_LEARNFLOW_DASHBOARD
		);

		if (existingLeaves.length > 0) {
			leaf = existingLeaves[0];
		} else {
			// Reuse the active leaf only if it is an empty "New tab"; otherwise open a new tab.
			const activeLeaf = workspace.getMostRecentLeaf();
			if (activeLeaf && activeLeaf.view.getViewType() === "empty") {
				leaf = activeLeaf;
			} else {
				leaf = workspace.getLeaf("tab");
			}
			await leaf.setViewState({
				type: VIEW_TYPE_LEARNFLOW_DASHBOARD,
				active: true,
			});
		}

		await workspace.revealLeaf(leaf);

		if (tab && leaf.view instanceof DashboardView) {
			leaf.view.setActiveTab(tab);
		}

		return leaf;
	}

	async activateSidePanelView(): Promise<void> {
		try {
			const { workspace } = this.app;
			const existingLeaves = workspace.getLeavesOfType(
				VIEW_TYPE_LEARNFLOW_SIDEPANEL
			);

			let leaf: WorkspaceLeaf | null = null;
			if (existingLeaves.length > 0) {
				leaf = existingLeaves[0];
			} else {
				leaf = workspace.getRightLeaf(false) ?? workspace.getRightLeaf(true);
				if (!leaf) {
					new Notice("Could not open the LearnFlow Study Side Panel.");
					return;
				}
				await leaf.setViewState({
					type: VIEW_TYPE_LEARNFLOW_SIDEPANEL,
					active: true,
				});
			}

			if (workspace.rightSplit && workspace.rightSplit.collapsed) {
				workspace.rightSplit.expand();
			}

			await workspace.revealLeaf(leaf);
		} catch (err: unknown) {
			console.error("LearnFlow AI: Failed to open Side Panel", err);
			const message =
				err instanceof Error ? err.message : "Unexpected error occurred.";
			new Notice(`Could not open LearnFlow Study Side Panel: ${message}`, 6000);
		}
	}

	refreshOpenDashboards(): void {
		const dashboardLeaves = this.app.workspace.getLeavesOfType(
			VIEW_TYPE_LEARNFLOW_DASHBOARD
		);
		for (const leaf of dashboardLeaves) {
			if (leaf.view instanceof DashboardView) {
				leaf.view.render();
			}
		}

		const sidePanelLeaves = this.app.workspace.getLeavesOfType(
			VIEW_TYPE_LEARNFLOW_SIDEPANEL
		);
		for (const leaf of sidePanelLeaves) {
			if (leaf.view instanceof SidePanelView) {
				leaf.view.render();
			}
		}
	}

	openPluginSettings(): void {
		const appWithSetting = this.app as unknown as {
			setting?: {
				open: () => void;
				openTabById: (id: string) => void;
			};
		};
		appWithSetting.setting?.open();
		appWithSetting.setting?.openTabById(this.manifest.id);
	}
}
