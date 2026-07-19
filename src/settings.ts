import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type RemarkableSyncPlugin from "./main";
import { SYNC_INTERVALS, AUTH_URL, DEFAULT_SUBFOLDER, SYNC_LOG_FILENAME } from "./constants";

export interface RemarkableSyncSettings {
	subfolder: string;
	outputFormat: "pdf" | "markdown";
	syncIntervalLabel: string;
	folderFilter: string;
	lastSyncTime: string;
	isAuthenticated: boolean;
	writeSyncLog: boolean;
	enableMarkdownUpload: boolean;
}

export const DEFAULT_SETTINGS: RemarkableSyncSettings = {
	subfolder: DEFAULT_SUBFOLDER,
	outputFormat: "pdf",
	syncIntervalLabel: "Manual only",
	folderFilter: "",
	lastSyncTime: "",
	isAuthenticated: false,
	writeSyncLog: true,
	enableMarkdownUpload: false,
};

export class RemarkableSyncSettingTab extends PluginSettingTab {
	plugin: RemarkableSyncPlugin;

	constructor(app: App, plugin: RemarkableSyncPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		// --- Authentication ---
		new Setting(containerEl).setName("Authentication").setHeading();

		const isAuth = this.plugin.settings.isAuthenticated;

		const statusSetting = new Setting(containerEl)
			.setName(isAuth ? "Connected" : "Not connected")
			.setDesc(isAuth
				? "Authenticated with reMarkable cloud."
				: "Enter a one-time code below to register."
			);
		statusSetting.nameEl.prepend(
			createSpan({
				cls: [
					"remarkable-sync-dot",
					isAuth ? "remarkable-sync-dot-connected" : "remarkable-sync-dot-disconnected",
				],
			})
		);

		// Auth code input + register button
		let authCodeValue = "";
		const authSetting = new Setting(containerEl)
			.setName("One-time code")
			.setDesc("Get a code from my.remarkable.com, paste it here, and click register.")
			.addText((text) =>
				text.setPlaceholder("abcde-fghij").onChange((value) => {
					authCodeValue = value;
				})
			)
			.addButton((btn) =>
				btn
					.setButtonText("Register")
					.setCta()
					.onClick(async () => {
						if (!authCodeValue.trim()) {
							new Notice("Please enter an auth code.");
							return;
						}
						btn.setButtonText("Registering...");
						btn.setDisabled(true);
						try {
							const success = await this.plugin.registerDevice(authCodeValue.trim());
							if (success) {
								this.plugin.settings.isAuthenticated = true;
								await this.plugin.saveSettings();
								new Notice("Authentication successful.");
								this.display(); // Refresh to show green status
							} else {
								new Notice("Authentication failed. Check your code and try again.");
								btn.setButtonText("Register");
								btn.setDisabled(false);
							}
						} catch (err) {
							new Notice("Authentication error: " + (err as Error).message);
							btn.setButtonText("Register");
							btn.setDisabled(false);
						}
					})
			);

		// If already authenticated, dim the auth input
		if (isAuth) {
			authSetting.setDesc("Already connected. Only use this to re-register with a new code.");
		}

		const linkEl = containerEl.createEl("p");
		linkEl.createEl("a", {
			text: "Get your one-time code here",
			href: AUTH_URL,
		});

		// --- Sync ---
		new Setting(containerEl).setName("Sync").setHeading();

		new Setting(containerEl)
			.setName("Subfolder")
			.setDesc("Subfolder within your vault where synced documents are saved.")
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SUBFOLDER)
					.setValue(this.plugin.settings.subfolder)
					.onChange(async (value) => {
						this.plugin.settings.subfolder = value || DEFAULT_SUBFOLDER;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Folder filter")
			.setDesc("Only sync documents from this reMarkable folder. Leave empty for all.")
			.addText((text) =>
				text
					.setPlaceholder("e.g., Work Notes")
					.setValue(this.plugin.settings.folderFilter)
					.onChange(async (value) => {
						this.plugin.settings.folderFilter = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Document format")
			.setDesc(
				"PDF always preserves handwriting and layout. Prefer Markdown imports typed-text notebooks as editable notes and automatically falls back to PDF when content would be lost. reMarkable changes currently replace imported Markdown."
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("pdf", "PDF")
					.addOption("markdown", "Prefer Markdown (experimental)")
					.setValue(this.plugin.settings.outputFormat)
					.onChange(async (value) => {
						this.plugin.settings.outputFormat = value as "pdf" | "markdown";
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Allow Markdown uploads")
			.setDesc(
				"Experimental. Enables the explicit upload command for edited Markdown notes. Uploads are never part of automatic sync and are rejected if the reMarkable copy also changed."
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enableMarkdownUpload)
					.onChange(async (value) => {
						this.plugin.settings.enableMarkdownUpload = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Auto-sync interval")
			.setDesc("How often to automatically sync documents from your reMarkable.")
			.addDropdown((dropdown) => {
				for (const label of Object.keys(SYNC_INTERVALS)) {
					dropdown.addOption(label, label);
				}
				dropdown.setValue(this.plugin.settings.syncIntervalLabel);
				dropdown.onChange(async (value) => {
					this.plugin.settings.syncIntervalLabel = value;
					await this.plugin.saveSettings();
					this.plugin.restartAutoSync();
				});
			});

		// --- Status ---
		new Setting(containerEl).setName("Status").setHeading();

		new Setting(containerEl)
			.setName("Last sync")
			.setDesc(
				this.plugin.settings.lastSyncTime
					? new Date(this.plugin.settings.lastSyncTime).toLocaleString()
					: "Never"
			);

		new Setting(containerEl)
			.setName("Check status")
			.setDesc("Check current authentication status.")
			.addButton((btn) =>
				btn.setButtonText("Check").onClick(async () => {
					await this.plugin.refreshAuthStatus();
					this.display();
				})
			);

		// --- Troubleshooting ---
		new Setting(containerEl).setName("Troubleshooting").setHeading();

		new Setting(containerEl)
			.setName("Write sync log")
			.setDesc(
				`Save a detailed log of each sync (including any errors) to "${this.plugin.settings.subfolder}/${SYNC_LOG_FILENAME}". Useful for diagnosing sync failures.`
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.writeSyncLog)
					.onChange(async (value) => {
						this.plugin.settings.writeSyncLog = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Open sync log")
			.setDesc("Open the most recent sync log to review details and errors.")
			.addButton((btn) =>
				btn.setButtonText("Open log").onClick(async () => {
					await this.plugin.openSyncLog();
				})
			);

		// --- Support ---
		new Setting(containerEl).setName("Support").setHeading();

		const donateEl = containerEl.createDiv({ cls: "remarkable-sync-donate" });
		const donateLink = donateEl.createEl("a", {
			href: "https://buymeacoffee.com/keystone.studios",
		});
		donateLink.setAttr("target", "_blank");
		donateLink.createEl("img", {
			cls: "remarkable-sync-donate-img",
			attr: {
				src: "https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png",
				alt: "Buy Me A Coffee",
			},
		});
	}
}
