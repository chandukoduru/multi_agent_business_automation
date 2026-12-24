import React, { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createTaskPdfBlob, downloadTaskPdf } from "./pdfReport.js";
import BackgroundLayer from "./BackgroundLayer.jsx";
import GlassSurface, { LiquidGlassSvgDefs } from "./GlassSurface.jsx";

function getApiBase() {
  if (import.meta.env.VITE_API_URL) {
    return new URL(import.meta.env.VITE_API_URL, window.location.origin).origin;
  }
  if (import.meta.env.PROD) return "";
  const pageHost = window.location.hostname;
  const fallback = `${window.location.protocol}//${pageHost}:8000`;
  const apiUrl = new URL(import.meta.env.VITE_API_URL || fallback);
  const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  if (loopbackHosts.has(pageHost) && loopbackHosts.has(apiUrl.hostname)) {
    apiUrl.hostname = pageHost;
  }
  return apiUrl.origin;
}

const API = getApiBase();
const BACKGROUND_VIDEO_KEY = "bizagent-background-video";
const BACKGROUND_VIDEOS = {
  original: { label: "Background 1", src: "/bizagent-background.mp4" },
  alternate: { label: "Background 2", src: "/bizagent-background-alternate.mp4" },
};
const THEME_OPTIONS = [
  { value: "cloud", label: "Cloud" },
  { value: "midnight", label: "Midnight" },
  { value: "sunset", label: "Sunset" },
  { value: "emerald", label: "Emerald" },
  { value: "violet", label: "Violet" },
  { value: "sand", label: "Sandstone" },
  { value: "rose", label: "Rose" },
  { value: "ocean", label: "Ocean" },
  { value: "forest", label: "Forest" },
  { value: "lavender", label: "Lavender" },
  { value: "amber", label: "Amber" },
  { value: "graphite", label: "Graphite" },
  { value: "ice", label: "Ice" },
  { value: "cherry", label: "Cherry" },
];

function getStoredBackgroundVideo() {
  const stored = localStorage.getItem(BACKGROUND_VIDEO_KEY);
  return Object.prototype.hasOwnProperty.call(BACKGROUND_VIDEOS, stored) ? stored : "original";
}

function getStoredTheme() {
  const stored = localStorage.getItem("bizagent-theme");
  return THEME_OPTIONS.some((theme) => theme.value === stored) ? stored : "midnight";
}

function getStoredColorMode() {
  return localStorage.getItem("bizagent-color-mode") === "light" ? "light" : "dark";
}

const agentInfo = [
  ["research", "Research Agent", "Collects context and identifies verification needs"],
  ["plan", "Planning Agent", "Turns the request into actionable steps"],
  ["communication", "Communication Agent", "Prepares a message draft; never sends it"],
  ["report", "Reporting Agent", "Compiles the final operational report"],
];

function getHistoryStatusClass(status) {
  if (status === "approved") return "approved";
  if (status === "failed") return "failed";
  if (status === "awaiting_approval") return "awaiting";
  if (status === "processing") return "processing";
  return "neutral";
}

export default function App() {
  const [activePage, setActivePage] = useState("home");
  const [form, setForm] = useState({
    business_type: "Online clothing store",
    task: "Research competitors and create a business report",
    details: "Find five competitors, compare their products, prices and marketing strategies, and suggest improvements.",
    expected_output: "Detailed business report",
    contact_name: "",
    contact_title: "",
    contact_company: "",
    contact_phone: "",
    contact_email: "",
  });
  const [task, setTask] = useState(null);
  const [taskOrigin, setTaskOrigin] = useState("workflow");
  const [history, setHistory] = useState([]);
  const [historyFilter, setHistoryFilter] = useState("all");
  const [authUser, setAuthUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [backgroundVideoId, setBackgroundVideoId] = useState(getStoredBackgroundVideo);
  const [theme, setTheme] = useState(getStoredTheme);
  const [colorMode, setColorMode] = useState(getStoredColorMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deletingTaskId, setDeletingTaskId] = useState("");
  const [clearingHistory, setClearingHistory] = useState(false);
  const approvedCount = history.filter((item) => item.status === "approved").length;
  const reviewCount = history.filter((item) => item.status === "awaiting_approval").length;
  const failedCount = history.filter((item) => item.status === "failed").length;
  const filteredHistory = history.filter((item) => {
    if (historyFilter === "approved") return item.status === "approved";
    if (historyFilter === "awaiting") return item.status === "awaiting_approval";
    if (historyFilter === "failed") return item.status === "failed";
    return true;
  });
  const pageHeader = {
    home: [authUser ? `Welcome, ${authUser.name?.trim() || authUser.email}` : "BizAgent workspace", "Your AI-assisted business workflow hub."],
    workflow: ["New workflow", "Describe a business task and let the agent team prepare a reviewable result."],
    about: ["About BizAgent", "Learn how the workflow team turns a request into useful business outputs."],
    history: ["Task history", "Open, review, filter, or remove previous workflow records."],
  }[activePage];

  const update = (key, value) => setForm((old) => ({ ...old, [key]: value }));

  function openWorkflow() {
    if (!authUser) {
      window.location.assign("/auth-ui/index.html");
      return;
    }
    setActivePage("workflow");
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.mode = colorMode;
    localStorage.setItem("bizagent-theme", theme);
    localStorage.setItem("bizagent-color-mode", colorMode);
  }, [theme, colorMode]);

  useEffect(() => {
    localStorage.setItem("bizagent-api-url", API);
  }, []);

  useEffect(() => {
    localStorage.setItem(BACKGROUND_VIDEO_KEY, backgroundVideoId);
  }, [backgroundVideoId]);

  useEffect(() => {
    if (task && activePage === taskOrigin) {
      document.getElementById("task-details")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [task, activePage, taskOrigin]);

  async function loadHistory() {
    try {
      const response = await fetch(`${API}/api/tasks`);
      if (response.ok) setHistory(await response.json());
    } catch {
      // API may not have started yet.
    }
  }

  useEffect(() => { loadHistory(); }, []);

  useEffect(() => {
    let active = true;
    async function loadAuthUser() {
      try {
        const response = await fetch(`${API}/api/auth/me`, { credentials: "include" });
        if (response.status === 401) {
          if (active) {
            setAuthUser(null);
            setAuthChecked(true);
          }
          return;
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "Could not check the current session.");
        if (active) {
          setAuthUser(data.user);
          setAuthChecked(true);
        }
      } catch (authError) {
        console.error("Could not check the current BizAgent session.", authError);
        if (active) {
          setAuthUser(null);
          setAuthChecked(true);
        }
      }
    }
    loadAuthUser();
    return () => { active = false; };
  }, []);

  async function signOut() {
    setError("");
    try {
      const response = await fetch(`${API}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Could not sign out.");
      setAuthUser(null);
    } catch (authError) {
      setError(authError.message || "Could not sign out.");
    }
  }

  async function submitTask(event) {
    event.preventDefault();
    if (!authUser) {
      window.location.assign("/auth-ui/index.html");
      return;
    }
    setActivePage("workflow");
    setTaskOrigin("workflow");
    setLoading(true);
    setError("");
    setTask(null);
    try {
      const response = await fetch(`${API}/api/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Task failed");
      setTask(data);
      await loadHistory();
    } catch (err) {
      setError(err.message || "Could not connect to the backend.");
    } finally {
      setLoading(false);
    }
  }

  async function approveTask() {
    if (!task) return;
    setError("");
    if (!task.contact_email) {
      setError("Add Contact details → Email when creating the workflow to receive its approved PDF report.");
      return;
    }
    try {
      const pdf = await createTaskPdfBlob(task);
      const response = await fetch(`${API}/api/tasks/${task.task_id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: pdf,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Approval failed");
      setTask((old) => ({
        ...old,
        approved: true,
        status: "approved",
        approval_email_sent: data.approval_email_sent,
        approval_email_to: data.approval_email_to,
      }));
      await loadHistory();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openTask(id) {
    setError("");
    try {
      const response = await fetch(`${API}/api/tasks/${id}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Could not load task");
      setTaskOrigin("history");
      setTask(data);
      setActivePage("history");
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteTask(item) {
    if (!window.confirm(`Delete "${item.task}" from task history? This cannot be undone.`)) return;
    setError("");
    setDeletingTaskId(item.task_id);
    try {
      const response = await fetch(`${API}/api/tasks/${encodeURIComponent(item.task_id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Could not delete task");
      if (task?.task_id === item.task_id) setTask(null);
      await loadHistory();
    } catch (err) {
      setError(err.message || "Could not delete task.");
    } finally {
      setDeletingTaskId("");
    }
  }

  async function clearHistory() {
    if (!window.confirm(`Delete all ${history.length} task${history.length === 1 ? "" : "s"} from history? This cannot be undone.`)) return;
    setError("");
    setClearingHistory(true);
    try {
      const response = await fetch(`${API}/api/tasks`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Could not clear task history");
      setHistory([]);
      setTask(null);
    } catch (err) {
      setError(err.message || "Could not clear task history.");
    } finally {
      setClearingHistory(false);
    }
  }

  async function exportTaskPdf() {
    if (!task?.result) return;
    setError("");
    try {
      await downloadTaskPdf(task);
    } catch (err) {
      setError(err.message || "Could not create the PDF.");
    }
  }

  function startQuickWorkflow(nextTask, details, expectedOutput) {
    if (!authUser) {
      window.location.assign("/auth-ui/index.html");
      return;
    }
    setForm((old) => ({ ...old, task: nextTask, details, expected_output: expectedOutput }));
    setTask(null);
    setError("");
    setActivePage("workflow");
  }

  function showHistoryFilter(filter) {
    setHistoryFilter(filter);
    setTask(null);
    setActivePage("history");
  }

  return (
    <div className="app-shell">
      <BackgroundLayer
        page={activePage}
        videoSrc={BACKGROUND_VIDEOS[backgroundVideoId].src}
        videoVariant={backgroundVideoId}
      />
      <LiquidGlassSvgDefs />
      <header className="top-navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <img src="/bizagent-logo-new.png" alt="" />
          </div>
          <div>
            <div className="brand-title">BizAgent</div>
            <div className="brand-subtitle">From Request to Draft in Minutes.</div>
          </div>
        </div>
        <nav className="side-nav" aria-label="Workspace navigation">
          <button className={`nav-item ${activePage === "home" ? "active" : ""}`} onClick={() => setActivePage("home")} aria-current={activePage === "home" ? "page" : undefined}>Home</button>
          <button className={`nav-item ${activePage === "workflow" ? "active" : ""}`} onClick={openWorkflow} aria-current={activePage === "workflow" ? "page" : undefined}>Workflow</button>
          <button className={`nav-item ${activePage === "about" ? "active" : ""}`} onClick={() => setActivePage("about")} aria-current={activePage === "about" ? "page" : undefined}>About</button>
          <button className={`nav-item ${activePage === "history" ? "active" : ""}`} onClick={() => setActivePage("history")} aria-current={activePage === "history" ? "page" : undefined}>History</button>
        </nav>
        <div className="visual-switchers">
          <label className="background-switcher">
            <span>Background</span>
            <select
              value={backgroundVideoId}
              onChange={(event) => setBackgroundVideoId(event.target.value)}
              aria-label="Background video"
            >
              {Object.entries(BACKGROUND_VIDEOS).map(([id, video]) => (
                <option value={id} key={id}>{video.label}</option>
              ))}
            </select>
          </label>
          <label className="theme-switcher">
            <span>Theme</span>
            <select value={theme} onChange={(event) => setTheme(event.target.value)} aria-label="Theme">
              {THEME_OPTIONS.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="mode-switcher">
            <span>Mode</span>
            <select value={colorMode} onChange={(event) => setColorMode(event.target.value)} aria-label="Color mode">
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </div>
        <div className="auth-nav-actions" aria-label="Account">
          {!authChecked ? (
            <span className="auth-nav-loading" role="status" aria-label="Checking account status" />
          ) : authUser ? (
            <details className="profile-menu">
              <summary className="nav-auth-link profile-trigger">
                <span className="profile-avatar" aria-hidden="true">
                  {(authUser.name?.trim() || authUser.email).charAt(0).toUpperCase()}
                </span>
                <span>Profile</span>
                <span className="profile-chevron" aria-hidden="true">⌄</span>
              </summary>
              <div className="profile-panel">
                <div className="profile-details">
                  <strong>{authUser.name?.trim() || "BizAgent member"}</strong>
                  <span>{authUser.email}</span>
                </div>
                <button
                  className="profile-signout"
                  type="button"
                  onClick={(event) => {
                    event.currentTarget.closest("details").open = false;
                    signOut();
                  }}
                >
                  Sign out
                </button>
              </div>
            </details>
          ) : (
            <>
              <a className="nav-auth-link" href="/auth-ui/index.html">Sign In</a>
              <a className="nav-auth-link nav-auth-link--primary" href="/auth-ui/index.html?mode=signup">Sign Up</a>
            </>
          )}
        </div>
      </header>

      <main className="main">
        <GlassSurface as="header" className="topbar" variant="large">
          <div>
            <div className="eyebrow">Autonomous operations</div>
            <h1>{pageHeader[0]}</h1>
            <p className="muted">{pageHeader[1]}</p>
          </div>
          <div className="status-cluster">
            <div className="status-pill"><span className="status-dot" />System online</div>
          </div>
        </GlassSurface>

        {error && <div className="error">{error}</div>}

        {activePage === "home" && (
          <>
        <GlassSurface
          as="section"
          className="project-overview"
          variant="large"
          aria-labelledby="project-overview-title"
        >
          <div className="overview-copy">
            <div className="eyebrow">MEET YOUR AI WORKFLOW TEAM</div>
            <h2 id="project-overview-title">What is BizAgent?</h2>
            <p>BizAgent is a business task assistant that coordinates four specialized AI agents to turn a request into organized research, a practical plan, a communication draft, and a final report.</p>
            <div className="overview-purpose">
              <span className="purpose-mark" aria-hidden="true">↗</span>
              <div><strong>What it’s for</strong><span>Quickly structure business work and give you a clear starting point for decisions and next steps.</span></div>
            </div>
            <button className="overview-cta" onClick={openWorkflow}>Start a workflow <span aria-hidden="true">→</span></button>
          </div>
          <div className="overview-flow">
            <div className="flow-heading"><strong>How a request flows</strong><span>ONE COORDINATED SEQUENCE</span></div>
            <ol className="flow-steps" aria-label="Workflow sequence">
            <li><span className="flow-step-meta"><span className="flow-number">01</span><span className="flow-icon" aria-hidden="true">▤</span></span><strong>Your request</strong><small>Business context</small></li>
            <li><span className="flow-step-meta"><span className="flow-number">02</span><span className="flow-icon" aria-hidden="true">⌕</span></span><strong>Research</strong><small>Questions & gaps</small></li>
            <li><span className="flow-step-meta"><span className="flow-number">03</span><span className="flow-icon" aria-hidden="true">◇</span></span><strong>Planning</strong><small>Actionable steps</small></li>
            <li><span className="flow-step-meta"><span className="flow-number">04</span><span className="flow-icon" aria-hidden="true">✉</span></span><strong>Communication</strong><small>Draft only</small></li>
            <li><span className="flow-step-meta"><span className="flow-number">05</span><span className="flow-icon" aria-hidden="true">▥</span></span><strong>Report</strong><small>Combined results</small></li>
            <li><span className="flow-step-meta"><span className="flow-number">06</span><span className="flow-icon" aria-hidden="true">✓</span></span><strong>Your review</strong><small>Human approval</small></li>
            </ol>
            <div className="overview-extras">
              <section className="specialist-strip" aria-label="Specialist agents">
                <div className="overview-subheading"><strong>Specialist agents</strong><span>Four focused roles</span></div>
                <div className="specialist-list">
                  {agentInfo.map(([key, name]) => (
                    <span className="specialist-chip" key={key}><span className={`specialist-dot ${key}`} aria-hidden="true" />{name.replace(" Agent", "")}</span>
                  ))}
                </div>
              </section>
              <section className="quick-starters" aria-label="Quick starters">
                <div className="overview-subheading"><strong>Quick starters</strong><span>Prefill a workflow</span></div>
                <div className="starter-list">
                  <button type="button" onClick={() => startQuickWorkflow("Research competitors and create a business report", "Compare five competitors, note their positioning and pricing, and identify questions that need current verification.", "Detailed business report")}>Research competitors <span aria-hidden="true">→</span></button>
                  <button type="button" onClick={() => startQuickWorkflow("Create a business and marketing plan", "Outline the target market, value proposition, launch priorities, and a practical marketing plan with measurable next steps.", "Action plan")}>Plan a launch <span aria-hidden="true">→</span></button>
                  <button type="button" onClick={() => startQuickWorkflow("Draft professional business emails", "Draft a concise, professional business email for the intended audience. Keep it as a draft for human review; do not send it.", "Professional email draft")}>Draft an email <span aria-hidden="true">→</span></button>
                </div>
              </section>
            </div>
            <p className="flow-note"><span className="info-icon" aria-hidden="true">i</span><span>Research does not browse live websites. Verify time-sensitive claims; BizAgent creates drafts and does not send messages or perform external actions.</span></p>
          </div>
        </GlassSurface>

        <section className="metrics-grid" aria-label="Task overview">
          <GlassSurface as="button" type="button" className="metric-card" variant="compact" maxTilt={4} onClick={() => showHistoryFilter("all")} aria-label={`View all ${history.length} workflows in task history`}>
            <span className="metric-icon blue">▦</span><span className="metric-copy"><span className="metric-label">Recent workflows</span><strong>{history.length}</strong><small>View task history <span aria-hidden="true">→</span></small></span>
          </GlassSurface>
          <GlassSurface as="button" type="button" className="metric-card" variant="compact" maxTilt={4} onClick={() => showHistoryFilter("approved")} aria-label={`View ${approvedCount} approved workflow${approvedCount === 1 ? "" : "s"}`}>
            <span className="metric-icon teal">✓</span><span className="metric-copy"><span className="metric-label">Approved</span><strong>{approvedCount}</strong><small>Human review complete <span aria-hidden="true">→</span></small></span>
          </GlassSurface>
          <GlassSurface as="button" type="button" className="metric-card" variant="compact" maxTilt={4} onClick={() => showHistoryFilter("awaiting")} aria-label={`View ${reviewCount} workflow${reviewCount === 1 ? "" : "s"} awaiting review`}>
            <span className="metric-icon amber">◷</span><span className="metric-copy"><span className="metric-label">Awaiting review</span><strong>{reviewCount}</strong><small>Needs your attention <span aria-hidden="true">→</span></small></span>
          </GlassSurface>
        </section>
          </>
        )}

        {activePage === "workflow" && <section className="content-grid">
          <GlassSurface className="panel form-panel" variant="large">
            <div className="panel-heading">
              <div><div className="eyebrow">NEW WORKFLOW</div><h2>Describe your task</h2></div>
              <span className="step-tag">01 / INPUT</span>
            </div>
            <form onSubmit={submitTask}>
              <label>Business type</label>
              <input value={form.business_type} onChange={(e) => update("business_type", e.target.value)} required maxLength="160" />
              <label>What should the agents do?</label>
              <select value={form.task} onChange={(e) => update("task", e.target.value)}>
                <option>Research competitors and create a business report</option>
                <option>Create a business and marketing plan</option>
                <option>Draft professional business emails</option>
                <option>Analyze business data and create reports</option>
                <option>Automate a custom business workflow</option>
              </select>
              <label>Task instructions</label>
              <textarea rows="5" value={form.details} onChange={(e) => update("details", e.target.value)} required maxLength="5000" />
              <fieldset className="contact-fields">
                <legend>Contact details <span>Optional</span></legend>
                <div className="contact-fields-grid">
                  <label>Your Name<input name="contact_name" autoComplete="name" placeholder="Your name" value={form.contact_name} onChange={(e) => update("contact_name", e.target.value)} maxLength="120" /></label>
                  <label>Your Title<input name="contact_title" autoComplete="organization-title" placeholder="e.g. Operations Manager" value={form.contact_title} onChange={(e) => update("contact_title", e.target.value)} maxLength="120" /></label>
                  <label>Your Company<input name="contact_company" autoComplete="organization" placeholder="Company name" value={form.contact_company} onChange={(e) => update("contact_company", e.target.value)} maxLength="160" /></label>
                  <label>Phone<input name="contact_phone" type="tel" autoComplete="tel" placeholder="Phone number" value={form.contact_phone} onChange={(e) => update("contact_phone", e.target.value)} maxLength="32" /></label>
                  <label>Email<input name="contact_email" type="email" autoComplete="email" placeholder="you@example.com" value={form.contact_email} onChange={(e) => update("contact_email", e.target.value)} maxLength="254" /></label>
                </div>
                <p className="contact-fields-note">These details are saved with the task and shared with the agents for relevant drafts. Email is required to receive the approved PDF report.</p>
              </fieldset>
              <label>Expected output</label>
              <select value={form.expected_output} onChange={(e) => update("expected_output", e.target.value)}>
                <option>Detailed business report</option>
                <option>Action plan</option>
                <option>Professional email draft</option>
                <option>Summary and recommendations</option>
              </select>
              <button className="primary-btn" disabled={loading}>
                {loading ? <><span className="spinner" /> Agents are working…</> : "Run AI workflow →"}
              </button>
              <p className="form-footnote">The request is processed by the backend using your configured Groq model.</p>
            </form>
          </GlassSurface>

          <GlassSurface className="panel agents-panel" variant="large">
            <div className="panel-heading">
              <div><div className="eyebrow">ORCHESTRATION</div><h2>Agent team</h2></div>
              <span className="step-tag">LANGGRAPH</span>
            </div>
            <div className="coordinator">
              <div className="agent-icon purple">✧</div>
              <div><strong>Supervisor workflow</strong><p>Coordinates the sequence of specialist agents</p></div>
              <span className="live-tag"><span className="agent-state-dot is-ready" />READY</span>
            </div>
            <div className="agent-list">
              {agentInfo.map(([key, name, desc], i) => (
                <div className={`agent-row ${task?.result?.[key] ? "is-done" : "is-idle"}`} key={key}>
                  <div className={`agent-icon color-${i}`}>{["⌕", "◇", "✉", "▤"][i]}</div>
                  <div className="agent-copy"><strong>{name}</strong><p>{desc}</p></div>
                  <span className={`agent-state ${task?.result?.[key] ? "is-done" : ""}`}>
                    {task?.result?.[key] && <span className="agent-state-dot is-done" />}
                    {task?.result?.[key] ? "DONE" : "IDLE"}
                  </span>
                </div>
              ))}
            </div>
            <div className="approval-mini"><span>♧</span><div><strong>Human approval gate</strong><p>Review is required before sensitive actions.</p></div></div>
          </GlassSurface>
        </section>}

        {task && activePage === taskOrigin && (
          <GlassSurface as="section" className="panel results-panel" variant="large" id="task-details" aria-labelledby="task-details-title">
            <div className="panel-heading">
              <div><div className="eyebrow">HISTORY RECORD</div><h2 id="task-details-title">{task.result ? "Task details & results" : "Task details"}</h2></div>
              <div className="result-actions">
                <span className={`result-status ${task.approved ? "approved" : ""}`}>{(task.status || "unknown").replace(/_/g, " ")}</span>
                {task.result && <button className="download-btn" onClick={exportTaskPdf}>↓ <span>Download PDF</span></button>}
              </div>
            </div>
            <div className="task-details-grid">
              <div><span>Business type</span><strong>{task.business_type || "Not provided"}</strong></div>
              <div><span>Requested task</span><strong>{task.task || "Not provided"}</strong></div>
              <div className="task-detail-wide"><span>Instructions</span><p>{task.details || "No additional instructions."}</p></div>
              <div><span>Expected output</span><strong>{task.expected_output || "Not specified"}</strong></div>
              <div><span>Created</span><strong>{task.created_at ? new Date(task.created_at).toLocaleString() : "Not available"}</strong></div>
              {(task.contact_name || task.contact_title || task.contact_company || task.contact_phone || task.contact_email) && (
                <div className="task-detail-wide">
                  <span>Contact details</span>
                  <div className="task-contact-summary">
                    {[
                      ["Name", task.contact_name],
                      ["Title", task.contact_title],
                      ["Company", task.contact_company],
                      ["Phone", task.contact_phone],
                      ["Email", task.contact_email],
                    ].filter(([, value]) => value).map(([label, value]) => (
                      <p key={label}><strong>{label}</strong>{value}</p>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {task.result ? (
              <>
                <div className="result-tabs">
                  {agentInfo.map(([key, name]) => (
                    <details className="result-card" key={key} open={key === "report"}>
                      <summary>{name}</summary>
                      <div className="markdown-output">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{task.result[key] || "No output."}</ReactMarkdown>
                      </div>
                    </details>
                  ))}
                </div>
                {(task.status === "awaiting_approval" || task.approved) && (
                  <div className="approval-bar">
                    <div>
                      <strong>Human review</strong>
                      <p>{task.approval_email_sent
                        ? `Approved PDF emailed to ${task.approval_email_to}.`
                        : "Confirm that you have reviewed the generated content."}</p>
                    </div>
                    <button className="approve-btn" onClick={approveTask} disabled={task.approved || task.status !== "awaiting_approval"}>
                      {task.approved ? "Review recorded ✓" : "Approve reviewed work"}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="task-no-results">
                {task.error ? <><strong>Workflow error</strong><p>{task.error}</p></> : <p>No agent outputs are available for this task.</p>}
              </div>
            )}
          </GlassSurface>
        )}

        {activePage === "about" && <GlassSurface as="section" className="panel about-panel" variant="large">
          <div className="panel-heading">
            <div><div className="eyebrow">ABOUT BIZAGENT</div><h2>A small team for your business tasks</h2></div>
            <span className="step-tag">4 SPECIALISTS</span>
          </div>
          <p className="about-intro">BizAgent coordinates a focused AI workflow to turn your request into organized, reviewable work. Each specialist contributes a different part of the result.</p>
          <div className="about-agents">
            {agentInfo.map(([key, name, desc], i) => (
              <GlassSurface as="article" className="about-agent" variant="compact" maxTilt={4} key={key}>
                <div className={`agent-icon color-${i}`}>{["⌕", "◇", "✉", "▤"][i]}</div>
                <div><strong>{name}</strong><p>{desc}</p></div>
              </GlassSurface>
            ))}
          </div>
            <section className="team-roster" aria-labelledby="team-roster-title">
              <h3 id="team-roster-title">BizAgent Team</h3>
              <ul>
                <li><span>KODURU CHANDRA OBUL REDDY</span></li>
                <li><span>KASIREDDY JASWANTH REDDY</span></li>
                <li><span>ACCHUKATLA MAHAMMAD</span></li>
                <li><span>KATA HEMANTH KUMAR</span></li>
                <li><span>ILLURI DILEEP KUMAR REDDY</span></li>
              </ul>
            </section>
          <div className="about-disclaimer"><strong>People stay in control.</strong> Results are drafts for your review. BizAgent does not send messages or take external actions.</div>
        </GlassSurface>}

        {activePage === "history" && <GlassSurface as="section" className="panel history-panel" variant="large">
          <div className="panel-heading">
            <div><div className="eyebrow">RECENT ACTIVITY</div><h2>Task history</h2></div>
          </div>
          <div className="history-kpis" aria-label="Workflow status summary">
            {[
              ["Total", history.length, "total"],
              ["Approved", approvedCount, "approved"],
              ["Awaiting approval", reviewCount, "awaiting"],
              ["Failed", failedCount, "failed"],
            ].map(([label, count, kind], index) => (
              <GlassSurface as="div" className={`history-kpi history-kpi-${kind}`} variant="compact" maxTilt={4} key={kind} style={{ "--glass-stagger": `${index * 30}ms` }}>
                <span>{label}</span><strong>{count}</strong>
              </GlassSurface>
            ))}
          </div>
          <div className="history-toolbar">
            <div className="history-filter-tabs" data-active-filter={historyFilter} aria-label="Filter task history">
              {[
                ["all", "All", history.length],
                ["approved", "Approved", approvedCount],
                ["awaiting", "Awaiting", reviewCount],
                ["failed", "Failed", failedCount],
              ].map(([value, label, count]) => (
                <button
                  className={`history-filter-tab ${historyFilter === value ? "active" : ""}`}
                  key={value}
                  aria-pressed={historyFilter === value}
                  onClick={() => setHistoryFilter(value)}
                >
                  {label}<span>{count}</span>
                </button>
              ))}
            </div>
            <div className="history-actions">
              <button className="text-btn" onClick={loadHistory}>Refresh ↻</button>
              {history.length > 0 && <button className="clear-history-btn" onClick={clearHistory} disabled={clearingHistory || Boolean(deletingTaskId)}>{clearingHistory ? "Clearing…" : "Clear all"}</button>}
            </div>
          </div>
          {filteredHistory.length === 0 ? (
            <p className="history-empty">{history.length === 0 ? "No tasks yet. Submit a request to start your first workflow." : `No ${historyFilter} tasks in history.`}</p>
          ) : (
            <div className="history-list">{filteredHistory.map((item, index) => (
              <GlassSurface as="article" className="history-item" variant="compact" maxTilt={4} key={item.task_id} style={{ "--glass-stagger": `${Math.min(index, 9) * 30}ms` }}>
                <div className="history-item-main">
                  <button className="history-open" onClick={() => openTask(item.task_id)} aria-label={`Open task: ${item.task}`}>
                    <span className="history-symbol" aria-hidden="true">▤</span>
                    <span className="history-text"><strong>{item.task}</strong></span>
                  </button>
                  <div className="history-meta">
                    <span className="history-business-type">{item.business_type || "Business task"}</span>
                    <span className="history-meta-separator" aria-hidden="true">·</span>
                    <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("en-US", { month: "2-digit", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })}</time>
                    <span className={`history-status status-${getHistoryStatusClass(item.status)}`}>
                      <span className="history-status-dot" aria-hidden="true" />
                      {(item.status || "unknown").replace(/_/g, " ")}
                    </span>
                  </div>
                </div>
                <div className="history-row-actions">
                  <button className="history-open-action" onClick={() => openTask(item.task_id)}>Open <span aria-hidden="true">→</span></button>
                  <button className="delete-history-btn" onClick={() => deleteTask(item)} disabled={clearingHistory || deletingTaskId === item.task_id} aria-label={`Delete task: ${item.task}`}>
                    {deletingTaskId === item.task_id ? <span className="delete-progress">…</span> : (
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                        <path d="M4.5 6h11M8 6V4.5h4V6m2.5 0-.7 9.2a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9L5.5 6m2.7 2.2v5.3m3.6-5.3v5.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </button>
                </div>
              </GlassSurface>
            ))}</div>
          )}
        </GlassSurface>}
        <footer>BizAgent · Business workflow assistant · Review generated work before using it.</footer>
      </main>
    </div>
  );
}
