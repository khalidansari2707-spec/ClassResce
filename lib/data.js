export const SLOTS = [
  { id: "10-11", start: 10, end: 11, label: "10–11" },
  { id: "11-12", start: 11, end: 12, label: "11–12" },
  { id: "12-1", start: 12, end: 13, label: "12–1" },
];

export const slotIndex = (id) => SLOTS.findIndex((s) => s.id === id);
export const slotLabel = (id) => SLOTS.find((s) => s.id === id)?.label ?? id;

export const TEACHERS = ["Patil", "Joshi", "Kulkarni", "Deshmukh"];
export const ROOMS = ["301", "302", "303", "Lab 1", "Lab 2"];
export const ROOM_TYPE = {
  "301": "classroom",
  "302": "classroom",
  "303": "classroom",
  "Lab 1": "lab",
  "Lab 2": "lab",
};

// Strict free windows from the problem statement's second table.
export const FREE_TEACHERS = {
  Joshi: ["10-11", "11-12"],
  Deshmukh: ["11-12", "12-1"],
  Kulkarni: ["12-1"],
};
export const FREE_TEACHER_LABELS = {
  Joshi: "10–12",
  Deshmukh: "11–1",
  Kulkarni: "12–1",
};
export const FREE_ROOMS = {
  "303": ["10-11", "11-12", "12-1"],
  "Lab 1": ["12-1"],
};

// Sample timetable — exactly as given in the PS. First row: 10–11 | SY-A | DSA | Patil | 301
export const ORIGINAL_TIMETABLE = [
  { id: "e1", slot: "10-11", className: "SY-A", subject: "DSA", faculty: "Patil", room: "301", type: "theory" },
  { id: "e2", slot: "11-12", className: "SY-A", subject: "DBMS Lab", faculty: "Kulkarni", room: "Lab 2", type: "lab" },
  { id: "e3", slot: "11-12", className: "SY-B", subject: "DSA", faculty: "Patil", room: "302", type: "theory" },
  { id: "e4", slot: "12-1", className: "SY-B", subject: "Maths", faculty: "Joshi", room: "302", type: "theory" },
];

export const clone = (v) => JSON.parse(JSON.stringify(v));
export const originalById = (id) => ORIGINAL_TIMETABLE.find((e) => e.id === id);
