import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatasetLoader, kDefaultDownloadOptions } from "./DatasetLoader.ts";
import { setWarningSink as m_setWarning, logWarning as m_log, parseQuestion } from "./InputParser.ts";
import { getBySolnFile } from "./SolnFileParser.js";
import {generateTests} from "./TestGenerator.ts";
import { existsSync } from "node:fs";
import { parse as parse, printParseErrorCode, modify, applyEdits } from "jsonc-parser";
//import { existsSync, writeFileSync } from "node:fs";



export function setWarningSink(output) {
  m_setWarning(output);
}
export function logWarning(warning) {
  m_log(warning);
}


export const langs = new Set(["py", "java", "cpp"]);
export const langIncPaths = {py: "LLHFPython", java: "LLHFJava", cpp: "LLHFCpp"};

// ---------- Settings ----------
export const kSettingsSubpath = path.join(".vscode", "settings.json");

// Resolve machine-specific installation and storage locations in the host.
export const defaultSettings = {
  downloadOptions: kDefaultDownloadOptions,
  testOptions: { defaultNumber: 8, defaultSelection: "FIRST" },
  workspaceSubpaths: { inc: "LLHF-inc", src: "src", test: "test", build: "_build" }
};

export async function loadSettings(wsPath)/*AllWsSettings*/ {
  let allWsSettingsText;
  try {
    allWsSettingsText = await readFile(path.join(wsPath, kSettingsSubpath), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    allWsSettingsText = "{}";
  }
  const errors = [];
  const settings = parse(allWsSettingsText, errors, { allowTrailingComma: true, disallowComments: false });
  if (errors.length)
    throw new Error(`settings.json: ${errors.map(e => `${printParseErrorCode(e.error)} at ${e.offset}`).join(", ")}`);
  // text can be modified in place 
  return { parsed: settings ?? {}, raw: allWsSettingsText };
}

// Templates belong to the installed extension. Workspace copies may be edited.
export async function installTemplates(templateRoot, wsPath, subpaths, choice) {
  const created = [];
  const writeMissing = async (file, contents) => {
    await mkdir(path.dirname(file), {recursive: true});
    try {
      await writeFile(file, contents, {flag: "wx"});
      created.push(path.relative(wsPath, file));
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  };

  if (choice === "cmake") {
    await writeMissing(path.join(wsPath, "CMakeLists.txt"),
      await readFile(path.join(templateRoot, "build", "CMakeLists.txt")));
    return created;
  }
  if (!langs.has(choice)) throw new Error("Unsupported language");
  const packageName = langIncPaths[choice];
  const source = path.join(templateRoot, "LLHF-inc", packageName);
  const workspaceDir = subpath => {
    const folder = path.resolve(wsPath, subpath);
    const relative = path.relative(wsPath, folder);
    if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
      throw new Error("LLHF support files must stay inside the workspace.");
    }
    return folder;
  };
  const inc = workspaceDir(subpaths.inc);
  const test = workspaceDir(subpaths.test);
  await mkdir(test, {recursive: true});
  for (const file of await readdir(source, {withFileTypes: true})) {
    if (file.isFile()) {
      await writeMissing(path.join(inc, packageName, file.name), await readFile(path.join(source, file.name)));
    }
  }
  if (choice === "py") {
    const setup = path.join(templateRoot, "LLHF-inc", "_python_setup");
    const relative = dir => JSON.stringify(path.relative(test, dir).split(path.sep).join("/") || ".");
    const loader = (await readFile(path.join(setup, "_python_setup.py"), "utf8"))
      .replace('"{src}"', () => relative(path.join(wsPath, subpaths.src)))
      .replace('"{inc}"', () => relative(inc));
    await writeMissing(path.join(test, "_python_setup.py"), loader);
    await writeMissing(path.join(test, "__init__.py"), await readFile(path.join(setup, "__init__.py")));
  }
  return created;
}

// internal settings (save ui-detected build settings under settings.LLHF.[lang])
export async function setInternalBuildSettings(wsPath, settings, lang) {
  if (!langs.has(lang)) {logWarning("Error detecting build settings: Unsupported language"); return;}
  const {raw} = await loadSettings(wsPath);
  const edits = modify(raw, ["LLHF", lang], settings, {
    formattingOptions: {insertSpaces: true, tabSize: 2}
  });
  const settingsFile = path.join(wsPath, kSettingsSubpath);
  await mkdir(path.dirname(settingsFile), {recursive: true});
  await writeFile(settingsFile, applyEdits(raw, edits), "utf8");

}

// CMakeLists.txt include()s this from the CMake project dir
export const kCmakePathsFile = "llhf-paths.cmake";

// add inc paths to ws-general settings in settings.json, for tasks
// (run curr file, run all)
export async function setWsBuildSettings(wsPath, langs) {
  //logWarning()
  const {parsed: allWsSettings, raw: allWsSettingsText} = await loadSettings(wsPath);
  const llhf = {...defaultSettings, ...allWsSettings.LLHF};
  const llhfWsPaths = [llhf.workspaceSubpaths.inc, llhf.workspaceSubpaths.src, llhf.workspaceSubpaths.test];

  // add src/inc paths to ws general lang settings
  for (let lang of langs) {
    switch (lang) {
      case "py":
        if (!llhf.py || Object.keys(llhf.py).length == 0) {
          // currently no unittest settings depend on build
          logWarning("No build detected for python, using default project paths for unittest");
         // continue;
        }
        let extraPaths = allWsSettings["python.analysis.extraPaths"]?? [];
        for (let subpath of llhfWsPaths) {
          if (!extraPaths.includes(subpath)) {
            extraPaths.push(subpath);
          } 
        }
        applyEdits(allWsSettingsText, modify(allWsSettingsText, ["python.analysis.extraPaths"], 
            JSON.stringify(extraPaths),{ allowTrailingComma: true, disallowComments: false }));

        if (!allWsSettings["python.testing.pytestEnabled"]) { //unittest args
          applyEdits(allWsSettingsText, modify(allWsSettingsText, ["python.testing.unittestEnabled"], 
            JSON.stringify(true), { allowTrailingComma: true, disallowComments: false }));
          let uTArgs = allWsSettings["python.testing.unittestArgs"] ?? [];
          if (!uTArgs.includes("-v") && !uTArgs.includes("--verbose")) uTArgs.push("-v");
          // check if short and long forms of -s and -p args already exist
          // skip if they are also in that exact order, warning otherwise
          const hasOpt = (args, short, long) => args.some((a) => a.startsWith("--")? 
          (a.length > 2 && long.startsWith(a.split("=")[0])) : new RegExp(`^-[fvq]*${short}`).test(a));
          for (const [short, long] of [["s", "--start-directory"], ["p", "--pattern"]]) {
            if (hasOpt(uTArgs, short, long)) logWarning(`python.testing.unittestArgs already sets -${short}; `+
                `Detected values are appended and take precedence`);
          }
          let args = ["-s", `\${workspaceFolder}/${llhf.workspaceSubpaths.test}`, "-p", "*test.py"];
          for (let i = 0; i < args.length; i++) {
            if (uTArgs.length < 4 || (uTArgs.length >= 4 && args[i] != uTArgs[uTArgs.length-4+i])) {
              for (let arg of args) uTArgs.push(arg);
              break;
            }
          }
          applyEdits(allWsSettingsText, modify(allWsSettingsText, ["python.testing.unittestArgs"], 
            JSON.stringify(uTArgs), { allowTrailingComma: true, disallowComments: false }));
        }
        //else pytest
        await writeFile(path.join(wsPath, kSettingsSubpath), allWsSettingsText, "utf8");
        break;
      case "java": 
        if (!llhf.java || Object.keys(llhf.java).length == 0) {
          logWarning("No build detected for java, using default project paths");
        }
        let jWsPaths = allWsSettings["java.project.sourcePaths"]?? [];
        for (let subpath of llhfWsPaths) {
          if (!jWsPaths.includes(subpath)) {
            jWsPaths.push(subpath);
          } 
        }
        applyEdits(allWsSettingsText, modify(allWsSettingsText, ["java.project.sourcePaths"], 
            JSON.stringify(jWsPaths),{ allowTrailingComma: true, disallowComments: false }));

        let jLibPaths = allWsSettings["java.project.referencedLibraries"]?? [];
        if (llhf.java.junitConsoleJar && !jLibPaths.includes(llhf.java.junitConsoleJar)) {
          jLibPaths.push(llhf.java.junitConsoleJar);
          applyEdits(allWsSettingsText, modify(allWsSettingsText, ["java.project.referencedLibraries"], 
            JSON.stringify(jLibPaths),{ allowTrailingComma: true, disallowComments: false }));
        }
        await writeFile(path.join(wsPath, kSettingsSubpath), allWsSettingsText, "utf8");
        break;
      case "cpp": { 
        if (!llhf.cpp || Object.keys(llhf.cpp).length == 0) {
          logWarning("No build detected for c++, using default project paths");
        }
        // folders as CMake variables, so CMake Tools' configure and LLHF's runner see the same ones;
        // relative to the cmake file, so the dual-OS drive needs no per-OS copy
        const cmakeDir = path.resolve(wsPath, llhf.cpp?.sourceDir ?? ".");
        const rel = (sub) => path.relative(cmakeDir, path.resolve(wsPath, sub)).split(path.sep).join("/") || ".";
        const { src, test, inc } = llhf.workspaceSubpaths;
        const cmakeText = "# generated by LLHF from LLHF.workspaceSubpaths: edit there if needed, not this file\n"
          + Object.entries({ SRC: src, TEST: test, INC: inc })
              .map(([name, sub]) => `set(LLHF_${name}_DIR "\${CMAKE_CURRENT_LIST_DIR}/${rel(sub)}")\n`).join("");
        // rewrite only on change: any write makes CMake re-configure
        const cmakePathsFile = path.join(cmakeDir, kCmakePathsFile);
        if (!existsSync(cmakePathsFile) || await readFile(cmakePathsFile, "utf8") !== cmakeText)
          await writeFile(cmakePathsFile, cmakeText, "utf8");
        break;
      }
      default:
        logWarning("Error writing workspace language settings: Unsupported language")
    }

  }
}



// ---------- DatasetLoader ----------

export async function initLoader(wsPath, datasetPath, options) {
  const loader = new DatasetLoader(path.join(wsPath, kSettingsSubpath), datasetPath, options);
  if (await loader.getLocalDatabaseStatus() !== "READY") await loader.ensureAvailable();
  return loader;
}

export async function loadVersionNumber(loader, version) {
  await loader.updateDataset(version);
  await loader.ensureAvailable(version);
}

export async function loadLatest(loader) {
  await loadVersionNumber(loader);
}

// move and copy dataset here


// ---------- Test ----------

export async function getTestByNumber(qid, testPath, lang, 
                                      numCases, selection, loader) {
  if (!langs.has(lang)) {logWarning("Error generating test: Unsupported language"); return;}
  const rawQues = await loader.getById(parseInt(qid));
  const parsed = parseQuestion(rawQues, numCases, selection);

  const snake_slug = rawQues.taskId.split("-").join("_");
  await generateTests(parsed, lang, 
    "Q" + parsed.qid + "_" + snake_slug + "." + lang, 
    testPath);

}

export async function getTestForActiveFile(solnPath, testPath, lang, 
                                          numCases, selection, loader)/* testFilePath */{
  if (!langs.has(lang)) {logWarning("Error generating test: Unsupported language"); return;}
  const ques = await getBySolnFile(solnPath, numCases, selection, loader);
  return await generateTests(ques, lang, path.basename(solnPath), testPath);

}

/*export async function runTestForFile(testPath) {
  
}

export async function runAllTests(wsPath) {
  
}*/


// Design notes: Settings
// v1 scope, from setting up language-examples for Windows and macOS on one shared drive
// (C:/AJSArtefacts == /Volumes/BOOTCAMP/AJSArtefacts). Names follow BUILD.md.
//
// Build settings should enable: "LLHF: Run All Tests" (extension command and CLI subcommand)
// which builds and runs every test in workspaceSubpaths.test, and the same for a single file or language.
// LLHF reads the workspace's existing build setup and never generates or owns one (beyond the path
// glue in setWsBuildSettings); per-test Run/Debug buttons stay with the language extensions.
//
// --- where things live ---
//   what               where                                              written by
//   LLHF settings      <workspace>/.vscode/settings.json, LLHF.* keys     user or setDefaultSettings
//   build settings     same file, LLHF.py / LLHF.java / LLHF.cpp          LLHF: Detect Build (extension)
//   editor path glue   same file, python.* / java.project.* keys;         setWsBuildSettings
//                      <cmake sourceDir>/llhf-paths.cmake
//   setting defaults   package.json contributes.configuration             shipped
//   global dataset     <globalsDir>/dataset                               DatasetLoader
//   support templates  <packageDir>/templates/LLHF-inc                    shipped
//   machine paths      other extensions' User settings,                   user
//                      CMakeUserPresets.json
// One settings file. The general LLHF.* keys are workspace-relative or plain values and safe to commit.
// LLHF.<lang> is a detected cache: it holds this machine's absolute tool paths, so on the dual-OS drive
// each OS's Detect Build overwrites the other's (per-OS variants are set by hand for now).
// LLHFGlobals.json and LLHFWorkspace.json are retired.
//
// --- hosts ---
// Core modules never import vscode. Each entry point builds a host object and passes it to the core:
//   host field  extension (LLHFExtUI.cjs)               CLI (LLHFCli.js)
//   globalsDir  context.globalStorageUri.fsPath         <VS Code user dir>/globalStorage/<publisher>.<name>,
//                                                       computed per OS; --globals-dir overrides
//   packageDir  context.extensionUri.fsPath             directory of import.meta.url
//   workspace   workspaceFolders[0]                     --workspace, else cwd
//   settings    getConfiguration("LLHF")                .vscode/settings.json LLHF.* (JSONC) over the
//                                                       package.json defaults
//   tools       detection rule below                    PATH / env, plus CLI flags
//   log         output channel                          stderr
// globalsDir and packageDir are recomputed on every run and never written into settings. packageDir is
// replaced on every update and may be read-only: templates only. Log the extension's globalsDir once
// at activation so the CLI's computed path can be checked against it (profiles may change it).
//
// --- boot sequence ---
// Boot is cheap and identical in both hosts: no prompts, downloads, tool probes or file writes.
// 1. Build the host.
// 2. Resolve settings into one object with absolute paths. Pure function; the extension re-runs it on
//    onDidChangeConfiguration.
// 3. Register commands (extension) or dispatch argv (CLI). Boot ends here.

// Each command then ensures only what it needs, once per session:
// 4. Workspace: copy templates/LLHF-inc to workspaceSubpaths.inc when missing. When its .llhf-version is older
//    than the extension's, offer a refresh instead of overwriting edits.
// 5. Dataset: when datasetDir is empty, download with progress (extension: withProgress, cancellable;
//    CLI: stderr), then build DatasetLoader(datasetDir, downloadOptions) and cache it. Both hosts may
//    use the global copy at once: download under a lock file, and switch build/active.json by
//    temp-write + rename.
// 6. Run tests: read LLHF.<lang>.perFileTestCmd; when missing, run Detect Build (extension) or the
//    CLI's fallback detection (below) for that language first.
// Writes: setDefaultSettings, Detect Build (LLHF.<lang>, via setInternalBuildSettings) and
// setWsBuildSettings (other extensions' path keys, llhf-paths.cmake), all into the workspace.
//
// --- settings ---
// LLHF.workspaceSubpaths   { src: "src", test: "test", inc: "LLHF-inc", build: "_build" }; the single
//                          source of truth for folders. inc is always inside the workspace, since
//                          the build tools need it there. Outputs go per language (_build/java,
//                          _build/cpp, _build/cpp-mac) so switching OS never reuses the other's build
// Support template root    resolved from context.extensionUri on each activation
// LLHF.datasetPath         dataset folder; LLHF.workspaceDataset true when it is inside the workspace
// LLHF.downloadOptions     maxDownloadSize, maxRowSize, timeoutLimit, retryLimit
// LLHF.testOptions         defaultNumber / defaultSelection: 8 / "FIRST"
// LLHF.cpp.msvcDeveloperEnv  vcvars64.bat or equivalent .cmd; set by hand (not detected yet)
//
// --- build settings: LLHF.<lang> (written by Detect Build) ---
// Every language has perFileTestCmd: steps { cwd, args, onlyIfMissing? }, run in order with
// child_process.execFile (executable + args array; no tasks, no shell, no per-OS scripts), stopping at
// the first failure. A step with onlyIfMissing is skipped when that path exists. Placeholders:
// ${testFile} ${testStem} ${solnFile} ${testClass}. Python's run-all is ${testFile} = "*test.py".
// The other fields are what the command was built from, kept for logging and Check Build Setup:
//   py    home (interpreter; also where cpp looks for pip's cmake)
//   java  jdkHome, junitConsoleJar, release (17), classpath, outputPath (_build/java)
//   cpp   cmakePath, ctestPath, sourceDir, configurePreset, buildPreset, testPreset, outputPath
//         (preset binaryDir), msvcDeveloperEnv
// Folders are not stored per language: java's -sourcepath and cpp's dirs come from workspaceSubpaths.
//
// --- build settings: detection ---
// Detection rule: take each value from its owner's settings or project files, else PATH/env.
// python  interpreter: Python extension API (environments.getActiveEnvironmentPath),
//         python.defaultInterpreterPath, then python3/python on PATH; check the version is >= 3.10
//         (macOS /usr/bin/python3 is Apple's 3.9). unittest discover -s <test> -p ${testFile}, or pytest
//         when python.testing.pytestEnabled, in python.testing.cwd.
// java    JDK: java.jdt.ls.java.home, default entry of java.configuration.runtimes, JAVA_HOME,
//         /usr/libexec/java_home (macOS), then PATH; must contain javac, not just java. classpath from
//         java.project.referencedLibraries (globs, ${workspaceFolder} expanded); the
//         junit-platform-console-standalone jar must be on it (no jar: report, don't download).
//         javac --release 17 -sourcepath src:test:inc -d _build/java <solution> <test>, then the
//         console jar with --select-class ${testClass}. Warn when java.project.sourcePaths lacks an
//         LLHF folder, since the editor's test buttons need it.
// cpp     cmake/ctest: cmake.cmakePath / cmake.ctestPath, else PATH, else pip's beside the Python
//         interpreter. Presets from CMakePresets.json + CMakeUserPresets.json: cmake.default*Preset,
//         else the one preset per kind whose condition passes ("cpp" vs "cpp-mac"). Steps: cmake
//         --preset (only when binaryDir has no CMakeCache.txt), cmake --build --target llhf_${testStem},
//         ctest -R ^llhf_${testStem}\. Compiler, generator, ninja and GoogleTest all come from the
//         presets; their machine paths belong in CMakeUserPresets.json. A non-VS generator with cl on
//         Windows wraps every step in cmd /c "call <msvcDeveloperEnv> && ..."; without it, no command.
// Log cwd and resolved tool paths, stream the output, and summarise pass/fail per language.
//
// --- detection in CLI mode ---
// The CLI has no vscode API, so these are not visible to it:
//   - the Python extension's selected interpreter (kept in extension state, not in any settings file)
//   - User-scope settings: java.configuration.runtimes is machine scope and can only live there;
//     java.jdt.ls.java.home, python.defaultInterpreterPath, cmake.cmakePath usually do. Readable as a
//     file (<VS Code user dir>/User/settings.json, same per-OS dir as globalsDir), except under a
//     non-default profile (User/profiles/<id>/settings.json) or a remote host
//   - other extensions' setting defaults (getConfiguration fills them in): the CLI hardcodes the few
//     used (referencedLibraries ["lib/**/*.jar"], python.testing.cwd = workspace)
//   - workspace.findFiles: use fs.globSync (files.exclude is not applied)
// Everything else comes from workspace settings, project files, PATH/env and tool --version, the same in
// both hosts. CLI order: saved LLHF.<lang> (Detect Build already ran in the editor) > --python /
// --java-home / --cmake flags > its own detection: workspace settings, then User settings.json, then
// PATH/env. msvcDeveloperEnv is manual in both hosts (vswhere could find it in both later).
//
// --- LLHF: Check Build Setup ---
// Resolve every runner and run one boilerplate test per language that includes every support file
// together; report tool versions and paths, and name the setting or file to fix. This would have caught:
//   ArrayUtils.h and TreeUtils.h both defining splitInput (any tree + array question fails to compile)
//   Apple clang 14 rejecting static_assert(false) in a discarded if constexpr, and its libc++
//   lacking floating-point std::from_chars (vecDeserialize<double>)
//
// --- editor integration (workspace setup documented in BUILD.md, not LLHF settings) ---
// - setWsBuildSettings adds workspaceSubpaths to python.analysis.extraPaths, python.testing.unittestArgs
//   (-s/-p appended, last one wins in the adapter's argparse), java.project.sourcePaths and
//   referencedLibraries (console jar), and writes llhf-paths.cmake (LLHF_SRC/TEST/INC_DIR, relative to
//   itself) for CMakeLists.txt to include(). Run it after Detect Build: it reads LLHF.cpp.sourceDir.
// - Test buttons rebuild only through a hook: TestMate advancedExecutables runTask.before (per OS via
//   its darwin/win32 override, with the .exe/no-.exe pattern), or CMake Tools' cmake.buildBeforeRun.
//   Enable one test provider for C++ (cmake.ctest.testExplorerIntegrationEnabled false with TestMate).
// - tasks.json: osx/windows overrides only cover command/args/options, and "type": "cmake" tasks ignore
//   an osx "preset" override, so C++ needs a separately labelled task per OS.
// - clangd: cmake.copyCompileCommands -> _build/compile_commands.json and .clangd
//   CompilationDatabase: _build, so it follows whichever OS configured last.
//
// --- environment caveats ---
// - VS Code does not watch files on /Volumes or network shares, so it misses externally written
//   .vscode/*.json and test files. After writing them, refresh the Testing view or offer Reload Window
//   rather than relying on watchers.
// - .vscode is read only from the opened folder. Warn when the solution's project root (src/,
//   CMakePresets.json) is not the workspace folder, since its tasks and test settings won't apply.
//
// --- out of v1 ---
// Generating build files (presets, tasks, CMakeLists), Maven/Gradle layouts, installing SDKs or
// libraries, downloading JUnit, the Visual Studio/MSBuild fallback preset, cpptools as the language
// service, remote hosts beyond path checks, custom node types.
