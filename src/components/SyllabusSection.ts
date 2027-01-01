import { setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import { ExtractedPdfSyllabus, formatFileSize } from "../services/pdfService";
import { DurationUnit, GoalInput, GoalStatus, KnowledgeLevel } from "../types";
import { validateGoalInput } from "../utils/goalHelpers";

export type SyllabusGoalMode = "existing" | "new";

export interface SyllabusViewState {
	selectedFileName: string;
	selectedFileSize: number;
	isExtracting: boolean;
	extractProgressPage: number;
	extractProgressTotal: number;
	extractError: string | null;
	extracted: ExtractedPdfSyllabus | null;
	reviewedText: string;
	goalMode: SyllabusGoalMode;
	selectedGoalId: string;
	newGoalName: string;
	newGoalDescription: string;
	newGoalLevel: KnowledgeLevel;
	newGoalDurationValue: number;
	newGoalDurationUnit: DurationUnit;
	newGoalDailyHours: number;
	newGoalStatus: GoalStatus;
	isAnalyzing: boolean;
	generateError: string | null;
}

export function createInitialSyllabusState(
	plugin: LearnFlowPlugin,
	preferredGoalId?: string | null
): SyllabusViewState {
	const goals = plugin.data.goals;
	const defaultGoal =
		(preferredGoalId && goals.find((g) => g.id === preferredGoalId)) ||
		goals.find((g) => g.status === "Active") ||
		goals[0];

	return {
		selectedFileName: "",
		selectedFileSize: 0,
		isExtracting: false,
		extractProgressPage: 0,
		extractProgressTotal: 0,
		extractError: null,
		extracted: null,
		reviewedText: "",
		goalMode: goals.length > 0 ? "existing" : "new",
		selectedGoalId: defaultGoal?.id ?? "",
		newGoalName: "",
		newGoalDescription: "",
		newGoalLevel: "Beginner",
		newGoalDurationValue: 4,
		newGoalDurationUnit: "weeks",
		newGoalDailyHours: plugin.data.settings.defaultDailyHours || 2,
		newGoalStatus: "Active",
		isAnalyzing: false,
		generateError: null,
	};
}

export interface SyllabusSectionCallbacks {
	onBack: () => void;
	onStateChange: () => void;
	onFileSelected: (file: File) => void;
	onRemoveFile: () => void;
	onGeneratePlan: () => void;
}

export function renderSyllabusSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin,
	state: SyllabusViewState,
	callbacks: SyllabusSectionCallbacks
): void {
	const topBar = parent.createDiv({ cls: "learnflow-plan-topbar" });
	const backBtn = topBar.createEl("button", {
		cls: "learnflow-btn learnflow-btn-sm",
		attr: { type: "button" },
	});
	const backIcon = backBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(backIcon, "arrow-left");
	backBtn.createSpan({ text: "Back to Learning Plans" });
	backBtn.addEventListener("click", callbacks.onBack);

	const header = parent.createDiv({ cls: "learnflow-section-header" });
	const titleGroup = header.createDiv({ cls: "learnflow-section-title-group" });
	titleGroup.createEl("h2", {
		text: "Upload Syllabus PDF",
		cls: "learnflow-section-title",
	});
	titleGroup.createEl("p", {
		text: "Extract text from a course syllabus PDF, review the extracted content, and generate a personalised learning plan with Gemini AI.",
		cls: "learnflow-muted-text",
	});

	// Hidden file input reused for Upload and Replace actions
	const fileInput = parent.createEl("input", {
		type: "file",
		cls: "learnflow-hidden-file-input",
		attr: {
			accept: ".pdf,application/pdf",
			"aria-label": "Select syllabus PDF file",
		},
	});
	fileInput.addEventListener("change", () => {
		const file = fileInput.files?.[0];
		if (file) {
			callbacks.onFileSelected(file);
		}
		fileInput.value = "";
	});

	// Step 1: PDF Upload & Extraction Card
	const uploadCard = parent.createDiv({ cls: "learnflow-panel" });
	uploadCard.createEl("h3", {
		text: "1. Select Syllabus PDF",
		cls: "learnflow-panel-title",
	});

	if (!state.selectedFileName && !state.isExtracting) {
		const dropBox = uploadCard.createDiv({ cls: "learnflow-pdf-dropzone" });
		const iconEl = dropBox.createDiv({ cls: "learnflow-empty-icon" });
		setIcon(iconEl, "file-up");
		dropBox.createEl("h4", {
			text: "Choose a text-based PDF syllabus",
			cls: "learnflow-empty-title",
		});
		dropBox.createEl("p", {
			text: "Multi-page PDFs with selectable text are supported. Scanned image-only PDFs cannot be read without OCR.",
			cls: "learnflow-muted-text",
		});
		const chooseBtn = dropBox.createEl("button", {
			cls: "learnflow-btn mod-cta",
			attr: { type: "button" },
		});
		const chooseIcon = chooseBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(chooseIcon, "upload");
		chooseBtn.createSpan({ text: "Select PDF File" });
		chooseBtn.addEventListener("click", () => fileInput.click());
	} else {
		const fileBar = uploadCard.createDiv({ cls: "learnflow-pdf-file-bar" });
		const fileInfo = fileBar.createDiv({ cls: "learnflow-pdf-file-info" });
		const fileIcon = fileInfo.createSpan({ cls: "learnflow-stat-icon" });
		setIcon(fileIcon, "file-text");

		const fileMeta = fileInfo.createDiv({ cls: "learnflow-pdf-file-meta" });
		fileMeta.createDiv({
			text: state.selectedFileName,
			cls: "learnflow-pdf-file-name",
		});
		const metaLine = [formatFileSize(state.selectedFileSize)];
		if (state.extracted) {
			metaLine.push(
				`${state.extracted.pageCount} ${
					state.extracted.pageCount === 1 ? "page" : "pages"
				}`
			);
			metaLine.push(`${state.extracted.wordCount} words`);
		}
		fileMeta.createDiv({
			text: metaLine.join(" · "),
			cls: "learnflow-muted-text",
		});

		const fileActions = fileBar.createDiv({ cls: "learnflow-notes-actions" });
		const replaceBtn = fileActions.createEl("button", {
			cls: "learnflow-btn learnflow-btn-sm",
			attr: { type: "button" },
		});
		replaceBtn.disabled = state.isExtracting || state.isAnalyzing;
		const repIcon = replaceBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(repIcon, "refresh-cw");
		replaceBtn.createSpan({ text: "Replace PDF" });
		replaceBtn.addEventListener("click", () => fileInput.click());

		const removeBtn = fileActions.createEl("button", {
			cls: "learnflow-btn learnflow-btn-sm learnflow-btn-danger",
			attr: { type: "button" },
		});
		removeBtn.disabled = state.isExtracting || state.isAnalyzing;
		const remIcon = removeBtn.createSpan({ cls: "learnflow-btn-icon" });
		setIcon(remIcon, "trash-2");
		removeBtn.createSpan({ text: "Remove" });
		removeBtn.addEventListener("click", callbacks.onRemoveFile);
	}

	if (state.isExtracting) {
		const progressBox = uploadCard.createDiv({
			cls: "learnflow-pdf-progress-box",
		});
		const pct =
			state.extractProgressTotal > 0
				? Math.round(
						(state.extractProgressPage / state.extractProgressTotal) * 100
				  )
				: 0;
		const labelText =
			state.extractProgressTotal > 0
				? `Extracting text from page ${state.extractProgressPage} of ${state.extractProgressTotal}...`
				: "Opening PDF document...";
		progressBox.createEl("p", {
			text: labelText,
			cls: "learnflow-progress-label",
		});
		const track = progressBox.createDiv({ cls: "learnflow-progress-track" });
		const fill = track.createDiv({ cls: "learnflow-progress-fill" });
		fill.style.width = `${pct}%`;
	}

	if (state.extractError) {
		const errBanner = uploadCard.createDiv({
			cls: "learnflow-error-banner",
			attr: { role: "alert" },
		});
		const content = errBanner.createDiv({ cls: "learnflow-error-content" });
		const icon = content.createSpan({ cls: "learnflow-error-icon" });
		setIcon(icon, "alert-triangle");
		const textGroup = content.createDiv({ cls: "learnflow-error-text-group" });
		textGroup.createEl("strong", { text: "PDF Extraction Failed" });
		textGroup.createEl("p", {
			text: state.extractError,
			cls: "learnflow-error-message",
		});
	}

	if (!state.extracted || state.isExtracting) {
		return;
	}

	// Step 2: Review Extracted Syllabus Text
	const reviewCard = parent.createDiv({ cls: "learnflow-panel" });
	reviewCard.createEl("h3", {
		text: "2. Review Extracted Syllabus",
		cls: "learnflow-panel-title",
	});
	reviewCard.createEl("p", {
		text: "Verify the extracted syllabus text below before sending it to Gemini AI. You can trim irrelevant header/footer lines if needed.",
		cls: "learnflow-muted-text",
	});

	const reviewArea = reviewCard.createEl("textarea", {
		cls: "learnflow-syllabus-textarea",
		attr: {
			rows: "10",
			"aria-label": "Extracted syllabus text preview",
		},
	});
	reviewArea.value = state.reviewedText;
	reviewArea.disabled = state.isAnalyzing;

	const statsLine = reviewCard.createEl("div", {
		cls: "learnflow-muted-text learnflow-syllabus-stats",
	});
	const updateStatsText = (val: string): void => {
		const words = val.trim() ? val.trim().split(/\s+/).length : 0;
		statsLine.setText(`${val.length} characters · ${words} words`);
	};
	updateStatsText(state.reviewedText);

	reviewArea.addEventListener("input", () => {
		state.reviewedText = reviewArea.value;
		updateStatsText(state.reviewedText);
	});

	// Step 3: Connect to a Learning Goal & Generate Plan
	const goalCard = parent.createDiv({ cls: "learnflow-panel" });
	goalCard.createEl("h3", {
		text: "3. Connect to Learning Goal & Generate Plan",
		cls: "learnflow-panel-title",
	});

	const goals = plugin.data.goals;
	if (goals.length > 0) {
		const modeBar = goalCard.createDiv({
			cls: "learnflow-filter-bar learnflow-syllabus-mode-bar",
			attr: { role: "group", "aria-label": "Choose goal assignment mode" },
		});

		const existingBtn = modeBar.createEl("button", {
			text: "Use Existing Goal",
			cls:
				state.goalMode === "existing"
					? "learnflow-filter-pill is-active"
					: "learnflow-filter-pill",
			attr: { type: "button" },
		});
		existingBtn.disabled = state.isAnalyzing;
		existingBtn.addEventListener("click", () => {
			state.goalMode = "existing";
			state.generateError = null;
			callbacks.onStateChange();
		});

		const newBtn = modeBar.createEl("button", {
			text: "Create New Goal",
			cls:
				state.goalMode === "new"
					? "learnflow-filter-pill is-active"
					: "learnflow-filter-pill",
			attr: { type: "button" },
		});
		newBtn.disabled = state.isAnalyzing;
		newBtn.addEventListener("click", () => {
			state.goalMode = "new";
			state.generateError = null;
			callbacks.onStateChange();
		});
	}

	if (state.goalMode === "existing" && goals.length > 0) {
		const selectGroup = goalCard.createDiv({ cls: "learnflow-form-group" });
		selectGroup.createEl("label", {
			text: "Select Learning Goal *",
			attr: { for: "learnflow-syllabus-goal-select" },
		});
		const goalSelect = selectGroup.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-syllabus-goal-select" },
		});
		goalSelect.disabled = state.isAnalyzing;
		for (const g of goals) {
			const hasPlanLabel = plugin.data.plans[g.id] ? " (Has existing plan)" : "";
			goalSelect.createEl("option", {
				text: `${g.name} [${g.status}]${hasPlanLabel}`,
				value: g.id,
			});
		}
		if (!goals.some((g) => g.id === state.selectedGoalId)) {
			state.selectedGoalId = goals[0].id;
		}
		goalSelect.value = state.selectedGoalId;
		goalSelect.addEventListener("change", () => {
			state.selectedGoalId = goalSelect.value;
			callbacks.onStateChange();
		});

		if (plugin.data.plans[state.selectedGoalId]) {
			goalCard.createEl("p", {
				text: "Note: The selected goal already has a generated learning plan. Generating from this syllabus will replace that plan.",
				cls: "learnflow-syllabus-warning",
			});
		}
	} else {
		const newGoalForm = goalCard.createDiv({ cls: "learnflow-form" });

		const nameGroup = newGoalForm.createDiv({ cls: "learnflow-form-group" });
		nameGroup.createEl("label", {
			text: "New Goal Name *",
			attr: { for: "learnflow-syllabus-new-name" },
		});
		const nameInput = nameGroup.createEl("input", {
			type: "text",
			attr: {
				id: "learnflow-syllabus-new-name",
				placeholder: "e.g., Operating Systems (CS-301)",
				maxlength: "120",
			},
		});
		nameInput.value = state.newGoalName;
		nameInput.disabled = state.isAnalyzing;
		nameInput.addEventListener("input", () => {
			state.newGoalName = nameInput.value;
		});

		const descGroup = newGoalForm.createDiv({ cls: "learnflow-form-group" });
		descGroup.createEl("label", {
			text: "Description",
			attr: { for: "learnflow-syllabus-new-desc" },
		});
		const descInput = descGroup.createEl("textarea", {
			attr: {
				id: "learnflow-syllabus-new-desc",
				rows: "2",
				placeholder: "Optional goal description...",
			},
		});
		descInput.value = state.newGoalDescription;
		descInput.disabled = state.isAnalyzing;
		descInput.addEventListener("input", () => {
			state.newGoalDescription = descInput.value;
		});

		const row = newGoalForm.createDiv({ cls: "learnflow-form-row" });

		const levelGroup = row.createDiv({ cls: "learnflow-form-group" });
		levelGroup.createEl("label", {
			text: "Current Knowledge Level",
			attr: { for: "learnflow-syllabus-new-level" },
		});
		const levelSelect = levelGroup.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-syllabus-new-level" },
		});
		levelSelect.disabled = state.isAnalyzing;
		for (const lvl of ["Beginner", "Intermediate", "Advanced"] as KnowledgeLevel[]) {
			levelSelect.createEl("option", { text: lvl, value: lvl });
		}
		levelSelect.value = state.newGoalLevel;
		levelSelect.addEventListener("change", () => {
			state.newGoalLevel = levelSelect.value as KnowledgeLevel;
		});

		const hoursGroup = row.createDiv({ cls: "learnflow-form-group" });
		hoursGroup.createEl("label", {
			text: "Daily Study Hours *",
			attr: { for: "learnflow-syllabus-new-hours" },
		});
		const hoursInput = hoursGroup.createEl("input", {
			type: "number",
			attr: {
				id: "learnflow-syllabus-new-hours",
				min: "0.25",
				max: "16",
				step: "0.25",
			},
		});
		hoursInput.value = String(state.newGoalDailyHours);
		hoursInput.disabled = state.isAnalyzing;
		hoursInput.addEventListener("input", () => {
			state.newGoalDailyHours = Number(hoursInput.value);
		});

		const row2 = newGoalForm.createDiv({ cls: "learnflow-form-row" });
		const durationGroup = row2.createDiv({ cls: "learnflow-form-group" });
		durationGroup.createEl("label", {
			text: "Target Duration *",
			attr: { for: "learnflow-syllabus-new-duration" },
		});
		const durationPair = durationGroup.createDiv({
			cls: "learnflow-duration-pair",
		});
		const durationInput = durationPair.createEl("input", {
			type: "number",
			attr: {
				id: "learnflow-syllabus-new-duration",
				min: "1",
				max: "500",
				step: "1",
			},
		});
		durationInput.value = String(state.newGoalDurationValue);
		durationInput.disabled = state.isAnalyzing;
		durationInput.addEventListener("input", () => {
			state.newGoalDurationValue = Number(durationInput.value);
		});

		const unitSelect = durationPair.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-syllabus-new-unit", "aria-label": "Duration unit" },
		});
		unitSelect.disabled = state.isAnalyzing;
		unitSelect.createEl("option", { text: "Weeks", value: "weeks" });
		unitSelect.createEl("option", { text: "Days", value: "days" });
		unitSelect.value = state.newGoalDurationUnit;
		unitSelect.addEventListener("change", () => {
			state.newGoalDurationUnit = unitSelect.value as DurationUnit;
		});

		const statusGroup = row2.createDiv({ cls: "learnflow-form-group" });
		statusGroup.createEl("label", {
			text: "Goal Status",
			attr: { for: "learnflow-syllabus-new-status" },
		});
		const statusSelect = statusGroup.createEl("select", {
			cls: "dropdown",
			attr: { id: "learnflow-syllabus-new-status" },
		});
		statusSelect.disabled = state.isAnalyzing;
		statusSelect.createEl("option", { text: "Active", value: "Active" });
		statusSelect.createEl("option", { text: "Inactive", value: "Inactive" });
		statusSelect.value = state.newGoalStatus;
		statusSelect.addEventListener("change", () => {
			state.newGoalStatus = statusSelect.value as GoalStatus;
		});
	}

	if (state.generateError) {
		const errBanner = goalCard.createDiv({
			cls: "learnflow-error-banner learnflow-syllabus-error-gap",
			attr: { role: "alert" },
		});
		const content = errBanner.createDiv({ cls: "learnflow-error-content" });
		const icon = content.createSpan({ cls: "learnflow-error-icon" });
		setIcon(icon, "alert-triangle");
		const textGroup = content.createDiv({ cls: "learnflow-error-text-group" });
		textGroup.createEl("strong", { text: "Could not generate learning plan" });
		textGroup.createEl("p", {
			text: state.generateError,
			cls: "learnflow-error-message",
		});
		if (
			state.generateError.toLowerCase().includes("api key") ||
			state.generateError.toLowerCase().includes("settings")
		) {
			const actions = errBanner.createDiv({ cls: "learnflow-error-actions" });
			const settingsBtn = actions.createEl("button", {
				text: "Open Settings",
				cls: "learnflow-btn learnflow-btn-sm",
				attr: { type: "button" },
			});
			settingsBtn.addEventListener("click", () => plugin.openPluginSettings());
		}
	}

	if (state.isAnalyzing) {
		const loading = goalCard.createDiv({ cls: "learnflow-syllabus-analyzing" });
		loading.createDiv({ cls: "learnflow-spinner", attr: { "aria-hidden": "true" } });
		loading.createSpan({
			text: "Analyzing syllabus with Gemini AI and building modules, topics, prerequisites, and time estimates...",
		});
	}

	const footer = goalCard.createDiv({ cls: "learnflow-syllabus-footer" });
	const generateBtn = footer.createEl("button", {
		cls: "learnflow-btn mod-cta",
		attr: { type: "button" },
	});
	generateBtn.disabled = state.isAnalyzing;
	const genIcon = generateBtn.createSpan({ cls: "learnflow-btn-icon" });
	setIcon(genIcon, "sparkles");
	generateBtn.createSpan({
		text: state.isAnalyzing
			? "Analyzing Syllabus..."
			: "Generate Learning Plan from Syllabus",
	});
	generateBtn.addEventListener("click", () => {
		callbacks.onGeneratePlan();
	});
}

export function validateSyllabusGoalState(state: SyllabusViewState): {
	error: string | null;
	newGoalInput?: GoalInput;
} {
	if (!state.reviewedText.trim()) {
		return {
			error: "Extracted syllabus text is empty. Please upload a valid syllabus PDF.",
		};
	}

	if (state.goalMode === "existing") {
		if (!state.selectedGoalId.trim()) {
			return { error: "Please select a Learning Goal." };
		}
		return { error: null };
	}

	const newGoalInput: GoalInput = {
		name: state.newGoalName,
		description: state.newGoalDescription,
		knowledgeLevel: state.newGoalLevel,
		durationValue: state.newGoalDurationValue,
		durationUnit: state.newGoalDurationUnit,
		dailyHours: state.newGoalDailyHours,
		status: state.newGoalStatus,
	};
	const validationError = validateGoalInput(newGoalInput);
	if (validationError) {
		return { error: validationError };
	}
	return { error: null, newGoalInput };
}
