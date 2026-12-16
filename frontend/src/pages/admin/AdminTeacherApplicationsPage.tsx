import { useCallback, useEffect, useMemo, useState } from "react";
import { axiosClient } from "../../lib/axiosClient";
import type { TeacherApplication } from "../../lib/educationApi";

type ReviewStatus = "under_review" | "changes_required" | "approved" | "rejected";
const AdminTeacherApplicationsPage = () => {
  const [items, setItems] = useState<TeacherApplication[]>([]);
  const [filter, setFilter] = useState("all");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await axiosClient.get<{ applications: TeacherApplication[] }>("/education/admin/teacher-applications");
      setItems(response.data.applications || []);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.response?.data?.error || "Could not load teacher applications. Check that you are signed in with an admin account and try again.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const counts = useMemo(() => ({
    submitted: items.filter(item => item.status === "submitted").length,
    reviewing: items.filter(item => item.status === "under_review").length,
    approved: items.filter(item => item.status === "approved").length,
    changes: items.filter(item => item.status === "changes_required").length,
    rejected: items.filter(item => item.status === "rejected").length,
  }), [items]);
  const visible = useMemo(() => filter === "all" ? items : items.filter(item => item.status === filter), [filter, items]);
  const review = async (id: string, status: ReviewStatus) => {
    setBusy(id); setError(""); setMessage("");
    try {
      await axiosClient.patch(`/education/admin/teacher-applications/${id}`, { status, reviewer_notes: notes[id] || "" });
      setMessage(`Application ${status.replace(/_/g, " ")}.`);
      await load();
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.response?.data?.error || "Could not update this application. Please try again.");
    } finally { setBusy(""); }
  };
  return <main className="private-page">
    <section className="private-page-heading"><span>EDUCATION REVIEW</span><h1>Teacher Applications</h1><p>Review submitted tutor and education-provider applications, then approve access to teaching tools.</p></section>
    {message && <div className="private-alert success" role="status">{message}</div>}
    {error && <div className="private-alert error" role="alert">{error}</div>}
    <section className="admin-filter-bar"><label>Status filter<select value={filter} onChange={e => setFilter(e.target.value)}><option value="all">All applications ({items.length})</option><option value="submitted">Submitted ({counts.submitted})</option><option value="under_review">Under review ({counts.reviewing})</option><option value="changes_required">Changes required ({counts.changes})</option><option value="approved">Approved ({counts.approved})</option><option value="rejected">Rejected ({counts.rejected})</option><option value="draft">Draft</option></select></label><span>{visible.length} applications</span><button type="button" onClick={() => void load()} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button></section>
    <div className="management-list">{visible.map(item => <article className="report-card onboarding-admin-card" key={item.id}>
      <div><span>{item.applicant_role.replace(/_/g, " ")} · {item.status.replace(/_/g, " ")}</span><h3>{item.full_name}</h3><p>{item.email} · {item.country} · @{item.pi_username}</p><p><strong>{item.headline}</strong><br />{item.biography}</p><p><strong>Subjects:</strong> {(item.subjects || []).join(" · ")} · {item.experience_years} years · {(item.languages || []).join(", ")}</p><p><strong>Course:</strong> {item.proposed_course_title} · {item.proposed_category} · {item.proposed_level} · {item.proposed_price_pi} Pi</p><p><strong>Education:</strong> {item.education || "Not supplied"}<br /><strong>Certifications:</strong> {item.certifications || "Not supplied"}</p>
      <p><strong>Evidence:</strong> {item.evidence_documents?.length ? item.evidence_documents.map(doc => <a key={doc.url} href={doc.url} target="_blank" rel="noreferrer">{doc.name} </a>) : "None"}{(item as any).certification_documents?.length ? <><br /><strong>Certification files:</strong> {(item as any).certification_documents.map((doc: any) => <a key={doc.url} href={doc.url} target="_blank" rel="noreferrer">{doc.name} </a>)}</> : null}{item.sample_lesson_url && <a href={item.sample_lesson_url} target="_blank" rel="noreferrer"> · Sample lesson</a>}</p>
      <label>Private review notes<textarea rows={3} value={notes[item.id] ?? item.reviewer_notes ?? ""} onChange={e => setNotes(current => ({ ...current, [item.id]: e.target.value }))} /></label></div>
      <strong className={item.status === "approved" ? "resolved" : "open"}>{item.status.replace(/_/g, " ")}</strong>
      <div className="row-actions"><button disabled={busy === item.id} onClick={() => void review(item.id, "under_review")}>Reviewing</button><button disabled={busy === item.id} onClick={() => void review(item.id, "changes_required")}>Request changes</button><button disabled={busy === item.id || item.status === "approved"} onClick={() => void review(item.id, "approved")}>{busy === item.id ? "Saving…" : item.status === "approved" ? "Approved" : "Approve"}</button><button className="danger" disabled={busy === item.id} onClick={() => void review(item.id, "rejected")}>Reject</button></div>
    </article>)}</div>
    {!loading && !visible.length && <div className="private-state"><h2>{items.length ? "No applications in this status" : "No teacher applications found"}</h2><p>{items.length ? "Choose another status filter to see the other applications." : "Submitted applications will appear here automatically."}</p></div>}
  </main>;
};
export default AdminTeacherApplicationsPage;