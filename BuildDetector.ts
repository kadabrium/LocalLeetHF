import * as path from 'node:path';
import * as fs from "node:fs"
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

type Subpaths = {
  build: string;
  src: string;
  test: string;
  inc: string;
};

type TestCmd = Array<{ 
  cwd: string; 
  args: string[]; 
  onlyIfMissing?: string;
}>;

type BaseSettings = {
  // python: python/python3 executable
  // java: folder containing java+javac(usually /bin) 
  // c++: cmake executable
  sdkHome: string; 
  perFileTestCmd: TestCmd;
};

const execFileAsync = promisify(execFile);
const kExeExt = process.platform === "win32" ? ".exe" : "";

const kMinPython = [3, 10]; // 3.10
const kMinJava = 21;

// get terminal output from build tool test runs, eg. java and python -version
async function toolOutput(exe: string, args: string[]=[]) {
  try {
    const { stdout, stderr } = await execFileAsync(exe, args, { timeout: 10000 });
    return (stdout + stderr).trim();
  } catch {
    return undefined;
  }
}

function isExecutable(file: string) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function* pathCandidates(...names: string[]) {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) yield path.resolve(dir, name + kExeExt);
  }
}


// ------- Java -------

type JavaSettings = BaseSettings & {
  version: number;
  outputPath: string;
  junitConsoleJar: string;
  classpath: string[];
};

export type JavaManualOptions = {
  junitConsoleJar: string;
  classpath: Set<string>;
  manualCandidates: string[];
}

async function* javaHomes(manual: JavaManualOptions) {
  for (const candidate of manual.manualCandidates) yield candidate;
  yield process.env.JAVA_HOME;
  // A PATH launcher (notably /usr/bin/javac) can live outside its JDK.
  for (const launcher of new Set(pathCandidates("javac"))) {
    if (!isExecutable(launcher)) continue;
    const output = await toolOutput(launcher, ["-J-XshowSettings:properties", "-version"]);
    yield output?.match(/^\s*java\.home\s*=\s*(.+)$/m)?.[1].trim();
  }
  if (process.platform === "darwin") yield await toolOutput("/usr/libexec/java_home");
}

export async function detectJava(subpaths: Subpaths, warningSink: string[], 
  manual: JavaManualOptions): Promise<JavaSettings|undefined> {
  const tried = new Set<string>();
  for await (const home of javaHomes(manual)) {
    if (!home || tried.has(home)) continue;
    tried.add(home);
    const bin = path.join(home, "bin");
    const javac = path.join(bin, "javac" + kExeExt);
    const java = path.join(bin, "java" + kExeExt);
    if (!isExecutable(javac) || !isExecutable(java)) {
      warningSink.push(`${home} needs both java and javac in bin`);
      continue;
    }
    const match = (await toolOutput(javac, ["-version"]))?.match(/javac (\d+)\b/);
    if (!match) {
      warningSink.push(`Cannot read compiler version from ${javac}`);
      continue;
    }
    const version = Number(match[1]);
    if (version < kMinJava) {
      warningSink.push(`JDK ${version} at ${home} is too old. Minimum: ${kMinJava}`);
      continue;
    }

    const roots = [subpaths.src, subpaths.test, subpaths.inc];
    const outputPath = `${subpaths.build}/java`;
    const libraries = [...new Set([manual.junitConsoleJar, ...manual.classpath])];
    return {
      sdkHome: bin, 
      version, 
      outputPath, 
      junitConsoleJar: manual.junitConsoleJar, 
      classpath: libraries,
      perFileTestCmd: [
        { cwd: ".", args: [javac, "--release", String(version), "-encoding", "UTF-8",
          "-cp", libraries.join(path.delimiter), "-sourcepath", roots.join(path.delimiter),
          "-d", outputPath, `${subpaths.src}/\${qName}.java`, `${subpaths.test}/\${qName}_test.java`] },
        { cwd: ".", args: [java, "-jar", manual.junitConsoleJar, "execute",
          "--class-path", [outputPath, ...libraries].join(path.delimiter), "--select-class", "${qName}_test",
          "--include-engine", "junit-jupiter", "--fail-if-no-tests"] },
      ]
    };
  }
  warningSink.push(`No compatible JDK found. Minimum version: ${kMinJava}`);
}


// ------- Python -------

type PySettings = BaseSettings & { version: string };

export type PyManualOptions = {
  framework: "pytest" | "unittest";
  manualCandidates: string[];
  cwd?: string;
}

function* pythonCandidates(wsPath: string, manual: PyManualOptions) {
  const windows = process.platform === "win32";
  function* inEnvironment(root: string) {
    for (const exe of windows ? ["Scripts/python.exe"] : ["bin/python3", "bin/python"]) {
      yield path.resolve(wsPath, root, exe);
    }
  }
  for (const candidate of manual.manualCandidates) {
    if (!candidate) continue;
    const file = path.resolve(wsPath, candidate);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) yield* inEnvironment(file);
    else if (/[\\/]/.test(candidate)) yield file;
    else yield* pathCandidates(candidate.replace(/\.exe$/i, ""));
  }
  if (process.env.VIRTUAL_ENV) yield* inEnvironment(process.env.VIRTUAL_ENV);
  yield* inEnvironment(".venv");
  // PATH
  yield* windows ? pathCandidates("python", "python3") : pathCandidates("python3", "python");
}

export async function detectPython(wsPath: string, subpaths: Subpaths, warningSink: string[],
  manual: PyManualOptions = { framework: "unittest", manualCandidates: [] }): Promise<PySettings|undefined> {
  // Preserve venv symlinks. Two environments can share the same underlying binary.
  const tried = new Set<string>();
  for (const exe of pythonCandidates(wsPath, manual)) {
    if (tried.has(exe)) continue;
    tried.add(exe);
    if (!isExecutable(exe)) continue;
    const match = (await toolOutput(exe, ["--version"]))?.match(/Python (\d+)\.(\d+)/);
    if (!match) {
      warningSink.push(`Cannot read Python version from ${exe}`);
      continue;
    }
    const major = Number(match[1]), minor = Number(match[2]);
    const version = `${major}.${minor}`;
    if (major < kMinPython[0] || (major === kMinPython[0] && minor < kMinPython[1])) {
      warningSink.push(`Python ${version} at ${exe} is too old. Minimum: ${kMinPython.join(".")}`);
      continue;
    }

    const cwd = manual.cwd ?? ".";
    const testDir = path.relative(
      path.resolve(wsPath, cwd),
      path.resolve(wsPath, subpaths.test)
    ) || "."; // . if in test
    return {
      sdkHome: exe, version,
      perFileTestCmd: [{
        cwd,
        args: manual.framework === "pytest"
          ? [exe, "-m", "pytest", "-v", path.join(testDir, "${qName}_test.py")]
          : [exe, "-m", "unittest", "discover", "-v", "-s", testDir, "-p", "${qName}_test.py"],
      }]
    };
  }
  warningSink.push(`No compatible Python found. Minimum version: ${kMinPython.join(".")}`);
}


// ------- C++ -------

type CppSettings = BaseSettings & {
  outputPath?: string;
  ctestPath: string;
  sourceDir: string;
  configurePreset: string;
  buildPreset: string;
  testPreset: string;
  msvcDeveloperEnv?: string;
};

export type CppManualOptions = Partial<Omit<CppSettings, "perFileTestCmd"|"outputPath">> & {
  pythonInterpreter?: string;
};

type Preset = {
  name: string;
  inherits?: string | string[];
  configurePreset?: string;
  binaryDir?: string;
  generator?: string;
  cacheVariables?: Record<string, unknown>;
};

function inherited(list: Preset[], preset: Preset, get: (p: Preset) => unknown): unknown {
  const value = get(preset);
  if (value !== undefined) return value;
  for (const name of [preset.inherits ?? []].flat()) {
    const parent = list.find(p => p.name === name);
    if (!parent) continue;
    const result = inherited(list, parent, get);
    if (result !== undefined) return result;
  }
}

// CMake validates inheritance and evaluates host conditions without configuring the project.
async function selectPresets(cmake: string, cwd: string, options: CppManualOptions) {

  const presets = { 
    configurePresets: [] as Preset[], 
    buildPresets: [] as Preset[], 
    testPresets: [] as Preset[] };
  for (const name of ["CMakePresets.json", "CMakeUserPresets.json"]) {
    const file = path.join(cwd, name);
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (data.include?.length) throw new Error(`${name}: included preset files are unsupported`);

    for (const key of Object.keys(presets) as (keyof typeof presets)[]) {
      presets[key].push(...(data[key] ?? []));
    }
  }

  async function pick(kind: "configure"|"build" |"test", configure?: string) {
    const list = presets[`${kind}Presets`];
    const requested = options[`${kind}Preset`];

    const { stdout } = await execFileAsync(cmake, [`--list-presets=${kind}`], { cwd, timeout: 10000 });
    const names = new Set(Array.from(stdout.matchAll(/^\s*"([^"]+)"/gm), m => m[1]));
    const matches = list.filter(p => names.has(p.name) 
      && (!requested || requested === p.name)
      && (!configure || inherited(list, p, item => item.configurePreset) === configure));

    if (matches.length !== 1) {
      throw new Error(
        `Expected one compatible ${kind} preset, found ${matches.length}. Check ${kind}Preset (${requested || [...names].join(", ")}).`);
    }
    return matches[0];
  }

  const configure = await pick("configure");
  const build = await pick("build", configure.name);
  const test = await pick("test", configure.name);
  return { configure, build, test, 
    list: presets.configurePresets 
  };

}

export async function detectCpp(wsPath: string, warningSink: string[],
  manual: CppManualOptions = {}): Promise<CppSettings|undefined> {

  // CMakeLists and CTest
  const source = path.resolve(wsPath, manual.sourceDir ?? ".");
  const sourceDir = path.relative(wsPath, source) || ".";
  if (!fs.existsSync(path.join(source, "CMakeLists.txt"))) {
    warningSink.push(`Missing CMakeLists.txt in ${source}`);
    return;
  }

  const dirs = [process.env.VIRTUAL_ENV, path.resolve(wsPath, ".venv")]
    .filter((dir): dir is string => !!dir)
    .map(dir => path.resolve(dir, process.platform === "win32" ? "Scripts" : "bin"));
  if (manual.pythonInterpreter) {
    const bin = path.dirname(manual.pythonInterpreter);
    dirs.unshift(bin, path.join(bin, "Scripts"));
  }

  async function tool(name: string, manual?: string, sibling?: string) {
    const configured = manual?.replace(/\.exe$/i, "");
    const candidates = manual && configured !== name
      ? (/[\\/]/.test(manual) ? [path.resolve(wsPath, manual)] : [...pathCandidates(configured!)])
      : [
      ...(sibling ? [path.join(sibling, name + kExeExt)] : []),
      ...pathCandidates(name), ...dirs.map(dir => path.join(dir, name + kExeExt))
    ];
    for (const file of new Set(candidates)) {
      if (!isExecutable(file)) continue;
      const match = (await toolOutput(file, ["--version"]))?.match(/version (\d+)\.(\d+)/);
      if (match && (+match[1] > 3 || (+match[1] === 3 && +match[2] >= 25))) return file;
    }
    warningSink.push(`No compatible ${name} 3.25+ found${manual ? " at " + manual : ""}`);
  }

  const sdkHome = await tool("cmake", manual.sdkHome);
  if (!sdkHome) return;
  const ctestPath = await tool("ctest", manual.ctestPath, path.dirname(sdkHome));
  if (!ctestPath) return;

  // CMakePresets
  try {
    const { configure, build, test, list } = await selectPresets(sdkHome, source, manual);
    const binary = inherited(list, configure, p => p.binaryDir);
    let outputPath: string | undefined;
    if (typeof binary === "string") {
      const dir = binary.replaceAll("${sourceDir}", source).replaceAll("${presetName}", configure.name);
      // For other macros let CMake resolve the directory and configure on every run.
      if (!dir.includes("$")) outputPath = path.relative(wsPath, path.resolve(source, dir)) || ".";
    }

    const perFileTestCmd: TestCmd = [
      { cwd: sourceDir, args: [sdkHome, "--preset", configure.name],
        onlyIfMissing: outputPath && path.join(outputPath, "CMakeCache.txt") },
      { cwd: sourceDir, args: [sdkHome, "--build", "--preset", build.name, "--target", "llhf_${qName}_test"] },
      { cwd: sourceDir, args: [ctestPath, "--preset", test.name, "--no-tests=error", "-R", "^llhf_${qName}_test\\."] }
    ];

    const { msvcDeveloperEnv } = manual;
    if (process.platform === "win32") {
      const generator = String(inherited(list, configure, p => p.generator));
      const compiler = inherited(list, configure, p => p.cacheVariables?.CMAKE_CXX_COMPILER);
      const exe = compiler && typeof compiler === "object" && "value" in compiler ? compiler.value : compiler;
      if (!generator.startsWith("Visual Studio") && /(^|[\\/])cl(\.exe)?$/i.test(String(exe))
          && !msvcDeveloperEnv && !process.env.VSCMD_VER) {
        throw new Error("Set msvcDeveloperEnv to vcvars64.bat or use a VS developer shell");
      }
      if (msvcDeveloperEnv) {
        const script = path.resolve(wsPath, msvcDeveloperEnv);
        if (!fs.statSync(script).isFile()) throw new Error(`Invalid MSVC environment script: ${script}`);
        for (const step of perFileTestCmd) {
          const command = step.args.map(arg => `"${arg}"`).join(" ");
          step.args = ["cmd.exe", "/d", "/s", "/c", `"call "${script}" && ${command}"`];
        }
      }
    }

    return { sdkHome, ctestPath, sourceDir, outputPath, 
      configurePreset: configure.name,
      buildPreset: build.name, 
      testPreset: test.name, 
      msvcDeveloperEnv, 
      perFileTestCmd 
    };

  } catch (error) {
    warningSink.push(error instanceof Error ? error.message : String(error));
  }
}
