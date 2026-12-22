import { clone } from "./data.js";
import { validateTimetable } from "./validator.js";

// Normalise a solver preview into one list of old -> new changes.
// Same-slot fixes, time-shifts and repairs each appear exactly once.
export function previewChanges(preview) {
  if (!preview) return [];
  const byEntry = new Map();
  const add = (c) => {
    if (!c?.entryId) return;
    const existing = byEntry.get(c.entryId);
    if (existing) { existing.isRepair = existing.isRepair || !!c.isRepair; return; }
    byEntry.set(c.entryId, c);
  };
  for (const f of preview.appliedFixes ?? []) add({ ...f, kind: f.kind ?? "same-slot" });
  for (const s of preview.shiftProposals ?? []) add({ ...s, kind: "shift" });
  for (const r of preview.repairs ?? []) {
    if (r.newFix) add({ ...r.newFix, kind: r.newFix.kind ?? "same-slot", isRepair: true });
  }
  return [...byEntry.values()];
}

// Build the candidate timetable for an approved preview and re-run the auditor.
// Returns { candidate, validation } — caller must apply ONLY if validation.ok.
export function applyApprovedPreview(currentTimetable, preview) {
  const candidate = clone(currentTimetable);
  for (const c of previewChanges(preview)) {
    const e = candidate.find((x) => x.id === c.entryId);
    if (!e) continue;
    if (c.kind === "shift") { e.slot = c.toSlot; }
    if (c.newTeacher) e.faculty = c.newTeacher;
    if (c.newRoom) e.room = c.newRoom;
  }
  return { candidate, validation: validateTimetable(candidate) };
}
