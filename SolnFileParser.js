import { parseQuestion, TestParseError, logWarning } from "./InputParser.ts";
import { DatasetLoader } from "./DatasetLoader.ts";
import { readFile } from "node:fs/promises";
import * as path from "node:path";

async function resolveLanguage(solnFilePath) {
  const ext = solnFilePath.split(".").pop().toLowerCase();
  switch (ext) {
    case "java": case "cpp": case "py":
      return ext;
    case "cxx":
      return "cpp";
    //
    default:
      throw new TestParseError("SOURCE", "Unrecognized or unsupported solution language");
  }
}

// if entry method name provided, extract first line containing that name; this allows for 
// code between classdef and entry (typically no helper function will call entry method)
// else, extract line after classdef
function extractJavaEntry(solnCode, methodName) {
  if (methodName) {
    let methodI = solnCode.indexOf(methodName);
    if (methodI != -1) {
      let j = methodI; 
      while (solnCode[j] != ')' && j < solnCode.length) j++;
      while (solnCode[methodI] != '\n' && solnCode[methodI] != '\r' 
        && solnCode[methodI] != 'c' && methodI > 0) methodI--; // publi'c'
      let entry = solnCode.slice(methodI+1, j+1).trim(); 
      return entry; 
    }
  }
  // "class Solution{0-4 digits}" + "{\n" +  "public" 
  // any number of ws between each term
  const classdef = solnCode.match(/class Solution\s*\d{0,4}\s*{\s*\n\s*public\s*/);
  if (!classdef) {
    throw new TestParseError("SOURCE",
      "Cannot find entry point in solution."+
      " Ensure that the question is standard format and there is no code between class Solution and entry method.");
  }
  let entryI = solnCode.indexOf("public", classdef.index) + 6;
  while (solnCode[entryI] == ' ' || solnCode[entryI] == '\t') entryI++;
  let j = entryI; // to next newline
  while (solnCode[j] != ')' && j < solnCode.length) j++;
  return solnCode.slice(entryI, j+1).trim(); 
}


function extractCppEntry(solnCode, methodName) {
  if (methodName) {
    let methodI = solnCode.indexOf(methodName);
    if (methodI != -1) {
      let j = methodI; 
      while (solnCode[j] != ')' && j < solnCode.length) j++;
      while (solnCode[methodI] != '\n' && solnCode[methodI] != '\r' && methodI > 0) methodI--;
      return solnCode.slice(methodI, j+1).trim(); 
    }
  }
  // + ":" + "\n"
  const classdef = solnCode.match(/class Solution\s*\d{0,4}\s*{\s*\npublic:\s*/);
  if (!classdef) {
    throw new TestParseError("SOURCE",
      "Cannot find entry point in solution."+
      " Ensure that the question is standard format and there is no code between class Solution and entry method.");
  }
  let entryI = solnCode.indexOf("public:", classdef.index) + 7;
  while (solnCode[entryI] == ' ' || solnCode[entryI] == '\n' 
    || solnCode[entryI] == '\t' || solnCode[entryI] == '\r') entryI++;
  let j = entryI; 
  while (solnCode[j] != ')' && j < solnCode.length) j++;
  return solnCode.slice(entryI, j+1).trim(); 
  
}

export function extractEntry(solnCode, lang, methodName) {
 
  switch (lang) {
    case "java": 
      return extractJavaEntry(solnCode, methodName);
    case "cpp":
      return extractCppEntry(solnCode, methodName);
    case "py":
      return undefined; // 
    default:
      throw new TestParseError("SOURCE", "Unrecognized or unsupported solution language");
  
  }
}

// py does not need extracted entry; methodName from first def under class Solution
function extractPyMethodName(solnCode) {
  const def = solnCode.match(/class Solution\s*\d{0,4}\s*(?:\(\s*\w*\s*\))?\s*:\s*\n\s*def\s+([A-Za-z_]\w*)\s*\(/);
  return def ? def[1] : undefined;
}

// split at commas not inside generics <> 
function splitParams(paramList) {
  const params = [];
  let depth = 0, start = 0;
  for (let i = 0; i < paramList.length; i++) {
    const c = paramList[i];
    if (c == '<') depth++;
    else if (c == '>') depth--;
    else if (c == ',' && depth == 0) {
      params.push(paramList.slice(start, i));
      start = i + 1;
    }
  }
  params.push(paramList.slice(start));
  return params.map(p => p.trim()).filter(p => p.length > 0);
}

// strip qualifiers/refs/ptrs and normalize spacing: "const vector<int>&" -> "vector<int>"
function cleanSrcType(srcType) {
  return srcType
    .replace(/\b(const|final|volatile|unsigned|signed)\b/g, "")
    .replace(/[&*]/g, "")
    .replace(/\s*([<>,\[\]])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

// extract lang-specific type strings, and methodName
function parseSrcSignature(entry) {
  const open = entry.indexOf("(");
  const head = entry.slice(0, open).trim();
  const nameMatch = head.match(/([A-Za-z_]\w*)$/);
  if (open == -1 || !nameMatch) return undefined;
  // ret before first ws
  const ret = cleanSrcType(head.slice(0, nameMatch.index).replace(/\bstatic\b/, ""));
  // args between ws within ()
  const params = splitParams(entry.slice(open + 1, entry.lastIndexOf(")"))).map(p => {
    // java "int[] nums" | "int nums[]", cpp "vector<int>& nums"
    const m = p.match(/^(.*?)([A-Za-z_]\w*)\s*((?:\[\s*\])*)$/);
    return m ? cleanSrcType(m[1] + m[3]) : cleanSrcType(p);
  });
  return { 
    ret, 
    methodName: nameMatch[1], 
    params
  };
}

// types that may appear in src that are even more specific than 
// standard refined representations (keys)
const kRefinedTypeVariants = {
  int: /^(int|Integer|long|Long|long long|long long int|long int|short|int32_t|int64_t)$/,
  long: /^(long|Long|long long|long long int|long int|int64_t)$/,
  double: /^(double|Double|float|Float)$/,
  bool: /^(bool|boolean|Boolean)$/,
  string: /^(String|string|std::string|char|Character)$/,
  char: /^(char|Character)$/,
  void: /^void$/,
  TreeNode: /^TreeNode$/,
  ListNode: /^ListNode$/,
};

function describeType(type) {
  return typeof type === "string" ? type : `${type.base}<${describeType(type.elem)}>`;
}

// refine one dataset ArgType with the user's src type:
// int/long, string/char, Array/ArrayList
// keeps the dataset type and warns when src does not fit
function refineType(dsType, srcType, lang, where)/*ArgType*/{
  const skipOnMismatch = () => {
    logWarning(`Type mismatch for ${where}: dataset has ${describeType(dsType)}, solution has "${srcType}";`
      + " keeping dataset type.");
    return dsType;
  };
   
  // input type is primitive / not an array variant
  if (typeof dsType === "string") {
    if (!kRefinedTypeVariants[dsType]?.test(srcType)) return skipOnMismatch();

    if (dsType == "int" && kRefinedTypeVariants.long.test(srcType)) return "long";
    if (dsType == "string" && kRefinedTypeVariants.char.test(srcType)) return "char";
    return dsType;
  }

  // arrays, recursively resolve item type
  if (dsType.base === "Array") {
    let base = "Array", elemSrc = undefined;
    if (lang == "java") {
      const list = srcType.match(/^(?:java\.util\.)?(?:List|ArrayList|LinkedList)<(.*)>$/);
      if (srcType.endsWith("[]")) elemSrc = srcType.slice(0, -2);
      else if (list) { 
        base = "ArrayList"; 
        elemSrc = list[1]; 
      }
    }
    else if (lang == "cpp") {
      const vec = srcType.match(/^(?:std::)?vector<(.*)>$/);
      if (vec) elemSrc = vec[1];
    }
    if (elemSrc === undefined) return skipOnMismatch();
    return { 
      base, 
      elem: refineType(dsType.elem, elemSrc, lang, where) 
    };
  }

  return dsType; // TreeNode/ListNode with custom value types past v1
}


// header id, filename id, slug, "class Solution{id}", in that order/precedence
async function findQuestionCandidates(solnFilePath, solnCode, loader)/*{from, qid}[]*/{
  const candidates = []; // {from, qid}
  const header = solnCode.match(/@lc app=leetcode(?:\.cn)? id=(\d+)/);
  if (header) candidates.push({ from: "header", qid: parseInt(header[1]) });

  // filename "0019.remove-nth-from-end", "1_two_sum", "two-sum", "19"
  const stem = path.basename(solnFilePath, path.extname(solnFilePath));
  const nameMatch = stem.match(/^Q*(\d{1,4})?[._-]?([A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*)?$/);
  if (nameMatch?.[1]) {
    candidates.push({ 
    from: "filename", 
    qid: parseInt(nameMatch[1]) });
  }
  if (nameMatch?.[2]) {
    const slug = nameMatch[2].toLowerCase().replace(/_/g, "-");
    const bySlug = await loader.getBySlug(slug);
    if (bySlug) candidates.push({ 
      from: `filename slug "${slug}"`, 
      qid: bySlug.questionId });
  }

  const classdef = solnCode.match(/class Solution\s*(\d{1,4})\b/);
  if (classdef) candidates.push({ from: "class name", qid: parseInt(classdef[1]) });

  return candidates;
}

// extract and send question number/methodname to InputParser for bulk of info,
// then resolve array/arraylist, string/char, int/long, double/float; using src signature
// and in that precedence if not found
export async function getBySolnFile(solnFilePath, numTests, selectionPolicy, loader)/*ParsedQuestion*/{
  const lang = await resolveLanguage(solnFilePath);
  const solnCode = await readFile(solnFilePath, 'utf-8');
  const candidates = await findQuestionCandidates(solnFilePath, solnCode, loader);

  // compare question number each time one is obtained from
  // header/filename/slug/classdef/methodname search, in that precedence
  let hfData = undefined;
  for (const candidate of candidates) {
    if (hfData) {
      if (candidate.qid != hfData.questionId) {
        logWarning(`Question ${candidate.qid} from ${candidate.from} differs from selected question`
          + ` ${hfData.questionId}; ignoring.`);
      }
      continue;
    }
    hfData = await loader.getById(candidate.qid);
    if (!hfData) logWarning(`Did not find ${candidate.qid} from ${candidate.from}`);
  }

  let methodName, signature;
  if (hfData) {
    const dsMethodName = loader.extractMethodName(hfData.entryPoint);
    const entry = extractEntry(solnCode, lang, dsMethodName); // undefined for py
    signature = entry ? parseSrcSignature(entry) : undefined;
    if (entry && !signature) logWarning(`Cannot parse solution signature "${entry}"; using dataset types`);

    const methodName = signature ? signature.methodName : extractPyMethodName(solnCode);
    if (methodName && dsMethodName && methodName != dsMethodName) {
      logWarning(`Solution entry point ${methodName} differs from question ${hfData.questionId}'s ${dsMethodName}.`);
    }
  }

  if (!hfData && methodName) {
    const matches = await loader.findByMethod(methodName);
    if (matches.length > 1) {
      // QuickPick once the UI lands
      logWarning(`Method ${methodName} matches questions ${matches.map(m => m.questionId).join(", ")};`
        + ` using ${matches[0].questionId}.`);
    }
    if (matches.length > 0) hfData = await loader.getById(matches[0].questionId);
  }
  if (!hfData) {
    throw new TestParseError("SOURCE",
      "Cannot identify question from solution file."+
      " Add an \"@lc app=leetcode id=\" header comment, or name the file Qxxxx_snake_case_title.");
  }


  const parsedData = parseQuestion(hfData, numTests, selectionPolicy);
  if (!signature) return parsedData; // py, or dataset types are final
  if (signature.params.length != parsedData.args.length) {
    throw new TestParseError("ARGTYPE",
      `Solution has ${signature.params.length} parameters but question ${hfData.questionId} expects ${parsedData.args.length}.`);
  }
  // iterate through retrieved ambiguous types and match entry
  parsedData.args = parsedData.args.map((dsType, i) =>
    refineType(dsType, signature.params[i], lang, `parameter "${parsedData.argNames[i]}"`));
  parsedData.ret = refineType(parsedData.ret, signature.ret, lang, "return value");

  // cases hold their own type refs from parseQuestion
  for (const input of parsedData.testInputs) {
    input.forEach((io, i) => { io.type = parsedData.args[i]; });
  }
  for (const output of parsedData.testOutputs) {
    if (output) output.type = parsedData.ret;
  }
  return parsedData;
}


