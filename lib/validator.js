// Shared validator — used by the server (solver) AND the frontend (Shift Confirm).
// A clash = same slot: one teacher in two classes, one class with two lectures,
// or one room with two classes.
export function validateTimetable(entries) {
  const clashes = [];
  const bySlot = new Map();
  for (const e of entries) {
    if (!bySlot.has(e.slot)) bySlot.set(e.slot, []);
    bySlot.get(e.slot).push(e);
  }
  let teacherOk = true, classOk = true, roomOk = true;
  for (const [slot, list] of bySlot) {
    const seen = { faculty: new Set(), className: new Set(), room: new Set() };
    for (const e of list) {
      if (seen.faculty.has(e.faculty)) { teacherOk = false; clashes.push(`${slot}: teacher ${e.faculty} has two classes`); }
      if (seen.className.has(e.className)) { classOk = false; clashes.push(`${slot}: class ${e.className} has two lectures`); }
      if (seen.room.has(e.room)) { roomOk = false; clashes.push(`${slot}: room ${e.room} has two classes`); }
      seen.faculty.add(e.faculty); seen.className.add(e.className); seen.room.add(e.room);
    }
  }
  return { teacher: teacherOk, class: classOk, room: roomOk, ok: teacherOk && classOk && roomOk, clashes };
}
