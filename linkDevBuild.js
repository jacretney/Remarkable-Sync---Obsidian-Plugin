require('dotenv').config();
const fs = require('fs');
const path = require("path");

const OBSIDIAN_VAULT_DIR = process.env.OBSIDIAN_VAULT_DIR;

if (!OBSIDIAN_VAULT_DIR) {
    throw new Error('OBSIDIAN_VAULT_DIR is not set in .env. Copy .env.example to .env and set the value.');
}

const releasePath = path.resolve(__dirname, "release/remarkable-sync");
const targetPath = `${OBSIDIAN_VAULT_DIR}/.obsidian/plugins/remarkable-sync`;

if (!fs.existsSync(releasePath)) {
	throw new Error(`Dev build does not exist at ${releasePath}. Run npm run build first.`);
}

// Check if the Obsidian vault directory exists
if (!fs.existsSync(OBSIDIAN_VAULT_DIR)) {
    console.error(`The Obsidian vault directory ${OBSIDIAN_VAULT_DIR} does not exist.`);
    process.exit(1);
}

// Check if the .obsidian/plugins directory exists
// If not, create it
if (!fs.existsSync(`${OBSIDIAN_VAULT_DIR}/.obsidian/plugins`)) {
    try {
        console.log(`Creating .obsidian/plugins directory in ${OBSIDIAN_VAULT_DIR}`);
        fs.mkdirSync(`${OBSIDIAN_VAULT_DIR}/.obsidian/plugins`, { recursive: true });
    } catch (error) {
        console.error('Error creating .obsidian/plugins directory:', error);
        process.exit(1);
    }

}

console.log(`Linking dev build to ${OBSIDIAN_VAULT_DIR}`);

// Check if the symlink already exists
let targetStats = null;

try {
	targetStats = fs.lstatSync(targetPath);
} catch (error) {
	if (error.code !== "ENOENT") {
		throw error;
	}
}

if (targetStats) {
	if (!targetStats.isSymbolicLink()) {
		throw new Error(`Refusing to replace non-symlink path: ${targetPath}`);
	}

	console.log(`Removing existing symlink at ${targetPath}`);
	fs.unlinkSync(targetPath);
}

try {
    fs.symlinkSync(releasePath, targetPath, 'dir');
    console.log('Dev build linked successfully.');
} catch (error) {
    console.error('Error linking dev build:', error);
	process.exit(1);
}
