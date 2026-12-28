import { App, PluginSettingTab, Setting } from "obsidian";
import type LearnFlowPlugin from "./main";
import { DEFAULT_SETTINGS } from "./types";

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
			.setDesc("Required for AI-based learning plan generation (used in upcoming steps).")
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
						if (/^\d{2}:\d{2}$/.test(trimmed)) {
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
