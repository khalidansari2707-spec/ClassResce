import { Fragment, useMemo, useState } from "react";
import { ORIGINAL_TIMETABLE, SLOTS, slotLabel, clone, FREE_TEACHERS, FREE_ROOMS, TEACHERS } from "../lib/data.js";
import { validateTimetable } from "../lib/validator.js";
import { parseRuleBased } from "../lib/parser.js";
import { solve } from "../lib/solver.js";
import { previewChanges, applyApprovedPreview } from "../lib/preview.js";
import { diffsFromOriginal, buildNoticeText } from "../lib/diff.js";
import { computeRoomUtilization } from "../lib/utilization.js";

const TEST_CHIPS = [
  "Patil sir is on leave after 11",
  "Lab 2 PCs are down today",
  "Joshi sir is on leave after 11",
  "Lab 1 and Lab 2 are both down",
  "Sir won't come today",
];

const POOL_RESOURCES = [
  { name: "Joshi", kind: "teacher", icon: "👤" },
  { name: "Deshmukh", kind: "teacher", icon: "👤" },
  { name: "Kulkarni", kind: "teacher", icon: "👤" },
  { name: "Room 303", kind: "room", icon: "🏫", room: "303" },
  { name: "Lab 1", kind: "room", icon: "⚗️", room: "Lab 1" },
];

const PHASES = ["Analysing", "Previous Recovery Affected", "Recovery Successful", "No Feasible Solution"];
const PHASE_INDEX = { analysing: 0, affected: 1, success: 2, "no-solution": 3 };

export default function App() {
  // `current` is always the APPROVED timetable — previews never touch it.
  const [current, setCurrent] = useState(() => clone(ORIGINAL_TIMETABLE));
  const [disruptions, setDisruptions] = useState([]);
  const [pendingClarification, setPendingClarification] = useState(null);
  const [preview, setPreview] = useState(null);
  const [unresolved, setUnresolved] = useState([]);
  const [needsActionIds, setNeedsActionIds] = useState(new Set());
  const [affectedIds, setAffectedIds] = useState(new Set());
  const [repairs, setRepairs] = useState([]);
  const [parsed, setParsed] = useState(null);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState(null);
  const [history, setHistory] = useState([]); // snapshots { timetable, disruptions } for Undo
  const [manualDown, setManualDown] = useState(() => new Set());

  const manualDisruptions = () =>
    [...manualDown].map((key) => {
      const [name, slot] = key.split("|");
      return { type: TEACHERS.includes(name) ? "teacher" : "room", name, from: slot, to: slot };
    });

  function togglePoolCell(resource, slotId) {
    const key = `${resource}|${slotId}`;
    setManualDown((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  const diffs = useMemo(() => diffsFromOriginal(current), [current]);
  const diffById = useMemo(() => new Map(diffs.map((d) => [d.orig.id, d])), [diffs]);
  const validation = useMemo(() => validateTimetable(current), [current]);
  const noticeText = useMemo(() => buildNoticeText(current), [current]);
  const previewList = useMemo(() => previewChanges(preview), [preview]);
  const previewAudit = useMemo(
    () => (preview ? applyApprovedPreview(current, preview).validation : null),
    [preview, current]
  );
  const utilization = useMemo(() => computeRoomUtilization(current), [current]);
  const shareText = unresolved.length
    ? noticeText + "\n\n⚠ Still pending:\n" + unresolved.map((u) => `• ${u.className} ${u.subject} (${slotLabel(u.slot)}) — ${u.reason}`).join("\n")
    : noticeText;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  function localRescue(msg) {
    const p = parseRuleBased(msg, pendingClarification);
    if (p.unclear) {
      return {
        parsed: p, affected: [], appliedFixes: [], shiftProposals: [], repairs: [], unresolved: [],
        updatedTimetable: clone(current), updatedDisruptions: clone(disruptions),
        pendingClarification: { question: p.question, partial: { type: p.type, name: null, from: p.from, to: p.to } },
      };
    }
    const newD = { type: p.type, name: p.name, from: p.from, to: p.to };
    const all = [...disruptions, newD, ...manualDisruptions()];
    return { parsed: { ...p, unclear: false }, ...solve(current, all), updatedDisruptions: [...disruptions, newD], pendingClarification: null };
  }

  async function send() {
    const msg = message.trim();
    if (!msg) { setStatus("Please describe the problem first."); return; }
    // Snapshot for Undo (timetable + disruptions together), discard any pending preview.
    setHistory((h) => [...h, { timetable: clone(current), disruptions: clone(disruptions) }]);
    setPreview(null);
    setPhase("analysing");
    setBusy(true);
    setStatus("Analysing…");
    let resp;
    try {
      const res = await fetch("/api/rescue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, currentTimetable: current, disruptions, pendingClarification, resourceDown: manualDisruptions() }),
      });
      if (!res.ok) throw new Error("API " + res.status);
      resp = await res.json();
    } catch {
      resp = localRescue(msg);
      setStatus("API unreachable — running on the local rule-based engine.");
    }
    setBusy(false);
    setParsed(resp.parsed ?? null);
    // Disruption is RECORDED immediately (even if the preview is later rejected).
    // The timetable is NOT changed — resp.updatedTimetable is only the preview candidate.
    if (resp.updatedDisruptions) setDisruptions(resp.updatedDisruptions);
    setPendingClarification(resp.pendingClarification ?? null);
    setRepairs(resp.repairs ?? []);
    setAffectedIds(new Set((resp.affected ?? []).map((a) => a.entryId)));
    if (resp.pendingClarification) {
      setPreview(null);
      setStatus("I need one clarification before I can propose a fix.");
      return;
    }
    const changes = previewChanges(resp);
    setPreview(resp);
    setUnresolved(resp.unresolved ?? []);
    if ((resp.repairs ?? []).length) setPhase("affected");
    else if (!changes.length) setPhase("no-solution");
    else setPhase("analysing");
    setStatus(changes.length
      ? "Preview ready — review it below, then Approve or Reject. Nothing has changed yet."
      : "No feasible solution was found for the affected class(es).");
  }

  function approvePreview() {
    if (!preview) return;
    // Re-run the auditor on the candidate before applying anything.
    const { candidate, validation: audit } = applyApprovedPreview(current, preview);
    if (!audit.ok) {
      setStatus("⚠ Approval blocked — the auditor found a clash: " + audit.clashes.join("; "));
      return;
    }
    setCurrent(candidate);
    setNeedsActionIds(new Set((preview.unresolved ?? []).map((u) => u.entryId)));
    setPreview(null);
    setAffectedIds(new Set());
    setPhase("success");
    setStatus("Approved ✓ — timetable and notice have been updated.");
  }

  function rejectPreview() {
    if (!preview) return;
    // Timetable + notice stay exactly as they were; disruption stays recorded.
    setNeedsActionIds(new Set((preview.affected ?? []).map((a) => a.entryId)));
    setUnresolved((preview.affected ?? []).map((a) => {
      const u = (preview.unresolved ?? []).find((x) => x.entryId === a.entryId);
      return u ?? { entryId: a.entryId, className: a.className, subject: a.subject, slot: a.slot, reason: "Awaiting an approved fix" };
    }));
    const hadFeasible = previewChanges(preview).length > 0;
    setPreview(null);
    setPhase(hadFeasible ? "affected" : "no-solution");
    setStatus("Preview rejected — timetable and notice are unchanged. Affected classes need action.");
  }

  function undo() {
    setHistory((h) => {
      if (!h.length) return h;
      const last = h[h.length - 1];
      setCurrent(clone(last.timetable));
      setDisruptions(clone(last.disruptions));
      return h.slice(0, -1);
    });
    setPreview(null);
    setPendingClarification(null);
    setNeedsActionIds(new Set());
    setUnresolved([]);
    setRepairs([]);
    setAffectedIds(new Set());
    setPhase(null);
    setStatus("Undone ✓ — timetable and disruption list restored together.");
  }

  async function copyNotice() {
    try { await navigator.clipboard.writeText(shareText); setStatus("Notice copied to clipboard ✓"); }
    catch { setStatus("Copy failed — please select the text manually."); }
  }

  const classes = ["SY-A", "SY-B"];
  const maxUsed = Math.max(...utilization.map((u) => u.used), 0);
  const roomUnavailable = (room) =>
    SLOTS.every((s) =>
      manualDown.has(`${room === "303" ? "Room 303" : room}|${s.id}`) ||
      disruptions.some((d) => d.type === "room" &&
        (Array.isArray(d.name) ? d.name : [d.name]).includes(room) &&
        SLOTS.findIndex((x) => x.id === d.from) <= SLOTS.findIndex((x) => x.id === s.id) &&
        SLOTS.findIndex((x) => x.id === s.id) <= SLOTS.findIndex((x) => x.id === d.to)));

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <div className="logo">CR</div>
          <div>
            <h1>ClassRescue</h1>
            <p>Timetable Emergency Room · Your day, rescued — without a single clash</p>
          </div>
        </div>
        <div className="top-actions">
          <button className="chip undo-btn" onClick={undo} disabled={!history.length}>↩ Undo last recovery</button>
          <span className="live-dot"></span><span className="live-text">LIVE · SY-A / SY-B</span>
        </div>
      </header>

      <main className="layout">
        <section className="board panel">
          <div className="panel-head">
            <h2>Today&apos;s Timetable</h2>
            <span className="hint">Approved timetable only · changes apply after you Approve a preview</span>
          </div>
          <div className="grid-table">
            <div className="grid-head">Class \ Time</div>
            {SLOTS.map((s) => <div className="grid-head" key={s.id}>{s.label}</div>)}
            {classes.map((cls) => (
              <Fragment key={cls}>
                <div className="grid-class">{cls}</div>
                {SLOTS.map((slot) => {
                  const e = current.find((x) => x.className === cls && x.slot === slot.id);
                  if (!e) return <div className="cell empty" key={cls + slot.id}><span className="free-note">— free —</span></div>;
                  const diff = diffById.get(e.id);
                  const needsAction = needsActionIds.has(e.id);
                  const inPreview = preview && (preview.affected ?? []).some((a) => a.entryId === e.id);
                  const cellCls = [diff ? "changed" : "", inPreview ? "affected" : "", needsAction ? "unfixed" : ""].filter(Boolean).join(" ");
                  return (
                    <div className={"cell " + cellCls} key={cls + slot.id}>
                      <span className="subject">{e.subject}</span>
                      <span className="meta">{e.faculty} · Room {e.room}</span>
                      <span className={"tag " + e.type}>{e.type === "lab" ? "Lab session" : "Theory"}</span>
                      {diff && <span className="diff-label">{diff.parts.join(" · ")}</span>}
                      {needsAction && <span className="needs-action">⚠ Needs action</span>}
                      {inPreview && !needsAction && <span className="needs-action">In preview…</span>}
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>

          {repairs.map((r, i) => (
            <div className="repair-banner" key={i}>
              <strong>⚠ Repair needed</strong>
              <p>{r.message}</p>
              <p>{r.newFix
                ? (r.newFix.kind === "shift"
                    ? `New proposal: ${r.newFix.fromSlot} → ${r.newFix.toSlot}, Room ${r.newFix.newRoom} — included in the preview below.`
                    : `New fix: ${r.newFix.oldTeacher ?? ""} → ${r.newFix.newTeacher ?? ""} (${r.newFix.reason ?? ""})`)
                : "No new fix could be found — this class is unresolved and the coordinator has been notified."}</p>
            </div>
          ))}
        </section>

        <aside className="console panel">
          <div className="panel-head"><h2>Rescue Console</h2></div>

          <label className="console-label" htmlFor="msgInput">What happened today? Describe it in your own words. (Ctrl+Enter to send)</label>
          <textarea
            id="msgInput" rows="3" value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); }}
            placeholder="e.g. Patil sir is on leave after 11"
          />
          <div className="chips">
            {TEST_CHIPS.map((t) => (
              <button key={t} className="chip" onClick={() => setMessage(t)}>{t}</button>
            ))}
          </div>
          <button className="primary-btn" onClick={send} disabled={busy}>{busy ? "Analysing…" : "Analyse disruption →"}</button>
          <p className="status-line" role="status">{status}</p>

          {phase && (
            <div className="timeline" aria-label="Recovery timeline">
              {PHASES.map((label, i) => {
                const cur = PHASE_INDEX[phase];
                const cls = i === cur ? (label === "No Feasible Solution" ? "step bad active" : "step active") : i < cur ? "step done" : "step";
                return <span key={label} className={cls}>{i < cur ? "✓ " : ""}{label}</span>;
              })}
            </div>
          )}

          {pendingClarification && (
            <div className="mini-card clarify">
              <h3>🤔 One quick question</h3>
              <p className="q">{pendingClarification.question}</p>
              <p>Reply with the name below and I will take it from there — I will never guess.</p>
            </div>
          )}

          {parsed && !parsed.unclear && (
            <div className="mini-card">
              <h3>✅ Understood</h3>
              <p>
                <span className="entity-chip">{parsed.type}</span>
                <span className="entity-chip">{Array.isArray(parsed.name) ? parsed.name.join(" + ") : parsed.name}</span>
                <span className="entity-chip">{slotLabel(parsed.from)} – {slotLabel(parsed.to)}</span>
              </p>
            </div>
          )}

          {preview && (
            <div className="preview-card">
              <h3>🔍 Preview — nothing is applied yet</h3>
              <p><strong>Affected classes:</strong></p>
              <ul>
                {(preview.affected ?? []).map((a) => (
                  <li key={a.entryId}><strong>{a.className}</strong> {a.subject} · {slotLabel(a.slot)} · {a.faculty} · Room {a.room}</li>
                ))}
              </ul>
              {previewList.length > 0 ? (
                <>
                  <p><strong>Proposed changes:</strong></p>
                  <ul>
                    {previewList.map((c) => {
                      const entry = ORIGINAL_TIMETABLE.find((e) => e.id === c.entryId);
                      const cur = current.find((e) => e.id === c.entryId);
                      const oldText = c.kind === "shift"
                        ? `${slotLabel(c.fromSlot)}, Room ${c.oldRoom}, ${c.oldTeacher}`
                        : `${c.oldTeacher}${c.oldRoom !== c.newRoom ? `, Room ${c.oldRoom}` : ""}`;
                      const newText = c.kind === "shift"
                        ? `${slotLabel(c.toSlot)}, Room ${c.newRoom}, ${c.newTeacher}`
                        : `${c.newTeacher}${c.oldRoom !== c.newRoom ? `, Room ${c.newRoom}` : ""}`;
                      return (
                        <li key={c.entryId}>
                          <strong>{entry?.className} {entry?.subject}</strong>: {oldText} → <strong>{newText}</strong>
                          {c.isRepair && <span className="repair-tag">Repair</span>}
                          <br /><span className="free-note">Reason: {c.reason}</span>
                          {cur && <span className="free-note"> (currently: {cur.faculty}, Room {cur.room}, {slotLabel(cur.slot)})</span>}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : <p>No feasible change could be proposed.</p>}
              {(preview.unresolved ?? []).map((u) => (
                <div className="unresolved-box" key={u.entryId}>
                  ⚠ <strong>Cannot be fixed:</strong> {u.className} {u.subject} ({slotLabel(u.slot)}) — {u.reason}
                </div>
              ))}
              <div className="mini-card" style={{ marginTop: 10 }}>
                <h3>Clash check on this preview</h3>
                <div className="check-row"><span className={previewAudit?.teacher ? "check-pass" : "check-fail"}>{previewAudit?.teacher ? "✓" : "✗"}</span> No teacher in two classes</div>
                <div className="check-row"><span className={previewAudit?.class ? "check-pass" : "check-fail"}>{previewAudit?.class ? "✓" : "✗"}</span> No class with two lectures</div>
                <div className="check-row"><span className={previewAudit?.room ? "check-pass" : "check-fail"}>{previewAudit?.room ? "✓" : "✗"}</span> No room double-booked</div>
              </div>
              <div className="proposal-actions">
                <button className="confirm-btn" onClick={approvePreview} disabled={!previewList.length}>Approve ✓</button>
                <button className="reject-btn" onClick={rejectPreview}>Reject</button>
              </div>
            </div>
          )}

          <div className="mini-card">
            <h3>🔍 Clash check (approved timetable)</h3>
            <div className="check-row"><span className={validation.teacher ? "check-pass" : "check-fail"}>{validation.teacher ? "✓" : "✗"}</span> No teacher is in two classes at once</div>
            <div className="check-row"><span className={validation.class ? "check-pass" : "check-fail"}>{validation.class ? "✓" : "✗"}</span> No class has two lectures at once</div>
            <div className="check-row"><span className={validation.room ? "check-pass" : "check-fail"}>{validation.room ? "✓" : "✗"}</span> No room hosts two classes at once</div>
            <p className="free-note">{validation.ok ? "All three checks passed." : "Clash found: " + validation.clashes.join("; ")}</p>
          </div>

          <div className="notice-block">
            <div className="panel-head small"><h3>Notice for Students</h3></div>
            <div className="notice-bubble"><pre>{noticeText}</pre></div>
            {unresolved.length > 0 && (
              <div className="notice-unfixed">
                ⚠ <strong>Still pending:</strong><br />
                {unresolved.map((u, i) => (
                  <span key={i}>{u.className} {u.subject} ({slotLabel(u.slot)}) — {u.reason}<br /></span>
                ))}
              </div>
            )}
            <div className="notice-actions">
              <a className="whatsapp-btn" href={whatsappUrl} target="_blank" rel="noreferrer">💬 Share on WhatsApp</a>
              <button className="copy-btn" onClick={copyNotice}>Copy notice</button>
            </div>
          </div>
        </aside>
      </main>

      <div className="pool-wrap">
        <section className="backup-pool">
          <div className="pool-head">
            <div>
              <h2>Backup resource pool</h2>
              <p>Strict free-period availability matrix. Click any green cell to mark it unavailable.</p>
            </div>
            <div className="pool-legend">
              <span><span className="dot free"></span>Free</span>
              <span><span className="dot assigned"></span>Assigned</span>
              <span><span className="dot down"></span>Down</span>
            </div>
          </div>
          <div className="pool-grid">
            <div className="pool-corner">Resource</div>
            {SLOTS.map((s) => <div className="pool-slot-head" key={s.id}>{s.label}</div>)}
            {POOL_RESOURCES.map((res) => (
              <Fragment key={res.name}>
                <div className="pool-res"><span aria-hidden="true">{res.icon}</span> {res.name}</div>
                {SLOTS.map((slot) => {
                  const assignedEntry = current.find((e) =>
                    res.kind === "teacher" ? (e.slot === slot.id && e.faculty === res.name) : (e.slot === slot.id && e.room === res.room));
                  const isDown = manualDown.has(`${res.name}|${slot.id}`);
                  const isFreeWindow = res.kind === "teacher"
                    ? (FREE_TEACHERS[res.name] ?? []).includes(slot.id)
                    : (FREE_ROOMS[res.room] ?? []).includes(slot.id);
                  if (assignedEntry) return <div className="pool-cell is-assigned" key={slot.id}>{assignedEntry.className} {assignedEntry.subject}</div>;
                  if (isDown) return <button type="button" className="pool-cell is-down" key={slot.id} onClick={() => togglePoolCell(res.name, slot.id)} title="Marked unavailable — click to restore this backup">Down</button>;
                  if (isFreeWindow) return <button type="button" className="pool-cell is-free" key={slot.id} onClick={() => togglePoolCell(res.name, slot.id)} title="Click to mark this backup unavailable">Free</button>;
                  return <div className="pool-cell is-none" key={slot.id}>—</div>;
                })}
              </Fragment>
            ))}
          </div>
          <p className="pool-note">Blue/orange cells update live with the approved timetable. A resource marked Down will never be picked as a replacement for that period. Click a red cell again to restore it.</p>
        </section>

        <section className="panel" style={{ marginTop: 20 }}>
          <div className="panel-head">
            <h2>Room utilization</h2>
            <span className="hint">From the current approved timetable · used slots out of 3</span>
          </div>
          {utilization.map((u) => {
            const isMost = u.used === maxUsed && maxUsed > 0;
            const isUnused = u.used === 0;
            const isUnavailable = roomUnavailable(u.room);
            return (
              <div className="util-row" key={u.room}>
                <span><strong>{u.room}</strong>
                  {isMost && <span className="util-tag hot">Most used</span>}
                  {isUnused && !isUnavailable && <span className="util-tag">Unused</span>}
                  {isUnavailable && <span className="util-tag down">Unavailable</span>}
                </span>
                <span className="util-bar"><span className={"util-fill" + (isUnused ? " is-unused" : "")} style={{ display: "block", width: `${u.percent}%` }}></span></span>
                <span className="mono">{u.used}/3 · {u.percent}%</span>
              </div>
            );
          })}
          <p className="free-note" style={{ marginTop: 10 }}>
            <strong>Lab availability:</strong>{" "}
            {utilization.filter((u) => u.room.startsWith("Lab")).map((u) => {
              const freeNow = u.inFreeWindows.filter((s) => u.freeSlots.includes(s) && !manualDown.has(`${u.room}|${s}`) && !roomUnavailable(u.room));
              return `${u.room}: ${freeNow.length ? "free at " + freeNow.map(slotLabel).join(", ") : "no free slot"}`;
            }).join(" · ")}
          </p>
        </section>
      </div>

      <footer>ClassRescue · The AI understands, the engine verifies — every fix is clash-checked before it is applied.</footer>
    </>
  );
}
