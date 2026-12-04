const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const test = require("node:test");

const { fs, makeTempRepo, path, writeFile } = require("../.github/scripts/cargo-linter-test-lib.js");

const resultScript = path.join(__dirname, "gitleaks-result.js");

function runResult(reportContent) {
	const context = makeTempRepo("gitleaks-result-");
	const reportPath = path.join(context.runnerTemp, "report.json");
	writeFile(reportPath, reportContent);

	try {
		const output = execFileSync("node", [resultScript, reportPath], {
			encoding: "utf8",
		});
		return { exitCode: 0, output };
	} catch (error) {
		return { exitCode: error.status, output: error.stdout };
	} finally {
		const { cleanupTempRepo } = require("../.github/scripts/cargo-linter-test-lib.js");
		cleanupTempRepo(context.tempDir);
	}
}

test("gitleaks-result.js renders findings with file and line locations", () => {
	const { exitCode, output } = runResult(
		JSON.stringify([
			{
				File: "leaked.env",
				StartLine: 5,
				RuleID: "private-key",
				Description: "Identified a Private Key",
			},
			{
				File: "config/token.txt",
				StartLine: 2,
				RuleID: "generic-api-key",
				Description: "Generic API Key",
			},
		]),
	);

	assert.equal(exitCode, 1);
	assert.equal(
		output,
		"leaked.env:5: [private-key] Identified a Private Key\n" +
			"config/token.txt:2: [generic-api-key] Generic API Key\n",
	);
});

test("gitleaks-result.js reports clean for empty and missing reports", () => {
	const emptyResult = runResult("[]");
	assert.equal(emptyResult.exitCode, 0);
	assert.equal(emptyResult.output, "");

	const context = makeTempRepo("gitleaks-result-missing-");
	try {
		const output = execFileSync(
			"node",
			[resultScript, path.join(context.runnerTemp, "absent.json")],
			{ encoding: "utf8" },
		);
		assert.equal(output, "");
	} finally {
		const { cleanupTempRepo } = require("../.github/scripts/cargo-linter-test-lib.js");
		cleanupTempRepo(context.tempDir);
	}
});

test("gitleaks-result.js tolerates findings without optional fields", () => {
	const { exitCode, output } = runResult(JSON.stringify([{}]));

	assert.equal(exitCode, 1);
	assert.equal(output, ":1: [secret] \n");
});
