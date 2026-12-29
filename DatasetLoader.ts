import { createReadStream, createWriteStream, readFileSync, write } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile, rename, rm, stat, cp } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import { parse, printParseErrorCode } from "jsonc-parser";
// DatasetLoader 
// Owns dataset acquisition, validation, local storage, and question lookup; returns
// HFQuestionData to the resolver/parser downstream generating test source files.


// ----- Question properties -----

// Raw case io in text before deserialization or parsing
// May be an unquoted string or an error message; interpretation in InputParser
export type RawTestCase = {
  input: string;
  output: string;
}

export interface HFQuestionData {
  readonly questionId: number; 
  readonly taskId: string; // task_id is the LeetCode slug; preserve its spelling
  readonly starterCode: string;
  readonly entryPoint: string; // Preserve e.g. "Solution().twoSum"; never execute it
  inputOutput: RawTestCase[]; // mutable, filter corrupt cases in InputParser
  readonly test: string; // Full Python checker text; absent becomes an empty string
  readonly questionDesc: string;
  readonly source: {
    readonly revision: string; // Specific immutable commit
    readonly split: "train" | "test";
    readonly file: string;
    readonly line: number; // One-based JSONL line for diagnostics
  };
}

// Small resolver record kept in index.json so candidate lists never load all question bodies. 
export type QuestionSummary = {
  questionId: number;
  taskId: string;
  methodName?: string; // Missing when entry_point is not a recognized single-method form.
}


// ----- Local database properties -----

// Dataset version metadata incl provenance/count/hash fields
export type DatasetManifest = {
  revision: string; // requested revision or default branch/tag
  commit: string; // resolved immutable commit
  schemaVersion: number; // current loader schema version
  importedAt: string; // timestamp of import completion
  questionCount: number; // total across both splits
  minQuestionId: number;
  maxQuestionId: number;
  sourceFiles: { // map of filenames-jsonldata
    readonly [file: string]: SourceJsonlData;
  };
};

// single jsonl file metadata
type SourceJsonlData = {
  path: string;
  split: "train" | "test";
  size: number;
  sha256?: string;

}// discovered at the pinned commit

type DownloadedSource = SourceJsonlData & {
  localPath: string; // Absolute verified file path under dataset/src/<commit>.
  sha256: string; // Observed content digest, even when upstream supplied none.
};

type LocalErrorCode = "INVALID_ID" | "NOT_FOUND" | "CACHE_MISSING" | "CACHE_CORRUPT" | "NOT_IMPLEMENTED" |
 "SCHEMA_MISMATCH" | "DUPLICATE_ID_OR_SLUG" | "IMPORT_BUSY" |
  "CANCELLED" | "IO";

class LocalLoaderError extends Error {
  code: LocalErrorCode;
  cause?: unknown;
  file?: string;
  line?: number;
  questionId?: number;

  constructor(code: LocalErrorCode, message: string, cause?: unknown, 
    file?: string, line?: number, questionId?: number) {
    super(message);
    this.code = code;
    this.cause = cause;
    this.file = file;
    this.line = line;
    this.questionId = questionId;
  }
}

// ----- Global settings and helpers ----

// Optional workspace overrides
type GlobalsConfig = {
  datasetLocalPath?: string;
  downloadOptions?: Partial<DownloadOptions>;
};

// valid 1-object json 
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// unexpected external error types
function hasCode(error: unknown, code: string): boolean {
  return isRecord(error) && error.code === code;
}

// load download settings from vscode/settings.json
// Missing/empty settings use defaults; malformed settings are reported

function readLoaderSettings(settingsPath: string): GlobalsConfig {
  try {
    const text: string = readFileSync(settingsPath, 'utf8');
    const llhfSettings: unknown = parse(text, undefined, { allowTrailingComma: true, disallowComments: false })?.LLHF;
    
    if (llhfSettings === undefined) return {};
    if (!isRecord(llhfSettings) ||
        (llhfSettings.datasetPath !== undefined && typeof llhfSettings.datasetPath !== 'string') 
        || (llhfSettings.downloadOptions !== undefined && !isRecord(llhfSettings.downloadOptions))) {
      throw new Error('Expected datasetLocalPath and downloadOptions settings.');
    }

    return {datasetLocalPath: llhfSettings.datasetPath, downloadOptions: llhfSettings.downloadOptions};

  } 
  catch (error) {
    if (hasCode(error, 'ENOENT')) return {};
    else throw new LocalLoaderError('IO', `Cannot read settings at ${settingsPath}`, error);
  }
}


// ----- Sources and downloader -----

const kHFAPIURL = "https://huggingface.co/api/datasets/newfacade/LeetCodeDataset";
const kHFDownloadURL = "https://huggingface.co/datasets/newfacade/LeetCodeDataset";
const kSchemaVersion = 1;



export type DownloadOptions = {
  maxDownloadSize: number; // Bytes per source file
  maxRowSize: number; // Bytes per JSONL row
  timeoutLimit: number; // Milliseconds
  retryLimit: number; // Retries after the first attempt; zero is allowed

}

export const kDefaultDownloadOptions: DownloadOptions = {
  maxDownloadSize: 256 * 1024 * 1024,
  maxRowSize: 8 * 1024 * 1024,
  timeoutLimit: 30_000,
  retryLimit: 3
};

type DownloadErrorCode = "NETWORK" | "FORMAT_MISMATCH" | "REVISION_NOT_FOUND";
class SourceDownloadError extends Error {
  readonly code: DownloadErrorCode;
  readonly retryable: boolean;

  constructor(code: DownloadErrorCode, message: string, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

class HFSourceDownloader {
  private readonly options: DownloadOptions;

  constructor(options: DownloadOptions=kDefaultDownloadOptions) {
    this.options = options;
  }
  
  // Resolve a branch/tag to an immutable repository commit as SHA
  // use that commit for every request so upstream changes cannot mix the two splits.
  async resolveRevision(revision?: string, signal?: AbortSignal): Promise<string> {
    const requestedRev: string = revision?.trim() ?? 'main';
    if (!requestedRev) throw new SourceDownloadError('REVISION_NOT_FOUND', "Revision cannot be empty.");
    signal?.throwIfAborted();
    
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const detectTimeout = setTimeout(() => controller.abort(
      new SourceDownloadError('NETWORK', "Online dataset connection error: timeout.")), 
      this.options.timeoutLimit
    );

    try {
      // request hub dataset_info API
      // https://huggingface.co/docs/huggingface_hub/en/package_reference/hf_api#huggingface_hub.HfApi.dataset_info
      const response = await fetch(`${kHFAPIURL}/revision/${encodeURIComponent(requestedRev)}`, {
        signal: controller.signal, 
        headers: { Accept: 'application/json' }
      });

      if (!response.ok) {
        await response.body?.cancel();
        throw new SourceDownloadError(response.status == 404? 'REVISION_NOT_FOUND' : 'NETWORK',
          `Online dataset connection error: HTTP ${response.status}.`);
      }

      const info: unknown = await response.json();
      if (!isRecord(info) || typeof info.sha !== 'string' || !/^[a-f0-9]{40}$/i.test(info.sha)) {
        throw new SourceDownloadError('NETWORK', "Online dataset returned invalid commit SHA.");
      }

      return info.sha.toLowerCase();
    } 
    catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (controller.signal.aborted) throw controller.signal.reason;
      throw new SourceDownloadError('NETWORK', `Cannot resolve dataset revision ${requestedRev}: ${
        error instanceof Error ? error.message : String(error)}`);
    } 
    finally {
      clearTimeout(detectTimeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  
  // Inspect the repository file listing at the commit and select the known train/test
  // JSONL files; reject missing splits or unsupported layouts
  async listRawSource(commit: string, signal?: AbortSignal): Promise<SourceJsonlData[]> {
    this.validateSha(commit);
    return this.withRequest(async requestSignal => {
      const firstPage = new URL(`${kHFAPIURL}/tree/${commit}`);
      let nextPage: string|undefined = firstPage.href;

      const seen = new Set<string>();
      const filesMap = new Map<string, SourceJsonlData>();
      while (nextPage) {
        if (seen.has(nextPage) || seen.size >= 100) {
          throw new SourceDownloadError("FORMAT_MISMATCH", 'Invalid or excessive file-list pagination.');
        }

        seen.add(nextPage);
        const pageResp = await fetch(nextPage, {
          signal: requestSignal, 
          headers: { Accept: 'application/json' }
        });
        await this.checkResponse(pageResp);

        const pageEntries: unknown[] = await pageResp.json();

        if (!Array.isArray(pageEntries)) {
          throw new SourceDownloadError("FORMAT_MISMATCH", 'Online dataset file listing unavailable.');
        }

        for (const entry of pageEntries) {
          if (!isRecord(entry) || entry.type !== 'file') continue;
          const split = entry.path === 'LeetCodeDataset-train.jsonl' ? 'train'
            : entry.path === 'LeetCodeDataset-test.jsonl' ? 'test' : undefined;

          if (!split) continue;
          if (typeof entry.size !== 'number' || entry.size < 0) {
            throw new SourceDownloadError("FORMAT_MISMATCH", `Invalid file size for ${entry.path}.`);
          }
          // HF's LFS content SHA-256 is lfs.oid; top-level oid is a Git blob ID.
          // https://github.com/huggingface/huggingface_hub/blob/main/src/huggingface_hub/hf_api.py
          const digest = isRecord(entry.lfs) ? entry.lfs.oid : undefined;
          if (digest !== undefined && (typeof digest !== 'string' || !/^[a-f0-9]{64}$/i.test(digest))) {
            throw new SourceDownloadError('NETWORK', `Invalid LFS checksum for ${entry.path}.`);
          }
          if (filesMap.has(split)) throw new SourceDownloadError("FORMAT_MISMATCH", `Duplicate ${split} source file.`);

          filesMap.set(split, {
            path: entry.path as string, 
            split: split, 
            size: entry.size,
            sha256: digest?.toLowerCase() 
          });
        }

        const nextLink: string|undefined = pageResp
          .headers.get('link')?.split(',')
          .find((link: string) => /\brel="?next"?/.test(link));
        const target: string|undefined = nextLink?.match(/<([^>]+)>/)?.[1];

        nextPage = undefined;
        if (target) {
          const next: URL = new URL(target, firstPage);
          if (next.origin !== firstPage.origin || next.pathname !== firstPage.pathname) {
            throw new SourceDownloadError("FORMAT_MISMATCH", 'File-list pagination changed repository or revision.');
          }
          nextPage = next.href;
        }

      }
      const train = filesMap.get('train');
      const test = filesMap.get('test');
      if (!train || !test) {
        throw new SourceDownloadError('REVISION_NOT_FOUND', 'Online dataset is missing a required split.');
      }
      return [train, test];
    }, signal);
  }

  // Stream the pinned Hub resolve URL into staging while hashing and reporting progress
  // save to /dataset/src/{commitSHA}
  async downloadRawSource(file: SourceJsonlData, commit: string, destination: string, signal?: AbortSignal)
    : Promise<{ bytes: number; sha256: string }> {
    this.validateSha(commit);
    signal?.throwIfAborted();

    // possible file format errors
    if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > this.options.maxDownloadSize ||
        !file.path || file.path.includes('\\') || file.path.split('/').some(part => !part || part === '.' || part === '..') ||
        (file.sha256 !== undefined && !/^[a-f0-9]{64}$/i.test(file.sha256))) {
      throw new SourceDownloadError("FORMAT_MISMATCH", 'Invalid source metadata or source exceeds maximum size limit.');
    }

    const localPath = path.resolve(destination);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.withRequest(async requestSignal => {
          const temporaryPath = `${localPath}.${randomUUID()}.part`;
          try {
            await mkdir(path.dirname(localPath), { recursive: true });
            const encodedPath = file.path.split('/').map(part => encodeURIComponent(part)).join('/');
            // File resolve URLs use /datasets/, while repository metadata uses /api/datasets.
            const response = await fetch(`${kHFDownloadURL}/resolve/${commit}/${encodedPath}`, {
              signal: requestSignal, headers: { Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' }
            });
            await this.checkResponse(response);
            if (!response.body) throw new SourceDownloadError('NETWORK', 'Online dataset returned no body.');
            // Retry only transient failures with capped backoff and fresh temporary files;
            // do not mistake a Git blob ID or ETag for a SHA-256 integrity checksum.
            let bytes = 0;
            const hash = createHash('sha256');
            const limit = this.options.maxDownloadSize;
            const measure = new Transform({
              transform(chunk: Buffer, _encoding, callback) {
                bytes += chunk.length;
                if (bytes > limit) {
                  callback(new SourceDownloadError("FORMAT_MISMATCH", 'Current file exceeds maximum size limit.'));
                  return;
                }
                hash.update(chunk);
                callback(null, chunk);
              }
            });

            // Await completion/closure and honor backpressure; pipeline destroys streams on any failure.
            await pipeline(Readable.fromWeb(response.body as unknown as NodeReadableStream), measure,
              createWriteStream(temporaryPath, { flags: 'wx' }), { signal: requestSignal });
            const sha256 = hash.digest('hex');
            if (bytes !== file.size) {
              throw new SourceDownloadError("FORMAT_MISMATCH", `Downloaded size ${bytes} differs from advertised size ${file.size}.`);
            }
            if (file.sha256 && file.sha256.toLowerCase() !== sha256) {
              throw new SourceDownloadError("FORMAT_MISMATCH", 'Downloaded file SHA-256 does not match.');
            }
            requestSignal.throwIfAborted();

            await rename(temporaryPath, localPath);
            return { bytes, sha256 };
          } 
          finally {
            // Delete only this attempt's temporary file; an existing destination survives failed downloads.
            await rm(temporaryPath, { force: true });
          }
        }, signal);
      } 
      catch (error) {
        signal?.throwIfAborted();
        if (!(error instanceof SourceDownloadError) || !error.retryable || attempt >= this.options.retryLimit) throw error;
        await delay(Math.min(250 * 2 ** attempt, 5_000), undefined, { signal });
      }
    }
  }

  private validateSha(commit: string): void {
    if (!/^[a-f0-9]{40}$/i.test(commit)) {
      throw new SourceDownloadError('REVISION_NOT_FOUND', 'Expected a resolved immutable commit SHA.');
    }
  }

  
  private async checkResponse(response: Response): Promise<void> {
    if (response.ok) return;
    await response.body?.cancel();
    // Classify HTTP failures so deterministic metadata/integrity failures and 404s are never retried.
    throw new SourceDownloadError(response.status === 404 ? 'REVISION_NOT_FOUND' : 'NETWORK',
      `Online dataset connection error: HTTP ${response.status}.`,
      response.status === 408 || response.status === 429 || response.status >= 500);
  }


  // Link caller cancellation and a per-attempt timeout, always removing timers/listeners afterward.
  private async withRequest<T>(work: (requestSignal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(
      new SourceDownloadError('NETWORK', 'Online dataset connection error: timeout.', true)), this.options.timeoutLimit);
    try {
      return await work(controller.signal);
    } 
    catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (controller.signal.aborted) throw controller.signal.reason;
      if (error instanceof SourceDownloadError || error instanceof LocalLoaderError) throw error;
      if (['EACCES', 'EPERM', 'ENOSPC', 'ENOENT', 'ENOTDIR', 'EISDIR', 'EEXIST', 'EMFILE', 'EIO', 'EROFS']
          .some(code => hasCode(error, code))) {
        throw new LocalLoaderError('IO', 'Cannot write the downloaded dataset file.', error);
      }
      throw new SourceDownloadError('NETWORK', error instanceof Error ? error.message : String(error),
        !(error instanceof SyntaxError));
    } 
    finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

}


// ----- Local database manager + proposed public API  -----

// Downloaded data are 2 jsonl files (train, test) each having one question 
// per line. Download at once, split into single question files and then read 
// a file on each request.

// Contents of /dataset:
//   src/<commit>/                        -> verified train/test JSONL files
//   build/
//       /active.json                    -> { schemaVersion, snapshotName }
//       /snapshots/<commit>-v<schema>-<id>/
//                        manifest.json  ->  revision, commit, schemaVersion,
//                                           source files/splits/bytes/SHA-256,
//                                           importedAt, questionCount, min/max ID
//                         index.json    ->  id-filename,
//                                           slug-filename,
//                                           methodName-filename[]
//                   questions/<qid>.json -> split jsonl into individual
//                                           HFQuestionData files
//        /staging-<unique-import-id>/    -> inprogress processing snapshot, 
//                                           same content before moving to /snapshot


export type LocalDBStatus = "READY" | "MISSING" | "INCOMPATIBLE";

type ImportReport = {
  manifest: DatasetManifest;
  warnings: string[]; 
}

// wrapper of id-filename, slug-filename and method-filename maps 
type QuestionMaps = {
  byId: { // serialize as decimal ID strings
    [questionId: number]: string;
  };
  byTaskId: {
    [taskId: string]: string;
  };
  byMethod: {
    [methodName: string]: string[];
  };
}

type Snapshot = {
  readonly directory: string;
  readonly manifest: DatasetManifest;
  readonly index: QuestionMaps;

}

export class DatasetLoader {
  private downloader: HFSourceDownloader;
  private currSnapshot: Snapshot|undefined; // 
  private initQueue: Promise<unknown> = Promise.resolve();

  datasetLocalPath: string; 
  currLocalVersion: DatasetManifest|undefined; // latest manifest.json
  downloadOptions: DownloadOptions;

  constructor(settingsPath: string, datasetRawLocalPath?: string, options?: DownloadOptions) {
    const config: GlobalsConfig = readLoaderSettings(settingsPath);

    const configuredPath: string = config.datasetLocalPath ?? "./dataset";
    if (!(datasetRawLocalPath?? configuredPath).trim()) {
      throw new LocalLoaderError("IO", "Dataset storage path cannot be empty.");
    }
    // Resolve settings with precedence args > workspace settings > defaults
    this.datasetLocalPath = (datasetRawLocalPath === undefined)?
      path.resolve(path.dirname(settingsPath), configuredPath)
      : path.resolve(datasetRawLocalPath);

    this.downloadOptions = { 
      ...kDefaultDownloadOptions, 
      ...config.downloadOptions, 
      ...options 
    };
    for (const [name, value] of Object.entries(this.downloadOptions)) {
      if (!Number.isSafeInteger(value) || value < (name == "retryLimit" ? 0 : 1)) {
        throw new LocalLoaderError("IO", `Invalid download option ${name}: ${value}`);
      }
    }

    this.currLocalVersion = undefined;
    this.downloader = new HFSourceDownloader(this.downloadOptions);
  }

  // Inspect local metadata/index in currActiveSnapshot
  async getLocalDatabaseStatus(): Promise<LocalDBStatus> {
    try {
      const snapshot: Snapshot|undefined = await this.currActiveSnapshot(); // validation errors thrown here
      if (snapshot != undefined) {
        this.currSnapshot = snapshot;
        this.currLocalVersion = snapshot?.manifest;
        return "READY";
      }
      else return "MISSING";
    } 
    catch (error) {
      if (error instanceof LocalLoaderError 
          && (error.code == "CACHE_CORRUPT" || error.code === 'SCHEMA_MISMATCH')) {
        this.currSnapshot = undefined;
        this.currLocalVersion = undefined;
        return "INCOMPATIBLE";
      }
      else throw error;
    }
  }

  // validate local dataset and version, fetches latest when none is usable
  // Callers await here before lookups; lookups perform local I/O only
  // and raise CACHE_MISSING if initialization has not established a snapshot
  async ensureAvailable(revision?: string, signal?: AbortSignal): Promise<DatasetManifest> {
     // explicit version request goes through updateDataset so branch/tag requests are resolved
    if (revision != undefined) { 
      return (await this.updateDataset(revision, signal)).manifest; 
    }

    // default local version
    return this.serializeInitialization(async () => {
      signal?.throwIfAborted();
      //if (await this.getLocalDatabaseStatus() == "READY") return this.currLocalVersion!;
      // if none, fetch default new version
     // else 
        return (await this.loadRequestedRevision()).manifest;
    });
  }

  // Serialized entry point wrapper for initialization/update (of DatasetManifest/ImportReport)
  // failures do not prevent later retries.
  private serializeInitialization<T>(work: () => Promise<T>): Promise<T> {
    const result = this.initQueue.then(work);

    this.initQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  // Explicit update checking the requested revision (latest main), even if local data exists
  // Reuse a compatible snapshot if it already has that commit; otherwise hand off to import/publication.
  async updateDataset(revision?: string, signal?: AbortSignal): Promise<ImportReport> {
    return this.serializeInitialization(() => this.loadRequestedRevision(revision, signal));
  }

  // Resolve once and pass the same commit to the import boundary; an unavailable explicit version fails.
  private async loadRequestedRevision(revision?: string, signal?: AbortSignal): Promise<ImportReport> {
    signal?.throwIfAborted();

    await this.getLocalDatabaseStatus();
    const commit: string = await this.downloader.resolveRevision(revision, signal);

    // break if req is the same as curr version
    if (this.currSnapshot?.manifest.commit === commit) {
      return { manifest: this.currSnapshot.manifest, 
        warnings: [] };
    }

    // list and download jsonl
    const fileList = await this.downloader.listRawSource(commit, signal);
    const targetCommitDir = path.join(this.datasetLocalPath, 'src', commit);
    const sources: DownloadedSource[] = [];

    for (const file of fileList) {
      signal?.throwIfAborted();
      const singleFilePath = path.join(targetCommitDir, file.path);
      const downloaded = await this.downloader.downloadRawSource(file, commit, singleFilePath, signal);
      // data of downloaded jsonl
      sources.push({ ...file, 
        size: downloaded.bytes, 
        sha256: downloaded.sha256, 
        localPath: singleFilePath });
    }
    signal?.throwIfAborted();

    // process downloaded src into snapshot with buildSnapshot
    // into /staging-{commit} (reused single folder)
    const targetBuildDir = path.join(this.datasetLocalPath, 'build');
    await mkdir(targetBuildDir, { recursive: true });
    const stagingDir = await mkdtemp(path.join(targetBuildDir, 'staging-'));
    try {
      const staged: Snapshot = await this.buildSnapshot(commit, sources, stagingDir, signal);
      const snapshot: Snapshot = {
        ...staged,
        manifest: {
          ...staged.manifest, revision: revision?.trim() ?? 'main',
          sourceFiles: Object.fromEntries(
            sources.map(source => [source.path, {
            path: source.path, split: source.split, size: source.size, sha256: source.sha256
          }])
        )
        }
      };
      signal?.throwIfAborted();

      // publication of build into /snapshots/<commit>-v<schema>-<uuid>
      // must complete before currLocalVersion updates
      await this.publishSnapshot(snapshot);
      const published: Snapshot|undefined = await this.currActiveSnapshot();
      if (!published || published.manifest.commit !== commit) {
        throw new LocalLoaderError('CACHE_CORRUPT', "Published dataset could not be reopened.");
      }
      this.currSnapshot = published;
      this.currLocalVersion = published.manifest;
      return { manifest: published.manifest, warnings: [] };
    } 
    finally {
      // clean staging directory created by this initialization; verified raw files remain in src.
      if (path.dirname(stagingDir) !== targetBuildDir 
        || !path.basename(stagingDir).startsWith('staging-')) {
        throw new LocalLoaderError('IO', 'Refusing to remove a staging directory outside dataset/build.');
      }
      await rm(stagingDir, { recursive: true, force: true });
    }
  }

  // Load the snapshot directory selected by active.json's snapshotName.
  private async currActiveSnapshot(): Promise<Snapshot|undefined> {
    const activePath: string = path.join(this.datasetLocalPath, 'build', 'active.json');

    let active: unknown;
    try { active = JSON.parse(await readFile(activePath, 'utf8')); }
    catch (error) {
      if (hasCode(error, 'ENOENT')) return undefined;
      else if (error instanceof SyntaxError || hasCode(error, 'ENOTDIR')) {
        throw new LocalLoaderError('CACHE_CORRUPT', 'Invalid active.json.', error);
      }
      else throw new LocalLoaderError('IO', `Cannot read ${activePath}`, error);
    }

    // validate schema, safe relative paths, commit identity, and index consistency
    // distinguish missing from corrupt storage.
    if (!isRecord(active) || typeof active.snapshotName !== 'string' 
      || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(active.snapshotName)) {
      throw new LocalLoaderError('CACHE_CORRUPT', 'Invalid snapshot path in active.json.');
    }
    if (active.schemaVersion !== kSchemaVersion) {
      throw new LocalLoaderError('SCHEMA_MISMATCH', "The saved dataset storage format is incompatible.");
    }

    const directory = path.join(this.datasetLocalPath, 'build', 'snapshots', active.snapshotName);
    try {
      const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
      const index = JSON.parse(await readFile(path.join(directory, 'index.json'), 'utf8'));

      if (!isRecord(manifest) || manifest.schemaVersion !== kSchemaVersion) {
        throw new LocalLoaderError('SCHEMA_MISMATCH', "The saved dataset manifest is incompatible.");
      } 
      
      // example possible corruption cases
      if (typeof manifest.revision !== 'string' || !manifest.revision ||
          typeof manifest.commit !== 'string' || !/^[a-f0-9]{40}$/i.test(manifest.commit) ||
          typeof manifest.importedAt !== 'string' || !Number.isFinite(Date.parse(manifest.importedAt)) ||
          !Number.isSafeInteger(manifest.questionCount) || (manifest.questionCount as number) <= 0 ||
          !Number.isSafeInteger(manifest.minQuestionId) || (manifest.minQuestionId as number) <= 0 ||
          !Number.isSafeInteger(manifest.maxQuestionId) ||
          (manifest.maxQuestionId as number) < (manifest.minQuestionId as number) ||
          !isRecord(manifest.sourceFiles) || !isRecord(index) ||
          !isRecord(index.byId) || !isRecord(index.byTaskId) || !isRecord(index.byMethod) ||
          Object.keys(index.byId).length !== manifest.questionCount) {
        throw new LocalLoaderError('CACHE_CORRUPT', "Invalid dataset manifest or index.");
      }

      const splits = new Set(Object.values(manifest.sourceFiles)
        .map(file => isRecord(file) ? file.split : undefined));
      if (!splits.has('train') || !splits.has('test') ||
          !(await stat(path.join(directory, 'questions'))).isDirectory()) {
        throw new LocalLoaderError('CACHE_CORRUPT', 'Saved dataset is missing a split or questions directory.');
      }

      return { 
        directory, 
        manifest: manifest as DatasetManifest, 
        index: index as QuestionMaps };
    } 
    catch (error) {
      if (error instanceof LocalLoaderError) throw error;
      else if (error instanceof SyntaxError || hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) {
        throw new LocalLoaderError('CACHE_CORRUPT', 'Saved dataset files are missing or malformed.', error);
      }
      else throw new LocalLoaderError('IO', `Cannot open dataset snapshot ${directory}`, error);
    }
  }

  // write questions/index to staging "dataset/build/staging-{unique-import-id}", 
  // add filenames to maps, then return a complete processed snapshot of counts 
  // and source provenance.
  private async buildSnapshot(commit: string, sources: readonly DownloadedSource[], stagingDir: string,
    signal?: AbortSignal): Promise<Snapshot> {
    const stagingCommitDir = path.join(stagingDir + commit);
    await mkdir(stagingCommitDir, { recursive: true });
    // construct and write manifest
    const manifest: DatasetManifest = {
      revision: commit, 
      commit: commit,
      schemaVersion: kSchemaVersion,
      importedAt: new Date().toISOString(),
      questionCount: 0, 
      minQuestionId: Number.MAX_SAFE_INTEGER,
      maxQuestionId: 0,
      sourceFiles: Object.fromEntries(
        sources.map(source => [{
          path: source.path, 
          bytes: source.size,
          sha256: source.sha256,
        }]))
    };

    const indexMaps: QuestionMaps = {byId: {}, byTaskId: {}, byMethod: {}};
    const questionsDir = path.join(stagingCommitDir, 'questions');
    await mkdir(questionsDir, { recursive: true });
    for (const jsonl of sources) {
      signal?.throwIfAborted();
      for await (const {rowContent, lineNo} of this.readJsonl(jsonl.localPath, signal)) {
        const question: HFQuestionData|undefined = this.normalizeQuestion(rowContent, 
          {revision: commit, split: jsonl.split, file: jsonl.path, line: lineNo});
        if (!question) continue;

        // write single question file, add filename to maps
        this.addToIndex(indexMaps, question);
        manifest.questionCount++;
        manifest.minQuestionId = Math.min(manifest.minQuestionId, question.questionId);
        manifest.maxQuestionId = Math.max(manifest.maxQuestionId, question.questionId);
        await writeFile(
          path.join(questionsDir, `${question.questionId}.json`), 
          JSON.stringify(question) + "\n", 'utf8');
      }
    }
    // write manifest and index map files
    await writeFile(
      path.join(stagingCommitDir, 'manifest.json'), 
      JSON.stringify(manifest, null, 2), 'utf8');
    await writeFile(
      path.join(stagingCommitDir, 'index.json'), 
      JSON.stringify(indexMaps, null, 2), 'utf8');
    return {directory: stagingCommitDir, manifest: manifest, index: indexMaps};

  }

  // Use exclusive file creation with an ownership token to serialize writers across
  // extension windows, releasing only our lock in finally and rechecking state after acquisition.
  // Handle stale locks only when the local owner's death can be established;
  // bounded contention otherwise returns IMPORT_BUSY rather than racing another import.
  private async withImportLock<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {

    throw new LocalLoaderError('NOT_IMPLEMENTED', 'TODO: Deferred until UI resolves');
  }

  // Copy files from finished staging directory to /build/snapshots/<unique-name>
  private async publishSnapshot(staged: Snapshot): Promise<void> {
    if (!/^[a-f0-9]{40}$/i.test(staged.manifest.commit) || staged.manifest.schemaVersion !== kSchemaVersion) {
      throw new LocalLoaderError('SCHEMA_MISMATCH', 'Cannot publish an invalid commit or incompatible snapshot.');
    }
    // Format: <full HF commit SHA>-v<local schema version>-<UUID>.
    // The UUID lets separate builds of the same revision coexist without overwriting readers' files.
    const snapshotName = `${staged.manifest.commit}-v${staged.manifest.schemaVersion}-${randomUUID()}`;
    const buildDirectory = path.join(this.datasetLocalPath, 'build');
    const snapshotsDirectory = path.join(buildDirectory, 'snapshots');
    const buildCommitDir = path.join(snapshotsDirectory, snapshotName);
    await mkdir(snapshotsDirectory, { recursive: true });
    await mkdir(buildCommitDir);
    await cp(staged.directory, buildCommitDir, { recursive: true });
    // Include any revision/provenance changes made after staging was built.
    await writeFile(path.join(buildCommitDir, 'manifest.json'), JSON.stringify(staged.manifest, null, 2), 'utf8');

    // atomically replace dataset/build/active.json via a temporary sibling file
    const activePath = path.join(buildDirectory, 'active.json');
    const temporaryPath = `${activePath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, JSON.stringify({
        schemaVersion: staged.manifest.schemaVersion, snapshotName
      }, null, 2), { encoding: 'utf8', flag: 'wx' });
      await rename(temporaryPath, activePath);
    } 
    finally {
      await rm(temporaryPath, { force: true });
    }
  }

  // Return yield UTF-8 JSONL with a byte-bounded line buffer, supporting CRLF, an initial
  private async * readJsonl(path: string, signal?: AbortSignal): AsyncIterable<{ rowContent: unknown; lineNo: number }> {
    let lineNo = 0;
    const fileStream = createReadStream(path, { encoding: 'utf8' });
    const rl = createInterface({input: fileStream, crlfDelay: Infinity});
    try {
      for await (const line of rl) {
        signal?.throwIfAborted();
        lineNo++;
        if (!line.trim()) continue; 
        if (line.length > this.downloadOptions.maxRowSize) {
          throw new LocalLoaderError("SCHEMA_MISMATCH", `Line ${lineNo} exceeds maximum row size.`);
        }
      
        let rowContent: unknown;
        try { rowContent = JSON.parse(line); }
        catch (error) {
          throw new LocalLoaderError("SCHEMA_MISMATCH", `Line ${lineNo} format error`, error);
        }
        yield {rowContent, lineNo};
      }
    } 
    finally {
      rl.close();
      fileStream.close();
    }

  }

  private normalizeQuestion(rowContent: unknown, source: HFQuestionData["source"]): HFQuestionData|undefined {
    const questionId = (isRecord(rowContent) && rowContent.question_id);
    const taskId = (isRecord(rowContent) && rowContent.task_id);
    const entryPoint = (isRecord(rowContent) && rowContent.entry_point);
    const starterCode = (isRecord(rowContent) && rowContent.starter_code);
    const inputOutput = (isRecord(rowContent) && rowContent.input_output);
    const test = (isRecord(rowContent) && rowContent.test);
    const questionDesc = (isRecord(rowContent) && rowContent.problem_description);

    if (typeof questionId === 'string' && /^[1-9][0-9]*$/.test(questionId)) {
      return undefined;
    } 
    if (!Number.isSafeInteger(questionId) || Number(questionId) <= 0) {
      return undefined; 
    }
    if (!Array.isArray(inputOutput) || inputOutput.some(io => !isRecord(io) || typeof io.input !== 'string' || typeof io.output !== 'string')) {
     // throw new LocalLoaderError("SCHEMA_MISMATCH", "Missing or invalid input_output.");
     return undefined;
    }
    for (let prop of [taskId, entryPoint, starterCode, test, questionDesc]) {
      if (!prop || typeof prop !== 'string' || !prop.trim()) {
        //throw new LocalLoaderError("SCHEMA_MISMATCH", "Missing or invalid starter_code.");
        return undefined;
      }
    }

    const question: HFQuestionData = {
      questionId: questionId as number,
      taskId: taskId as string,
      entryPoint: entryPoint as string,
      starterCode: starterCode as string,
      inputOutput: inputOutput,
      test: test as string,
      questionDesc: questionDesc as string,
      source: source
    };    
    return question;
  }

  extractMethodName(entryPoint: string): string|undefined {
    // after "Solution()."
    const match = entryPoint.match(/^\s*Solution\(\)\.([a-zA-Z_][a-zA-Z0-9_]*)\s*$/);
    if (match) return match[1];
    return undefined;
  }

  // Add the ID summary and unique slug mapping, rejecting duplicates across both
  // splits; append method matches without treating a shared method name as an error.
  private addToIndex(index: QuestionMaps, question: HFQuestionData): void {
    index.byId[question.questionId] = `${question.questionId}.json`;
    index.byTaskId[question.taskId] = `${question.questionId}.json`

    const methodName = this.extractMethodName(question.entryPoint);
    if (methodName) {
      if (!index.byMethod[methodName]) index.byMethod[methodName] = [];
      index.byMethod[methodName].push(`${question.questionId}.json`);
    }
  }
  
  // read question from file given filename (idnum.json)
  private async readQuestion(qFileName: string): Promise<HFQuestionData> {
    if(!this.currSnapshot) throw new LocalLoaderError("CACHE_MISSING", "No dataset mapping is available");
    const qFilePath = path.join(this.currSnapshot.directory, 'questions', `${qFileName}`);
    try { 
      let question: HFQuestionData = Object.assign({}, JSON.parse(await readFile(qFilePath, 'utf8'))); 
      if (!isRecord(question) || !question.source || !isRecord(question.source)) {
        throw new LocalLoaderError('CACHE_CORRUPT', `Indexed question file ${qFilePath} has invalid content.`);
      }
      return question as HFQuestionData;
    }

    catch (error) {
      if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) {
        throw new LocalLoaderError('CACHE_CORRUPT', `Indexed question file ${qFilePath} is missing.`, error);
      }
      else if (error instanceof SyntaxError) {
        throw new LocalLoaderError('CACHE_CORRUPT', `Indexed question file ${qFilePath} is malformed.`, error);
      }
      else throw new LocalLoaderError('IO', `Cannot read indexed question file ${qFilePath}.`, error);
    }
  }
   
  // get index to filename maps from memory or file
  async getIndexMaps(): Promise<QuestionMaps|undefined> {
    let indexMaps = this.currSnapshot?.index;
    if (!indexMaps) {
      // load from index.json if not already cached, throw if still missing
      const snapshot = await this.currActiveSnapshot();
      if (!snapshot) throw new LocalLoaderError('CACHE_MISSING', 'No dataset snapshot is available.');
      this.currSnapshot = snapshot;
      indexMaps = this.currSnapshot.index;
    }
    return indexMaps;

  }

  async getById(questionId: number): Promise<HFQuestionData|undefined> {
    if(!Number.isSafeInteger(questionId)) throw new LocalLoaderError("INVALID_ID", "Invalid question number");
    const indexMaps = await this.getIndexMaps();
    if (!indexMaps) throw new LocalLoaderError("CACHE_MISSING", "No dataset mapping is available");

    const qFileName = indexMaps.byId[questionId];
    if (!qFileName) return undefined;
    
    return this.readQuestion(qFileName);
  }

  // Match a trimmed exact slug through bySlug, then read the indexed question;
  // return undefined for no match and leave filename/URL heuristics to the resolver.
  async getBySlug(slug: string): Promise<HFQuestionData|undefined> {
    if(!slug.trim()) throw new LocalLoaderError("INVALID_ID", "Empty question name");
    const indexMaps = await this.getIndexMaps();
    if (!indexMaps) throw new LocalLoaderError("CACHE_MISSING", "No dataset mapping is available");

    const qFileName = indexMaps.byTaskId[slug];
    if (!qFileName) return undefined;
    
    return this.readQuestion(qFileName);
  }

  // Return all exact case-sensitive matches from byMethod, ordered by question ID;
  // an empty or ambiguous result is resolved by the caller's UI.
  async findByMethod(methodName: string): Promise<readonly QuestionSummary[]> {
    const indexMaps = await this.getIndexMaps();
    if (!indexMaps) throw new LocalLoaderError("CACHE_MISSING", "No dataset mapping is available");
    const qFileNames = indexMaps.byMethod[methodName] ?? [];
    const summaries = [];
    for (const file of qFileNames) {
      const question = await this.readQuestion(file);
      summaries.push({questionId: question.questionId, taskId: question.taskId, methodName});
    }
    return summaries;
  }


}
