import { useState, useEffect, useRef } from "react";

/* ─────────────────────────────────────────────────────
   FONT STACK  (SF Pro / Apple system — no token)
───────────────────────────────────────────────────── */
const SF = "-apple-system,'SF Pro Display','SF Pro Text','Helvetica Neue',Helvetica,Arial,sans-serif";

/* ─────────────────────────────────────────────────────
   CONSTANTS
───────────────────────────────────────────────────── */
const NOTIF_HOURS   = 48;
const CHECK_MS      = 60 * 60 * 1000; // hourly
const LS_TASKS      = "mytodo_tasks_v6";
const LS_MUTED      = "mytodo_muted_v6";
const LS_NOTIF_LOG  = "mytodo_notif_log";
const LS_PRIVACY    = "mytodo_privacy_ok";
const LS_NOTIF_ASK  = "mytodo_notif_dismissed";
const LS_USER       = "mytodo_user";

const STATUS_LIST   = ["Added", "Review", "Completed"];
const SC = {
  Added:     { bg:"#FFFBEB", border:"#FCD34D", dot:"#F59E0B", label:"#92400E", badge:"#FEF3C7", btn:"#FEF9C3" },
  Review:    { bg:"#EFF6FF", border:"#60A5FA", dot:"#2563EB", label:"#1E40AF", badge:"#DBEAFE", btn:"#DBEAFE" },
  Completed: { bg:"#F0FDF4", border:"#4ADE80", dot:"#16A34A", label:"#14532D", badge:"#DCFCE7", btn:"#DCFCE7" },
};
const PC = { High:"#EF4444", Medium:"#F97316", Low:"#6B7280" };
const PB = { High:"#FEF2F2", Medium:"#FFF7ED", Low:"#F3F4F6" };

const DEMO_TASKS = [
  { id:"d1", title:"Prepare Q3 report",       description:"Compile metrics and write executive summary.", category:"Work",     status:"Review",    priority:"High",   dueDate: dtOffset(1),   createdAt: new Date().toISOString() },
  { id:"d2", title:"Team standup notes",       description:"Document action items from morning sync.",    category:"Work",     status:"Added",     priority:"Medium", dueDate: dtOffset(5),   createdAt: new Date().toISOString() },
  { id:"d3", title:"Dentist appointment",      description:"Annual checkup — bring insurance card.",      category:"Personal", status:"Added",     priority:"High",   dueDate: dtOffset(1.5), createdAt: new Date().toISOString() },
  { id:"d4", title:"Read design systems book", description:"",                                            category:"Personal", status:"Completed", priority:"Low",    dueDate: "",            createdAt: new Date().toISOString() },
];

function dtOffset(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 16);
}

/* ─────────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────────── */
const uid = () => Math.random().toString(36).slice(2, 10);

function lsGet(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
function lsSet(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

function within48h(dueDate) {
  if (!dueDate) return false;
  const h = (new Date(dueDate) - Date.now()) / 3600000;
  return h >= 0 && h <= NOTIF_HOURS;
}
function isUrgent(dueDate) {
  if (!dueDate) return false;
  const d = (new Date(dueDate) - Date.now()) / 86400000;
  return d <= 2 && d >= -0.5;
}
function fmtDT(s) {
  if (!s) return "";
  const d = new Date(s);
  if (isNaN(d)) return "";
  const date = d.toLocaleDateString("en-US", { weekday:"short", month:"short", day:"numeric", year:"numeric" });
  const hasT  = s.includes("T") && !s.endsWith("T00:00");
  return hasT ? date + "  ·  " + d.toLocaleTimeString("en-US", { hour:"numeric", minute:"2-digit", hour12:true }) : date;
}
function timeLeft(dueDate) {
  if (!dueDate) return "";
  const h = Math.round((new Date(dueDate) - Date.now()) / 3600000);
  if (h <= 0) return "overdue";
  if (h < 24)  return h + "h left";
  return Math.round(h / 24) + "d left";
}

/* ─────────────────────────────────────────────────────
   NOTIFICATION ENGINE  (Web Notifications API only)
───────────────────────────────────────────────────── */
const ICON_SVG = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="16" fill="#0A0AFF"/>' +
  '<polyline points="14,34 26,46 50,20" fill="none" stroke="white" ' +
  'stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>'
);

function canNotify()       { return "Notification" in window; }
function notifGranted()    { return canNotify() && Notification.permission === "granted"; }
function notifBlocked()    { return canNotify() && Notification.permission === "denied"; }

async function askPermission() {
  if (!canNotify()) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  return Notification.requestPermission();
}

function shouldFire(taskId) {
  const log = lsGet(LS_NOTIF_LOG, {});
  if (!log[taskId]) return true;
  return (Date.now() - new Date(log[taskId])) / 3600000 >= 23;
}
function logFired(taskId) {
  const log = lsGet(LS_NOTIF_LOG, {});
  log[taskId] = new Date().toISOString();
  lsSet(LS_NOTIF_LOG, log);
}
function clearLog(taskId) {
  const log = lsGet(LS_NOTIF_LOG, {});
  delete log[taskId];
  lsSet(LS_NOTIF_LOG, log);
}

function fireNotif(task) {
  if (!notifGranted()) return;
  const body = [
    task.description || null,
    task.dueDate ? "Due: " + fmtDT(task.dueDate) : null,
    task.dueDate ? "\u23F0 " + timeLeft(task.dueDate) : null,
  ].filter(Boolean).join("\n");

  try {
    const n = new Notification("📌 MyToDo: " + task.title, {
      body:               body || "This task needs your attention.",
      icon:               ICON_SVG,
      badge:              ICON_SVG,
      tag:                "mytodo-" + task.id,
      renotify:           true,
      requireInteraction: false,
      silent:             false,
    });
    n.onclick = () => { window.focus(); n.close(); };
  } catch (e) { /* Firefox private mode may throw */ }
  logFired(task.id);
}

function runCheck(tasks, mutedIds) {
  if (!notifGranted()) return;
  tasks.forEach(t => {
    if (t.status === "Completed") return;
    if (mutedIds.includes(t.id))  return;
    if (!within48h(t.dueDate))    return;
    if (!shouldFire(t.id))        return;
    fireNotif(t);
  });
}

/* ─────────────────────────────────────────────────────
   SHARED STYLE OBJECTS
───────────────────────────────────────────────────── */
const INP = {
  width:"100%", padding:"12px 14px",
  border:"1.5px solid #E2E8F0", borderRadius:12, fontSize:15,
  marginBottom:12, outline:"none", fontFamily:"inherit",
  color:"#111827", background:"#F8FAFC",
  WebkitAppearance:"none", appearance:"none",
  display:"block", boxSizing:"border-box",
};
const LBL = {
  display:"block", fontSize:11, fontWeight:700, color:"#64748B",
  letterSpacing:"0.07em", textTransform:"uppercase", marginBottom:5,
};
const BTN_PRIMARY = {
  width:"100%", padding:"14px 0", background:"#0A0AFF", color:"#fff",
  border:"none", borderRadius:13, fontWeight:700, fontSize:16,
  cursor:"pointer", fontFamily:"inherit", letterSpacing:"-0.2px",
  boxShadow:"0 6px 22px rgba(10,10,255,0.28)", transition:"opacity 0.2s",
  display:"block", boxSizing:"border-box",
};

/* ─────────────────────────────────────────────────────
   BRANDING
───────────────────────────────────────────────────── */
function Logo({ size }) {
  const s = size || 40;
  return (
    <svg width={s} height={s} viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ flexShrink:0 }}>
      <defs>
        <linearGradient id="logoGrad" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18"/>
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0"/>
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill="#0A0AFF"/>
      <rect width="48" height="48" rx="13" fill="url(#logoGrad)"/>
      <polyline points="11,25 20,34 37,16"
        stroke="white" strokeWidth="5.5"
        strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function Brand({ large }) {
  return (
    <div style={{ display:"flex", alignItems:"center", gap: large ? 14 : 10 }}>
      <Logo size={large ? 52 : 40} />
      <div>
        <div style={{
          fontSize: large ? 30 : 24, fontWeight:800,
          letterSpacing:"-0.8px", lineHeight:1.05,
          fontFamily:SF,
          background:"linear-gradient(135deg,#0A0AFF 0%,#4F46E5 55%,#7C3AED 100%)",
          WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent",
          backgroundClip:"text",
        }}>MyToDo</div>
        <div style={{
          fontSize: large ? 14 : 12, fontWeight:500,
          color:"#94A3B8", marginTop:2, fontFamily:SF,
        }}>Keeping you on track!</div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────
   GOOGLE OAUTH — Standard Redirect Flow
   Most reliable method. Works on every browser/device.
   ─────────────────────────────────────────────────────
   HOW IT WORKS:
   1. User clicks "Sign in with Google"
   2. We redirect to Google's OAuth page
   3. Google redirects back with ?code=... in the URL
   4. We exchange the code for user info via Google API
   5. User is logged in — name/email/picture saved locally
   ─────────────────────────────────────────────────────
   SETUP: Replace GOOGLE_CLIENT_ID below with yours.
   In Google Console add these Authorised redirect URIs:
     http://localhost:5173
     https://your-vercel-url.vercel.app
───────────────────────────────────────────────────── */

const GOOGLE_CLIENT_ID = "195039510711-m46q60mv16sib53tpl5pdam5tbnkh8nt.apps.googleusercontent.com";

// Build the Google OAuth URL
function buildGoogleAuthUrl() {
  const redirectUri = window.location.origin;
  const params = new URLSearchParams({
    client_id:     GOOGLE_CLIENT_ID,
    redirect_uri:  redirectUri,
    response_type: "token",
    scope:         "openid email profile",
    prompt:        "select_account",
  });
  return "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString();
}

// Parse user info from Google's token
async function fetchGoogleUser(accessToken) {
  const res  = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: "Bearer " + accessToken },
  });
  return res.json();
}

function LoginScreen({ onUser }) {
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState("");

  // On mount — check if Google redirected back with a token
  useEffect(() => {
    const hash   = window.location.hash;
    const params = new URLSearchParams(hash.replace("#", "?"));
    const token  = params.get("access_token");
    if (!token) return;

    // Clean the URL so token doesn't stay visible
    window.history.replaceState({}, document.title, window.location.pathname);

    setLoading(true);
    fetchGoogleUser(token)
      .then(info => {
        if (info.email) {
          onUser({
            name:    info.name    || "Google User",
            email:   info.email,
            picture: info.picture || "",
            sub:     info.sub     || uid(),
          });
        } else {
          setError("Could not get account info. Please try again.");
          setLoading(false);
        }
      })
      .catch(() => {
        setError("Sign-in failed. Please try again.");
        setLoading(false);
      });
  }, [onUser]);

  function handleSignIn() {
    if (GOOGLE_CLIENT_ID.includes("195039510711-m46q60mv16sib53tpl5pdam5tbnkh8nt.apps.googleusercontent.com")) {
      // No client ID set — use demo mode
      setLoading(true);
      setTimeout(() => {
        onUser({ name:"Demo User", email:"demo@gmail.com", picture:"", sub:"demo-" + uid() });
      }, 800);
      return;
    }
    // Redirect to Google — most reliable approach
    window.location.href = buildGoogleAuthUrl();
  }

  if (loading) {
    return (
      <div style={{
        fontFamily:SF, minHeight:"100vh",
        background:"linear-gradient(160deg,#EEF2FF 0%,#F8FAFC 60%,#F0FDF4 100%)",
        display:"flex", alignItems:"center", justifyContent:"center",
      }}>
        <div style={{ textAlign:"center" }}>
          <div style={{ fontSize:44, marginBottom:16 }}>⏳</div>
          <div style={{ fontWeight:700, fontSize:18, color:"#111827" }}>Signing you in…</div>
          <div style={{ fontSize:14, color:"#64748B", marginTop:8 }}>Please wait</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      fontFamily:SF, minHeight:"100vh",
      background:"linear-gradient(160deg,#EEF2FF 0%,#F8FAFC 60%,#F0FDF4 100%)",
      display:"flex", alignItems:"center", justifyContent:"center", padding:24,
    }}>
      <div style={{
        background:"#fff", borderRadius:28, padding:"40px 32px 36px",
        width:"100%", maxWidth:380, boxShadow:"0 20px 60px rgba(10,10,255,0.10)",
        display:"flex", flexDirection:"column", alignItems:"center",
      }}>
        <Brand large />

        <div style={{ width:"100%", height:1, background:"#F1F5F9", margin:"28px 0" }} />

        <p style={{ fontSize:15, color:"#64748B", textAlign:"center",
                    marginBottom:28, lineHeight:1.6 }}>
          Sign in with your Google account to get started. Your tasks are stored{" "}
          <strong style={{ color:"#111827" }}>only on your device</strong> — never on any server.
        </p>

        {/* Single reliable Google button */}
        <button onClick={handleSignIn} style={{
          display:"flex", alignItems:"center", justifyContent:"center", gap:12,
          width:"100%", padding:"14px 20px",
          background:"#fff", border:"2px solid #E2E8F0", borderRadius:14,
          cursor:"pointer", fontFamily:SF, fontSize:16, fontWeight:600,
          color:"#374151", boxShadow:"0 4px 16px rgba(0,0,0,0.10)",
          transition:"all 0.2s",
        }}>
          {/* Official Google G */}
          <svg width="22" height="22" viewBox="0 0 48 48">
            <path fill="#4285F4" d="M44.5 20H24v8.5h11.7C34.2 33.6 29.6 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z"/>
            <path fill="#34A853" d="M6.3 14.7l7 5.1C15.1 16.1 19.2 13 24 13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 16.1 2 9.3 7.4 6.3 14.7z"/>
            <path fill="#FBBC05" d="M24 46c5.5 0 10.4-1.8 14.2-4.9l-6.6-5.4C29.6 37.6 26.9 38.5 24 38.5c-5.6 0-10.3-3.8-11.9-8.9l-7 5.4C8.7 41.8 15.8 46 24 46z"/>
            <path fill="#EA4335" d="M44.5 20H24v8.5h11.7c-.8 2.5-2.4 4.6-4.5 6l6.6 5.4C41.8 36.4 45 30.6 45 24c0-1.3-.2-2.7-.5-4z"/>
          </svg>
          Sign in with Google
        </button>

        {error && (
          <div style={{ marginTop:14, color:"#EF4444", fontSize:13,
                        textAlign:"center", lineHeight:1.5 }}>{error}</div>
        )}

        <div style={{ display:"flex", alignItems:"flex-start", gap:8, marginTop:22 }}>
          <span style={{ fontSize:16, flexShrink:0 }}>🔒</span>
          <span style={{ fontSize:12, color:"#94A3B8", lineHeight:1.5 }}>
            We only use Google to verify your identity. No task data is ever shared or uploaded.
          </span>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────
   TASK FORM MODAL
───────────────────────────────────────────────────── */
const BLANK = { title:"", description:"", priority:"Medium", dueDate:"", category:"Work" };

function TaskModal({ initial, heading, onSave, onClose }) {
  const [f, setF] = useState({ ...BLANK, ...initial });
  const ok = f.title.trim().length > 0;
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }));

  return (
    <div
      onClick={onClose}
      style={{
        position:"fixed", inset:0, background:"rgba(10,10,28,0.55)",
        zIndex:200, display:"flex", alignItems:"flex-end", justifyContent:"center",
        backdropFilter:"blur(5px)", WebkitBackdropFilter:"blur(5px)",
      }}>
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background:"#fff", borderRadius:"26px 26px 0 0",
          width:"100%", maxWidth:430, padding:"24px 20px 40px",
          maxHeight:"92vh", overflowY:"auto", fontFamily:SF,
          animation:"slideUp 0.28s cubic-bezier(.32,1.2,.6,1)",
        }}>

        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
          <span style={{ fontWeight:700, fontSize:20, color:"#111827" }}>{heading}</span>
          <button onClick={onClose} style={{
            background:"#F1F5F9", border:"none", borderRadius:99,
            width:34, height:34, cursor:"pointer", fontSize:16, color:"#64748B",
            display:"flex", alignItems:"center", justifyContent:"center",
          }}>✕</button>
        </div>

        <label style={LBL}>Task Title *</label>
        <input value={f.title} onChange={e => set("title", e.target.value)}
          placeholder="What needs to be done?" style={INP} autoFocus />

        <label style={LBL}>Description</label>
        <textarea value={f.description} onChange={e => set("description", e.target.value)}
          placeholder="Add details or notes…" rows={3}
          style={{ ...INP, resize:"vertical", lineHeight:1.6 }} />

        <div style={{ display:"flex", gap:10 }}>
          <div style={{ flex:1 }}>
            <label style={LBL}>Category</label>
            <select value={f.category} onChange={e => set("category", e.target.value)}
              style={{ ...INP, marginBottom:0 }}>
              <option value="Work">💼  Work</option>
              <option value="Personal">🏠  Personal</option>
            </select>
          </div>
          <div style={{ flex:1 }}>
            <label style={LBL}>Priority</label>
            <select value={f.priority} onChange={e => set("priority", e.target.value)}
              style={{ ...INP, marginBottom:0, color:PC[f.priority], fontWeight:700 }}>
              <option value="High">🔴  High</option>
              <option value="Medium">🟠  Medium</option>
              <option value="Low">⚫  Low</option>
            </select>
          </div>
        </div>

        <label style={{ ...LBL, marginTop:12 }}>Due Date &amp; Time</label>
        <input type="datetime-local" value={f.dueDate}
          onChange={e => set("dueDate", e.target.value)} style={INP} />

        <button onClick={() => ok && onSave(f)}
          style={{ ...BTN_PRIMARY, opacity: ok ? 1 : 0.45, cursor: ok ? "pointer" : "not-allowed",
                   boxShadow: ok ? BTN_PRIMARY.boxShadow : "none", marginTop:4 }}>
          {heading === "New Task" ? "Add Task" : "Save Changes"}
        </button>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────
   DELETE MODAL
───────────────────────────────────────────────────── */
function DeleteModal({ task, onConfirm, onClose }) {
  return (
    <div onClick={onClose} style={{
      position:"fixed", inset:0, background:"rgba(10,10,28,0.55)",
      zIndex:300, display:"flex", alignItems:"center", justifyContent:"center",
      backdropFilter:"blur(5px)", WebkitBackdropFilter:"blur(5px)", padding:"0 20px",
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:"#fff", borderRadius:22, padding:"30px 24px",
        width:"100%", maxWidth:340, fontFamily:SF,
        animation:"popIn 0.22s cubic-bezier(.32,1.2,.6,1)",
      }}>
        <div style={{ fontSize:44, textAlign:"center", marginBottom:12 }}>🗑️</div>
        <div style={{ fontWeight:700, fontSize:19, color:"#111827", textAlign:"center", marginBottom:8 }}>
          Delete Task?
        </div>
        <div style={{ fontSize:14, color:"#374151", textAlign:"center", marginBottom:24, lineHeight:1.6 }}>
          "<strong>{task.title}</strong>" will be permanently removed from your device.
        </div>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={onClose} style={{
            flex:1, padding:"13px 0", borderRadius:12,
            border:"1.5px solid #E2E8F0", background:"#F8FAFC",
            fontWeight:600, fontSize:15, cursor:"pointer", color:"#64748B", fontFamily:SF,
          }}>Cancel</button>
          <button onClick={onConfirm} style={{
            flex:1, padding:"13px 0", borderRadius:12, border:"none",
            background:"#EF4444", color:"#fff", fontWeight:700, fontSize:15,
            cursor:"pointer", fontFamily:SF, boxShadow:"0 4px 14px rgba(239,68,68,0.3)",
          }}>Delete</button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────
   TASK CARD
───────────────────────────────────────────────────── */
function TaskCard({ task, animating, muted, onAdvance, onRewind, onEdit, onDelete, onToggleMute }) {
  const urgent   = isUrgent(task.dueDate) && task.status !== "Completed";
  const inWin    = within48h(task.dueDate) && task.status !== "Completed";
  const s        = SC[task.status];
  const nextSt   = STATUS_LIST[(STATUS_LIST.indexOf(task.status) + 1) % 3];
  const nextS    = SC[nextSt];
  const dt       = fmtDT(task.dueDate);
  const tl       = timeLeft(task.dueDate);
  const hasNotif = notifGranted();

  return (
    <div style={{
      background:    urgent ? "#FFF5F5" : s.bg,
      border:        "1.5px solid " + (urgent ? "#F87171" : s.border),
      borderRadius:  20,
      padding:       "15px 15px 13px",
      marginBottom:  11,
      boxShadow:     urgent ? "0 4px 22px rgba(239,68,68,0.12)" : "0 2px 14px rgba(0,0,0,0.06)",
      transition:    "all 0.22s ease",
      animation:     animating ? "pop 0.32s ease" : "none",
      fontFamily:    SF,
      boxSizing:     "border-box",
    }}>

      {urgent && (
        <div style={{
          display:"inline-flex", alignItems:"center", gap:4,
          background:"#EF4444", color:"#fff", fontSize:11, fontWeight:700,
          borderRadius:7, padding:"3px 9px", marginBottom:9,
        }}>🔥 DUE SOON</div>
      )}

      {/* Title row */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8, marginBottom:7 }}>
        <div style={{ display:"flex", alignItems:"center", gap:8, flex:1, minWidth:0 }}>
          <span style={{
            width:10, height:10, borderRadius:"50%", background:s.dot,
            flexShrink:0, boxShadow:"0 0 0 3px " + s.badge,
          }} />
          <span style={{
            fontWeight:700, fontSize:16, color:"#111827", lineHeight:1.3,
            overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap",
          }}>{task.title}</span>
        </div>
        <div style={{ display:"flex", gap:5, flexShrink:0 }}>
          {hasNotif && inWin && (
            <button onClick={onToggleMute}
              title={muted ? "Unmute reminders" : "Mute reminders"}
              style={{
                background: muted ? "#FEF2F2" : "#F0FDF4",
                border: "1.5px solid " + (muted ? "#FCA5A5" : "#86EFAC"),
                borderRadius:9, width:32, height:32, cursor:"pointer",
                fontSize:15, display:"flex", alignItems:"center", justifyContent:"center",
              }}>{muted ? "🔕" : "🔔"}</button>
          )}
          <button onClick={onEdit} style={{
            background:"#F1F5F9", border:"none", borderRadius:9,
            width:32, height:32, cursor:"pointer", fontSize:14,
            display:"flex", alignItems:"center", justifyContent:"center",
          }}>✏️</button>
          <button onClick={onDelete} style={{
            background:"#FEF2F2", border:"none", borderRadius:9,
            width:32, height:32, cursor:"pointer", fontSize:14,
            display:"flex", alignItems:"center", justifyContent:"center",
          }}>🗑️</button>
        </div>
      </div>

      {/* Description — solid black */}
      {!!task.description && (
        <p style={{
          fontSize:14, color:"#111827", margin:"0 0 9px 18px",
          lineHeight:1.6, overflow:"hidden",
          display:"-webkit-box", WebkitLineClamp:3, WebkitBoxOrient:"vertical",
        }}>{task.description}</p>
      )}

      {/* Pills */}
      <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginLeft:18, marginBottom:12 }}>
        <span style={{ fontSize:12, fontWeight:700, color:s.label, background:s.badge, borderRadius:20, padding:"3px 10px" }}>
          {task.status}
        </span>
        <span style={{ fontSize:12, fontWeight:700, color:PC[task.priority], background:PB[task.priority], borderRadius:20, padding:"3px 10px" }}>
          ● {task.priority}
        </span>
        {dt && (
          <span style={{
            fontSize:13, fontWeight:600,
            color:    urgent ? "#DC2626" : "#1E293B",
            background: urgent ? "#FEE2E2" : "#E2E8F0",
            borderRadius:20, padding:"4px 11px",
          }}>📅 {dt}</span>
        )}
        {inWin && tl && tl !== "overdue" && (
          <span style={{ fontSize:12, fontWeight:700, color:"#7C3AED", background:"#EDE9FE", borderRadius:20, padding:"3px 10px" }}>
            ⏰ {tl}
          </span>
        )}
        {muted && inWin && hasNotif && (
          <span style={{ fontSize:11, fontWeight:700, color:"#DC2626", background:"#FEF2F2", borderRadius:20, padding:"3px 9px" }}>
            🔕 Reminders off
          </span>
        )}
      </div>

      {/* Action buttons */}
      <div style={{
        display:"flex", gap:7,
        borderTop:"1px solid " + (urgent ? "rgba(239,68,68,0.15)" : "rgba(0,0,0,0.07)"),
        paddingTop:11,
      }}>
        <button onClick={onRewind} style={{
          flex:1, padding:"9px 0", borderRadius:10,
          border:"1.5px solid #E2E8F0", background:"#fff",
          fontSize:13, fontWeight:600, color:"#475569",
          cursor:"pointer", fontFamily:SF,
        }}>← Back</button>
        <button onClick={onAdvance} style={{
          flex:2, padding:"9px 0", borderRadius:10,
          border:"1.5px solid " + nextS.border, background:nextS.btn,
          fontSize:13, fontWeight:700, color:nextS.label,
          cursor:"pointer", fontFamily:SF,
        }}>→ Move to {nextSt}</button>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────
   BOTTOM NAV  (standalone, no closure over state)
───────────────────────────────────────────────────── */
function BottomNav({ active, onSelect }) {
  return (
    <div style={{
      position:"fixed", bottom:0, left:"50%", transform:"translateX(-50%)",
      width:"100%", maxWidth:430, background:"#fff",
      borderTop:"1px solid #E9EEF4", display:"flex",
      padding:"8px 0 16px", zIndex:60, fontFamily:SF,
    }}>
      {[["tasks","☑️","Tasks"],["stats","📊","Stats"]].map(([id, icon, label]) => (
        <button key={id} onClick={() => onSelect(id)} style={{
          flex:1, border:"none", background:"transparent", cursor:"pointer",
          display:"flex", flexDirection:"column", alignItems:"center",
          gap:3, padding:"5px 0", fontFamily:SF,
        }}>
          <span style={{ fontSize:22 }}>{icon}</span>
          <span style={{ fontSize:12, fontWeight:700, color: active === id ? "#0A0AFF" : "#94A3B8" }}>
            {label}
          </span>
        </button>
      ))}
    </div>
  );
}

/* ─────────────────────────────────────────────────────
   MAIN APP
───────────────────────────────────────────────────── */
export default function MyToDo() {

  // Auth
  const [user, setUser] = useState(() => lsGet(LS_USER, null));

  // Task data
  const [tasks,    setTasks]   = useState(() => lsGet(LS_TASKS,   DEMO_TASKS));
  const [mutedIds, setMuted]   = useState(() => lsGet(LS_MUTED,   []));

  // UI
  const [category,  setCategory]  = useState("Work");
  const [tab,       setTab]       = useState("tasks");
  const [filter,    setFilter]    = useState("All");
  const [animId,    setAnimId]    = useState(null);
  const [showAdd,   setShowAdd]   = useState(false);
  const [editTask,  setEditTask]  = useState(null);
  const [delTask,   setDelTask]   = useState(null);
  const [privacy,   setPrivacy]   = useState(() => lsGet(LS_PRIVACY, false) !== true);
  const [notifPerm, setNotifPerm] = useState(() => canNotify() ? Notification.permission : "unsupported");
  const [showNBanner, setNBanner] = useState(() =>
    canNotify() && Notification.permission === "default" && !lsGet(LS_NOTIF_ASK, false)
  );

  const timerRef = useRef(null);

  // Persist
  useEffect(() => { lsSet(LS_TASKS,  tasks);   }, [tasks]);
  useEffect(() => { lsSet(LS_MUTED,  mutedIds); }, [mutedIds]);
  useEffect(() => { if (user) lsSet(LS_USER, user); }, [user]);

  // Notification loop
  useEffect(() => {
    runCheck(tasks, mutedIds);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => runCheck(tasks, mutedIds), CHECK_MS);
    return () => clearInterval(timerRef.current);
  }, [tasks, mutedIds]);

  // ── Auth ──
  function handleUser(u) {
    setUser(u);
    lsSet(LS_USER, u);
  }
  function signOut() {
    lsSet(LS_USER, null);
    setUser(null);
  }

  // ── Notifications ──
  async function allowNotif() {
    const r = await askPermission();
    setNotifPerm(r);
    setNBanner(false);
    lsSet(LS_NOTIF_ASK, true);
    if (r === "granted") runCheck(tasks, mutedIds);
  }
  function dismissNBanner() {
    setNBanner(false);
    lsSet(LS_NOTIF_ASK, true);
  }
  function toggleMute(id) {
    setMuted(prev => {
      if (prev.includes(id)) { clearLog(id); return prev.filter(x => x !== id); }
      return [...prev, id];
    });
  }

  // ── Tasks ──
  function advance(id) {
    setAnimId(id); setTimeout(() => setAnimId(null), 400);
    setTasks(prev => prev.map(t => t.id !== id ? t : {
      ...t, status: STATUS_LIST[(STATUS_LIST.indexOf(t.status) + 1) % 3],
    }));
  }
  function rewind(id) {
    setTasks(prev => prev.map(t => t.id !== id ? t : {
      ...t, status: STATUS_LIST[(STATUS_LIST.indexOf(t.status) - 1 + 3) % 3],
    }));
  }
  function addTask(form) {
    setTasks(prev => [{ id: uid(), ...form, status:"Added", createdAt: new Date().toISOString() }, ...prev]);
    setShowAdd(false);
    if (form.category !== category) setCategory(form.category);
  }
  function saveEdit(form) {
    const old = tasks.find(t => t.id === editTask.id);
    if (old && old.dueDate !== form.dueDate) clearLog(editTask.id);
    setTasks(prev => prev.map(t => t.id === editTask.id ? { ...t, ...form } : t));
    setEditTask(null);
    if (form.category !== category) setCategory(form.category);
  }
  function doDelete() {
    clearLog(delTask.id);
    setMuted(prev => prev.filter(x => x !== delTask.id));
    setTasks(prev => prev.filter(t => t.id !== delTask.id));
    setDelTask(null);
  }

  // ── Derived ──
  const catTasks = tasks.filter(t => t.category === category);
  const filtered = catTasks.filter(t => filter === "All" || t.status === filter);
  const counts   = {
    All:       catTasks.length,
    Added:     catTasks.filter(t => t.status === "Added").length,
    Review:    catTasks.filter(t => t.status === "Review").length,
    Completed: catTasks.filter(t => t.status === "Completed").length,
  };
  const pct = catTasks.length ? Math.round(counts.Completed / catTasks.length * 100) : 0;

  // ── LOGIN GATE ──
  if (!user) return <LoginScreen onUser={handleUser} />;

  // ── MAIN UI ──
  return (
    <div style={{
      fontFamily:SF, background:"#F1F5F9", minHeight:"100vh",
      maxWidth:430, margin:"0 auto", display:"flex", flexDirection:"column",
      position:"relative", boxShadow:"0 0 80px rgba(0,0,0,0.12)",
    }}>

      {/* ══ HEADER ══ */}
      <div style={{ background:"#fff", padding:"18px 18px 0", borderBottom:"1px solid #E9EEF4" }}>

        {/* Brand + user avatar + sign-out */}
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
          <Brand />
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            {/* User avatar */}
            <div style={{
              width:34, height:34, borderRadius:"50%",
              background: user.picture ? "transparent" : "#0A0AFF",
              display:"flex", alignItems:"center", justifyContent:"center",
              overflow:"hidden", flexShrink:0,
              fontSize:15, fontWeight:700, color:"#fff",
              boxShadow:"0 2px 8px rgba(10,10,255,0.2)",
            }}>
              {user.picture
                ? <img src={user.picture} alt="" width={34} height={34} style={{ borderRadius:"50%" }} />
                : (user.name || "U")[0].toUpperCase()
              }
            </div>
            {/* Add task */}
            <button onClick={() => setShowAdd(true)} style={{
              background:"#0A0AFF", color:"#fff", border:"none",
              borderRadius:13, width:42, height:42, fontSize:26,
              cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center",
              boxShadow:"0 4px 16px rgba(10,10,255,0.30)", lineHeight:1,
            }}>+</button>
          </div>
        </div>

        {/* Greeting */}
        <div style={{ fontSize:13, color:"#64748B", marginBottom:14, fontWeight:500 }}>
          👋 Welcome back, <strong style={{ color:"#111827" }}>{(user.name || "").split(" ")[0]}</strong>
        </div>

        {/* Category toggle */}
        <div style={{ display:"flex", background:"#F1F5F9", borderRadius:12, padding:4, marginBottom:14 }}>
          {["Work","Personal"].map(cat => (
            <button key={cat} onClick={() => setCategory(cat)} style={{
              flex:1, padding:"9px 0", borderRadius:9, border:"none",
              fontSize:14, fontWeight:600, cursor:"pointer", transition:"all 0.18s",
              background: category === cat ? "#fff" : "transparent",
              color:      category === cat ? "#0A0AFF" : "#94A3B8",
              boxShadow:  category === cat ? "0 2px 8px rgba(0,0,0,0.09)" : "none",
              fontFamily:SF,
            }}>{cat === "Work" ? "💼  Work" : "🏠  Personal"}</button>
          ))}
        </div>

        {/* Progress */}
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:13 }}>
          <div style={{ flex:1, height:6, background:"#E2E8F0", borderRadius:99, overflow:"hidden" }}>
            <div style={{ width: pct + "%", height:"100%", borderRadius:99,
                          background:"linear-gradient(90deg,#0A0AFF,#22C55E)", transition:"width 0.5s ease" }} />
          </div>
          <span style={{ fontSize:13, fontWeight:700, color:"#334155", minWidth:38 }}>{pct}%</span>
        </div>

        {/* Filter pills */}
        <div style={{ display:"flex", gap:6, overflowX:"auto", paddingBottom:3 }}>
          {["All","Added","Review","Completed"].map(s => {
            const on = filter === s;
            const c  = s !== "All" ? SC[s] : null;
            return (
              <button key={s} onClick={() => setFilter(s)} style={{
                flexShrink:0, padding:"5px 12px", borderRadius:20, cursor:"pointer",
                border: "1.5px solid " + (on ? (c ? c.border : "#0A0AFF") : "#E2E8F0"),
                background: on ? (c ? c.badge : "#EEF0FF") : "#fff",
                color:      on ? (c ? c.label : "#0A0AFF") : "#94A3B8",
                fontSize:13, fontWeight:700, display:"flex", alignItems:"center",
                gap:5, whiteSpace:"nowrap", fontFamily:SF,
              }}>
                {c && <span style={{ width:7, height:7, borderRadius:"50%", background:c.dot }} />}
                {s}
                <span style={{ background:"rgba(0,0,0,0.08)", borderRadius:8, padding:"0 5px", fontSize:11, fontWeight:700 }}>
                  {counts[s]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ══ TASK LIST ══ */}
      <div style={{ flex:1, overflowY:"auto", padding:"13px 13px 88px" }}>

        {/* Privacy notice */}
        {privacy && (
          <div style={{ background:"#F0FDF4", border:"1.5px solid #4ADE80", borderRadius:14,
                        padding:"12px 14px", marginBottom:11, display:"flex", gap:10, alignItems:"flex-start" }}>
            <span style={{ fontSize:18, flexShrink:0 }}>🔒</span>
            <div style={{ flex:1 }}>
              <div style={{ fontWeight:700, fontSize:13, color:"#14532D", marginBottom:2 }}>Your data stays on your device</div>
              <div style={{ fontSize:12, color:"#166534", lineHeight:1.5 }}>Tasks stored only in browser local storage — no server, no cloud.</div>
            </div>
            <button onClick={() => { setPrivacy(false); lsSet(LS_PRIVACY, true); }}
              style={{ background:"none", border:"none", cursor:"pointer", fontSize:15, color:"#4ADE80", padding:0 }}>✕</button>
          </div>
        )}

        {/* Notification permission banner */}
        {showNBanner && (
          <div style={{ background:"linear-gradient(135deg,#EEF2FF,#E0E7FF)", border:"1.5px solid #A5B4FC",
                        borderRadius:14, padding:"14px 15px", marginBottom:11,
                        boxShadow:"0 2px 12px rgba(99,102,241,0.12)" }}>
            <div style={{ fontWeight:700, fontSize:14, color:"#3730A3", marginBottom:4 }}>🔔 Enable Task Reminders</div>
            <div style={{ fontSize:13, color:"#4338CA", lineHeight:1.55, marginBottom:11 }}>
              Get daily notifications for tasks due within <strong>48 hours</strong>. Runs entirely on your device — no token, no service.
            </div>
            <div style={{ display:"flex", gap:8 }}>
              <button onClick={allowNotif} style={{
                flex:1, padding:"9px 0", borderRadius:10, border:"none",
                background:"#4F46E5", color:"#fff", fontWeight:700, fontSize:13,
                cursor:"pointer", fontFamily:SF, boxShadow:"0 3px 10px rgba(79,70,229,0.32)",
              }}>Allow Notifications</button>
              <button onClick={dismissNBanner} style={{
                padding:"9px 14px", borderRadius:10, border:"1.5px solid #A5B4FC",
                background:"#fff", color:"#6366F1", fontWeight:600, fontSize:13,
                cursor:"pointer", fontFamily:SF,
              }}>Not Now</button>
            </div>
          </div>
        )}

        {/* Notification status strip */}
        {notifPerm === "granted" && !showNBanner && (
          <div style={{ background:"#F0FDF4", border:"1.5px solid #86EFAC", borderRadius:12,
                        padding:"9px 13px", marginBottom:11, display:"flex", alignItems:"center", gap:8 }}>
            <span>🔔</span>
            <span style={{ fontSize:13, fontWeight:600, color:"#166534" }}>
              Daily reminders active — tasks due within 48 hours.
            </span>
          </div>
        )}
        {notifPerm === "denied" && !showNBanner && (
          <div style={{ background:"#FEF2F2", border:"1.5px solid #FCA5A5", borderRadius:12,
                        padding:"9px 13px", marginBottom:11, display:"flex", alignItems:"center", gap:8 }}>
            <span>🔕</span>
            <span style={{ fontSize:13, fontWeight:600, color:"#991B1B" }}>
              Notifications blocked in browser settings.
            </span>
          </div>
        )}

        {filtered.length === 0 ? (
          <div style={{ textAlign:"center", padding:"64px 0", color:"#94A3B8" }}>
            <div style={{ fontSize:44, marginBottom:12 }}>✨</div>
            <div style={{ fontWeight:700, fontSize:17, color:"#64748B", marginBottom:5 }}>All clear here!</div>
            <div style={{ fontSize:14 }}>No tasks in this view.</div>
          </div>
        ) : filtered.map(task => (
          <TaskCard
            key={task.id}
            task={task}
            animating={animId === task.id}
            muted={mutedIds.includes(task.id)}
            onAdvance={() => advance(task.id)}
            onRewind={() => rewind(task.id)}
            onEdit={() => setEditTask(task)}
            onDelete={() => setDelTask(task)}
            onToggleMute={() => toggleMute(task.id)}
          />
        ))}

        {/* Sign-out link at bottom of list */}
        <div style={{ textAlign:"center", marginTop:16, paddingBottom:4 }}>
          <button onClick={signOut} style={{
            background:"none", border:"none", cursor:"pointer",
            fontSize:13, color:"#94A3B8", fontFamily:SF, textDecoration:"underline",
          }}>Sign out</button>
        </div>
      </div>

      <BottomNav active={tab} onSelect={setTab} />

      {/* ══ STATS PANEL ══ */}
      {tab === "stats" && (
        <div style={{
          position:"fixed", top:0, bottom:0,
          left:"50%", transform:"translateX(-50%)",
          width:"100%", maxWidth:430,
          background:"#F1F5F9", zIndex:50,
          display:"flex", flexDirection:"column",
          overflowY:"auto", fontFamily:SF,
        }}>
          <div style={{ background:"#fff", padding:"22px 18px 16px", borderBottom:"1px solid #E9EEF4", flexShrink:0 }}>
            <div style={{ fontWeight:700, fontSize:21, color:"#111827" }}>📊 Stats</div>
          </div>
          <div style={{ flex:1, overflowY:"auto", padding:"14px 13px 90px" }}>

            {/* Notification card */}
            <div style={{ background:"#fff", borderRadius:16, padding:"14px 15px",
                          marginBottom:12, boxShadow:"0 2px 12px rgba(0,0,0,0.06)", border:"1.5px solid #E2E8F0" }}>
              <div style={{ fontWeight:700, fontSize:14, color:"#111827", marginBottom:10 }}>🔔 Notifications</div>
              {[
                ["Permission",    notifPerm === "granted" ? "✅ Granted" : notifPerm === "denied" ? "❌ Blocked" : "⏳ Not set",
                                  notifPerm === "granted" ? "#16A34A" : notifPerm === "denied" ? "#EF4444" : "#F59E0B"],
                ["Window",        "Within 48 hours", "#1E40AF"],
                ["In window",     tasks.filter(t => within48h(t.dueDate) && t.status !== "Completed").length + " task(s)", "#7C3AED"],
                ["Muted",         mutedIds.length + " task(s)", "#DC2626"],
              ].map(([k, v, col]) => (
                <div key={k} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
                  <span style={{ fontSize:13, color:"#374151" }}>{k}</span>
                  <span style={{ fontSize:13, fontWeight:700, color:col }}>{v}</span>
                </div>
              ))}
            </div>

            <div style={{ background:"#EFF6FF", borderRadius:12, padding:"11px 14px",
                          marginBottom:13, display:"flex", gap:9, alignItems:"center", border:"1.5px solid #BFDBFE" }}>
              <span style={{ fontSize:18 }}>🔒</span>
              <span style={{ fontSize:13, fontWeight:600, color:"#1E40AF", lineHeight:1.4 }}>
                All data stored locally on device. Nothing sent to any server.
              </span>
            </div>

            {["Work","Personal"].map(cat => {
              const ct = tasks.filter(t => t.category === cat);
              const dn = ct.filter(t => t.status === "Completed").length;
              const p  = ct.length ? Math.round(dn / ct.length * 100) : 0;
              return (
                <div key={cat} style={{ background:"#fff", borderRadius:18, padding:18,
                                        marginBottom:11, boxShadow:"0 2px 12px rgba(0,0,0,0.06)" }}>
                  <div style={{ fontWeight:700, fontSize:16, marginBottom:11, color:"#111827" }}>
                    {cat === "Work" ? "💼" : "🏠"} {cat}
                  </div>
                  {STATUS_LIST.map(s => (
                    <div key={s} style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8 }}>
                      <span style={{ width:8, height:8, borderRadius:"50%", background:SC[s].dot, flexShrink:0 }} />
                      <span style={{ flex:1, fontSize:14, color:"#374151", fontWeight:500 }}>{s}</span>
                      <span style={{ fontWeight:700, fontSize:16, color:SC[s].label }}>
                        {ct.filter(t => t.status === s).length}
                      </span>
                    </div>
                  ))}
                  <div style={{ marginTop:12, height:7, background:"#E2E8F0", borderRadius:99, overflow:"hidden" }}>
                    <div style={{ width: p + "%", height:"100%", borderRadius:99,
                                  background:"linear-gradient(90deg,#0A0AFF,#22C55E)", transition:"width 0.5s" }} />
                  </div>
                  <div style={{ fontSize:12, color:"#64748B", marginTop:6, textAlign:"right", fontWeight:600 }}>
                    {p}% complete
                  </div>
                </div>
              );
            })}
          </div>
          <BottomNav active={tab} onSelect={setTab} />
        </div>
      )}

      {/* ══ MODALS ══ */}
      {showAdd && (
        <TaskModal heading="New Task" initial={BLANK}
          onSave={addTask} onClose={() => setShowAdd(false)} />
      )}
      {editTask && (
        <TaskModal heading="Edit Task"
          initial={{ title:editTask.title, description:editTask.description||"",
                     priority:editTask.priority, dueDate:editTask.dueDate||"", category:editTask.category }}
          onSave={saveEdit} onClose={() => setEditTask(null)} />
      )}
      {delTask && (
        <DeleteModal task={delTask} onConfirm={doDelete} onClose={() => setDelTask(null)} />
      )}

      <style>{`
        @keyframes slideUp {
          from { transform:translateY(50px); opacity:0; }
          to   { transform:translateY(0);    opacity:1; }
        }
        @keyframes pop {
          0%,100% { transform:scale(1); }
          50%      { transform:scale(1.04); }
        }
        @keyframes popIn {
          from { transform:scale(0.86); opacity:0; }
          to   { transform:scale(1);    opacity:1; }
        }
        * { box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
        ::-webkit-scrollbar { width:0; height:0; }
        input[type="datetime-local"]::-webkit-calendar-picker-indicator { cursor:pointer; opacity:0.5; }
        select, textarea, input { font-family:${SF}; }
        textarea:focus, input:focus, select:focus { border-color:#0A0AFF !important; outline:none; }
        button:active { opacity:0.82; }
      `}</style>
    </div>
  );
}
