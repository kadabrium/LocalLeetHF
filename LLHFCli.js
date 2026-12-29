import { readFile } from "node:fs/promises";
import path from "node:path";
import { DatasetLoader } from "./DatasetLoader.ts";
import { setWarningSink, logWarning as m_log, parseQuestion } from "./InputParser.ts";
import { getBySolnFile } from "./SolnFileParser.js";
import {generateTests} from "./TestGenerator.ts";
import { writeFileSync } from "node:fs";


// ------ main -----------

if (import.meta.main) {
  const loader = new DatasetLoader();
  await loader.ensureAvailable();
 /* const meetingScheduler = await loader.getBySlug("meeting-scheduler");
  const isMatch = await loader.getById(10);
  const medianOfTwo = await loader.getById((await loader.findByMethod("findMedianSortedArrays"))[0].questionId);
  console.log(meetingScheduler.questionDesc);
  console.log(isMatch.entryPoint);
  console.log(medianOfTwo.questionId);*/

 
  const ques = await getBySolnFile(
    "./language-examples/src/Q0078_subsets.cpp",
    8,
    "FIRST",
    loader
  );
  //await generatePyTests(ques, "0051.n-queens.py", "./language-examples");
  await generateTests(ques, "cpp", "Q0078_subsets.cpp", "./language-examples");


}