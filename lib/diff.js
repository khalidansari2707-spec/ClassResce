import { ORIGINAL_TIMETABLE, slotLabel } from "./data.js";

// Original-vs-current diff — drives changed labels AND the student notice,
// so changes from earlier disruptions never disappear.
export function diffsFromOriginal(current) {
  const diffs = [];
  for (const orig of ORIGINAL_TIMETABLE) {
    const cur = current.find((e) => e.id === orig.id);
    if (!cur) continue;
    const parts = [];
    if (cur.slot !== orig.slot) parts.push(`Time ${slotLabel(orig.slot)} → ${slotLabel(cur.slot)}`);
    if (cur.faculty !== orig.faculty) parts.push(`${orig.faculty} → ${cur.faculty}`);
    if (cur.room !== orig.room) parts.push(`${orig.room} → ${cur.room}`);
    if (parts.length) diffs.push({ orig, cur, parts });
  }
  return diffs;
}

export function buildNoticeText(current) {
  const diffs = diffsFromOriginal(current);
  if (!diffs.length) return "No confirmed changes yet. All classes will run as scheduled.";
  const lines = diffs.map((d) => {
    const timePart = d.cur.slot !== d.orig.slot ? `, ${slotLabel(d.orig.slot)} to ${slotLabel(d.cur.slot)}` : `, ${slotLabel(d.cur.slot)}`;
    return `• ${d.cur.className} ${d.cur.subject}${timePart}: ${d.parts.filter((p) => !p.startsWith("Time ")).join(" | ")}`;
  });
  return `📢 ClassRescue Update — today's changes:\n${lines.join("\n")}`;
}
