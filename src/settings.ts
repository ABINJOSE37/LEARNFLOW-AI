import { App, PluginSettingTab, Setting } from "obsidian";
import type LearnFlowPlugin from "./main";
import { DEFAULT_SETTINGS } from "./types";
import { parseTimeToMinutes } from "./utils/timeBlockHelpers";

const GEMINI_MODEL_OPTIONS: Array<{ value: string; label: string }> = [
	{ value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Default)" },
	{ value: "gemini-2.5-flash", label: "gemini-2.5-flash" },
	{ value: "gemini-2.5-pro", label: "gemini-2.5-pro" },
];

export class LearnFlowSettingTab extends PluginSettingTab {
	plugin: LearnFlowPlugin;

	constructor(app: App, plugin: LearnFlowPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "LearnFlow AI Settings" });
		containerEl.createEl("p", {
			text: "Configure your preferences for LearnFlow AI. All data is stored locally inside your Obsidian vault.",
			cls: "setting-item-description",
		});

		new Setting(containerEl)
			.setName("Google Gemini API Key")
			.setDesc(
				"Required for AI-based learning plan generation. Stored locally in your vault's plugin data.json — avoid committing it to public repositories."
			)
			.addText((text) => {
				text.inputEl.type = "password";
				text
					.setPlaceholder("Enter your Gemini API key")
					.setValue(this.plugin.data.settings.geminiApiKey)
					.onChange(async (value) => {
						this.plugin.data.settings.geminiApiKey = value.trim();
						await this.plugin.savePluginData();
						this.plugin.refreshOpenDashboards();
					});
			});

		new Setting(containerEl)
			.setName("Gemini Model")
			.setDesc("Choose which Google Gemini model is used to generate learning plans.")
			.addDropdown((dropdown) => {
				for (const option of GEMINI_MODEL_OPTIONS) {
					dropdown.addOption(option.value, option.label);
				}
				const currentModel =
					this.plugin.data.settings.geminiModel?.trim() ||
					DEFAULT_SETTINGS.geminiModel;
				const hasCurrent = GEMINI_MODEL_OPTIONS.some(
					(option) => option.value === currentModel
				);
				if (!hasCurrent) {
					dropdown.addOption(currentModel, currentModel);
				}
				dropdown.setValue(currentModel).onChange(async (value) => {
					this.plugin.data.settings.geminiModel =
						value.trim() || DEFAULT_SETTINGS.geminiModel;
					await this.plugin.savePluginData();
					this.plugin.refreshOpenDashboards();
				});
			});

		new Setting(containerEl)
			.setName("Default daily study hours")
			.setDesc("Default number of hours per day suggested when creating a new learning goal.")
			.addText((text) =>
				text
					.setPlaceholder(String(DEFAULT_SETTINGS.defaultDailyHours))
					.setValue(String(this.plugin.data.settings.defaultDailyHours))
					.onChange(async (value) => {
						const parsed = Number(value);
						if (!Number.isNaN(parsed) && parsed > 0 && parsed <= 16) {
							this.plugin.data.settings.defaultDailyHours = parsed;
							await this.plugin.savePluginData();
							this.plugin.refreshOpenDashboards();
						}
					})
			);

		new Setting(containerEl)
			.setName("Preferred study start time")
			.setDesc("Preferred start time for smart time blocking (24-hour format, e.g. 09:00).")
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.preferredStudyStartTime)
					.setValue(this.plugin.data.settings.preferredStudyStartTime)
					.onChange(async (value) => {
						const trimmed = value.trim();
						if (parseTimeToMinutes(trimmed) !== null) {
							this.plugin.data.settings.preferredStudyStartTime = trimmed;
							await this.plugin.savePluginData();
							this.plugin.refreshOpenDashboards();
						}
					})
			);

		new Setting(containerEl)
			.setName("Learning notes folder")
			.setDesc("Vault folder where newly created learning notes will be saved.")
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.notesFolder)
					.setValue(this.plugin.data.settings.notesFolder)
					.onChange(async (value) => {
						this.plugin.data.settings.notesFolder =
							value.trim() || DEFAULT_SETTINGS.notesFolder;
						await this.plugin.savePluginData();
						this.plugin.refreshOpenDashboards();
					})
			);
	}
}
