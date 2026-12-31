# LocalLeetHF build and test setup

## 1. Build setup for a new VS Code workspace

Start with an empty folder and the SDK and test library for each language you want to use. Set up one language at a time. The goal is to run the generated tests in two ways:

| Entry point | Who runs the tests | What must work |
|---|---|---|
| LLHF commands | LLHF invokes the interpreter, compiler and/or test runner with a VS Code command. | Run the test file paired with the active solution or test. Run All should build and run every generated suite in the configured languages. |
| Inlay run buttons in the editor | The language's test extension discovers cases and associates them with source locations. | Open the generated **test** file and run a single case from the gutter or an available CodeLens. The same case should appear in Testing. |

The user owns the SDKs, libraries, build files, presets and tasks. LLHF should supply its support code, generate test files, detect the existing setup and save runnable commands. It should offer any changes to editor paths separately. A terminal command or VS Code task can check the build independently. Neither registers tests with VS Code.

The steps below describe the intended workflow and include manual setup for this checkout. Review [the implementation gaps](#2-current-implementation-gaps) before running LLHF. If you're using the supplied files, skip to [the worked example](#3-worked-example-in-language-examples).

### Step 1. Open the project root and establish the file layout

Open one folder with **File → Open Folder**. Use it as the working directory for every command below. Enable LLHF and the test extensions for your chosen languages in that window. Create `src/`, `test/` and `LLHF-inc/`. Keep build output under `_build/`.

LLHF uses these defaults without creating a settings file on activation. To customize them, merge the relevant keys into the folder's `.vscode/settings.json`. The language extensions' dotted keys go at the top level, alongside the nested `LLHF` object.

```json
{
  "LLHF": {
    "workspaceSubpaths": {
      "src": "src", "test": "test", "inc": "LLHF-inc", "build": "_build"
    },
    "testOptions": { "defaultNumber": 8, "defaultSelection": "FIRST" }
  },
  "testing.gutterEnabled": true
}
```

The installed extension locates its own templates. It uses VS Code global storage for the dataset unless you set `datasetPath` inside `LLHF` to an absolute directory containing `build/active.json`. Generation can download the dataset when there is no usable local snapshot. Building and running existing tests work independently.

Use a single stem, written as `QNNNN_short_title` below. Pad the ID to four digits and use letters, digits and underscores. Reserve the final `_test` suffix for tests. Keep both files directly in their respective folders. For example, pair `src/Q0078_subsets.cpp` with `test/Q0078_subsets_test.cpp`. Use the same convention for `.py` and `.java`. For problem 78 name the solution class `Solution0078`, preserve the problem's method name and supply its imports or headers. The generated test constructs the numbered class.

### Step 2. Add support files and configure each language

Run **LLHF: Add missing support files** once per language. It copies the appropriate [packaged helpers](../templates/LLHF-inc/) into the workspace, creates the test folder and handles the Python bootstrap. The copy steps below are a manual alternative for users with a source checkout. The command preserves existing files. The solution and test should share the same node definitions.

#### Python — unittest

1. Enable Microsoft Python (`ms-python.python`). Run **Python: Select Interpreter** and choose Python 3.10 or newer. Verify that interpreter with `python -c "import sys, unittest; print(sys.executable, sys.version)"`, substituting its actual executable for `python` if needed.
2. For manual setup, copy `LLHFPython/`. Also copy [test/_python_setup.py](test/_python_setup.py) and [test/__init__.py](test/__init__.py) into `test/`. These are the ready-to-use versions for the default layout. The bootstrap adds the source and support directories to the runtime import path and loads the named solution. The files under `LLHF-inc/_python_setup/` are templates with unresolved placeholders.
3. Merge these settings for [Python test discovery](https://code.visualstudio.com/docs/python/testing). Keep the working directory at the workspace root. Analysis paths help the editor resolve imports. The bootstrap handles imports during execution.

```json
{
  "python.analysis.extraPaths": ["src", "LLHF-inc", "test"],
  "python.testing.unittestEnabled": true,
  "python.testing.pytestEnabled": false,
  "python.testing.unittestArgs": ["-v", "-s", "test", "-p", "*_test.py"]
}
```

Generated files are importable modules containing `unittest.TestCase` subclasses with distinct `test_case0`, `test_case1`, … methods. Check all files with `python -m unittest discover -v -s test -p "*_test.py"`. For one file replace the pattern with its exact filename. If you already use pytest, enable only pytest in the selected environment and use `python -m pytest -v test`. It can collect the same unittest classes.

#### Java — unmanaged project with JUnit Jupiter

1. Enable Language Support for Java, Debugger for Java and [Test Runner for Java](https://code.visualstudio.com/docs/java/java-testing). Use **Java: Configure Java Runtime** to select a full JDK 21 or newer for the project. Verify `java -version` and `javac -version`. The language server may need a newer JDK of its own. LLHF checks the default `java.configuration.runtimes` entry first, followed by `java.jdt.ls.java.home`, `JAVA_HOME` and system tools. It uses the selected JDK’s major version for `--release`.
2. For manual setup, copy `LLHFJava/`. Keep `package LLHFJava;` on helpers. Leave solutions and tests in the unnamed package. Use a package-private solution class. The test class and filename must match exactly, e.g. `Q0019_remove_nth_from_end_test` in `Q0019_remove_nth_from_end_test.java`. Use Jupiter `@Test` methods.
3. Point `java.project.referencedLibraries` at the **existing JUnit Platform Console Standalone JAR** using its exact absolute path. Alternatively place one versioned copy under `lib/java/` and use the settings below. The versioned filename lets LLHF identify the launcher. Add any other required JARs to the same list. Wait for Java project import to finish.

```json
{
  "java.project.sourcePaths": ["src", "test", "LLHF-inc"],
  "java.project.referencedLibraries": ["lib/java/*.jar"],
  "java.project.outputPath": "_build/java-ide"
}
```

For a direct check, change `21` to the detected JDK major version and replace `JAR` with the actual JAR path and `QNNNN_short_title` with the stem. Use `;` instead of `:` between paths on Windows. Include any additional dependencies on both classpaths.

```sh
javac --release 21 -encoding UTF-8 -cp "JAR" -sourcepath "src:test:LLHF-inc" -d _build/java src/QNNNN_short_title.java test/QNNNN_short_title_test.java
java -jar "JAR" execute --class-path _build/java --select-class QNNNN_short_title_test --include-engine junit-jupiter --fail-if-no-tests
```

For a suite run, compile all three source roots into a fresh output directory. For this flat layout in Bash or zsh, replace the two filenames in the compiler command with `src/*.java test/*.java LLHF-inc/LLHFJava/*.java`. In PowerShell, collect those paths with `$sources = (Get-ChildItem src,test,LLHF-inc -Recurse -Filter *.java).FullName` and pass `@sources` in place of the two filenames.

In the launcher command replace `--select-class QNNNN_short_title_test` with `--scan-class-path --include-classname='^Q.*_test$'`. The [JUnit Console default scan filter](https://docs.junit.org/5.13.4/user-guide/index.html#running-tests-console-launcher) misses the lowercase suffix. Java's editor runner uses its own project build and test selectors.

#### C++ — CMake, GoogleTest and TestMate

1. Enable CMake Tools and C++ TestMate (`matepek.vscode-catch2-test-adapter`). For manual setup, copy `LLHFCpp/`. Verify `cmake --version`, `ctest --version`, `ninja --version` and a C++20 compiler. The [version 6 presets](https://cmake.org/cmake/help/latest/manual/cmake-presets.7.html) below need CMake 3.25 or later. If the tools are outside PATH, set `cmake.cmakePath` and `cmake.ctestPath` in User settings, use absolute executable paths in tasks and terminal commands, and set `CMAKE_MAKE_PROGRAM` to Ninja's path in the preset.
2. Run **LLHF: Add missing support files** again and select **CMake starter files for GoogleTest**, or copy [CMakeLists.txt](templates/build/CMakeLists.txt) and [CMakePresets.json](templates/build/CMakePresets.json) to the workspace root. The command preserves each existing file. Existing projects can adopt the target conventions below. In the configure preset's `cacheVariables`, set **one** of `LLHF_GTEST_SOURCE_DIR` (GoogleTest source checkout containing its top-level `CMakeLists.txt`) or `GTest_DIR` (installed package directory containing `GTestConfig.cmake`). Use binaries compatible with the selected compiler, architecture and runtime.
3. Edit [CMakePresets.json](templates/build/CMakePresets.json) in the workspace. The starter uses Ninja Multi-Config with configure preset `local` and build and test presets `local-debug`. Select the compiler via the environment or set `CMAKE_CXX_COMPILER` in `cacheVariables`. For MSVC, set it to `cl`, run terminal commands in an x64 developer shell, and set `msvcDeveloperEnv` inside `LLHF.cpp` to the absolute path of `vcvars64.bat` before detection.

The supplied project creates one executable per `test/*_test.cpp`. Each test includes `../src/<stem>.cpp`, so compile only the test translation unit, add `LLHF-inc` as an include root and link `GTest::gtest_main`. Keep the target name `llhf_<stem>_test` and the [GoogleTest discovery](https://cmake.org/cmake/help/latest/module/GoogleTest.html) prefix `llhf_<stem>_test.` including the final dot. LLHF uses both to select one problem.

**Build task.** Add this task to `.vscode/tasks.json`. It assumes VS Code can run CMake and Ninja with the compiler environment loaded. For MSVC, launch VS Code from the developer shell or use a CMake Tools build task configured for that environment.

```json
{
  "version": "2.0.0",
  "tasks": [{
    "label": "C++: build", "type": "process", "command": "cmake",
    "args": ["--build", "--preset", "local-debug"],
    "options": { "cwd": "${workspaceFolder}" }, "problemMatcher": []
  }]
}
```

**Editor discovery.** Merge these settings into `.vscode/settings.json`. [TestMate](https://github.com/matepek/vscode-catch2-test-adapter/blob/master/documents/configuration/test.advancedExecutables.md) needs a built executable to discover tests. Its hook rebuilds before subsequent runs. Use one C++ test provider to avoid duplicate entries. CTest remains available to LLHF and the terminal.

```json
{
  "cmake.ctest.testExplorerIntegrationEnabled": false,
  "testMate.cpp.test.advancedExecutables": [{
    "pattern": "_build/cpp/Debug/llhf_Q*_test",
    "win32": { "pattern": "_build/cpp/Debug/llhf_Q*_test.exe" },
    "exclude": null,
    "runTask": { "before": ["C++: build"] }
  }]
}
```

After creating the first test, configure and build once before refreshing Testing. Repeat configuration after changing tools, presets or library locations. Check the selected executable with `--gtest_list_tests` if TestMate cannot find its cases.

```sh
cmake --preset local
cmake --build --preset local-debug
ctest --preset local-debug -N
ctest --preset local-debug
```

#### Adding third-party libraries

Keep dependencies in the environment or project used by both runners. LLHF saves concrete commands at detection time. Editing a saved metadata field such as `LLHF.java.classpath` alone leaves the command arguments unchanged.

**Python.** Run `.venv/bin/python -m pip install sortedcontainers` on macOS or Linux, or `.venv\Scripts\python.exe -m pip install sortedcontainers` on Windows. For plain pip, substitute the absolute path of the selected non-venv interpreter if it permits package installation. Verify with the same executable and `-c "import sortedcontainers"`. Check that **Python: Select Interpreter** and the first argument of LLHF's saved Python command point to that environment. Repeat Python detection if you switch interpreters. Adding packages to the same interpreter requires no detection.

**Java.** Place the JAR and any required dependency JARs directly in `lib/java/` under the glob above, or list their exact paths in `java.project.referencedLibraries`. Keep one JUnit console version. Wait for the Java extension to refresh the project. Repeat Java detection after adding, removing or renaming JARs. LLHF expands the list into both the compiler and JUnit classpaths. The optional scripts in `language-examples/tools/` maintain separate classpaths. If you use those tasks, update both compile and launch arguments there too.

**C++.** Edit the workspace copy of `CMakeLists.txt`. For example, add `find_package(fmt CONFIG REQUIRED)` before the test loop and replace the link line inside the loop with the following to make fmt available to every test.

```cmake
target_link_libraries("${test_target}" PRIVATE GTest::gtest_main fmt::fmt)
```

If needed, set `fmt_DIR` to the directory containing `fmt-config.cmake` or `fmtConfig.cmake` in the configure preset's `cacheVariables`. Reconfigure and rebuild with the same presets, then refresh TestMate. Repeat LLHF detection only if a saved tool path or preset name changes. Keep the target names stable so LLHF and TestMate continue to find the executables.

### Step 3. Detect, generate and verify both entry points

1. Save the settings. Run **LLHF: Detect build settings for supported languages** and select one or more languages. The active file's language is preselected when supported. Inspect **Output → LLHF** for a nonempty `perFileTestCmd` for each selection. Check the interpreter, JDK and JAR, or CMake/CTest paths and three preset names. If prompted, choose **Overwrite** to replace the listed profiles or cancel to leave all settings unchanged. Correct the owning settings or project files and repeat detection if needed.
2. Save a solution and run **LLHF: Generate test for active file**. Inspect the resulting `test/<stem>_test.<ext>`. Protect hand edits before regenerating. For a setup check without generation, copy a matching solution and test pair from the example below.
3. Run the language's terminal check above. For C++, configure and build before trying the build task or refreshing discovery. Confirm the output names the intended cases. Zero tests, a successful compile alone or only skipped cases leave setup unverified.
4. Run **LLHF: Run test for active file** from either member of the pair. Check the commands and case count in **Output → LLHF**. Then refresh **Testing**, open the test file and run one case using its play button. Save a small change and rerun it to verify that the editor uses the latest code.
5. Check the whole suite independently. Until LLHF implements Run All, use the language's suite command or the Testing view. An assertion failure proves the case ran. Investigate it separately from import, compilation or discovery errors.

If a case is missing from Testing, check the provider's Output log, discovery pattern, classpath or built executable. If listed without a button, check the source location, editor language mode and `testing.gutterEnabled`. For a provider offering textual CodeLens, also check `editor.codeLens`. Inlay hint settings do not control test actions. If a button launches stale code, check the selected interpreter, Java project or C++ build hook. Refresh or reload after external changes on a shared volume.

## 2. Current implementation gaps

The executable behavior comes from [package.json](../package.json), [LLHFExtUI.cjs](../LLHFExtUI.cjs), [LLHFCtrl.js](../LLHFCtrl.js), [DatasetLoader.ts](../DatasetLoader.ts) and [TestGenerator.ts](../TestGenerator.ts). The earlier [design](../DESIGN.md), controller notes and `LLHFGlobals.json` describe different revisions. Editing that globals file has no effect on the extension.

| Area | Current behavior and workaround |
|---|---|
| Activation | LLHF uses the first workspace folder. Open the project root itself. The dataset is loaded on demand. A missing or unusable snapshot requires a network connection for generation. |
| Settings | Detect saves only successfully detected languages. Each profile stores `sdkHome` (the Python executable, JDK bin directory or CMake executable). Overwriting replaces the entire `LLHF.py`, `LLHF.java` or `LLHF.cpp` object, including custom commands. Failures leave the previous profile intact. Repeat detection after changing hosts, tools, roots or presets. |
| Workspace setup | **Add missing support files** copies bundled files only. It does not upgrade existing files, edit language extension settings or install libraries. Merge the editor configuration, presets and tasks manually. The CMake starter works without `llhf-paths.cmake` for the default layout. |
| Generation and naming | Generation writes directly into an existing test directory and replaces an existing same-name file. It normalizes punctuation differently from the runner, which takes the part before the first dot and strips a trailing `_test`. The emitter always expects `SolutionNNNN`. Use the flat names in Step 1. C++ includes `../src/` literally and Java output follows `workspaceSubpaths.build`, so changing `workspaceSubpaths` alone cannot relocate everything. |
| Execution | **Run test for active file** requires a saved `perFileTestCmd`. For a solution it generates a missing test and reuses an existing one. It runs steps in order until one fails. The package omits the unfinished Run All command. There is no setup checker or general CLI runner. Generated CTest commands fail on zero tests. Python discovery can still succeed with zero tests. |
| Detection limits | Python emits unittest even when detection selects pytest. Java requires a recognizable standalone console JAR and assumes an unmanaged, unnamed-package project. C++ reads presets directly from `CMakePresets.json` and `CMakeUserPresets.json`, rejects included preset files and assumes the target naming above. LLHF uses active CMake Tools presets for this folder and asks CMake to list available presets. Each unselected kind must have one compatible choice. |

For troubleshooting, each saved step has a workspace-relative `cwd`, an `args` array starting with the executable, and optionally an `onlyIfMissing` path relative to the workspace. Only `${qName}` is expanded in arguments and the guard path. The active runner executes these arrays directly. Editing a task label, a descriptive profile field such as `release`, or an old placeholder won't change them. C++ skips configuration when its cache exists. Reconfigure explicitly when inputs change.

## 3. Worked example in language-examples

Open **`language-examples/` itself**. After `npm ci` at the extension development root, **Run LLHF Extension** in [launch.json](../.vscode/launch.json) builds the bundle and opens that folder in the development host. The VSIX excludes this nested workspace and ships only the reusable templates, extension bundle and package metadata. The parent window has different settings and tasks. Run the commands here from `language-examples/`.

The [workspace settings](.vscode/settings.json) already contain the folder layout, macOS runner commands, Python discovery and Java project paths. [Recommended extensions](.vscode/extensions.json) and [tasks](.vscode/tasks.json) are separate. Check the absolute dataset override before generating on another machine. The legacy `installPath` field is ignored. Re-detect for that host. Keep the existing support directories and test files.

| Open this solution in `src/` | Open this test in `test/` | Single case to try in the editor |
|---|---|---|
| `Q0543_diameter_of_binary_tree.py` | `Q0543_diameter_of_binary_tree_test.py` | `TestSolution0543.test_case0` |
| `Q0019_remove_nth_from_end.java` | `Q0019_remove_nth_from_end_test.java` | `Q0019_remove_nth_from_end_test.case0` |
| `Q0078_subsets.cpp` | `Q0078_subsets_test.cpp` | `Solution0078Test.case0` |

### Python

Select `/usr/local/bin/python3` on this Mac. The Windows task uses `C:/Python314/python.exe`. The editor's `*test.py` includes both generated files. The task has a redundant positional `test` after its start directory. To keep discovery deterministic, use the following arguments in the task and the same `-s` and `-p` values in the editor.

```sh
/usr/local/bin/python3 -m unittest discover -v -s test -p "*_test.py"
```

### Java

This workspace has `lib/java/junit-platform-console-standalone-1.13.4.jar` (Jupiter 5.13.4). The [shell](tools/java.sh) and [PowerShell](tools/java.ps1) helpers can download that file if missing. To stay offline, supply it first. Both rebuild `_build/java` from scratch using the JDK on PATH. The saved LLHF commands use JDK 25 and `--release 21`, despite the stale `release: 17` field. Redetecting on JDK 25 generates `--release 25`. The PowerShell helper still uses 17, which rejects the pattern switch in `LLHFJava/ArrayUtils.java`. Use 21 there before relying on its build task.

On macOS use the build action followed by an explicit scan. The **Java: discover tests** task calls the helper's unfiltered scan and finds zero generated tests. Use the same scan after a corrected Windows build in PowerShell.

```sh
bash tools/java.sh build
java -jar lib/java/junit-platform-console-standalone-1.13.4.jar execute --class-path _build/java --scan-class-path --include-classname='^Q.*_test$' --include-engine junit-jupiter --fail-if-no-tests
```

### C++

Use the existing [presets](CMakePresets.json) and [folder definitions](llhf-paths.cmake). Verify the GoogleTest checkout and Ninja paths for the chosen host. On Windows the preset pins a user-specific Ninja executable. Adjust `CMAKE_MAKE_PROGRAM` and set `LLHF.cpp.msvcDeveloperEnv` before detection. Both Windows configure presets can match. Select matching configure, build and test presets in CMake Tools before detection. For example, select `cpp`, `cpp-debug` and `cpp-debug` for Windows Ninja. Repeat detection after switching presets.

| Host | Configure | Build and test | Debug executables | GoogleTest checkout |
|---|---|---|---|---|
| macOS, Apple Clang | `cpp-mac` | `cpp-mac-debug` | `_build/cpp-mac/Debug/` | `/Volumes/BOOTCAMP/CCppLib/googletest` |
| Windows, MSVC x64 and Ninja | `cpp` | `cpp-debug` | `_build/cpp/Debug/` | `C:/CCppLib/googletest` |

```sh
cmake --preset cpp-mac
cmake --build --preset cpp-mac-debug
ctest --preset cpp-mac-debug -N
ctest --preset cpp-mac-debug
ctest --preset cpp-mac-debug -R '^llhf_Q0078_subsets_test\.'
```

On Windows substitute the presets in the table. The separate `cpp-vs` fallback uses a different output tree. These test presets ignore zero tests, so inspect the list. The top-level glob excludes the nested `test/__c_export__/` experiment.

**The workspace recommends TestMate but lacks its executable pattern and build hook.** For TestMate buttons, merge this into the example's settings, run the matching build task once and refresh Testing. This uses the existing task labels and excludes stale binaries with older names.

```json
{
  "cmake.ctest.testExplorerIntegrationEnabled": false,
  "testMate.cpp.test.advancedExecutables": [{
    "pattern": "_build/cpp/Debug/llhf_Q*_test.exe",
    "exclude": null,
    "runTask": { "before": ["C++: build"] },
    "darwin": {
      "pattern": "_build/cpp-mac/Debug/llhf_Q*_test",
      "runTask": { "before": ["C++: build (macOS)"] }
    }
  }]
}
```

For clangd, [.clangd](.clangd) looks in `_build/`. Set `cmake.copyCompileCommands` to `${workspaceFolder}/_build/compile_commands.json` in this folder and configure through CMake Tools, or copy the active Ninja build's `compile_commands.json` there manually after switching hosts. This affects editor analysis independently of discovery.

### Verification snapshot

In a clean temporary copy on macOS, the terminal checks ran **16 Python tests**, **32 Java tests** with the explicit filter and **38 C++ tests**. Python and C++ passed. Java passed 30 cases. `Q0151_reverse_words_in_a_string_test` failed `case1` and `case2` on inputs containing nonbreaking spaces. These are assertion failures after successful discovery.

Regenerating the three example pairs from the local snapshot and executing the saved per-file commands passed eight cases per pair. These checks exercised generation and the command lines. Verify the extension host and editor buttons separately using Step 3.
