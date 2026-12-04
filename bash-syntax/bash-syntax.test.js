const test = require("node:test");
const { execFileSync } = require("node:child_process");
const {
	assert,
	cleanupTempRepo,
	fs,
	makeTempRepo,
	path,
	writeFile,
} = require("../.github/scripts/cargo-linter-test-lib.js");

const patternsPath = path.join(__dirname, "patterns.sh");
const installPath = path.join(__dirname, "install.sh");
const runPath = path.join(__dirname, "run.sh");

function createEnv(context, extraEnv = {}) {
	return {
		...process.env,
		...extraEnv,
		PATH: `${context.binDir}:${process.env.PATH}`,
		RUNNER_TEMP: context.runnerTemp,
	};
}

test("bash-syntax.sh patterns match shell script files", () => {
	const output = execFileSync("bash", [patternsPath], {
		encoding: "utf8",
	});
	const patterns = output
		.trim()
		.split("\n")
		.filter(Boolean)
		.map((pattern) => new RegExp(pattern, "i"));

	const matches = (filePath) =>
		patterns.some((pattern) => pattern.test(filePath));

	assert.equal(matches("deploy.sh"), true);
	assert.equal(matches("scripts/check.bash"), true);
	assert.equal(matches("scripts/check.ksh"), true);
	assert.equal(matches("README.md"), false);
	assert.equal(matches("config.yaml"), false);
});

test("bash-syntax.sh install succeeds when bash exists", () => {
	const context = makeTempRepo("bash-syntax-install-");

	try {
		execFileSync("bash", [installPath], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context),
		});
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});

test("bash-syntax.sh run passes clean files and reports syntax errors", () => {
	const context = makeTempRepo("bash-syntax-run-");

	writeFile(path.join(context.repoDir, "ok.sh"), "#!/usr/bin/env bash\nexit 0\n");
	writeFile(
		path.join(context.repoDir, "bad.sh"),
		"#!/usr/bin/env bash\nif true; then\necho broken\n",
	);

	try {
		const passOutput = execFileSync("bash", [runPath, "ok.sh"], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context),
		});
		assert.deepEqual(JSON.parse(passOutput), {
			details: "",
			exit_code: 0,
		});

		const failOutput = execFileSync("bash", [runPath, "ok.sh", "bad.sh"], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context),
		});
		const failResult = JSON.parse(failOutput);
		assert.equal(failResult.exit_code, 1);
		assert.match(failResult.details, /^bad\.sh:4: syntax error/);
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});

test("bash-syntax.sh run skips files that no longer exist", () => {
	const context = makeTempRepo("bash-syntax-run-missing-");

	try {
		const output = execFileSync("bash", [runPath, "deleted.sh"], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context),
		});
		assert.deepEqual(JSON.parse(output), {
			details: "",
			exit_code: 0,
		});
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});
