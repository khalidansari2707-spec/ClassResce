import {
  SLOTS, TEACHERS, ROOMS, ROOM_TYPE, FREE_TEACHERS, FREE_TEACHER_LABELS, FREE_ROOMS,
  slotIndex, slotLabel, clone, originalById,
} from "./data.js";
import { validateTimetable } from "./validator.js";

const namesOf = (d) => (Array.isArray(d.name) ? d.name : [d.name]);
const coversSlot = (d, slotId) => {
  const i = slotIndex(slotId);
  return i >= slotIndex(d.from) && i <= slotIndex(d.to);
};
const teacherDisruptedAt = (name, slot, ds) =>
  ds.some((d) => d.type === "teacher" && namesOf(d).includes(name) && coversSlot(d, slot));
const roomDisruptedAt = (name, slot, ds) =>
  ds.some((d) => d.type === "room" && namesOf(d).includes(name) && coversSlot(d, slot));
const entryDisrupted = (e, ds) =>
  teacherDisruptedAt(e.faculty, e.slot, ds) || roomDisruptedAt(e.room, e.slot, ds);

const facultyBusy = (entries, slot, faculty, exceptId) =>
  entries.some((e) => e.id !== exceptId && e.slot === slot && e.faculty === faculty);
const roomBusy = (entries, slot, room, exceptId) =>
  entries.some((e) => e.id !== exceptId && e.slot === slot && e.room === room);

function pickTeacher(entry, simulated, ds) {
  const slot = entry.slot;
  const cands = TEACHERS.filter(
    (t) =>
      t !== entry.faculty &&
      (FREE_TEACHERS[t] ?? []).includes(slot) &&
      !teacherDisruptedAt(t, slot, ds) &&
      !facultyBusy(simulated, slot, t, entry.id)
  );
  const score = (t) => {
    let s = 0;
    for (const o of simulated) {
      if (o.faculty !== t) continue;
      if (o.className === entry.className && o.id !== entry.id) s += 30; // same class continuity
      if (o.subject === entry.subject) s += 20; // same subject elsewhere
      s -= 2; // load balancing
    }
    return s;
  };
  cands.sort((a, b) => score(b) - score(a) || a.localeCompare(b));
  return cands[0] ?? null;
}

const desiredRoomType = (entry) => (entry.type === "lab" ? "lab" : "classroom");

function pickRoom(entry, slot, simulated, ds) {
  const cands = ROOMS.filter(
    (r) =>
      ROOM_TYPE[r] === desiredRoomType(entry) &&
      (FREE_ROOMS[r] ?? []).includes(slot) &&
      !roomDisruptedAt(r, slot, ds) &&
      !roomBusy(simulated, slot, r, entry.id)
  );
  cands.sort();
  return cands[0] ?? null;
}

function teacherReason(t, slot) {
  return `${t} is free at ${slotLabel(slot)} (free period ${FREE_TEACHER_LABELS[t] ?? ""}) and creates no clash in this slot`;
}

function findShift(entry, simulated, ds) {
  const fromIdx = slotIndex(entry.slot);
  const targets = SLOTS.map((s) => s.id)
    .filter((id) => id !== entry.slot)
    .sort((a, b) => Math.abs(slotIndex(a) - fromIdx) - Math.abs(slotIndex(b) - fromIdx) || slotIndex(b) - slotIndex(a));

  for (const target of targets) {
    if (simulated.some((e) => e.id !== entry.id && e.slot === target && e.className === entry.className)) continue;

    // Teacher: original faculty first (moving with his class), then free-window teachers.
    const teacherOptions = [];
    if (!teacherDisruptedAt(entry.faculty, target, ds) && !facultyBusy(simulated, target, entry.faculty, entry.id)) {
      teacherOptions.push(entry.faculty);
    }
    const extra = pickTeacher({ ...entry, slot: target }, simulated, ds);
    if (extra && extra !== entry.faculty) teacherOptions.push(extra);
    if (!teacherOptions.length) continue;

    // Room: suitable free room at target (original room allowed if free there).
    const roomOptions = [];
    if (
      ROOM_TYPE[entry.room] === desiredRoomType(entry) &&
      !roomDisruptedAt(entry.room, target, ds) &&
      !roomBusy(simulated, target, entry.room, entry.id)
    ) roomOptions.push(entry.room);
    const freeRoom = pickRoom(entry, target, simulated, ds);
    if (freeRoom && freeRoom !== entry.room) roomOptions.push(freeRoom);
    if (!roomOptions.length) continue;

    for (const teacher of teacherOptions) {
      for (const room of roomOptions) {
        const trial = simulated.map((e) =>
          e.id === entry.id ? { ...e, slot: target, faculty: teacher, room } : e
        );
        if (!validateTimetable(trial).ok) continue;
        return {
          entryId: entry.id,
          fromSlot: entry.slot, toSlot: target,
          oldTeacher: entry.faculty, newTeacher: teacher, teacher,
          oldRoom: entry.room, newRoom: room,
          reason: `${entry.className} is free at ${slotLabel(target)}; ${teacher} is free then, and ${room} (${ROOM_TYPE[room]}) is available — no clash`,
        };
      }
    }
  }
  return null;
}

function differsFromOriginal(entry) {
  const o = originalById(entry.id);
  return !!o && (o.faculty !== entry.faculty || o.room !== entry.room || o.slot !== entry.slot);
}

function unresolvedReason(entry, needTeacher, needRoom) {
  if (needRoom && entry.type === "lab") return "No lab is free in this slot, and there is no other period where the lab, teacher and class are all free";
  if (needRoom) return "No suitable room is free in this slot, and no other period is free either";
  if (needTeacher) return "No teacher is free in this slot, and the class cannot be shifted to any other period";
  return "No fix could be found";
}

export function solve(currentTimetable, disruptions) {
  const working = clone(currentTimetable); // returned as updatedTimetable (proposals NOT applied)
  const simulated = clone(currentTimetable); // working + accepted proposals (for later checks)
  const affectedSnapshot = working
    .filter((e) => entryDisrupted(e, disruptions))
    .sort((a, b) => slotIndex(a.slot) - slotIndex(b.slot) || a.className.localeCompare(b.className))
    .map((e) => ({ entryId: e.id, className: e.className, subject: e.subject, slot: e.slot, faculty: e.faculty, room: e.room }));

  const appliedFixes = [];
  const shiftProposals = [];
  const repairs = [];
  const unresolved = [];

  for (const snap of affectedSnapshot) {
    const entry = simulated.find((e) => e.id === snap.entryId);
    if (!entry || !entryDisrupted(entry, disruptions)) continue;
    // A "repair" only when a PREVIOUS fix is actually broken — not merely
    // because the entry also differs from the original (e.g. a room move
    // must not be reported as the earlier teacher fix breaking).
    const orig = originalById(entry.id);
    const facultyBroken = !!orig && entry.faculty !== orig.faculty && teacherDisruptedAt(entry.faculty, entry.slot, disruptions);
    const roomBroken = !!orig && entry.room !== orig.room && roomDisruptedAt(entry.room, entry.slot, disruptions);
    const slotBroken = !!orig && entry.slot !== orig.slot;
    const isRepair = facultyBroken || roomBroken || slotBroken;
    const wasChanged = isRepair;
    const needTeacher = teacherDisruptedAt(entry.faculty, entry.slot, disruptions);
    const needRoom = roomDisruptedAt(entry.room, entry.slot, disruptions);

    const newTeacher = needTeacher ? pickTeacher(entry, simulated, disruptions) : entry.faculty;
    const newRoom = needRoom ? pickRoom(entry, entry.slot, simulated, disruptions) : entry.room;

    if (newTeacher && newRoom) {
      const change = {
        entryId: entry.id, kind: "same-slot", slot: entry.slot,
        oldTeacher: entry.faculty, newTeacher,
        oldRoom: entry.room, newRoom,
        reason: needTeacher ? teacherReason(newTeacher, entry.slot) : `${newRoom} is free in this slot and is the right type of room`,
      };
      const prevFaculty = entry.faculty;
      const prevRoom = entry.room;
      const apply = (list) => {
        const t = list.find((e) => e.id === entry.id);
        t.faculty = newTeacher; t.room = newRoom;
      };
      apply(working); apply(simulated);
      if (wasChanged) {
        repairs.push({
          entryId: entry.id,
          message: `Previous fix is no longer valid — ${[facultyBroken ? prevFaculty : null, roomBroken ? prevRoom : null].filter(Boolean).join(" / ") || "the shifted placement"} is no longer available. A new fix has been applied.`,
          newFix: change,
        });
      } else {
        appliedFixes.push(change);
      }
      continue;
    }

    const proposal = findShift(entry, simulated, disruptions);
    if (proposal) {
      shiftProposals.push(proposal);
      const t = simulated.find((e) => e.id === entry.id);
      t.slot = proposal.toSlot; t.faculty = proposal.newTeacher; t.room = proposal.newRoom;
      if (wasChanged) {
        repairs.push({
          entryId: entry.id,
          message: "Previous fix is no longer valid — no same-slot replacement exists, so a time-shift has been proposed. It will apply only after you confirm.",
          newFix: { kind: "shift", ...proposal },
        });
      }
      continue;
    }

    const reason = unresolvedReason(entry, needTeacher, needRoom);
    unresolved.push({ entryId: entry.id, className: entry.className, subject: entry.subject, slot: entry.slot, reason });
    if (wasChanged) {
      repairs.push({
        entryId: entry.id,
        message: "Previous fix is no longer valid — and no new fix could be found. This class is unresolved.",
        newFix: null,
      });
    }
  }

  return {
    affected: affectedSnapshot,
    appliedFixes,
    shiftProposals,
    repairs,
    unresolved,
    validation: validateTimetable(working),
    updatedTimetable: working,
  };
}
