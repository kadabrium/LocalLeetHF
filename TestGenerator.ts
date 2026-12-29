import { readFile, writeFile } from "node:fs/promises";
import * as path from 'node:path';
import {TestParseError, logWarning, type ParsedQuestion, type ArgType} from './InputParser.ts'


type language = "py" | "java" | "cpp";

export async function generateTests(question: ParsedQuestion, lang: language, srcFileName: string,
                                    testPath: string) {
  let testCode: string;
  switch (lang) {
    case "py": testCode = generatePyTests(question, srcFileName); break;
    case "java": testCode = generateJavaTests(question, srcFileName); break;
    case "cpp": testCode = generateCppTests(question, srcFileName); break;
  }
  const splitFilename = srcFileName.split(/[\._-]/);
  splitFilename.pop();//.ext
  
  const testFilePath = path.join(testPath, splitFilename.join("_") + "_test." + lang);
  await writeFile(testFilePath, testCode, 'utf-8');
  return testFilePath;

}


// ---------- Python ----------

const kPyHeader = "import unittest\nfrom _python_setup import normalize_src_path\n";
const kPyTreeImport = "from LLHFPython.TreeNode import TreeNode\nfrom LLHFPython.TreeUtils import *\n";
const kPyListImport = "from LLHFPython.ListNode import ListNode\nfrom LLHFPython.ListUtils import *\n";
const kPyArrayImport = "from LLHFPython.ArrayUtils import *\n";
const kPyFooter = "if __name__ == \"__main__\":\n  unittest.main()"

function generatePyTests(question: ParsedQuestion, srcFileName: string): string {
  let testCode = "" + kPyHeader;
  let hasTree = false; let hasList = false; 
  for (const arg of [question.ret, ...question.args]) {
    hasTree = hasTree || arg == "TreeNode";
    hasList = hasList || arg == "ListNode";
  }
  if (hasList) testCode += kPyListImport;
  if (hasTree) testCode += kPyTreeImport;
 
  if ((typeof question.ret != "string" && question.ret.base == "Array")
    || (question.ret == "void" 
        && question.outParamIdx
        && typeof (question.args[question.outParamIdx]) != "string" )) {
    testCode += kPyArrayImport; 
  }
  
  // test class header
  const solnClassName = "Solution" + question.qid;
  testCode += `${solnClassName} = normalize_src_path(\"${srcFileName}\", \"${solnClassName}\")\n\n`
    + `class Test${solnClassName}(unittest.TestCase):\n  def setUp(self):\n    self.solution = ${solnClassName}()\n\n`;
  
  // cases
  if (question.numTests != question.testInputs.length)
    throw new TestParseError("ARGTYPE", "Declared number of tests different from number found");
  for (let i = 0; i < question.numTests; i++) {
    testCode += generatePyTestCase(question, i); 
  }
  
  testCode += kPyFooter;
  return testCode;

}

/* arg1name = (deserialize)arg1val
 * arg2name = arg2val
 * output = solution.methodName(arg1name, arg2name) (or outparam argname)
 * target = retval
 * assert(target, output/outparam)
 */
function generatePyTestCase(question: ParsedQuestion, i: number): string {
  let caseCode = `  def test_case${i}(self):\n`;

  // input
  for (let j = 0; j < question.args.length; j++) {
    switch (question.args[j]) {
      // [] enclosed array lists are native to python, so use literal like primitives
      // only trees use string input for none/null compatibility
      case "ListNode": 
        caseCode += `    ${question.argNames[j]} = list_deserialize(${question.testInputs[i][j].value})\n`;
        break;
      case "TreeNode": 
        caseCode += `    ${question.argNames[j]} = tree_deserialize(\"${question.testInputs[i][j].value}\")\n`;
        break;
      default:
        caseCode += `    ${question.argNames[j]} = ${question.testInputs[i][j].value}\n`;
    }
  }

  // output
  // void
  if (question.ret == "void") {
    if (question.outParamIdx === undefined) 
      throw new TestParseError("COMPTYPE", "Error resolving outparam for void-returning question");
    caseCode += `    self.solution.${question.methodName}(`;
    for (let j = 0; j < question.args.length; j++) {
      caseCode += question.argNames[j];
      if (j+1 < question.args.length) caseCode += ", ";
    }
    const output = question.args[question.outParamIdx];
    switch (typeof output === "string" ? output : output.base) {
      case "ListNode":
        caseCode += `)\n    target = list_deserialize(${question.testOutputs[i]?.value})\n`;
        caseCode += `    self.assertTrue(list_equal(${question.argNames[question.outParamIdx]}, target))\n\n`;
        break;
      case "TreeNode":
        caseCode += `)\n    target = tree_deserialize(\"${question.testOutputs[i]?.value}\")\n`;
        caseCode += `    self.assertTrue(tree_equal(${question.argNames[question.outParamIdx]}, target))\n\n`;
        break;
      case "Array": 
        if (question.comp == "unordered") {
          caseCode += `)\n    target = ${question.testOutputs[i]?.value}\n`;
          caseCode += `    self.assertTrue(array_sorted_equal(${question.argNames[question.outParamIdx]}, target))\n\n`;
        }
        else {
          caseCode += `)\n    target = ${question.testOutputs[i]?.value}\n`;
          caseCode += `    self.assertTrue(array_equal(${question.argNames[question.outParamIdx]}, target))\n\n`;
        }
        break;
      default:
        caseCode += `)\n    target = ${question.testOutputs[i]?.value}\n`;
        caseCode += `    self.assertEqual(${question.argNames[question.outParamIdx]}, target)\n\n`;
    }
  }
  // non void
  else {
    caseCode += `    output = self.solution.${question.methodName}(`;
    for (let j = 0; j < question.args.length; j++) {
      caseCode += question.argNames[j];
      if (j+1 < question.args.length) caseCode += ", ";
    }
    switch (typeof question.ret == "string"? question.ret : question.ret.base) {
      case "ListNode":
        caseCode += `)\n    target = list_deserialize(${question.testOutputs[i]?.value})\n`;
        caseCode += `    self.assertTrue(list_equal(output, target))\n\n`;
        break;
      case "TreeNode":
        caseCode += `)\n    target = tree_deserialize(\"${question.testOutputs[i]?.value}\")\n`;
        caseCode += `    self.assertTrue(tree_equal(output, target))\n\n`;
        break;
      case "Array":
        if (question.comp == "unordered") {
          caseCode += `)\n    target = ${question.testOutputs[i]?.value}\n`;
          caseCode += `    self.assertTrue(array_sorted_equal(output, target))\n\n`;
        }
        else {
          caseCode += `)\n    target = ${question.testOutputs[i]?.value}\n`;
          caseCode += `    self.assertTrue(array_equal(output, target))\n\n`;
        }
      break;
      default:
        caseCode += `)\n    target = ${question.testOutputs[i]?.value}\n`;
        caseCode += `    self.assertEqual(output, target)\n\n`;
    }

  }

  return caseCode;
}

// ---------- Java ----------

// for both java and c++: arrays need to be quoted and their items escaped since in
// InputParser's output they don't have quotes beyond the json field's outer quotes. ("value" : "[]")
// single strings already have them, so they do not go through this ("value" : "\"abc\"")
function escapeArray(value: string|undefined): string {
  if (value === undefined) throw new TestParseError("SOURCE", "Expected output missing for non-void question");
  return JSON.stringify(value);
}

const kJavaHeader = "import static org.junit.jupiter.api.Assertions.assertEquals;\n" 
+ "import static org.junit.jupiter.api.Assertions.assertTrue;\n"
+ "import org.junit.jupiter.api.BeforeEach;\nimport org.junit.jupiter.api.Test;\n";
const kJavaTreeImport = "import LLHFJava.TreeNode; \nimport LLHFJava.TreeUtils;\n";
const kJavaListImport = "import LLHFJava.ListNode; \nimport LLHFJava.ListUtils;\n";
const kJavaArrayImport = "import LLHFJava.ArrayUtils;\n"; // any reference
const kJavaArLImport = "import java.util.List;\n";

function generateJavaTests(question: ParsedQuestion, srcFileName: string) {
  let headerCode = "" + kJavaHeader;
  let hasTree = false, hasList = false, hasArr = false, hasArL = false;
  for (const arg of [question.ret, ...question.args]) {
    const base = typeof arg == "string"? arg : arg.base;
    hasTree = hasTree || base == "TreeNode";
    hasList = hasList || base == "ListNode";
    hasArr = hasArr || base == "Array" || base == "ArrayList";
    hasArL = hasArL || base == "ArrayList";
  }
  if (hasArL) headerCode += kJavaArLImport;
  if (hasList) headerCode += kJavaListImport;
  if (hasTree) headerCode += kJavaTreeImport;
  if (hasArr) headerCode += kJavaArrayImport;

  let testCode = "\n";
  // test class definition
  const solnClassName = "Solution" + question.qid;
  const srcFileTrimmed = srcFileName.split('.');
  testCode += `class ${srcFileTrimmed[0] + "_test"} {
  private ${solnClassName} solution;

  @BeforeEach
  void setUp() {
    solution = new ${solnClassName}();
  }\n\n`;

  if (question.numTests != question.testInputs.length)
    throw new TestParseError("ARGTYPE", "Declared number of tests different from number found");
  for (let i = 0; i < question.numTests; i++) {
    testCode += generateJavaTestCase(question, i); 
  }

  testCode += "\n}";

  return headerCode + testCode;

}

function javaArrTypeName(arg: ArgType): string {
  let i = 0;
  while (typeof arg != "string") {
    arg = arg.elem;
    i++;
  }
  let res = "" + javaType(arg);
  for (let j = 0; j < i; j++) {
    res += "[]";
  }
  return res;
}

function javaArLTypeName(arg: ArgType): string {
  let i = 0;
  let res = "";
  while (typeof arg != "string") {
    arg = arg.elem;
    res += "List<";
    i++;
  }
  res += javaBoxedType(arg); // generics take boxed types
  for (let j = 0; j < i; j++) {
    res += ">";
  }
  return res;
}

function javaBoxedType(arg: ArgType): string {
  switch (arg) {
    case "int": return "Integer";
    case "long": return "Long";
    case "double": return "Double";
    case "bool": return "Boolean";
    case "char": return "Character";
    default: return javaType(arg);
  }
}

function javaType(arg: ArgType): string {
  switch(typeof arg == "string"? arg : arg.base) {
    case "bool":
      return "boolean"; 
    case "string":
      return "String";
    case "Array":
      return javaArrTypeName(arg); 
    case "ArrayList":
      return javaArLTypeName(arg);
    case "TreeNode": case "ListNode":
      return typeof arg == "string"? arg : arg.base;
    default:
      return arg as string;
  }
}

function javaVal(arg: ArgType, val: string) {
  switch(typeof arg == "string"? arg : arg.base) {
    case "bool":
      return val == "True" || val == "true"? "true" : "false";
    case "ArrayList":
      return `ArrayUtils.arrayListDeserialize(${escapeArray(val)}, new ArrayUtils.TypeRef<${javaArLTypeName(arg)}>(){})`;
    case "Array":
      return `ArrayUtils.arrayDeserialize(${escapeArray(val)}, ${javaArrTypeName(arg)}.class)`
    case "ListNode":
      return val == "None" || val == "null"?
        "null" : `ListUtils.listDeserialize(\"${val}\")`;
    case "TreeNode":
      return val == "None" || val == "null"?
        "null" : `TreeUtils.treeDeserialize(\"${val}\")`;
    case "string":
      if (val == "None") return "null"; 
      else return val;
    case "char":
      return `'${val.slice(1, -1)}'`;
    case "long":
      return val + "L";
    default:
      return val;
  }

}

/* type argname = javaVal(argval)
 * type output = solution.methodName(argnames) (or outparam argname)
 * type target = javaVal(retval)
 * assert(output/outparam, target)
 */
function generateJavaTestCase(question: ParsedQuestion, i: number): string {
  let caseCode = `  @Test\n  void case${i}() {\n`;

  // input
  for (let j = 0; j < question.args.length; j++) {
    const argType = question.args[j];
    caseCode += `    ${javaType(argType)} ${question.argNames[j]} = ${javaVal(argType, question.testInputs[i][j].value)};\n`;
  }

  // output
  const fnArgList = question.argNames.join(", ");
  let outType: ArgType, outName: string;
  // void
  if (question.ret == "void") {
    if (question.outParamIdx === undefined)
      throw new TestParseError("COMPTYPE", "Error resolving outparam for void-returning question");
    caseCode += `    solution.${question.methodName}(${fnArgList});\n`;
    outType = question.args[question.outParamIdx];
    outName = question.argNames[question.outParamIdx];
  }
  // non void
  else {
    caseCode += `    ${javaType(question.ret)} output = solution.${question.methodName}(${fnArgList});\n`;
    outType = question.ret;
    outName = "output";
  }

  caseCode += `    ${javaType(outType)} target = ${javaVal(outType, question.testOutputs[i]?.value ?? "")};\n`;
  switch (typeof outType == "string"? outType : outType.base) {
    case "ListNode":
      caseCode += `    assertTrue(ListUtils.listEqual(${outName}, target));\n`;
      break;
    case "TreeNode":
      caseCode += `    assertTrue(TreeUtils.treeEqual(${outName}, target));\n`;
      break;
    case "Array":
      caseCode += question.comp == "unordered"
        ? `    assertTrue(ArrayUtils.arraySortedEqual(${outName}, target));\n`
        : `    assertTrue(ArrayUtils.arrayEqual(${outName}, target));\n`;
      break;
    case "ArrayList":
      caseCode += question.comp == "unordered"
        ? `    assertTrue(ArrayUtils.arrayListSortedEqual(${outName}, target));\n`
        : `    assertTrue(ArrayUtils.arrayListEqual(${outName}, target));\n`;
      break;
    case "double":
      caseCode += `    assertEquals(${outName}, target, `
        + `${typeof question.comp == "object" && question.comp.type == "double" ? question.comp.prec : 1e-5});\n`;
      break;
    default:
      caseCode += `    assertEquals(${outName}, target);\n`;
  }
  caseCode += "  }\n\n";

  return caseCode;
}

// ---------- C++ ----------

const kCppHeader = "#include <gtest/gtest.h>\n";
const kCppVectorImport = "#include <vector>\n";
const kCppStringImport = "#include <string>\n";
const kCppArrayImport = "#include <LLHFCpp/ArrayUtils.h>\n";
const kCppListImport = "#include <LLHFCpp/ListNode.h>\n#include <LLHFCpp/ListUtils.h>\n";
const kCppTreeImport = "#include <LLHFCpp/TreeNode.h>\n#include <LLHFCpp/TreeUtils.h>\n";

function cppBase(arg: ArgType): string {
  return typeof arg == "string" ? arg : arg.base;
}

function cppHasPrim(arg: ArgType, prim: string): boolean {
  return typeof arg == "string" ? arg == prim : cppHasPrim(arg.elem, prim);
}

function generateCppTests(question: ParsedQuestion, srcFileName: string) {
  let headerCode = "" + kCppHeader;
  let hasTree = false, hasList = false, hasArr = false, hasStr = false;
  for (const arg of [question.ret, ...question.args]) {
    hasTree = hasTree || cppBase(arg) == "TreeNode";
    hasList = hasList || cppBase(arg) == "ListNode";
    hasArr = hasArr || cppBase(arg) == "Array" || cppBase(arg) == "ArrayList";
    hasStr = hasStr || cppHasPrim(arg, "string");
  }
  if (hasArr) headerCode += kCppVectorImport;
  if (hasStr) headerCode += kCppStringImport;
  if (hasArr) headerCode += kCppArrayImport;
  if (hasList) headerCode += kCppListImport;
  if (hasTree) headerCode += kCppTreeImport;

  headerCode += `#include "../src/${srcFileName}"\n`;

  // test fixture: trees and lists are fixture members so TearDown frees them
  const solnClassName = "Solution" + question.qid;
  let memberCode = "";
  const treeNames: string[] = [], listNames: string[] = [];
  const addNodeMember = (type: ArgType, name: string) => {
    if (cppBase(type) == "TreeNode") {
      memberCode += `    TreeNode* ${name} = nullptr;\n`;
      treeNames.push(name);
    }
    else if (cppBase(type) == "ListNode") {
      memberCode += `    ListNode* ${name} = nullptr;\n`;
      listNames.push(name);
    }
  };
  for (let j = 0; j < question.args.length; j++) {
    addNodeMember(question.args[j], question.argNames[j]);
  }
  // void writes to the outparam, already a member
  if (question.ret == "void") {
    if (question.outParamIdx === undefined)
      throw new TestParseError("COMPTYPE", "Error resolving outparam for void-returning question");
    addNodeMember(question.args[question.outParamIdx], "target");
  }
  else {
    addNodeMember(question.ret, "output");
    addNodeMember(question.ret, "target");
  }

  let testCode = `\nclass ${solnClassName}Test : public ::testing::Test {
protected:
    ${solnClassName} solution;\n${memberCode}`;

  // free() helpers traverse all declared roots at once as output may alias input nodes
  if (treeNames.length || listNames.length) {
    testCode += "    void TearDown() override {\n";
    if (listNames.length) testCode += `        listFree(${listNames.join(", ")});\n`;
    if (treeNames.length) testCode += `        treeFree(${treeNames.join(", ")});\n`;
    testCode += "    }\n";
  }
  testCode += "};\n\n";

  if (question.numTests != question.testInputs.length)
    throw new TestParseError("ARGTYPE", "Declared number of tests different from number found");
  for (let i = 0; i < question.numTests; i++) {
    testCode += generateCppTestCase(question, i);
  }

  return headerCode + testCode;

}

function cppTypeName(arg: ArgType): string {
  if (typeof arg != "string") {
    if (arg.base == "TreeNode" || arg.base == "ListNode") return arg.base + "*";
    return `std::vector<${cppTypeName(arg.elem)}>`;
  }
  switch (arg) {
    case "long": return "long long";
    case "string": return "std::string";
    case "TreeNode": case "ListNode": return arg + "*";
    default: return arg;
  }
}

function cppPrimLiteral(type: ArgType, value: string): string {
  const unquote = (val: string) =>
    (val.length >= 2 && (val[0] == '"' || val[0] == '\'') && val[val.length - 1] == val[0])
      ? val.slice(1, -1) : val;
  switch (type) {
    case "bool":
      return value == "True" ? "true" : value == "False" ? "false" : value;
    case "string":
      if (value == "None") return "nullptr";
      else return value;
    case "char":
      return `'${unquote(value)}'`;
    default:
      return value;
  }
}

function cppVal(type: ArgType, value: string): string {
  switch (cppBase(type)) {
    case "ListNode":
      return value == "None" ? "nullptr" : `listDeserialize(${escapeArray(value)})`;
    case "TreeNode":
      return value == "None" ? "nullptr" : `treeDeserialize(${escapeArray(value)})`;
    case "Array": case "ArrayList":
      return `vecDeserialize<${cppTypeName((type as {elem: ArgType}).elem)}>(${escapeArray(value)})`;
    default:
      return cppPrimLiteral(type, value);
  }
}

// target = retval/outparam val; assert(output/outparam, target)
function cppTargetAndAssert(question: ParsedQuestion, outType: ArgType,
                            outName: string, i: number): string {
  const targetVal = cppVal(outType, question.testOutputs[i]?.value ?? "");
  let caseCode = "";
  switch (cppBase(outType)) {
    case "ListNode":
      caseCode += `    this->target = ${targetVal};\n`;
      caseCode += `    EXPECT_TRUE(listEqual(${outName}, target));\n`;
      break;
    case "TreeNode":
      caseCode += `    this->target = ${targetVal};\n`;
      caseCode += `    EXPECT_TRUE(treeEqual(${outName}, target));\n`;
      break;
    case "Array": case "ArrayList":
      caseCode += `    ${cppTypeName(outType)} target = ${targetVal};\n`;
      if (question.comp == "unordered") {
        caseCode += `    EXPECT_TRUE(vecSortedEqual(${outName}, target));\n`;
      }
      else {
        caseCode += `    EXPECT_EQ(${outName}, target);\n`;
      }
      break;
    case "double":
      caseCode += `    double target = ${targetVal};\n`;
      caseCode += `    EXPECT_NEAR(${outName}, target, `
        + `${typeof question.comp == "object" && question.comp.type == "double" ? question.comp.prec : 1e-5});\n`;
      break;
    default:
      caseCode += `    ${cppTypeName(outType)} target = ${targetVal};\n`;
      caseCode += `    EXPECT_EQ(${outName}, target);\n`;
  }
  return caseCode;
}

function generateCppTestCase(question: ParsedQuestion, i: number): string {
  let caseCode = `TEST_F(Solution${question.qid}Test, case${i}) {\n`;
  // input
  for (let j = 0; j < question.args.length; j++) {
    const argType = question.args[j];
    const argVal = cppVal(argType, question.testInputs[i][j].value);
    switch (cppBase(argType)) {
      case "ListNode": case "TreeNode":
        caseCode += `    this->${question.argNames[j]} = ${argVal};\n`;
        break;
      default:
        caseCode += `    ${cppTypeName(argType)} ${question.argNames[j]} = ${argVal};\n`;
    }
  }
  // output
  const fnArgList = question.argNames.join(", ");
  // void
  if (question.ret == "void") {
    if (question.outParamIdx === undefined)
      throw new TestParseError("COMPTYPE", "Error resolving outparam for void-returning question");
    caseCode += `    solution.${question.methodName}(${fnArgList});\n`;
    caseCode += cppTargetAndAssert(question, question.args[question.outParamIdx],
      question.argNames[question.outParamIdx], i);
  }
  // non void
  else {
    switch (cppBase(question.ret)) {
      case "ListNode": case "TreeNode":
        caseCode += `    this->output = solution.${question.methodName}(${fnArgList});\n`;
        break;
      default:
        caseCode += `    ${cppTypeName(question.ret)} output = solution.${question.methodName}(${fnArgList});\n`;
    }
    caseCode += cppTargetAndAssert(question, question.ret, "output", i);
  }
  caseCode += "}\n\n";

  return caseCode;
}

