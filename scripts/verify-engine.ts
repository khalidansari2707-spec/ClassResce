// ClassRescue engine verification (tests A-G from the plan).
// Run: node scripts/verify-engine.ts
import { handleRescue } from "../lib/handle.js";
import { ORIGINAL_TIMETABLE, clone } from "../lib/data.js";
import { previewChanges, applyApprovedPreview } from "../lib/preview.js";
import { buildNoticeText } from "../lib/diff.js";
import { computeRoomUtilization } from "../lib/utilization.js";

let failures = 0;
const check = (label, cond, detail = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${detail ? "  — " + detail : ""}`);
  if (!cond) failures++;
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function preview(state, message) {
  return handleRescue(
    { message, currentTimetable: state.tt, disruptions: state.ds, pendingClarification: null },
    {}
  );
}
function approve(state, resp) {
  const { candidate, validation } = applyApprovedPreview(state.tt, resp);
  if (!validation.ok) throw new Error("AUDITOR FAILED on approve: " + validation.clashes.join("; "));
  state.tt = candidate;
  state.ds = resp.updatedDisruptions;
  return candidate;
}
const byId = (tt, id) => tt.find((e) => e.id === id);

// ---- A. Patil after 11 -> approve. Only 11-12 SY-B changes.
const sA = { tt: clone(ORIGINAL_TIMETABLE), ds: [] };
const rA = await preview(sA, "Patil sir is on leave after 11");
check("A parsed Patil from 11-12", rA.parsed.type === "teacher" && rA.parsed.name === "Patil" && rA.parsed.from === "11-12");
approve(sA, rA);
const changedA = ORIGINAL_TIMETABLE.filter((o) => !eq(byId(sA.tt, o.id), o)).map((o) => o.id);
check("A only 11-12 SY-B changed", eq(changedA, ["e3"]) && byId(sA.tt, "e3").faculty === "Joshi" && byId(sA.tt, "e3").slot === "11-12" && byId(sA.tt, "e3").room === "302", JSON.stringify(changedA));

// ---- B. Room 302 unavailable today -> approve. Both SY-B move to 303; teacher fix from A stays.
const rB = await preview(sA, "Room 302 is unavailable today");
approve(sA, rB);
check("B both SY-B classes in Room 303", byId(sA.tt, "e3").room === "303" && byId(sA.tt, "e4").room === "303");
check("B teacher fix from A stays (Joshi at 11-12)", byId(sA.tt, "e3").faculty === "Joshi");

// ---- C. Lab 2 PCs down -> SY-A DBMS Lab proposed at 12-1, Lab 1, Kulkarni (preview only).
const rC = await preview(sA, "Lab 2 PCs are down today");
const changesC = previewChanges(rC);
check("C proposed at 12-1 Lab 1 Kulkarni",
  changesC.length === 1 && changesC[0].kind === "shift" && changesC[0].toSlot === "12-1" && changesC[0].newRoom === "Lab 1" && changesC[0].newTeacher === "Kulkarni",
  JSON.stringify(changesC));
check("C timetable unchanged before approval (preview only)", byId(sA.tt, "e2").slot === "11-12" && byId(sA.tt, "e2").room === "Lab 2");
sA.ds = rC.updatedDisruptions; // disruption recorded even though preview not approved

// ---- D. Both labs down -> SY-A DBMS Lab cannot be fixed.
const rD = await preview(sA, "Both labs are down today");
check("D SY-A DBMS Lab cannot be fixed",
  rD.unresolved.some((u) => u.entryId === "e2") && !previewChanges(rD).some((c) => c.entryId === "e2"),
  JSON.stringify(rD.unresolved));

// ---- E. "Sir won't come today" -> asks which sir, no changes.
const sE = { tt: clone(ORIGINAL_TIMETABLE), ds: [] };
const rE = await preview(sE, "Sir won't come today");
check("E unclear, asks which sir, no changes",
  rE.parsed.unclear === true && /which sir/i.test(rE.parsed.question ?? "") && eq(rE.updatedTimetable, ORIGINAL_TIMETABLE) && eq(rE.updatedDisruptions, []));

// ---- F. Reject a preview -> timetable and notice unchanged.
const sF = { tt: clone(ORIGINAL_TIMETABLE), ds: [] };
const rF = await preview(sF, "Patil sir is on leave after 11");
// (reject = simply do not approve; disruption stays recorded)
check("F reject leaves timetable and notice unchanged",
  eq(sF.tt, ORIGINAL_TIMETABLE) && buildNoticeText(sF.tt).includes("No confirmed changes") && rF.updatedDisruptions.length === 1);

// ---- G. Utilization on the original timetable.
const util = Object.fromEntries(computeRoomUtilization(ORIGINAL_TIMETABLE).map((u) => [u.room, u.percent]));
check("G utilization 301=33 302=67 303=0 Lab1=0 Lab2=33",
  eq(util, { "301": 33, "302": 67, "303": 0, "Lab 1": 0, "Lab 2": 33 }),
  JSON.stringify(util));

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL ENGINE TESTS PASSED");
process.exit(failures ? 1 : 0);
