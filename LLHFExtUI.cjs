const path = require( "path");
const vscode = require("vscode");
const fs = require('fs');
const os = require("os");
const { exec, execFile } = require("child_process");
const { promisify } = require("util");
const execFileAsync = promisify(execFile);


// ---------- helpers ----------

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

// Results are summarized in settings.perFileTestCmd, where settings such as lib and source 
// paths will be already filled (rerun detection to refresh)
// Only test file names are left parametrized.

const kExeExt = process.platform === "win32" ? ".exe" : "";
const kHostSystemName = { win32: "Windows", darwin: "Darwin", linux: "Linux" }[process.platform];
const kBuildRoot = "_build";   

// Reads other extensions' settings / APIs, then PATH/env. Each detector returns
// { settings, found, warnings }
// steps run in order, each { cwd (workspace-relative), args (executable
// first), onlyIfMissing? (run the step only when that workspace-relative path does not exist) }.
// settings go to LLHF.setBuildSettings, found/warnings to the log.
// Tool paths are this machine's: shared-drive (per-OS) variants are set by hand for now.
function findOnPath(...names) {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = path.join(dir, name + kExeExt);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
}

// extract path of tools in vscode workspace cfg
// a path (absolute or workspace-relative) is checked, a bare name is looked up on PATH
function resolveTool(value, wsPath, ...fallbackNames) {
  const v = paramdToFull(value, wsPath);
  if (v && /[\\/]/.test(v)) {
    const p = path.resolve(wsPath, v);
    return fs.existsSync(p) ? p : undefined;
  }
  return findOnPath(...[v?.replace(/\.exe$/i, ""), ...fallbackNames].filter(Boolean));
}

// get terminal output from build tool test runs, eg. java and python -version
async function toolOutput(exe, args=[]) {
  try {
    const { stdout, stderr } = await execFileAsync(exe, args, { timeout: 10000 });
    return (stdout + stderr).trim();
  } catch {
    return undefined;
  }
}

// ----- python -----

const kMinPython = [3, 10];     // macOS /usr/bin/python3 is Apple's 3.9

async function detectPython(folder, wsPath, subpaths) {
  const cfg = vscode.workspace.getConfiguration("python", folder.uri);
  const pyExt = vscode.extensions.getExtension("ms-python.python");

  const found = [], warnings = [];
  let interpreter, version;
  // look in extension env
  if (pyExt) {
    try {
      const api = pyExt.isActive ? pyExt.exports : await pyExt.activate();
      const active = api.environments.getActiveEnvironmentPath(folder.uri);
      const env = await api.environments.resolveEnvironment(active);

      interpreter = env?.executable?.uri?.fsPath ?? active.path;
      if (env?.version?.major != null) version = [env.version.major, env.version.minor];

      found.push(`interpreter from Python extension (${active.id ?? active.path})`);
    } 
    catch (err) {
      warnings.push(`Python extension unavailable: ${err.message}`);
    }
  }
  // look in vscode workspace globals
  if (!interpreter) {
    interpreter = resolveTool(cfg.get("defaultInterpreterPath"), wsPath, "python3", "python");
    if (interpreter) found.push("interpreter from python.defaultInterpreterPath / PATH");
  }

  if (!interpreter) {
    warnings.push("No Python found: set one with 'Python: Select Interpreter' or python.defaultInterpreterPath");
  } 
  // look for version from native python command
  else {
    if (!version) {
      const m = (await toolOutput(interpreter, ["--version"]))?.match(/Python (\d+)\.(\d+)/);
      if (m) version = [Number(m[1]), Number(m[2])];
    }
    if (!version) warnings.push(`could not read version of ${interpreter}`);
    else found.push(`Python ${version.join(".")}`);

    if (version && (version[0] < kMinPython[0] || (version[0] === kMinPython[0] && version[1] < kMinPython[1]))) {
      warnings.push(`${interpreter} is Python ${version.join(".")}; need >= ${kMinPython.join(".")}`);
    }
  }

  const framework = cfg.get("testing.pytestEnabled") ? "pytest" : "unittest";
  if (!cfg.get("testing.pytestEnabled") && !cfg.get("testing.unittestEnabled"))
    warnings.push("neither python.testing.unittestEnabled nor pytestEnabled is set; using unittest");

  const testCwd = cfg.get("testing.cwd") ? toWsRelative(cfg.get("testing.cwd"), wsPath) : ".";

  // one file: discover only that file under the test root
  // also runs all tests with ${testFile} = "*test.py"
  const testDir = path.posix.relative(testCwd, subpaths.test) || ".";
  const perFileTestCmd = interpreter && [{
    cwd: testCwd,
    args: framework === "pytest"
      ? [interpreter, "-m", "pytest", "-v", `${testDir}/\${qName}_test.py`]
      : [interpreter, "-m", "unittest", "discover", "-v", "-s", testDir, "-p", "${qName}_test.py"],
  }];

  // home: the cpp detector uses it to find pip's cmake
  return {
    settings: {
      home: interpreter,
      perFileTestCmd,
    },
    found, warnings
  };
}

// ----- java -----

async function detectJava(folder, wsPath, subpaths) {
  const cfg = vscode.workspace.getConfiguration("java", folder.uri);

  // look for javac in possible jdk home folder patterns
  // in order; later ones are only probed when earlier ones have no javac
  const hasJavac = (home) => home && fs.existsSync(path.join(home, "bin", "javac" + kExeExt));
  const jdkCandidates = [
    ["java.jdt.ls.java.home", () => paramdToFull(cfg.get("jdt.ls.java.home"), wsPath)],
    ["java.configuration.runtimes (default)", () => cfg.get("configuration.runtimes", []).find(r => r.default)?.path],
    ["JAVA_HOME", () => process.env.JAVA_HOME],
    ["/usr/libexec/java_home", () => process.platform === "darwin" ? toolOutput("/usr/libexec/java_home") : undefined],
    ["javac on PATH", () => {
      const javac = findOnPath("javac");
      return javac && path.dirname(path.dirname(fs.realpathSync(javac)));
    }],
  ];

  let jdkHome;
  const found = [], warnings = [];
  for (const [source, get] of jdkCandidates) {
    const home = await get();
    if (!home) continue;
    if (hasJavac(home)) {
      jdkHome = home;
      found.push(`jdkHome from ${source}`);
      break;
    }
    warnings.push(`${source} = ${home} has no bin/javac (JRE only?)`);
  }
  if (!jdkHome) warnings.push("no JDK with javac found");

  // LLHF compiles from workspaceSubpaths; java.project.sourcePaths only matters to the editor
  const srcRoots = [subpaths.src, subpaths.test, subpaths.inc];
  const editorRoots = cfg.get("project.sourcePaths", []).map(p => toWsRelative(p, wsPath));
  const notInEditor = srcRoots.filter(r => !editorRoots.includes(r));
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
  // junit
  // console launcher 1.x.y ships with Jupiter 5.x.y; from JUnit 6 the versions are unified
  const junitConsoleJar = [...classpath].find(j => /junit-platform-console-standalone-[\d.]+\.jar$/.test(j));
  if (junitConsoleJar) {
    const [, major, rest] = junitConsoleJar.match(/standalone-(\d+)\.([\d.]+)\.jar$/);
    found.push(`JUnit ${major === "1" ? `5.${rest}` : `${major}.${rest}`} console: ${junitConsoleJar}`);
  }
  else {
    warnings.push("no junit-platform-console-standalone jar in java.project.referencedLibraries");
  }

  const release = 21; //
  const outputPath = `${kBuildRoot}/java`;
  const bin = (tool) => path.join(jdkHome, "bin", tool + kExeExt);
  // one file: compile the test and its solution (default package, so named explicitly: their file
  // names need not match the class); LLHF-inc and other sources come in through -sourcepath
  const perFileTestCmd = jdkHome && junitConsoleJar && [
    { cwd: ".", args: [bin("javac"), "--release", String(release), "-encoding", "UTF-8",
        "-cp", [...classpath].join(path.delimiter), "-sourcepath", srcRoots.join(path.delimiter),
        "-d", outputPath, `${subpaths.src}/\${qName}.java`, `${subpaths.test}/\${qName}_test.java`] },
    { cwd: ".", args: [bin("java"), "-jar", junitConsoleJar, "execute",
        "--class-path", [outputPath, ...classpath].join(path.delimiter), "--select-class", "${qName}_test",
        "--include-engine", "junit-jupiter", "--fail-if-no-tests"] },
  ];

  return {
    settings: {
      jdkHome,
      junitConsoleJar,
      release,
      classpath: [...classpath],
      outputPath,
      perFileTestCmd,
    },
    found, warnings
  };
}


// ----- Cpp -----
/* { cmakePath,
      ctestPath, // test runner, googletest path not needed
      sourceDir
      configurePreset,
      buildPreset,
      testPreset,
      outputPath,
      msvcDeveloperEnv, // set by hand in settings.LLHF.cpp for now
      perFileTestCmd
    }
 */
// ---- CMake presets: just enough to pick the preset whose condition passes on this host ----
function presetField(list, preset, key) {
  if (preset[key] !== undefined) return preset[key];

  for (const parentName of [preset.inherits ?? []].flat()) {
    const parent = list.find(p => p.name === parentName);
    const value = parent && presetField(list, parent, key);
    if (value !== undefined) return value;
  }
}


function presetCacheVar(list, preset, name) {
  const value = preset.cacheVariables?.[name];
  if (value !== undefined) return typeof value === "object" && value !== null ? value.value : value;
  // cacheVariables merge through inherits, so look each name up the chain
  for (const parentName of [preset.inherits ?? []].flat()) {
    const parent = list.find(p => p.name === parentName);
    const inherited = parent && presetCacheVar(list, parent, name);
    if (inherited !== undefined) return inherited;
  }
}

function withMsvcEnv(step, envScript) {
  const quoted = step.args.map(a => `"${a}"`).join(" ");
  // cmd.exe runs the developer env script and the step in one shell; /s strips the outer quotes
  return { ...step, args: ["cmd.exe", "/d", "/s", "/c", `"call "${envScript}" && ${quoted}"`] };
}

function expandPresetMacros(value, preset, sourceDir) {
  if (typeof value !== "string") return value;
  const macros = {
    sourceDir, sourceParentDir: path.dirname(sourceDir), sourceDirName: path.basename(sourceDir),
    presetName: preset.name, hostSystemName: kHostSystemName, pathListSep: path.delimiter, dollar: "$",
  };
  return value
    .replace(/\$\{(\w+)\}/g, (m, k) => macros[k] ?? m)
    .replace(/\$p?env\{(\w+)\}/g, (_, k) => process.env[k] ?? "");
}

function presetCondition(cond, x) {
  if (cond == null) return true;
  if (typeof cond === "boolean") return cond;
  switch (cond.type) {
    case "const":      return cond.value;
    case "equals":     return x(cond.lhs) === x(cond.rhs);
    case "notEquals":  return x(cond.lhs) !== x(cond.rhs);
    case "inList":     return cond.list.map(x).includes(x(cond.string));
    case "notInList":  return !cond.list.map(x).includes(x(cond.string));
    case "matches":    return new RegExp(cond.regex).test(x(cond.string));
    case "notMatches": return !new RegExp(cond.regex).test(x(cond.string));
    case "anyOf":      return cond.conditions.some(c => presetCondition(c, x));
    case "allOf":      return cond.conditions.every(c => presetCondition(c, x));
    case "not":        return !presetCondition(cond.condition, x);
    default:           return true;
  }
}

async function detectCpp(folder, wsPath, pyInterpreter) {
  const cfg = vscode.workspace.getConfiguration("cmake", folder.uri);
  const found = [], warnings = [];

  // cmake: look in vs cfg and pip path
  let cmakePath = resolveTool(cfg.get("cmakePath"), wsPath, "cmake");
  if (!cmakePath && pyInterpreter) {
    // pip-installed cmake lands beside the interpreter (bin/, or Scripts/ on Windows)
    const pyDir = path.dirname(pyInterpreter);
    cmakePath = [pyDir, path.join(pyDir, "Scripts")]
      .map(d => path.join(d, "cmake" + kExeExt)).find(p => fs.existsSync(p));
  }
  if (cmakePath) found.push(`cmakePath ${cmakePath}`);
  else warnings.push("cmake not found (cmake.cmakePath, PATH, Python bin)");

  // ctest: look in vs cfg, cmake and global path
  let ctestPath = resolveTool(cfg.get("ctestPath"), wsPath);
  if (!ctestPath && cmakePath) {
    const inCmake = path.join(path.dirname(cmakePath), "ctest" + kExeExt);
    if (fs.existsSync(inCmake)) ctestPath = inCmake;
  }
  ctestPath ??= findOnPath("ctest");
  if (!ctestPath) warnings.push("ctest not found (cmake.ctestPath, beside cmake, PATH)");

  const sourceDirSetting = [cfg.get("sourceDirectory") ?? "${workspaceFolder}"].flat()[0];
  const sourceDir = path.resolve(wsPath, paramdToFull(sourceDirSetting, wsPath));

  const presets = { configurePresets: [], buildPresets: [], testPresets: [] };
  for (const fileName of ["CMakePresets.json", "CMakeUserPresets.json"]) {
    const p = path.join(sourceDir, fileName);
    if (!fs.existsSync(p)) continue;
    const preset = JSON.parse(fs.readFileSync(p, "utf8"));

    if (preset.include?.length) warnings.push(`${fileName}: "include"-ed preset files are not read`);
    for (const kind in presets) {
      presets[kind].push(...(preset[kind] ?? []));
    }
    found.push(`presets from ${toWsRelative(p, wsPath)}`);
  }
  if (!presets.configurePresets.length)
    warnings.push(`no configure presets in ${toWsRelative(sourceDir, wsPath)}/CMakePresets.json`);
  if (cfg.get("useCMakePresets") === "never")
    warnings.push("cmake.useCMakePresets is \"never\"; LLHF runs through presets regardless");

  //
  const enabled = (kind, preset) => presetCondition(
    presetField(presets[kind], preset, "condition"),
    (s) => expandPresetMacros(s, preset, sourceDir));
    
  const pick = (kind, settingKey, filter) => {
    const fromSetting = cfg.get(settingKey);
    if (fromSetting) {
      found.push(`${kind.replace("Presets", "")} preset from cmake.${settingKey}`);
      return fromSetting;
    }
    const matches = presets[kind].filter(p => !p.hidden && filter(p) && enabled(kind, p));
    if (matches.length === 1) return matches[0].name;
    if (presets[kind].length)
      warnings.push(`${matches.length} ${kind} match ${kHostSystemName}` +
        (matches.length ? ` (${matches.map(p => p.name).join(", ")}); set cmake.${settingKey}` : ""));
  };
  
  const configurePreset = pick("configurePresets", "defaultConfigurePreset", () => true);

  const forConfigure = (kind) => (p) => presetField(presets[kind], p, "configurePreset") === configurePreset;
  const buildPreset = pick("buildPresets", "defaultBuildPreset", forConfigure("buildPresets"));
  const testPreset = pick("testPresets", "defaultTestPreset", forConfigure("testPresets"));

  let outputPath;
  const chosen = presets.configurePresets.find(p => p.name === configurePreset);
  const binaryDir = chosen && presetField(presets.configurePresets, chosen, "binaryDir");
  if (binaryDir) outputPath = toWsRelative(path.resolve(sourceDir, expandPresetMacros(binaryDir, chosen, sourceDir)), wsPath);
  else if (chosen) warnings.push(`configure preset ${configurePreset} has no binaryDir`);

  // MSVC specific
  // outside a Visual Studio generator needs the VS developer environment. Manual supply
  // (vswhere): LLHF.cpp.msvcDeveloperEnv is set by hand to vcvars64.bat or an equivalent .cmd.
  const msvcDeveloperEnv = vscode.workspace.getConfiguration("LLHF", folder.uri).get("cpp.msvcDeveloperEnv");
  const useVsDeveloperEnvironment = cfg.get("useVsDeveloperEnvironment");
  let needsMsvcEnv = false;
  if (process.platform === "win32" && chosen) {
    const generator = presetField(presets.configurePresets, chosen, "generator") ?? "";
    const compiler = presetCacheVar(presets.configurePresets, chosen, "CMAKE_CXX_COMPILER") ?? "";
    needsMsvcEnv = !generator.startsWith("Visual Studio") && useVsDeveloperEnvironment !== "never"
      && (/(^|[\\/])cl(\.exe)?$/i.test(compiler) || useVsDeveloperEnvironment === "always");
  }
  let msvcEnvMissing = false;
  if (needsMsvcEnv && !msvcDeveloperEnv) {
    msvcEnvMissing = true;
    warnings.push("preset uses MSVC: set LLHF.cpp.msvcDeveloperEnv to vcvars64.bat (or an equivalent .cmd)");
  } else if (needsMsvcEnv && !fs.existsSync(path.resolve(wsPath, paramdToFull(msvcDeveloperEnv, wsPath)))) {
    msvcEnvMissing = true;
    warnings.push(`LLHF.cpp.msvcDeveloperEnv not found: ${msvcDeveloperEnv}`);
  }

  // one file: targets and test names are llhf_<stem> (LLHF's CMakeLists convention)
  const cwd = toWsRelative(sourceDir, wsPath);
  let perFileTestCmd = cmakePath && ctestPath && configurePreset && buildPreset && testPreset 
    && !msvcEnvMissing && [
    { cwd, args: [cmakePath, "--preset", configurePreset],
      onlyIfMissing: outputPath ? `${outputPath}/CMakeCache.txt` : undefined },
    { cwd, args: [cmakePath, "--build", "--preset", buildPreset, "--target", "llhf_${qName}_test"] },
    { cwd, args: [ctestPath, "--preset", testPreset, "-R", "^llhf_${qName}_test\\."] },
  ];
  if (perFileTestCmd && needsMsvcEnv)
    perFileTestCmd = perFileTestCmd.map(step => withMsvcEnv(step, path.resolve(wsPath, paramdToFull(msvcDeveloperEnv, wsPath))));

  return {
    settings: {
      cmakePath,
      ctestPath,
      sourceDir: cwd,
      configurePreset,
      buildPreset,
      testPreset,
      outputPath,
      msvcDeveloperEnv,
      perFileTestCmd,
    },
    found, warnings
  };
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

  context.subscriptions.push(vscode.commands.registerCommand("LLHF.reloadInc", async () => {
    const item = await vscode.window.showQuickPick([
      {label: "Python support and test bootstrap", id: "py"},
      {label: "Java support", id: "java"},
      {label: "C++ support", id: "cpp"},
      {label: "CMakeLists.txt for GoogleTest", id: "cmake"}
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
    const detected = {};
    const subpaths = (await readSettings()).workspaceSubpaths;
    const detectors = {
      py: () => detectPython(folder, workspacePath, subpaths),
      java: () => detectJava(folder, workspacePath, subpaths),
      cpp: () => detectCpp(folder, workspacePath, detected.py?.settings.home),
    };
    let nWarnings = 0;
    for (let [lang, detector] of Object.entries(detectors)) {
      try {
        const { settings, found, warnings } = detected[lang] = await detector();
        found.forEach(line => out.appendLine(`[${lang}] ${line}`));
        warnings.forEach(line => out.appendLine(`[${lang}] warning: ${line}`));
        out.appendLine(`[${lang}] ${JSON.stringify(settings, null, 2)}`);
        nWarnings += warnings.length;
        await LLHF.setInternalBuildSettings(workspacePath, settings, lang);
      } 
      catch (err) {
        nWarnings++;
        out.appendLine(`[${lang}] detection failed: ${err.stack ?? err}`);
      }
    }
    out.show(true);
    vscode.window.showInformationMessage(
      `LLHF: build settings detected for ${Object.keys(detected).join(", ") || "no language"}` +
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

