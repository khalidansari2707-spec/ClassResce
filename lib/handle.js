import { parseMessage } from "./parser.js";
import { solve } from "./solver.js";
import { validateTimetable } from "./validator.js";
import { clone } from "./data.js";

export async function handleRescue(body = {}, env = {}) {
  const currentTimetable = Array.isArray(body.currentTimetable) ? body.currentTimetable : [];
  const disruptions = Array.isArray(body.disruptions) ? body.disruptions : [];
  const parsed = await parseMessage(body.message ?? "", body.pendingClarification ?? null, env);

  if (parsed.unclear) {
    return {
      parsed,
      affected: [], appliedFixes: [], shiftProposals: [], repairs: [], unresolved: [],
      validation: validateTimetable(currentTimetable),
      updatedTimetable: clone(currentTimetable),
      updatedDisruptions: clone(disruptions),
      pendingClarification: { question: parsed.question, partial: { type: parsed.type, name: null, from: parsed.from, to: parsed.to } },
    };
  }

  const newDisruption = { type: parsed.type, name: parsed.name, from: parsed.from, to: parsed.to };
  // Manual "resource down" cells from the Backup Resource Pool: treated as
  // disruptions for solving, but NOT persisted into updatedDisruptions.
  const extraDown = (Array.isArray(body.resourceDown) ? body.resourceDown : []).filter(
    (d) => d && (d.type === "teacher" || d.type === "room") && d.name && d.from && d.to
  );
  const allDisruptions = [...disruptions, newDisruption, ...extraDown];
  const result = solve(currentTimetable, allDisruptions);

  return {
    parsed: { ...parsed, unclear: false, question: null },
    ...result,
    updatedDisruptions: clone([...disruptions, newDisruption]),
    pendingClarification: null,
  };
}
