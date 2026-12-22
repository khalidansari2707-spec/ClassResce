import { SLOTS, FREE_ROOMS, ROOMS } from "./data.js";

// Read-only room utilization from the current APPROVED timetable.
// Each room has 3 slots in the sample day; percent = used / 3. No invented capacity.
export function computeRoomUtilization(currentTimetable) {
  return ROOMS.map((room) => {
    const usedSlots = [...new Set(currentTimetable.filter((e) => e.room === room).map((e) => e.slot))];
    const used = usedSlots.length;
    return {
      room,
      used,
      total: SLOTS.length,
      percent: Math.round((used / SLOTS.length) * 100),
      usedSlots,
      freeSlots: SLOTS.map((s) => s.id).filter((id) => !usedSlots.includes(id)),
      inFreeWindows: FREE_ROOMS[room] ?? [], // only rooms listed in the PS free table have windows
    };
  });
}
