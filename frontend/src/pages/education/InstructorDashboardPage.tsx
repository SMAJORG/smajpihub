import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import AutoStoriesRoundedIcon from "@mui/icons-material/AutoStoriesRounded";
import BarChartRoundedIcon from "@mui/icons-material/BarChartRounded";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import AppLayout from "../../layouts/AppLayout";
import { getMyLearning, getAdminCourses, getAdminCourseStats, updateAdminCourse } from "../../lib/coursesApi";
import { getMyTutorLessonRequests, type TutorLessonRequest } from "../../lib/educationApi";
import type { Course, Enrollment } from "../../types/courses";
import "../../components/education/courses.css";

const formatLessonDate = (value: string) => {
  if (!value) return "Date not set";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

const InstructorDashboardPage = () => {
  const [courses, setCourses] = useState<Course[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [lessonRequests, setLessonRequests] = useState<TutorLessonRequest[]>([]);
  const [lessonRequestsError, setLessonRequestsError] = useState("");
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const load = async () => {
    setLoading(true);
    setLessonRequestsError("");
    try {
      const [myCourses, myEnrollments, adminStats, requests] = await Promise.all([
        getAdminCourses().catch(() => [] as Course[]),
        getMyLearning().catch(() => [] as Enrollment[]),
        getAdminCourseStats().catch(() => null),
        getMyTutorLessonRequests().catch(() => {
          setLessonRequestsError("Lesson requests could not be loaded. Please refresh and try again.");
          return [] as TutorLessonRequest[];
        }),
      ]);
      setCourses(myCourses);
      setEnrollments(myEnrollments);
      setStats(adminStats);
      setLessonRequests(requests);
    } catch {
      setMessage("Failed to load dashboard data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  const updateCourse = async (id: string, body: Record<string, unknown>) => {
    await updateAdminCourse(id, body);
    setMessage("Course updated successfully.");
    await load();
  };

  const pendingRequests = lessonRequests.filter(request => request.status === "pending").length;
  const statCards = [
    ["Total courses", stats?.totalCourses || 0, <AutoStoriesRoundedIcon />],
    ["Published", stats?.publishedCourses || 0, <SchoolRoundedIcon />],
    ["Drafts", stats?.draftCourses || 0, <EditRoundedIcon />],
    ["Pending review", stats?.pendingReview || 0, <BarChartRoundedIcon />],
    ["Enrollments", stats?.totalEnrollments || 0, <GroupsRoundedIcon />],
    ["Certificates", stats?.totalCertificates || 0, <WorkspacePremiumRoundedIcon />],
  ] as const;

  return <AppLayout showHeader={false} showFooter={false}>
    <main className="courses-page instructor-dashboard-page">
      <section className="instructor-dashboard-hero">
        <div><span>INSTRUCTOR STUDIO</span><h1>Build courses that move learners forward</h1><p>Create lessons, manage publishing, and see your learner progress in one place.</p></div>
        <Link to="/app/services/education/courses/new"><AddRoundedIcon /> Create a course</Link>
      </section>
      <div className="instructor-dashboard-body">
        {message && <div className="course-alert success">{message}</div>}
        <section className="instructor-stats" aria-label="Instructor performance">
          {statCards.map(([label, value, icon]) => <article key={label}><i>{icon}</i><div><strong>{value}</strong><span>{label}</span></div></article>)}
        </section>

        <section className="instructor-panel instructor-lesson-requests">
          <header>
            <div><span>STUDENT BOOKINGS</span><h2>Lesson requests</h2></div>
            <div className="instructor-lesson-request-heading-actions">
              {pendingRequests > 0 && <b>{pendingRequests} pending</b>}
              <button type="button" onClick={() => void load()} disabled={loading}>Refresh</button>
            </div>
          </header>
          {loading ? <div className="courses-loading">Loading lesson requests…</div>
            : lessonRequestsError ? <div className="courses-empty"><p>{lessonRequestsError}</p></div>
            : lessonRequests.length === 0 ? <div className="courses-empty"><h3>No lesson requests yet</h3><p>When a student requests a lesson from your tutor profile, the request and preferred schedule will appear here.</p></div>
            : <div className="instructor-lesson-request-list">
              {lessonRequests.map(request => <article key={request.id}>
                <div className="instructor-lesson-request-main">
                  <div className="instructor-lesson-request-student"><strong>{request.student_name || "Student"}</strong><span className={`instructor-lesson-request-status ${request.status}`}>{request.status.replace(/_/g, " ")}</span></div>
                  <h3>{request.subject || "Lesson request"}</h3>
                  <p>{formatLessonDate(request.preferred_date)} · {request.preferred_time || "Time not set"} · {request.duration_minutes || 60} minutes</p>
                  {request.message && <blockquote>{request.message}</blockquote>}
                </div>
                <div className="instructor-lesson-request-meta">
                  <span>{(request.delivery_mode || "video").replace(/_/g, " ")} lesson</span>
                  <strong>{Number(request.rate_pi || 0).toFixed(2)} Pi</strong>
                  {request.discount_percent > 0 && <small>{request.discount_percent}% tutor discount</small>}
                </div>
              </article>)}
            </div>}
        </section>

        <section className="instructor-panel">
          <header><div><span>COURSE MANAGEMENT</span><h2>Your courses</h2></div><Link to="/app/services/education/courses/new"><AddRoundedIcon /> New course</Link></header>
          {loading ? <div className="courses-loading">Loading your studio…</div> : courses.length === 0 ? <div className="courses-empty"><h3>Your first course starts here</h3><p>Create a draft, add lessons, then submit it for SMAJ review.</p><Link className="course-primary-btn" to="/app/services/education/courses/new">Create course</Link></div> : <div className="instructor-course-list">{courses.map(course => <article key={course.id}><div className="instructor-course-thumb">{course.thumbnail_url ? <img src={course.thumbnail_url} alt="" /> : <AutoStoriesRoundedIcon />}</div><div className="instructor-course-copy"><span>{course.category}</span><h3>{course.title}</h3><p>{course.enrollment_count} enrollments · {course.certificate_enabled ? "Certificate enabled" : "No certificate"}</p></div><span className={`instructor-status ${course.status}`}>{course.status.replace(/_/g, " ")}</span><div className="instructor-course-actions"><Link to={`/app/services/education/courses/${course.id}/edit`}><EditRoundedIcon /> Edit</Link><button onClick={() => void updateCourse(course.id, { status: course.status === "published" ? "archived" : "published" })}>{course.status === "published" ? "Unpublish" : "Publish"}</button></div></article>)}</div>}
        </section>

        <section className="instructor-panel">
          <header><div><span>LEARNER VIEW</span><h2>My learning</h2></div><Link to="/services/education/courses">Browse courses</Link></header>
          {enrollments.length === 0 ? <div className="courses-empty"><h3>No active learning yet</h3><p>Your personal course enrollments will appear here.</p></div> : <div className="instructor-learning-list">{enrollments.map(item => <article key={item.id}><div><strong>{item.course_title}</strong><span>{item.status}</span></div><div className="instructor-progress"><span style={{ width: `${item.progress_percentage}%` }} /></div><b>{item.progress_percentage}%</b></article>)}</div>}
        </section>
      </div>
    </main>
  </AppLayout>;
};

export default InstructorDashboardPage;
