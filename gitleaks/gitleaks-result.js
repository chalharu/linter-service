#!/usr/bin/env node

// Transform a gitleaks JSON report into `path:line: [rule] description`
// lines so the shared SARIF renderer attaches file/line locations.
// Exits 1 when the report contains findings, 0 otherwise.

const fs = require("node:fs");

const reportPath = process.argv[2];

let findings = [];
if (reportPath && fs.existsSync(reportPath)) {
	const raw = fs.readFileSync(reportPath, "utf8").trim();
	if (raw.length > 0) {
		const parsed = JSON.parse(raw);
		findings = Array.isArray(parsed) ? parsed : [];
	}
}

let failed = false;
for (const finding of findings) {
	const filePath = finding.File || "";
	const line = finding.StartLine || 1;
	const rule = finding.RuleID || "secret";
	const description = String(finding.Description || "").trim();
	process.stdout.write(`${filePath}:${line}: [${rule}] ${description}\n`);
	failed = true;
}

process.exit(failed ? 1 : 0);
