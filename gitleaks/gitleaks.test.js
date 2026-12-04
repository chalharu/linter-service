const test = require("node:test");
const { execFileSync } = require("node:child_process");
const {
	assert,
	cleanupTempRepo,
	fs,
	makeTempRepo,
	path,
	readPinnedVersion,
	writeExecutable,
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

function createReleaseAsset(assetDir, assetName, checksumsName) {
	fs.mkdirSync(assetDir, { recursive: true });
	writeExecutable(
		path.join(assetDir, "gitleaks"),
		"#!/usr/bin/env bash\nexit 0\n",
	);
	execFileSync("tar", ["-czf", path.join(assetDir, assetName), "-C", assetDir, "gitleaks"]);
	const assetDigest = execFileSync("sha256sum", [path.join(assetDir, assetName)], {
		encoding: "utf8",
	})
		.trim()
		.split(/\s+/)[0];
	fs.writeFileSync(
		path.join(assetDir, checksumsName),
		`${assetDigest}  ${assetName}\n`,
		"utf8",
	);
}

function createCurlStub(binDir, assetDir) {
	writeExecutable(
		path.join(binDir, "curl"),
		`#!/usr/bin/env bash
	set -euo pipefail
	out_file=""
	url=""
	while [ "$#" -gt 0 ]; do
  case "$1" in
    -o)
      out_file="$2"
      shift 2
      ;;
	    -f|-s|-S|-L|-fsSL)
	      shift
	      ;;
    http://*|https://*)
      url="$1"
      shift
      ;;
    *)
      shift
      ;;
  esac
	done
	printf '%s\\n' "$url" >> "$CURL_URL_LOG"
	base="$(basename "$url")"
	cp "${assetDir}/$base" "$out_file"
`,
	);
}

function createGitleaksStub(binDir, reportJson) {
	writeExecutable(
		path.join(binDir, "gitleaks"),
		`#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$GITLEAKS_ARGS_LOG"
report_path=""
previous=""
for argument in "$@"; do
  if [ "$previous" = "--report-path" ]; then
    report_path="$argument"
  fi
  previous="$argument"
done
printf '%s' '${reportJson}' > "$report_path"
if [ "$GITLEAKS_FINDINGS" = "yes" ]; then
  exit 1
fi
exit 0
`,
	);
}

test("gitleaks.sh patterns match scannable files and skip git internals and binaries", () => {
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
	assert.equal(matches("docs/setup.md"), true);
	assert.equal(matches("renovate.json"), true);
	assert.equal(matches(".env"), true);
	assert.equal(matches("config/app.conf"), true);
	assert.equal(matches(".git/HEAD"), false);
	assert.equal(matches("sub/.git/config"), false);
	assert.equal(matches("assets/logo.png"), false);
	assert.equal(matches("dist/archive.zip"), false);
});

test("gitleaks.sh install downloads the pinned release and verifies its checksum", () => {
	const context = makeTempRepo("gitleaks-install-");
	const curlUrlLog = path.join(context.tempDir, "curl-urls.log");
	const version = readPinnedVersion(installPath, "gitleaks_version");
	const bareVersion = version.replace(/^v/, "");
	const assetName = `gitleaks_${bareVersion}_linux_x64.tar.gz`;
	const checksumsName = `gitleaks_${bareVersion}_checksums.txt`;
	const assetDir = path.join(context.tempDir, "release");

	createReleaseAsset(assetDir, assetName, checksumsName);
	createCurlStub(context.binDir, assetDir);

	try {
		execFileSync("bash", [installPath], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context, {
				CURL_URL_LOG: curlUrlLog,
				GITLEAKS_ASSET_DIR: assetDir,
			}),
		});

		assert.deepEqual(fs.readFileSync(curlUrlLog, "utf8").trim().split("\n"), [
			`https://github.com/gitleaks/gitleaks/releases/download/${version}/${assetName}`,
			`https://github.com/gitleaks/gitleaks/releases/download/${version}/${checksumsName}`,
		]);
		assert.equal(
			fs.existsSync(path.join(context.runnerTemp, "gitleaks/bin/gitleaks")),
			true,
		);
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});

test("gitleaks.sh install rejects a checksum mismatch", () => {
	const context = makeTempRepo("gitleaks-install-tampered-");
	const version = readPinnedVersion(installPath, "gitleaks_version");
	const bareVersion = version.replace(/^v/, "");
	const assetName = `gitleaks_${bareVersion}_linux_x64.tar.gz`;
	const checksumsName = `gitleaks_${bareVersion}_checksums.txt`;
	const assetDir = path.join(context.tempDir, "release");

	createReleaseAsset(assetDir, assetName, checksumsName);
	// Tamper with the asset after recording its digest.
	fs.appendFileSync(path.join(assetDir, assetName), "tampered");
	createCurlStub(context.binDir, assetDir);

	try {
		assert.throws(() =>
			execFileSync("bash", [installPath], {
				cwd: context.repoDir,
				encoding: "utf8",
				env: createEnv(context, {
					CURL_URL_LOG: path.join(context.tempDir, "curl-urls.log"),
					GITLEAKS_ASSET_DIR: assetDir,
				}),
			}),
		);
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});

test("gitleaks.sh run scans the worktree and reports findings with locations", () => {
	const context = makeTempRepo("gitleaks-run-");
	const argsLog = path.join(context.tempDir, "gitleaks-args.log");
	const findings = JSON.stringify([
		{
			File: "leaked.env",
			StartLine: 5,
			RuleID: "private-key",
			Description: "Identified a Private Key",
		},
	]);

	createGitleaksStub(context.binDir, findings);
	writeFile(path.join(context.repoDir, "leaked.env"), "fake = 1\n");

	try {
		const output = execFileSync("bash", [runPath, "leaked.env"], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context, {
				GITLEAKS_ARGS_LOG: argsLog,
				GITLEAKS_FINDINGS: "yes",
			}),
		});
		const result = JSON.parse(output);

		assert.equal(result.exit_code, 1);
		assert.match(result.details, /^leaked\.env:5: \[private-key\] Identified a Private Key/);
		const recordedArgs = fs.readFileSync(argsLog, "utf8").trim();
		assert.match(recordedArgs, /detect --no-git --source \./);
		assert.match(recordedArgs, /--report-format json/);
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});

test("gitleaks.sh run passes the repository config when present", () => {
	const context = makeTempRepo("gitleaks-run-config-");
	const argsLog = path.join(context.tempDir, "gitleaks-args.log");

	createGitleaksStub(context.binDir, "[]");
	writeFile(path.join(context.repoDir, ".gitleaks.toml"), "[extend]\n");
	writeFile(path.join(context.repoDir, "ok.txt"), "clean\n");

	try {
		const output = execFileSync("bash", [runPath, "ok.txt"], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context, {
				GITLEAKS_ARGS_LOG: argsLog,
				GITLEAKS_FINDINGS: "no",
			}),
		});
		const result = JSON.parse(output);

		assert.deepEqual(result, { details: "", exit_code: 0 });
		assert.match(
			fs.readFileSync(argsLog, "utf8").trim(),
			/--config \.gitleaks\.toml/,
		);
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});

test("gitleaks.sh run skips files that no longer exist", () => {
	const context = makeTempRepo("gitleaks-run-missing-");

	createGitleaksStub(context.binDir, "[]");
	writeFile(path.join(context.repoDir, "ok.txt"), "clean\n");

	try {
		const output = execFileSync("bash", [runPath, "deleted.txt"], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context, {
				GITLEAKS_ARGS_LOG: path.join(context.tempDir, "args.log"),
				GITLEAKS_FINDINGS: "no",
			}),
		});
		assert.deepEqual(JSON.parse(output), {
			details: "",
			exit_code: 0,
		});
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});

test("gitleaks.sh run surfaces scanner errors without a report", () => {
	const context = makeTempRepo("gitleaks-run-error-");

	writeExecutable(
		path.join(context.binDir, "gitleaks"),
		`#!/usr/bin/env bash
set -euo pipefail
echo "boom: configuration is invalid" >&2
exit 2
`,
	);
	writeFile(path.join(context.repoDir, "ok.txt"), "clean\n");

	try {
		const output = execFileSync("bash", [runPath, "ok.txt"], {
			cwd: context.repoDir,
			encoding: "utf8",
			env: createEnv(context),
		});
		const result = JSON.parse(output);

		assert.equal(result.exit_code, 2);
		assert.match(result.details, /boom: configuration is invalid/);
	} finally {
		cleanupTempRepo(context.tempDir);
	}
});
