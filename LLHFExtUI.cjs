const path = require( "path");
const vscode = require("vscode");
const fs = require('fs');
const os = require("os");
const { execFile } = require("child_process");
const { promisify } = require("util");
const execFileAsync = promisify(execFile);


// ------- helpers -------

function trimLanguage(languageId) {
  switch (languageId) {
    case "python": return "py";
    default: return languageId;
  }
}

// Path normalization for non-LLHF vscode settings
// expand paths parametrized relative to ${workspaceFolder}, ${userHome}, ${env:X}
function paramdToFull(relPath, wsPath) {
  if (typeof relPath !== "string") return relPath;  // unset settings
  return relPath.replace(/\$\{workspaceFolder\}/g, wsPath)
    .replace(/\$\{userHome\}/g, os.homedir())
    .replace(/\$\{env:([^}]+)\}/g, (_, name) => process.env[name] ?? "");
}

// full (may be parametrized) path to workspace-relative ./ for LLHF settings
// anything outside the workspace stays absolute
function toWsRelative(fullPath, wsPath) {
  const abs = path.resolve(wsPath, paramdToFull(fullPath, wsPath));
  const rel = path.relative(wsPath, abs);
  return rel.startsWith("..") || path.isAbsolute(rel)? 
    abs : rel.split(path.sep).join("/") || ".";
}


// ----- build settings detection -----

// VS Code supplies configuration and extension selections. BuildDetector owns tool
// discovery, validation and construction of per-file commands.

/** @returns {Promise<import("./BuildDetector.ts").PyManualOptions>} */
async function pythonOptions(folder, wsPath, warnings) {
  const cfg = vscode.workspace.getConfiguration("python", folder.uri);
  const pyExt = vscode.extensions.getExtension("ms-python.python");
  const manualCandidates = [];
  if (pyExt) {
    try {
      const api = pyExt.isActive ? pyExt.exports : await pyExt.activate();
      const active = api.environments.getActiveEnvironmentPath(folder.uri);
      if (active?.path) {
        manualCandidates.push(active.path);
        const env = await api.environments.resolveEnvironment(active);
        if (env?.executable?.uri?.fsPath) manualCandidates.unshift(env.executable.uri.fsPath);
      }
    } catch (err) {
      warnings.push(`Python extension unavailable: ${err.message}`);
    }
  }
  // The extension's built-in "python" default must not preempt a workspace venv.
  const configured = cfg.get("defaultInterpreterPath");
  if (configured && configured !== "python") manualCandidates.push(paramdToFull(configured, wsPath));
  const framework = cfg.get("testing.pytestEnabled") ? "pytest" : "unittest";
  if (framework === "unittest" && !cfg.get("testing.unittestEnabled"))
    warnings.push("Neither unittest nor pytest is enabled in VS Code. Using unittest.");
  const cwd = cfg.get("testing.cwd");
  return { framework, manualCandidates, cwd: cwd ? toWsRelative(cwd, wsPath) : "." };
}

/** @returns {Promise<import("./BuildDetector.ts").JavaManualOptions | undefined>} */
async function javaOptions(folder, wsPath, subpaths, warnings) {
  const cfg = vscode.workspace.getConfiguration("java", folder.uri);
  const manualCandidates = [
    cfg.get("configuration.runtimes", []).find(r => r.default)?.path,
    cfg.get("jdt.ls.java.home")
  ].filter(Boolean).map(home => path.resolve(wsPath, paramdToFull(home, wsPath)));

  const srcRoots = [subpaths.src, subpaths.test, subpaths.inc];
  const editorRoots = cfg.get("project.sourcePaths", []).map(p => toWsRelative(p, wsPath));
  const notInEditor = srcRoots.filter(r => !editorRoots.includes(r));
  // LLHF compiles from workspaceSubpaths; java.project.sourcePaths only matters to the editor
  if (notInEditor.length)
    warnings.push(`java.project.sourcePaths lacks ${notInEditor.join(", ")}: editor test buttons will not resolve`);

  // list libraries
  // look in workspace settings, glob array, include, exclude, sources
  const libs = cfg.get("project.referencedLibraries", ["lib/**/*.jar"]);
  // globs may be parametrized (${workspaceFolder}/lib/...): expand, and make workspace-relative for findFiles
  const include = (Array.isArray(libs) ? libs : libs.include ?? []).map(g => toWsRelative(g, wsPath));
  const exclude = (Array.isArray(libs) ? [] : libs.exclude ?? []).map(g => toWsRelative(g, wsPath));
  const excludePattern = exclude.length ? new vscode.RelativePattern(folder, `{${exclude.join(",")}}`) : null;

  const classpath = new Set();
  for (const glob of include) {
    if (path.isAbsolute(glob)) {
      if (fs.existsSync(glob) && !/[*?{[]/.test(glob)) { classpath.add(glob); }
      else warnings.push(`absolute glob in java.project.referencedLibraries not expanded: ${glob}`);
      continue;
    }
    else for (const uri of await vscode.workspace.findFiles(new vscode.RelativePattern(folder, glob), excludePattern)) {
      classpath.add(toWsRelative(uri.fsPath, wsPath));
    }
  }

  const launchers = [...classpath].filter(j => /junit-platform-console-standalone-[\d.]+\.jar$/.test(j));
  if (launchers.length !== 1) {
    warnings.push(`Expected one JUnit console standalone JAR in java.project.referencedLibraries, found ${launchers.length}`);
    return;
  }
  return { junitConsoleJar: launchers[0], classpath, manualCandidates };
}

/** @returns {Promise<import("./BuildDetector.ts").CppManualOptions>} */
async function cppOptions(folder, wsPath, pythonInterpreter, savedEnv, warnings) {
  const cfg = vscode.workspace.getConfiguration("cmake", folder.uri);
  const sources = [cfg.get("sourceDirectory") ?? "."].flat();
  if (sources.length > 1) warnings.push("Multiple CMake source directories. Using the first and ignoring active presets.");
  const env = vscode.workspace.getConfiguration("LLHF", folder.uri).get("cpp.msvcDeveloperEnv") ?? savedEnv;
  const manual = {
    sdkHome: paramdToFull(cfg.get("cmakePath"), wsPath),
    ctestPath: paramdToFull(cfg.get("ctestPath"), wsPath) || undefined,
    sourceDir: toWsRelative(sources[0] ?? ".", wsPath),
    msvcDeveloperEnv: paramdToFull(env, wsPath),
    pythonInterpreter
  };
  if (cfg.get("useCMakePresets") === "never") {
    warnings.push("CMake Tools presets are disabled. LLHF still requires presets.");
    return manual;
  }
  if (sources.length > 1 || !vscode.extensions.getExtension("ms-vscode.cmake-tools")) return manual;

  // These commands refer to the active project, which can be in another folder.
  try {
    const active = await vscode.commands.executeCommand("cmake.activeFolderPath");
    if (active && path.relative(wsPath, active) === "") {
      for (const kind of ["Configure", "Build", "Test"]) {
        const name = await vscode.commands.executeCommand(`cmake.active${kind}PresetName`);
        if (name && name !== `__default${kind}Preset__`)
          manual[kind.toLowerCase() + "Preset"] = name;
      }
    }
  } catch (err) {
    warnings.push(`Could not read active CMake presets: ${err.message}`);
  }
  return manual;
}


// ---------- main / command registry ----------
async function activate(context) {

  // ---------- Init ----------
  const LLHF = await import("./LLHFCtrl.js");
  const out = vscode.window.createOutputChannel("LLHF");
  context.subscriptions.push(out);
  LLHF.setWarningSink(vscode.window.showWarningMessage);

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    LLHF.logWarning("LLHF: please open a folder first.");
    return;
  }
  const workspacePath = folder.uri.fsPath;
  const templateRoot = vscode.Uri.joinPath(context.extensionUri, "templates").fsPath;
  
  const readSettings = async () => {
    const {parsed} = await LLHF.loadSettings(workspacePath);
    const saved = parsed.LLHF ?? {};
    return {
      ...saved,
      workspaceSubpaths: {...LLHF.defaultSettings.workspaceSubpaths, ...saved.workspaceSubpaths},
      testOptions: {...LLHF.defaultSettings.testOptions, ...saved.testOptions}
    };
  };

  // Package assets are read-only. Cache data separately, and only when generating.
  let loaderPromise, loaderPath;
  function getLoader(settings) {
    const location = settings.datasetPath ?? vscode.Uri.joinPath(context.globalStorageUri, "dataset").fsPath;
    if (!loaderPromise || location !== loaderPath) {
      loaderPath = location;
      loaderPromise = LLHF.initLoader(workspacePath, location).catch(error => {
        if (loaderPath === location) loaderPromise = undefined;
        throw error;
      });
    }
    return loaderPromise;
  }


  // ------- Public UI methods -------

  context.subscriptions.push(vscode.commands.registerCommand("LLHF.reloadInc", async () => {
    const item = await vscode.window.showQuickPick([
      {label: "Python support and test bootstrap", id: "py"},
      {label: "Java support", id: "java"},
      {label: "C++ support", id: "cpp"},
      {label: "CMake starter files for GoogleTest", id: "cmake"}
    ], {placeHolder: "Add missing files only. Existing files will be preserved."});
    if (!item) return;
    const settings = await readSettings();
    const files = await LLHF.installTemplates(templateRoot, workspacePath, settings.workspaceSubpaths, item.id);
    for (const file of files) out.appendLine(`Created ${file}`);
    vscode.window.showInformationMessage(files.length
      ? `LLHF: added ${files.length} ${files.length === 1 ? "file" : "files"}. See LLHF Output for paths.`
      : "LLHF: all files already exist. No changes made.");
  }));

  let testByFile = vscode.commands.registerCommand("LLHF.getTestByActiveFile", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("LLHF: please open a solution source file first.");
      return;
    }
    const filePath = editor.document.uri.fsPath;
    const currSettings = await readSettings();
    try {
      let testPath = await LLHF.getTestForActiveFile(
        filePath, 
        path.join(workspacePath, currSettings.workspaceSubpaths.test), 
        trimLanguage(editor.document.languageId),
        currSettings.testOptions.defaultNumber, 
        currSettings.testOptions.defaultSelection,
        await getLoader(currSettings));
      await vscode.workspace.openTextDocument(testPath)
        .then(testFile => vscode.window.showTextDocument(testFile));
    } 
    catch (err) {
      out.appendLine(err.stack ?? String(err));
      vscode.window.showErrorMessage(`LLHF: error generating test: ${err.message}`);
    }
  });
  context.subscriptions.push(testByFile);

  let testByNumber = vscode.commands.registerCommand("LLHF.getTestByNumber", async () => {
    const currSettings = await readSettings();
    let qid = await vscode.window.showInputBox({placeHolder: 'Question number:'});
    let lang = await vscode.window.showInputBox({placeHolder: `Language: (${[...LLHF.langs]})`});
    if (!LLHF.langs.has(lang)) {
      vscode.window.showErrorMessage(`LLHF: Please enter a valid supported language in the displayed form`); return;
    }
    if (lang != "py") {
      vscode.window.showWarningMessage(
        "Non-Python tests generated from number alone may contain ambiguous data types. Continue?",
        ...["Yes", "No"]
      ).then(async (ans) => {
        if (ans == "Yes") {
          try {
            await LLHF.getTestByNumber(
              qid, 
              path.join(workspacePath, currSettings.workspaceSubpaths.test), 
              lang,
              currSettings.testOptions.defaultNumber, 
              currSettings.testOptions.defaultSelection,
              await getLoader(currSettings));
          } 
          catch (err) {
            out.appendLine(err.stack ?? String(err));
            vscode.window.showErrorMessage(`LLHF: error generating test: ${err.message}`);
          }

        }
        else return;
      });
    }
    else try {
      await LLHF.getTestByNumber(
        qid, path.join(workspacePath, currSettings.workspaceSubpaths.test), lang,
        currSettings.testOptions.defaultNumber, 
        currSettings.testOptions.defaultSelection,
        await getLoader(currSettings));
    } 
    catch (err) {
      out.appendLine(err.stack ?? String(err));
      vscode.window.showErrorMessage(`LLHF: error generating test: ${err.message}`);
    }
	});
  context.subscriptions.push(testByNumber);


  let detectBuild = vscode.commands.registerCommand("LLHF.detectBuild", async () => {
    const active = trimLanguage(vscode.window.activeTextEditor?.document.languageId);
    const languages = [
      { id: "py", label: "Python" },
      { id: "java", label: "Java" },
      { id: "cpp", label: "C++" },
    ];
    const selected = await vscode.window.showQuickPick(
      languages.map(item => ({ ...item, picked: item.id === active })),
      { title: "LLHF: Detect build settings", canPickMany: true, placeHolder: "Select one or more languages" }
    );
    if (!selected?.length) return;

    const { parsed, raw } = await LLHF.loadSettings(workspacePath);
    const saved = parsed.LLHF ?? {};
    const subpaths = { ...LLHF.defaultSettings.workspaceSubpaths, ...saved.workspaceSubpaths };
    const detected = {};
    const detectors = {
      py: async warnings => LLHF.detectPython(workspacePath, subpaths, warnings,
        await pythonOptions(folder, workspacePath, warnings)),
      java: async warnings => {
        const manual = await javaOptions(folder, workspacePath, subpaths, warnings);
        if (manual) return LLHF.detectJava(subpaths, warnings, manual);
      },
      cpp: async warnings => LLHF.detectCpp(workspacePath, warnings,
        await cppOptions(folder, workspacePath, detected.py?.sdkHome ?? saved.py?.sdkHome ?? saved.py?.home,
          saved.cpp?.msvcDeveloperEnv, warnings)),
    };
    let nWarnings = 0;
    // Check Python first when selected, since pip may supply CMake beside it.
    for (const [lang, detector] of Object.entries(detectors)) {
      if (!selected.some(item => item.id === lang)) continue;
      const warnings = [];
      try {
        const settings = await detector(warnings);
        if (settings) {
          detected[lang] = settings;
          out.appendLine(`[${lang}] ${JSON.stringify(settings, null, 2)}`);
        }
      } catch (err) {
        warnings.push(`Detection failed: ${err.message}`);
      }
      warnings.forEach(line => out.appendLine(`[${lang}] warning: ${line}`));
      nWarnings += warnings.length;
    }
    out.show(true);
    const results = selected.filter(item => detected[item.id]);
    if (!results.length) {
      vscode.window.showErrorMessage("LLHF: detection failed. See LLHF Output for details.");
      return;
    }
    const existing = results.filter(item => Object.hasOwn(saved, item.id));
    if (existing.length) {
      const names = existing.map(item => item.label).join(", ");
      const detail = [
        "LLHF will replace these language profiles in .vscode/settings.json, including any custom commands.",
        "Cancel to leave all settings unchanged.",
      ].join("\n");
      const answer = await vscode.window.showWarningMessage(
        `Overwrite saved build settings for ${names}?`, { modal: true, detail }, "Overwrite"
      );
      if (answer !== "Overwrite") return;
    }
    try {
      await LLHF.setInternalBuildSettings(workspacePath, detected, raw);
    } catch (err) {
      vscode.window.showErrorMessage(`LLHF: could not save build settings. ${err.message}`);
      return;
    }
    vscode.window.showInformationMessage(
      `LLHF: saved build settings for ${results.map(item => item.label).join(", ")}` +
      (nWarnings ? `; ${nWarnings} warning(s) in the LLHF output` : ""));
  });
  context.subscriptions.push(detectBuild);


  let runByFile = vscode.commands.registerCommand("LLHF.runTestForActiveFile", async ()=> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage("Please open a source or test file first.");
      return;
    }
    const lang = trimLanguage(editor.document.languageId);
    if (!LLHF.langs.has(lang)) {
      vscode.window.showErrorMessage("Unsupported language");
      return;
    }
    const currSettings = await readSettings();
    if (!currSettings[lang]?.perFileTestCmd) {
      vscode.window.showErrorMessage(`No build settings saved for ${editor.document.languageId}, please run LLHF: Detect build first`);
      return;
    }
    
    let filePath = editor.document.uri.fsPath;
    const qFileName = filePath.split(/[/\\]/).pop();
    const qNameStem = qFileName.split(".")[0].replace(/_test$/, "");
    // check if file is src or test, generate first for src
    let currTestSubdir = path.join(workspacePath, currSettings.workspaceSubpaths.test);
    if (path.dirname(filePath) == path.join(workspacePath, currSettings.workspaceSubpaths.src)) {
      let testFilePath = path.join(currTestSubdir, `${qNameStem}_test.${lang}`);
      if (!fs.existsSync(testFilePath)) {
        try {
          testFilePath = await LLHF.getTestForActiveFile(
            filePath, 
            currTestSubdir, 
            trimLanguage(editor.document.languageId),
            currSettings.testOptions.defaultNumber, 
            currSettings.testOptions.defaultSelection,
            await getLoader(currSettings));
        }
        catch (err) {
          vscode.window.showErrorMessage(`LLHF: error generating test: ${err.message}`); return;
        }
      }
      await vscode.workspace.openTextDocument(filePath)
        .then(testFile => vscode.window.showTextDocument(testFile));
    }
    else if (path.dirname(filePath) != currTestSubdir) {
      vscode.window.showErrorMessage(`LLHF: file is not in workspace src or test folder`); return;
    }

    // run test
    const runCmd = async (exe, args=[], opts={}) => {
      try {
        const { stdout, stderr } = await execFileAsync(exe, args, { timeout: 10000, ...opts });
        return { ok: true, output: (stdout + stderr).trim() };
      } 
      catch (err) {
        return { 
          ok: false, 
          output: ((err.stdout ?? "") + (err.stderr ?? "") || err.message).trim() };
      }
    }
    const expand = (cmd) => cmd.replaceAll("${qName}", qNameStem);
    out.show(true);
    for (const cmd of currSettings[lang].perFileTestCmd) {
      const cwd = path.resolve(workspacePath, cmd.cwd);
      if (cmd.onlyIfMissing 
        && fs.existsSync(path.resolve(workspacePath, expand(cmd.onlyIfMissing)))) continue;
      
      const [exe, ...args] = cmd.args.map(expand);
      out.appendLine(`> ${[exe, ...args].join(" ")}`);

      const {ok, output} = await runCmd(exe, args, {
        cwd, timeout: 0, 
        maxBuffer: 16 << 20,
        windowsVerbatimArguments: /cmd(\.exe)?$/i.test(exe) 
      });
      out.appendLine(output);
      if (!ok) { 
        out.appendLine("LLHF: could not complete test run"); break; 
      }
    }
    
  });
  context.subscriptions.push(runByFile);
}

// this method is called when your extension is deactivated
function deactivate() {}

// eslint-disable-next-line no-undef
module.exports = {
	activate,
	deactivate
}

