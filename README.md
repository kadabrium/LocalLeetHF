# LocalLeetHF

Generate tests for LeetCode solutions from the Hugging Face **newfacade/LeetCodeDataset** and run them using your own Python, Java or C++ tools. The extension runs workspace code. Use a trusted project and review the detected commands before running tests.

## Start a project

1. Open a folder in VS Code. Create `src/` and save a solution such as `src/Q0078_subsets.cpp` with class `Solution0078`. Use the same naming convention for `.py` and `.java`.
2. Run **LLHF: Add missing support files** and select the language. This creates the test folder and copies missing helpers. For C++, repeat with **CMake starter files for GoogleTest** to add `CMakeLists.txt` and `CMakePresets.json`. Existing files are preserved.
3. Configure the language's own test provider. For Python, select your interpreter and enable unittest discovery with `-s test -p "*_test.py"`. For Java, use a JDK supporting release 21, add `src`, `test` and `LLHF-inc` to the project's source roots and reference a versioned JUnit Platform Console Standalone JAR. The C++ starter uses CMake 3.25+, Ninja Multi-Config and C++20. Set `LLHF_GTEST_SOURCE_DIR` to a GoogleTest checkout or `GTest_DIR` to the installed package directory in the `local` preset’s `cacheVariables`. Configure with `cmake --preset local` and build with `cmake --build --preset local-debug`. Configure TestMate to discover the built `llhf_Q*_test` executables and rebuild before running.
4. Run **LLHF: Detect build settings for supported languages** and select one or more languages. Review the results in **Output → LLHF**. If a selected language already has settings, choose **Overwrite** to replace its profile, including custom commands, or cancel to leave all settings unchanged.
5. With the solution open, run **LLHF: Generate test for active file**. The first generation downloads the dataset unless a usable local snapshot exists. Regenerating replaces the matching test file.
6. Run **LLHF: Run test for active file** or open the generated test and use the language extension's Run buttons. For C++, configure and build once before refreshing Testing.

## Develop and package

Use Node.js 22 or newer and run `npm ci` at the extension root. **Run LLHF Extension** builds the same entry point as the installer and opens the nested `language-examples/` folder in a separate development host. See `language-examples/BUILD.md` in the source checkout for the full workspace setup.

Run `npm run build` for the JavaScript bundle, `npm test` for the bundled command tests, or `npm run package:vsix` for a local VSIX. The manifest lists the files to ship. Edit the canonical helpers under `templates/`. The nested examples have independent working copies so that template changes can be tested in a fresh project.

The local package uses a development publisher. Set the publisher, repository and project license before Marketplace distribution.
