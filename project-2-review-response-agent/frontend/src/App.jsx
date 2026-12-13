import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Activity, ArrowDownToLine, ArrowUpRight, BarChart3, Check, CheckCircle2,
  ChevronDown, Clock3, FileSpreadsheet, Filter, LayoutDashboard, Menu,
  MessageSquareText, Plus, RefreshCw, Search, Send, ShieldCheck, Sparkles,
  Star, ThumbsDown, ThumbsUp, UploadCloud, X, XCircle, Zap
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis
} from "recharts";
import "./index.css";

const API = axios.create({ baseURL: "/" });
const navItems = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "reviews", label: "Review inbox", icon: MessageSquareText },
  { id: "generate", label: "Generate response", icon: Sparkles },
  { id: "upload", label: "Bulk upload", icon: UploadCloud },
];

const sentimentColor = {
  Positive: "positive", Negative: "negative", Mixed: "mixed", Neutral: "neutral"
};

function formatDate(value) {
  if (!value) return "Just now";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function App() {
  const [page, setPage] = useState("overview");
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [sentimentFilter, setSentimentFilter] = useState("All sentiments");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState({
    business_name: "Demo Store", brand_name: "Demo Brand",
    category: "retail", language: "English", review_text: ""
  });
  const [generated, setGenerated] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);

  async function loadRecords(showLoader = false) {
    if (showLoader) setLoading(true);
    try {
      const { data } = await API.get("/api/responses");
      setRecords(Array.isArray(data) ? data : []);
    } catch {
      setNotice("Could not load reviews. Make sure the FastAPI server is running on port 8000.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadRecords(); }, []);

  const counts = useMemo(() => ({
    total: records.length,
    positive: records.filter(r => r.sentiment === "Positive").length,
    negative: records.filter(r => r.sentiment === "Negative").length,
    mixed: records.filter(r => r.sentiment === "Mixed").length,
    pending: records.filter(r => r.approval_status === "PENDING").length,
    approved: records.filter(r => r.approval_status === "APPROVED").length,
  }), [records]);

  const filteredRecords = useMemo(() => records.filter(r => {
    const haystack = `${r.business_name || ""} ${r.review_text || ""} ${r.response || ""}`.toLowerCase();
    return haystack.includes(query.toLowerCase())
      && (sentimentFilter === "All sentiments" || r.sentiment === sentimentFilter)
      && (statusFilter === "All statuses" || r.approval_status === statusFilter);
  }), [records, query, sentimentFilter, statusFilter]);

  const sentimentData = [
    { name: "Positive", value: counts.positive, color: "#16a67a" },
    { name: "Negative", value: counts.negative, color: "#e45b69" },
    { name: "Mixed", value: counts.mixed, color: "#e6a23c" },
    { name: "Neutral", value: records.filter(r => r.sentiment === "Neutral").length, color: "#8792a5" },
  ].filter(x => x.value > 0);

  const activityData = useMemo(() => {
    const buckets = {};
    records.forEach(r => {
      const label = formatDate(r.created_at);
      buckets[label] = (buckets[label] || 0) + 1;
    });
    const items = Object.entries(buckets).slice(-7).map(([date, reviews]) => ({ date, reviews }));
    return items.length ? items : [{ date: "Today", reviews: 0 }];
  }, [records]);

  async function generateResponse(event) {
    event.preventDefault();
    if (!form.review_text.trim()) {
      setNotice("Please enter a customer review first.");
      return;
    }
    setGenerating(true); setNotice(""); setGenerated(null);
    try {
      const { data } = await API.post("/api/generate", form);
      setGenerated(data);
      await loadRecords();
      setNotice("Response generated and saved for approval.");
    } catch (error) {
      setNotice(error.response?.data?.detail || "Response generation failed. Check the backend server.");
    } finally { setGenerating(false); }
  }

  async function handleUpload(event) {
    event.preventDefault();
    if (!file) { setNotice("Choose a CSV or Excel file first."); return; }
    const body = new FormData(); body.append("file", file);
    setUploading(true); setUploadResult(null); setNotice("");
    try {
      const { data } = await API.post("/api/upload", body);
      setUploadResult(data);
      await loadRecords();
      setNotice(`${data.processed ?? 0} reviews processed successfully.`);
    } catch (error) {
      setNotice(error.response?.data?.detail || "Upload failed. Check the file format and required Review Text column.");
    } finally { setUploading(false); }
  }

  async function decide(id, action) {
    setBusyId(id); setNotice("");
    try {
      await API.post(`/api/responses/${id}/${action}`);
      await loadRecords();
      setNotice(`Response ${action === "approve" ? "approved" : "rejected"}.`);
    } catch (error) {
      setNotice(error.response?.data?.detail || `Could not ${action} this response.`);
    } finally { setBusyId(null); }
  }

  function exportReport() { window.location.href = "/export"; }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><span>R</span></div>
          <div><strong>ReviewPilot</strong><small>RESPONSE WORKSPACE</small></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {navItems.map(item => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-link ${page === item.id ? "active" : ""}`} onClick={() => setPage(item.id)}>
              <Icon size={18}/><span>{item.label}</span>{item.id === "reviews" && counts.pending > 0 && <b className="nav-count">{counts.pending}</b>}
            </button>;
          })}
        </nav>
        <div className="sidebar-tip">
          <div className="tip-icon"><Sparkles size={17}/></div>
          <strong>Keep every reply thoughtful.</strong>
          <p>Review generated replies before they leave your workspace.</p>
        </div>
        <div className="profile">
          <div className="avatar">DA</div><div><strong>Demo Account</strong><small>Workspace admin</small></div>
          <span className="profile-dot"/>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div><div className="eyebrow">CUSTOMER EXPERIENCE / WORKSPACE</div><h1>{navItems.find(n => n.id === page)?.label || "Overview"}</h1></div>
          <div className="top-actions">
            <span className="mode-pill"><span/> DEMO MODE</span>
            <button className="icon-button" onClick={() => loadRecords(true)} title="Refresh"><RefreshCw size={17}/></button>
            <button className="primary-button small" onClick={() => setPage("generate")}><Plus size={16}/> New response</button>
          </div>
        </header>

        {notice && <div className="notice"><Activity size={16}/><span>{notice}</span><button onClick={() => setNotice("")}><X size={15}/></button></div>}

        {page === "overview" && <Overview counts={counts} sentimentData={sentimentData} activityData={activityData} records={records} loading={loading} setPage={setPage} decide={decide} busyId={busyId} exportReport={exportReport}/>}
        {page === "reviews" && <section className="panel">
          <PanelHeader eyebrow="YOUR WORKSPACE" title="Review inbox" subtitle="Review generated replies and record your approval decision." action={<button className="outline-button" onClick={exportReport}><ArrowDownToLine size={16}/> Export Excel</button>}/>
          <Filters query={query} setQuery={setQuery} sentimentFilter={sentimentFilter} setSentimentFilter={setSentimentFilter} statusFilter={statusFilter} setStatusFilter={setStatusFilter}/>
          <ReviewTable records={filteredRecords} loading={loading} decide={decide} busyId={busyId}/>
        </section>}
        {page === "generate" && <div className="content-grid">
          <section className="panel form-panel">
            <PanelHeader eyebrow="RESPONSE STUDIO" title="Generate a thoughtful reply" subtitle="Add the customer review and business context to create a suggested response."/>
            <form className="form-body" onSubmit={generateResponse}>
              <div className="field-grid">
                <Field label="Business name"><input value={form.business_name} onChange={e => setForm({...form,business_name:e.target.value})}/></Field>
                <Field label="Brand name"><input value={form.brand_name} onChange={e => setForm({...form,brand_name:e.target.value})}/></Field>
                <Field label="Business category"><select value={form.category} onChange={e => setForm({...form,category:e.target.value})}><option value="retail">Retail</option><option value="restaurant">Restaurant</option><option value="hotel">Hotel</option><option value="healthcare">Healthcare</option></select></Field>
                <Field label="Response language"><select value={form.language} onChange={e => setForm({...form,language:e.target.value})}><option>English</option><option>Tamil</option><option>Hindi</option></select></Field>
              </div>
              <Field label="Customer review"><textarea rows="6" placeholder="Paste the customer's review here..." value={form.review_text} onChange={e => setForm({...form,review_text:e.target.value})}/></Field>
              <div className="form-footer"><span><ShieldCheck size={15}/> Generated replies are saved as pending approval.</span><button className="primary-button" disabled={generating}><Sparkles size={16}/>{generating ? "Generating..." : "Generate response"}</button></div>
            </form>
            {generated && <div className="generated-card">
              <div className="generated-head"><div><span className="eyebrow">SUGGESTED REPLY</span><h3>Response ready for review</h3></div><Sentiment value={generated.sentiment}/></div>
              <p>{generated.generated_response}</p>
              <div className="generated-foot"><span><Clock3 size={14}/> Saved as {generated.approval_status || "PENDING"} · Not published</span><button className="text-button" onClick={() => {setPage("reviews");loadRecords();}}>View in inbox <ArrowUpRight size={14}/></button></div>
            </div>}
          </section>
          <section className="panel guidance-panel">
            <div className="guidance-icon"><Sparkles size={20}/></div><h3>Good responses start with context</h3><p>Keep the review specific and include the right business details. The response will be stored for a human approval decision.</p>
            <div className="guidance-rule"><CheckCircle2 size={16}/><span>Address the customer's actual concern</span></div>
            <div className="guidance-rule"><CheckCircle2 size={16}/><span>Avoid unconfirmed promises or refunds</span></div>
            <div className="guidance-rule"><CheckCircle2 size={16}/><span>Review every reply before publishing</span></div>
            <div className="demo-note"><strong><Zap size={15}/> Prototype note</strong><p>Demo mode uses transparent rule-based sentiment and response templates. Ollama can be configured for local model generation.</p></div>
          </section>
        </div>}
        {page === "upload" && <div className="content-grid">
          <section className="panel">
            <PanelHeader eyebrow="BATCH WORKFLOW" title="Bulk review upload" subtitle="Process multiple customer reviews from a spreadsheet."/>
            <form className="upload-form" onSubmit={handleUpload}>
              <label className="dropzone"><input type="file" accept=".csv,.xlsx,.xls" onChange={e => setFile(e.target.files?.[0] || null)}/><div className="upload-icon"><UploadCloud size={25}/></div><strong>{file ? file.name : "Choose a CSV or Excel file"}</strong><span>{file ? `${(file.size/1024).toFixed(1)} KB · Ready to upload` : "Drop a file here or click to browse"}</span><small>Supported formats: .csv, .xlsx, .xls</small></label>
              <button className="primary-button upload-submit" disabled={uploading}><UploadCloud size={16}/>{uploading ? "Processing..." : "Upload and process"}</button>
            </form>
            <div className="format-note"><FileSpreadsheet size={18}/><div><strong>File format</strong><p>Required column: <code>Review Text</code>. Optional: Review ID, Business Name, Brand Name, Category, Rating and Language.</p></div></div>
            {uploadResult && <div className="upload-result"><CheckCircle2 size={18}/><div><strong>{uploadResult.processed} reviews processed</strong><p>Generated responses have been added to the review inbox for approval.</p></div></div>}
          </section>
          <section className="panel guidance-panel"><div className="guidance-icon"><FileSpreadsheet size={20}/></div><h3>Process reviews at scale</h3><p>Upload a spreadsheet to generate a response for each valid review row.</p><div className="step-row"><b>01</b><span>Prepare your review spreadsheet</span></div><div className="step-row"><b>02</b><span>Upload and process the file</span></div><div className="step-row"><b>03</b><span>Review each generated reply</span></div><div className="demo-note"><strong>Human approval stays in control</strong><p>Bulk-generated responses remain pending. This prototype does not publish directly to Google Business Profile.</p></div></section>
        </div>}
        <footer className="footer"><span>ReviewPilot <b>·</b> Review response workspace</span><span>Built with React + FastAPI</span></footer>
      </main>
    </div>
  );
}

function Overview({counts,sentimentData,activityData,records,loading,setPage,decide,busyId,exportReport}) {
  const latest = records.slice(0,5);
  return <div className="overview-stack">
    <div className="welcome-row"><div><div className="eyebrow">YOUR WORKSPACE AT A GLANCE</div><h2>Good work starts with listening.</h2><p>Track customer sentiment and keep every response thoughtful.</p></div><button className="outline-button" onClick={exportReport}><ArrowDownToLine size={16}/> Export report</button></div>
    <div className="stats-grid">
      <Stat title="Total reviews" value={counts.total} icon={MessageSquareText} tone="purple" detail="Reviews processed"/>
      <Stat title="Positive reviews" value={counts.positive} icon={ThumbsUp} tone="green" detail="Positive sentiment"/>
      <Stat title="Negative reviews" value={counts.negative} icon={ThumbsDown} tone="red" detail="Need attention"/>
      <Stat title="Awaiting approval" value={counts.pending} icon={Clock3} tone="amber" detail="Pending responses"/>
    </div>
    <div className="charts-grid">
      <section className="panel chart-panel"><div className="section-heading"><div><span className="eyebrow">REVIEW ACTIVITY</span><h3>Review processing</h3></div><span className="subtle-tag">Recent activity</span></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={activityData}><defs><linearGradient id="reviewFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7564e8" stopOpacity={0.25}/><stop offset="95%" stopColor="#7564e8" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#edf0f5" vertical={false}/><XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill:"#929bad",fontSize:11}}/><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{fill:"#929bad",fontSize:11}}/><Tooltip/><Area type="monotone" dataKey="reviews" stroke="#7564e8" strokeWidth={2.5} fill="url(#reviewFill)"/></AreaChart></ResponsiveContainer></div></section>
      <section className="panel chart-panel"><div className="section-heading"><div><span className="eyebrow">SENTIMENT BREAKDOWN</span><h3>Customer sentiment</h3></div></div>{sentimentData.length ? <div className="donut-layout"><div className="donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={sentimentData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={78} paddingAngle={4}>{sentimentData.map(entry=><Cell key={entry.name} fill={entry.color}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><div className="donut-center"><strong>{counts.total}</strong><span>Reviews</span></div></div><div className="legend">{sentimentData.map(x=><div key={x.name}><i style={{background:x.color}}/><span>{x.name}</span><b>{x.value}</b></div>)}</div></div> : <Empty message="Sentiment data will appear here after reviews are processed."/>}</section>
    </div>
    <section className="panel recent-panel"><PanelHeader eyebrow="LATEST ACTIVITY" title="Recent reviews" subtitle="The latest reviews and their response status." action={<button className="text-button" onClick={()=>setPage("reviews")}>View all <ArrowUpRight size={15}/></button>}/><ReviewTable records={latest} loading={loading} decide={decide} busyId={busyId} compact/></section>
  </div>;
}
function Stat({title,value,icon:Icon,tone,detail}) { return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={19}/></div><span>{title}</span><strong>{value}</strong><small>{detail}<ArrowUpRight size={12}/></small></div>; }
function PanelHeader({eyebrow,title,subtitle,action}) { return <div className="panel-header"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>; }
function Field({label,children}) { return <label className="field"><span>{label}</span>{children}</label>; }
function Sentiment({value}) { return <span className={`sentiment ${sentimentColor[value] || "neutral"}`}><i/>{value || "Neutral"}</span>; }
function Filters({query,setQuery,sentimentFilter,setSentimentFilter,statusFilter,setStatusFilter}) { return <div className="filters"><label className="search-box"><Search size={17}/><input placeholder="Search reviews or businesses..." value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="select-filter"><Filter size={15}/><select value={sentimentFilter} onChange={e=>setSentimentFilter(e.target.value)}><option>All sentiments</option><option>Positive</option><option>Negative</option><option>Mixed</option><option>Neutral</option></select><ChevronDown size={14}/></label><label className="select-filter"><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option>All statuses</option><option>PENDING</option><option>APPROVED</option><option>REJECTED</option></select><ChevronDown size={14}/></label></div>; }
function ReviewTable({records,loading,decide,busyId,compact=false}) {
  if (loading) return <div className="empty-state">Loading reviews...</div>;
  if (!records.length) return <Empty message="No reviews found. Generate a response or upload a spreadsheet to get started."/>
  return <div className="table-scroll"><table className="review-table"><thead><tr><th>REVIEW / BUSINESS</th><th>SENTIMENT</th><th>GENERATED RESPONSE</th><th>APPROVAL</th><th>ACTION</th></tr></thead><tbody>{records.map(r=><tr key={r.id}><td className="review-cell"><strong>{r.business_name || "Business"}</strong><p>{r.review_text || "No review text"}</p><small>{formatDate(r.created_at)}</small></td><td><Sentiment value={r.sentiment}/></td><td className="response-cell">{r.response || "No response generated"}</td><td><span className={`status ${String(r.approval_status || "PENDING").toLowerCase()}`}>{r.approval_status || "PENDING"}</span></td><td><div className="row-actions">{r.approval_status === "PENDING" ? <><button className="approve-button" disabled={busyId===r.id} onClick={()=>decide(r.id,"approve")}><Check size={14}/> Approve</button><button className="reject-button" disabled={busyId===r.id} onClick={()=>decide(r.id,"reject")}><X size={14}/> Reject</button></> : <span className="done-label"><CheckCircle2 size={14}/> Recorded</span>}</div></td></tr>)}</tbody></table></div>;
}
function Empty({message}) { return <div className="empty-state"><div><MessageSquareText size={22}/></div><p>{message}</p></div>; }

export default App;
