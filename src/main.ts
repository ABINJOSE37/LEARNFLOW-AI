import { Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { ConfirmModal } from "./modals/ConfirmModal";
import { GoalModal } from "./modals/GoalModal";
import { LinkNoteModal } from "./modals/LinkNoteModal";
import { TimeBlockModal } from "./modals/TimeBlockModal";
import { generateLearningPlanWithGemini } from "./services/geminiService";
import { LearnFlowSettingTab } from "./settings";
import {
	DEFAULT_SETTINGS,
	GoalInput,
	LearnFlowData,
	LearningGoal,
	LearningModule,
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
import {
	createTimeBlockRecord,
	deleteTimeBlockRecord,
	normalizeStoredTimeBlocks,
	updateTimeBlockRecord,
	validateTimeBlockInput,
} from "./utils/timeBlockHelpers";
import {
	DashboardTab,
	DashboardView,
	VIEW_TYPE_LEARNFLOW_DASHBOARD,
} from "./views/DashboardView";

export default class LearnFlowPlugin extends Plugin {
	data: LearnFlowData = {
		settings: { ...DEFAULT_SETTINGS },
		goals: [],
		plans: {},
		timeBlocks: [],
	};

	private generatingGoalIds: Set<string> = new Set();
	private planErrors: Map<string, string> = new Map();

	async onload(): Promise<void> {
		await this.loadPluginData();

		// Register the main LearnFlow AI Dashboard view
		this.registerView(
			VIEW_TYPE_LEARNFLOW_DASHBOARD,
			(leaf) => new DashboardView(leaf, this)
		);

		// Add a sidebar ribbon button to open the dashboard
		this.addRibbonIcon("graduation-cap", "Open LearnFlow AI Dashboard", () => {
			void this.activateDashboardView();
		});

		// Command Palette: Open Dashboard Overview
		this.addCommand({
			id: "open-learnflow-dashboard",
			name: "Open LearnFlow AI Dashboard",
			callback: () => {
				void this.activateDashboardView("overview");
			},
		});

		// Command Palette: Open Learning Goals tab
		this.addCommand({
			id: "open-learnflow-goals",
			name: "Open Learning Goals",
			callback: () => {
				void this.activateDashboardView("goals");
			},
		});

		// Command Palette: Open Learning Plans tab
		this.addCommand({
			id: "open-learnflow-plans",
			name: "Open Learning Plans",
			callback: () => {
				void this.activateDashboardView("plan");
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

		// Register plugin settings tab
		this.addSettingTab(new LearnFlowSettingTab(this.app, this));
	}

	onunload(): void {
		// Obsidian automatically cleans up registered views, ribbon icons, and commands.
	}

	async loadPluginData(): Promise<void> {
		const saved = (await this.loadData()) as Partial<LearnFlowData> | null;
		this.data = {
			settings: {
				...DEFAULT_SETTINGS,
				...(saved?.settings ?? {}),
			},
			goals: Array.isArray(saved?.goals)
				? saved.goals.map((goal) => normalizeGoal(goal))
				: [],
			plans: normalizeStoredPlans(saved?.plans),
			timeBlocks: normalizeStoredTimeBlocks(saved?.timeBlocks),
		};
	}

	async savePluginData(): Promise<void> {
		await this.saveData(this.data);
	}

	isGeneratingPlan(goalId: string): boolean {
		return this.generatingGoalIds.has(goalId);
	}

	getPlanError(goalId: string): string | null {
		return this.planErrors.get(goalId) ?? null;
	}

	async generatePlanForGoal(goalId: string): Promise<void> {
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
				this.data.settings.geminiApiKey
			);
			this.data.plans[goalId] = plan;
			await this.savePluginData();
			new Notice(`Learning plan generated for "${goal.name}".`);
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

	async updateTopicStatus(
		goalId: string,
		topicId: string,
		status: TopicStatus
	): Promise<void> {
		const { topic } = this.findTopicContext(goalId, topicId);
		topic.status = status;
		await this.savePluginData();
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

	openCreateTimeBlockModal(
		defaultDate?: string,
		defaultGoalId?: string,
		defaultTopicId?: string
	): void {
		try {
			new TimeBlockModal(this.app, {
				goals: this.data.goals,
				plans: this.data.plans,
				existingBlocks: this.data.timeBlocks,
				defaultDate,
				defaultStartTime:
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

	refreshOpenDashboards(): void {
		const leaves = this.app.workspace.getLeavesOfType(
			VIEW_TYPE_LEARNFLOW_DASHBOARD
		);
		for (const leaf of leaves) {
			if (leaf.view instanceof DashboardView) {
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
