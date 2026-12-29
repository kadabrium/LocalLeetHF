import type {HFQuestionData, RawTestCase} from "./DatasetLoader.ts";



let warningSink: (msg: string) => void 
  = (msg) => console.warn(`[LLHF] ${msg}`);
export function setWarningSink(sink: (msg: string) => void): void {
  warningSink = sink;
}
export function logWarning(msg: string): void {
  warningSink(msg);
}


type TestParseErrorCode = "QTYPE" | "ARGTYPE" | "COMPTYPE" | "SOURCE";

export class TestParseError extends Error {
  readonly code: TestParseErrorCode;
  readonly retryable: boolean;

  constructor(code: TestParseErrorCode, message: string, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
};

type PrimArgType = "int" | "long" | "bool" | "double" | "char" | "string" | "void" | "TreeNode" | "ListNode";

export type ArgType = PrimArgType |
  { base: "Array"; elem: ArgType } |
  { base: "TreeNode" | "ListNode" ; elem: PrimArgType } | 
// tree/ll with custom value type past v1; need custom deserializers?
  { base: "ArrayList"; elem: ArgType}
// exact resolution of int/long, float/double, array/arraylist, char/string in SolnFileParser

// a single parameter or return value. type and still serialized value
export interface ParsedIO {
  type: ArgType;
  value: string;
}

// a single input case, may have multiple parameters
type ParsedInputCase = ParsedIO[];
// a single output case, 1 value, ?nullable/void
type ParsedOutputCase = ParsedIO|undefined;


type ComparisonPolicy = "exact" | "unordered" |
  {type: "double", prec: number} | 
  "custom";
// custom past v1
// "exact" == 10^-5 for floats; resolved in codegen for containers

type ArgsAndRet = {
  args: ArgType[];
  argNames: string[];
  ret: ArgType; 
};

export interface ParsedQuestion extends ArgsAndRet {
  qid: string; // padded zeros
  methodName: string;
  outParamIdx?: number; 
  numTests: number;
  testInputs: ParsedInputCase[];
  testOutputs: ParsedOutputCase[];
  comp: ComparisonPolicy;

};
//testInputs.length == testOutputs.length
//args.length == argNames.length == testInputs[0] segments

function normalizeType(rawType: string): ArgType {
  if (rawType == "int" || rawType == "bool" 
    || rawType == "TreeNode" || rawType == "ListNode") return rawType;
  else if (rawType == "float") return "double";
  else if (rawType == "None") return "void";
  else if (rawType == "str") return "string";
  // Optional[TreeNode], Optional[ListNode]; nullability is implicit in all targets
  else if (rawType.startsWith("Optional[") && rawType.endsWith("]")) {
    return normalizeType(rawType.slice("Optional[".length, -1).trim());
  }

  else if (rawType.startsWith("List")) {
    const parseNested = (rawType: string) => {
      const res: ArgType = {base: "Array", elem: "void"};
      let i = 0;
      while (rawType[i] != '[') i++;
      i++;
      res.elem = normalizeType(rawType.substring(i)); 
      return res;
    }

    let j = rawType.length - 1; 
    while (rawType[j] == ']') j--; // trim ending ] to expose last elem type
    return parseNested(rawType.substring(0, j+1));
  }

  else throw new TestParseError("ARGTYPE", "Unrecognized arg type, may be custom or missing data");
}

// naive regular parsing for v1
// find first instance of "class Solution:\n    def methodName(self,"  
// if none, it is probably a multi function question (deferred past v1)
// truncate, then split arglist: name0: type1, name1: type1...) -> type
// at every comma, and split return type off last segment
export function parseArgsAndRet(starterCode: string, methodName: string): ArgsAndRet {
  const argTypes: ArgType[] = [];
  const argNames: string[] = [];
  let entryPoint = "class Solution:\n    def " + methodName + "(self, ";
  let i = starterCode.lastIndexOf(entryPoint);
  if (i === -1) 
    throw new TestParseError("QTYPE", 
      "Standard question signature not found, question may have a custom format or is missing data");
  i += entryPoint.length;
  let inName = true; // false == inType 
  let j = i;
  while (starterCode[i] !== ')' && starterCode[j] !== '-') {
    if (inName) {
      while (starterCode[j] != ':') j++;
      argNames.push(starterCode.substring(i, j).trim());
      i = j + 1; // ws
      j = i + 1;
      inName = false;
    } 
    else {
      while (starterCode[j] != ',' && starterCode[j] != ')') j++;
      argTypes.push(normalizeType(starterCode.substring(i, j).trim()));
      i = j + 1; 
      j = i + 1;
      inName = true;
    }
  }
  if (argNames.length != argTypes.length) {
    throw new TestParseError("ARGTYPE", "Some arguments missing type or name")
  }

  i = starterCode.lastIndexOf("->");
  if (i == -1) throw new TestParseError("ARGTYPE", "Return type not found")
  i += 2; j = i;
  while (starterCode[j] != ':' && j < starterCode.length) j++;
  const retType = normalizeType(starterCode.substring(i, j).trim());

  return {args: argTypes, argNames: argNames, ret: retType};
}

// input case: "{argName0} = {value}, {argName1} = {value},..."
// extract values only
function splitTestInputs(rawCase: RawTestCase): string[] {
  const vals: string[] = [];
  const len = rawCase.input.length;
  // split between each (= ,) not inside strings or brackets
  // strings may be '' or "", and contain escaped quotes or the other quote char
  let quote = ""; let escaped = false; let inBracket = 0;
  for (let i = 0, j = 0; j < len; j++) {
    const c = rawCase.input[j];
    if (quote) {
      if (escaped) escaped = false;
      else if (c == '\\') escaped = true;
      else if (c == quote) quote = "";
    }
    else if (c == '"' || c == '\'') quote = c;
    else if (c == ']') inBracket--;

    if ((c == ',' || j == len - 1)
      && !quote && inBracket == 0) {
      let eq = rawCase.input.indexOf("=", i);
      // a trailing comma after the last arg is valid python
      vals.push(rawCase.input.slice(eq+1, j == len-1 && c != ','? j+1 : j).trim());
      i = j + 1;
    }
    else if (c == '[' && !quote) inBracket++;
    else continue;
  }
  return vals;

}


// ---------- string normalization ----------

// String values in the dataset arrive in different forms: inputs are python source text,
// string outputs are str() plain text, list outputs are repr(), and LeetCode example
// outputs are quoted like the problem statement. 

// All are normalized to canonical json text: strings double-quoted with json escapes, 
// lists as [a,b] without spaces, and non-strings (numbers, None, True, False) kept verbatim. 
// When this step is complete, inside the outer quotes of the JSON field:
// (1) A single string starts with \" and ends with \", eg. "value": "\"abc\"".
// (2) An array starts with [, eg. "value": "[\"a\",\"b\"]". 
// Each string item inside an array is quoted with \" and escaped accordingly. 

// Downstream, a str is already a valid Java/C++/Python literal and is pasted as-is;
// an array goes through JSON.stringify once more to append outer quotes, 
// so the per-language deserializer reads exactly the normalized text as a string. 
// Non-ascii chars (Q68 ’) stay raw UTF-8 (C/C++ MSVC needs /utf-8).
//   normalized:  [ " x \ " y " ]                   (8 chars, what the deserializer reads)
//   pasted:      " [ \ " x \ \ \ " y \ " ] "       (14 chars, JSON.stringify of the above)

// Dataset forms -> normalized value, as how the json field renders in an editor
// -- str input: python literal
//  dq               "\"abcabcbb\""             -> unchanged                   (Q3, Q58 with escapes)
//  sq               "'ABCB'"                   -> "\"ABCB\""                  (Q79)
// -- str array input: python list
//  dq elems         "[\"hello\",\"helium\"]"   -> unchanged                   (Q14, Q36 nested)
//  sq elems         "['oath','pea']"           -> "[\"oath\",\"pea\"]"        (Q212, Q37)
//  empty            "[]"                       -> unchanged                   (Q411, Q734)
// -- str output: str() plain text, every char literal
//  bare             "PINALSIGYAHRPI"           -> "\"PINALSIGYAHRPI\""        (Q6)
//  empty            ""                         -> "\"\""                      (Q6 and ~1200 others)
//  backslash        "{}|\\:;'<>"               -> "\"{}|\\\\:;'<>\""          (Q917)
//  quoted example   "\"hello\""                -> unchanged                   (Q709, Q151, Q1410) leading cases only
// -- str array output: python repr
//  sq elems         "['jmpt', 'jmpu']"         -> "[\"jmpt\",\"jmpu\"]"       (Q17, Q49 nested)

// Malformed python inputs (unescaped " in Q205, raw newline in Q1324, comprehension in Q2135) 
// and dataset-level error placeholders are filtered out in parseQuestion before this.

const kPySimpleEsc: Record<string, string> = {
  "\\": "\\", "'": "'", '"': '"', 
  a: "\x07", b: "\b", f: "\f", 
  n: "\n", r: "\r", t: "\t", v: "\v" };


function hasString(type: ArgType): boolean {
  if (typeof type == "string") return type == "string" || type == "char";
  return (type.base == "Array" || type.base == "ArrayList") && hasString(type.elem);
}

// read one python literal of the subset found in the dataset: str ('' or "", adjacent
// literals concatenated as python does), list or tuple (written as a json list), or a
// bare token (number, None, True, False); return it as canonical json text.
// anything else (prefixed or triple-quoted strings, expressions, \N{name}) throws
function pyLiteralToJson(text: string): string {
  let i = 0;

  const fail = (msg: string): never => {
    throw new TestParseError("SOURCE", `${msg} at ${i} in python literal ${text}`);
  };
  const skipWs = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  
  // extract a single string with normalized escapes
  // not yet double quoted
  const readStr = (): string => {
    const beginQuote = text[i];
    if (text.startsWith(beginQuote.repeat(3), i)) fail("Unexpected triple-quoted string");
    let res = "";
    for (i++; i < text.length; i++) {
      const ch = text[i];
      if (ch == beginQuote) { i++; return res; }
      if (ch == "\n" || ch == "\r") break;
      if (ch != "\\") { res += ch; continue; }

      const esc = text[++i];

      if (esc === undefined) break;
      if (esc in kPySimpleEsc) res += kPySimpleEsc[esc];
      else if (esc == "\n") continue; // line continuation
      else if (esc >= "0" && esc <= "7") {
        const oct = /^[0-7]{1,3}/.exec(text.slice(i))![0];
        res += String.fromCharCode(parseInt(oct, 8));
        i += oct.length - 1;
      }
      else if (esc == "x" || esc == "u" || esc == "U") {
        const len = esc == "x" ? 2 : esc == "u" ? 4 : 8;
        const hex = text.slice(i + 1, i + 1 + len);
        if (hex.length != len || !/^[0-9a-fA-F]+$/.test(hex)) fail(`Truncated \\${esc} escape`);
        const cp = parseInt(hex, 16);
        if (cp > 0x10ffff) fail("Escape out of unicode range");
        res += String.fromCodePoint(cp);
        i += len;
      }
      else if (esc == "N") fail("Unexpected \\N{name} escape");
      else res += "\\" + esc; // unknown escape: python keeps the backslash
    }
    return fail("Unterminated string");
  };

  const readValue = (): string => {
    skipWs();
    const ch = text[i];
    // all strings are double quoted (\") here, either when standalone or in an array
    if (ch == '"' || ch == '\'') {
      let str = readStr();
      // append run-on strings ("ab" = a" "b")
      for (skipWs(); text[i] == '"' || text[i] == '\''; skipWs()) str += readStr(); 
      return JSON.stringify(str);
    }
    // extract strings from array in double quoted form, but array itself is not extra quoted
    if (ch == "[" || ch == "(") {
      const close = ch == "[" ? "]" : ")";
      const items: string[] = [];
      i++; skipWs();
      while (text[i] != close) {
        items.push(readValue());
        skipWs();
        if (text[i] == ",") { i++; skipWs(); }
        else if (text[i] != close) fail("Unclosed array brackets");
      }
      i++;
      return `[${items.join(",")}]`;
    }
    const token = /^[\w.+-]+/.exec(text.slice(i))?.[0];
    if (!token) return fail("Unexpected non-literal code");
    i += token.length;
    return token;
  };

  const res = readValue();
  skipWs();
  if (i < text.length) fail("Unexpected trailing text");
  return res;
}

// Example 1, escapes in a str input (Q58-style): python escapes are decoded, then re-encoded as json
//   json field:  "input": "arg = \"\\tab\\n\""
//   split arg:   " \ t a b \ n "        (8 chars)
//   memory:      \t a b \n              (4 chars)
//   normalized:  " \ t a b \ n "        (8 chars, json "value": "\"\\tab\\n\"")
// Example 2, single-quoted with both quote chars (Q125-style): quotes swapped, " escaped
//   json field:  "input": "arg = 'it\\'s \"x\"'"
//   split arg:   ' i t \ ' s ws " x " '  (11 chars)
//   memory:      i t ' s ws \" x \"      (8 chars)
//   normalized:  " i t ' s ws \ " x \ " " (12 chars, json "value": "\"it's \\\"x\\\"\"")
// Example 3, python-only escapes in a list (Q959): \/ and \  keep their backslash in python
//   json field:  "input": "arg = [\"/ \\/\",\"\\ / \"]"
//   split arg:   [ " /   \ / " , " \   /   " ]
//   memory:      [ "/ \\/" , "\\ / " ]  (items of 4 chars: / ws \ /, and \ ws / ws)
//   normalized:  [ " /   \ \ / " , " \ \   /   " ]  (json "value": "[\"/ \\\\/\",\"\\\\ / \"]")
export function normalizeInput(type: ArgType, value: string): string {
  return hasString(type) ? pyLiteralToJson(value) : value;
}

// LeetCode example cases lead the case list, and their string outputs are quoted json
// like the problem statement. A later quoted output is plain text that really has quotes,
// eg. Q1410 case 21 decodes &quot;...&quot; into "Nested <quotes> ...".
function isQuotedOutput(output: string): boolean {
  if (output.length < 2 || output[0] != '"' || output[output.length - 1] != '"') return false;
  try { return typeof JSON.parse(output) == "string"; }
  catch { return false; }
}

// Case 1, plain str() output (Q709): every char is literal, control chars are real
//   json field:  "output": "\nnew\tline"
//   read:        \n n e w \t l i n e   (9 chars, \n and \t are real newline/tab)
//   memory:      the same 9 chars
//   normalized:  " \ n n e w \ t l i n e "  (13 chars, json "value": "\"\\nnew\\tline\"")
// Case 2, string, quoted example-style (Q1410 case 1, shortened): already a json literal
//   json field:  "output": "\"I quote: \\\"...\\\"\""
//   read:        " I ws q u o t e : ws \ " . . . \ " "
//   memory:      I ws q u o t e : ws " . . . "       (14 chars)
//   normalized:  same as read         (json "value": "\"I quote: \\\"...\\\"\"")
// Case 3, repr() of a list of singly quoted str (Q722): elements re-quoted as json
//   json field:  "output": "['\"Hi\";', '}']"
//   read:        [ ' " H i " ; ' ,   ' } ' ]
//   memory:      [ "\"Hi\";" , "}" ]
//   normalized:  [ " \ " H i \ " ; " , " } " ]  (json "value": "[\"\\\"Hi\\\";\",\"}\"]")
// a str output of None (the solution returned None) stays a bare None token
export function normalizeOutput(type: ArgType, value: string, isExample: boolean): string {
  if (!hasString(type)) return value;
  if (typeof type != "string") return pyLiteralToJson(value); // repr array of strings
  if (isExample) return JSON.stringify(JSON.parse(value)); // quoted-example
  return value == "None" ? value : JSON.stringify(value); // plain str
}


// ---------- Other param properties ----------

// search for void outparam idx from desc and starterCode, return name of param.
// only used when ret == void and argcount > 1
function resolveOutParam(qDesc: string, starterCode: string, argNames: string[]): number {
  let mentions: number[] = new Array(argNames.length).fill(0);
  for (let i = 0; i < argNames.length; i++) {
    for (const key of ["modify "+argNames[i], "mutate "+argNames[i], argNames[i] +" in-place"]) {
      if (qDesc.includes(key) || starterCode.includes(key)) {
        mentions[i]++;
      }
    }
  }
  // get max count or first if equal
  const max = Math.max(...mentions);
  const idx = mentions.indexOf(max);
  if (max == 0) {
    logWarning(`No in-place parameter mentioned; defaulting to first parameter "${argNames[idx]}".`);
  }
  else if (mentions.filter(m => m == max).length > 1) {
    logWarning(`Several parameters may be modified in-place; defaulting to "${argNames[idx]}".`);
  }
  return idx;

}

// when ret == double, default 10^-5 if not found
/*function resolveFloatPrec(qDesc: string) {

}*/

// when ret == array, search for "in any order"
function resolveArrayOrder(qDesc: string): ComparisonPolicy {
  return qDesc.includes("in any order")? "unordered" : "exact";

}


export function parseQuestion(question: HFQuestionData, numTests: number, selection: SelectionPolicy): ParsedQuestion {
  const methodName = question.entryPoint.slice(question.entryPoint.indexOf(".") + 1);
  const argsAndRet = parseArgsAndRet(question.starterCode, methodName);

  let outParamIdx = undefined;
  if (argsAndRet.ret == "void") {
    if (argsAndRet.args.length > 1) {
      outParamIdx = resolveOutParam(question.questionDesc, question.starterCode, argsAndRet.argNames);
    }
    else outParamIdx = 0; 
  }

  let comp: ComparisonPolicy = "exact";
  if ((argsAndRet.ret as any).base && (argsAndRet.ret as any).base == "Array") {
    comp = resolveArrayOrder(question.questionDesc);
  }

  // leading LeetCode example cases, by original order before filtering
  let numExamples = 0;
  while (numExamples < question.inputOutput.length
    && isQuotedOutput(question.inputOutput[numExamples].output ?? "")) numExamples++;
  const exampleCases = new Set(question.inputOutput.slice(0, numExamples));

  // filter corrupt cases
  const usableCases = question.inputOutput.filter(
    (test) => {
      return typeof test.output == "string"
      && !test.output.startsWith("Execution timed out")
      && !test.output.startsWith("Error:")
    }
    // add more corruption cases here
  );
  const skipped = question.inputOutput.length - usableCases.length;
  if (skipped > 0) {
    logWarning(
      `Question ${question.questionId}: skipped ${skipped} cases with corrupt output.`
    );
  }

  // split and normalize every usable case before selection, so unparseable ones are skipped
  // void outputs are the outparam's value, so they normalize with its type
  const outType = argsAndRet.ret == "void" && outParamIdx !== undefined ?
    argsAndRet.args[outParamIdx] : argsAndRet.ret;
  const parsedCases = new Map<RawTestCase, {input: ParsedInputCase, output: ParsedIO}>();
  for (const rawCase of usableCases) {
    try {
      const caseArgVals = splitTestInputs(rawCase);
      if (caseArgVals.length != argsAndRet.args.length) {
        throw new TestParseError("SOURCE", "Test case found missing argument");
      }
      parsedCases.set(rawCase, {
        input: caseArgVals.map((val, j) =>
          ({type: argsAndRet.args[j], value: normalizeInput(argsAndRet.args[j], val)})),
        output: {type: argsAndRet.ret, value: normalizeOutput(outType, rawCase.output, exampleCases.has(rawCase))}
      });
    }
    catch (e) {
      if (!(e instanceof TestParseError)) throw e;
      logWarning(`Question ${question.questionId}: skipped a case: ${e.message}`);
    }
  }
  if (parsedCases.size === 0) {
    throw new TestParseError("SOURCE", "No usable expected outputs.");
  }

  question.inputOutput = usableCases.filter(rawCase => parsedCases.has(rawCase));
  
  // select final number of cases
  if (numTests > question.inputOutput.length) {
    logWarning(`Question ${question.questionId} has only ${question.inputOutput.length} test cases;`
      + ` using all instead of ${numTests}.`);
    numTests = question.inputOutput.length;
  }


  const selected = selectCases(question.inputOutput, numTests, selection);
  const testInputs: ParsedInputCase[] = [];
  const testOutputs: ParsedOutputCase[] = [];
  for (let i = 0; i < numTests; i++) {
    const {input, output} = parsedCases.get(selected[i])!;
    testInputs.push(input);
    testOutputs.push(output);
  }

  // warning: a significant portion of void questions in this dataset are missing expected output
  if (argsAndRet.ret == "void") {
    const missing = testOutputs.filter(out => !out || out.value.trim() == "None").length;
    logWarning(`Question ${question.questionId} is void-returning, test output may be unavailable: "`
      + ` (${missing} of ${testOutputs.length} cases are None).`);
  }

  let qidStr = String(question.questionId);
  while (qidStr.length < 4) qidStr = "0" + qidStr; 
  
  return {
    qid: qidStr,
    args: argsAndRet.args,
    argNames: argsAndRet.argNames,
    ret: argsAndRet.ret,
    methodName,
    outParamIdx,
    numTests,
    testInputs,
    testOutputs,
    comp
  };

}

export type SelectionPolicy = "FIRST" | "LAST" | "RANDOM" | "INCREMENTAL";
function selectCases(allCases: RawTestCase[], numTests: number, policy: SelectionPolicy): RawTestCase[] {
  switch (policy) {
    case "FIRST":
      return allCases.slice(0, numTests);
    case "LAST":
      return allCases.slice(-numTests);
    case "RANDOM":
      const resr = allCases.slice();
      for (let i = resr.length - 1; i > 0; i--) {
        let j = Math.floor(Math.random() * (i+1));
        [resr[i], resr[j]] = [resr[j], resr[i]];
      }
      return resr.slice(0, numTests);
    case "INCREMENTAL": // sort by input length and pick equal intervals
      const sorted = allCases.slice().sort((a, b) => a.input.length - b.input.length);
      const step = Math.floor(sorted.length / numTests);
      const resi = [];
      for (let i = 0; i < numTests; i++) {
        resi.push(sorted[i*step]);
      }
      return resi;
  }

}