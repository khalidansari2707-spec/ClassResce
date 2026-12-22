import { SLOTS, TEACHERS, ROOMS } from "./data.js";

const ALL = { from: SLOTS[0].id, to: SLOTS[SLOTS.length - 1].id };
const slotByStart = (h) => SLOTS.find((s) => s.start === h)?.id ?? null;
const slotByEnd = (h) => SLOTS.find((s) => s.end === h)?.id ?? null;
const normHour = (h) => (h === 1 ? 12 : h); // 1pm in this timetable = "12-1" slot era

function canonTeacher(raw) {
  if (!raw) return null;
  const clean = String(raw).toLowerCase().replace(/\b(sir|madam|mam|mr|mrs|ms|professor|teacher)\b/g, "").trim();
  return TEACHERS.find((t) => t.toLowerCase() === clean) ?? null;
}
function canonRoom(raw) {
  if (raw == null) return null;
  const s = String(raw).toLowerCase().replace(/room\s*/, "").replace(/\s+/g, " ").trim();
  const lab = s.match(/lab\s*([12])/);
  if (lab) return `Lab ${lab[1]}`;
  if (["301", "302", "303"].includes(s)) return s;
  return ROOMS.find((r) => r.toLowerCase() === s) ?? null;
}

function mentionTeachers(msg) {
  const found = [];
  for (const t of TEACHERS) if (new RegExp(`\\b${t}\\b`, "i").test(msg)) found.push(t);
  return found;
}
function mentionRooms(msg) {
  if (/\bboth\s+labs?\b/i.test(msg)) return ["Lab 1", "Lab 2"];
  const found = [];
  for (const m of msg.matchAll(/\blab\s*([12])\b/gi)) found.push(`Lab ${m[1]}`);
  for (const m of msg.matchAll(/\broom\s*(301|302|303)\b/gi)) found.push(m[1]);
  if (!found.length) for (const m of msg.matchAll(/\b(301|302|303)\b/g)) found.push(m[1]);
  return [...new Set(found)];
}

function parseTime(msg) {
  const m = msg.match(/(\d{1,2})\s*(?:[-–]|to)\s*(\d{1,2})/);
  if (m) {
    const from = slotByStart(normHour(+m[1]));
    const to = slotByEnd(+m[2] === 1 ? 13 : +m[2]);
    if (from && to) return { from, to };
  }
  const after = msg.match(/(?:after|post|from|onwards|ke\s*baad|baad\s*me|starting)\s*(\d{1,2})/i)
    || msg.match(/(\d{1,2})\s*(?:onwards|se\s*shuru|ke\s*baad)/i);
  if (after) {
    const from = slotByStart(normHour(+after[1]));
    if (from) return { from, to: ALL.to };
  }
  if (/\btoday\b|full\s*day|poora\s*din|all\s*day/i.test(msg)) return { ...ALL };
  return { ...ALL }; // no time mentioned -> whole day against that entity
}

export function parseRuleBased(message, pendingClarification = null) {
  const msg = String(message ?? "");
  const pending = pendingClarification?.partial ?? null;
  const rooms = mentionRooms(msg);
  const teachers = mentionTeachers(msg);

  // Clarification follow-up: user just replies with a name ("Patil").
  if (pending && !pending.name && (teachers.length || rooms.length)) {
    const type = pending.type || (teachers.length ? "teacher" : "room");
    const name = type === "teacher" ? teachers[0] : rooms;
    const names = Array.isArray(name) ? name : [name];
    return {
      type, name: names.length === 1 ? names[0] : names,
      from: pending.from ?? ALL.from, to: pending.to ?? ALL.to,
      unclear: false, question: null,
    };
  }

  if (!teachers.length && !rooms.length) {
    const asksTeacher = /\bsir|teacher|madam|mam|professor|faculty\b/i.test(msg);
    const asksRoom = /\blab|room|classroom\b/i.test(msg);
    const partial = {
      type: asksTeacher && !asksRoom ? "teacher" : asksRoom && !asksTeacher ? "room" : pending?.type ?? null,
      name: null,
      from: /\btoday\b/i.test(msg) ? ALL.from : pending?.from ?? null,
      to: /\btoday\b/i.test(msg) ? ALL.to : pending?.to ?? null,
    };
    return {
      ...partial, unclear: true,
      question: asksRoom && !asksTeacher ? "Which lab or room is unavailable?" : "Which sir will not be coming today?",
    };
  }

  const time = parseTime(msg);
  // Whichever entity appears first in the sentence decides the type.
  const roomPos = rooms.length ? msg.search(new RegExp(rooms[0].replace(" ", "\\s*"), "i")) : -1;
  const teacherPos = teachers.length ? msg.search(new RegExp(`\\b${teachers[0]}\\b`, "i")) : -1;
  if (rooms.length && (teacherPos === -1 || roomPos < teacherPos)) {
    return { type: "room", name: rooms.length === 1 ? rooms[0] : rooms, ...time, unclear: false, question: null };
  }
  return { type: "teacher", name: teachers[0], ...time, unclear: false, question: null };
}

function validateLLMOutput(out) {
  if (!out || typeof out !== "object") return null;
  const type = String(out.type ?? "").toLowerCase();
  if (type !== "teacher" && type !== "room") return null;
  const rawNames = out.names ?? out.name ?? [];
  const list = Array.isArray(rawNames) ? rawNames : [rawNames];
  const names = list.map((n) => (type === "teacher" ? canonTeacher(n) : canonRoom(n))).filter(Boolean);
  const from = SLOTS.some((s) => s.id === out.from) ? out.from : null;
  const to = SLOTS.some((s) => s.id === out.to) ? out.to : null;
  if (out.unclear || !names.length || !from || !to) {
    return {
      type, name: null, from, to, unclear: true,
      question: typeof out.question === "string" && out.question ? out.question : "Which sir will not be coming today?",
    };
  }
  return { type, name: names.length === 1 ? names[0] : names, from, to, unclear: false, question: null };
}

export async function parseWithLLM(message, pendingClarification, apiKey, model) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: model || "gpt-4o-mini",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              `You parse a college timetable disruption message into JSON only. Schema: ` +
              `{"type":"teacher"|"room","name":string|string[],"from":"10-11"|"11-12"|"12-1","to":"10-11"|"11-12"|"12-1","unclear":bool,"question":string|null}. ` +
              `Teachers allowed: Patil, Joshi, Kulkarni, Deshmukh. Rooms allowed: 301,302,303,Lab 1,Lab 2. ` +
              `Slots are 10-11, 11-12, 12-1. "after 11"/"post 11" means from 11-12 to 12-1. "today" means 10-11 to 12-1. ` +
              `If the person/room is not named, set unclear=true and ask a short question in clear, professional English; never guess a name. ` +
              `${pendingClarification ? `There is a pending clarification: ${JSON.stringify(pendingClarification)}. If the message only gives the missing name, merge it into the pending partial.` : ""}`,
          },
          { role: "user", content: String(message ?? "") },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content ?? "";
    return validateLLMOutput(JSON.parse(content));
  } catch {
    return null; // API fail/timeout -> caller falls back to rule-based parser
  } finally {
    clearTimeout(timer);
  }
}

export async function parseMessage(message, pendingClarification, env = {}) {
  const key = env.LLM_API_KEY || env.OPENAI_API_KEY;
  if (key) {
    const llm = await parseWithLLM(message, pendingClarification, key, env.LLM_MODEL);
    if (llm) return llm;
  }
  return parseRuleBased(message, pendingClarification);
}
