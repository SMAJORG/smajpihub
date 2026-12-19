import SmajVerifiedBadge from "../../components/SmajVerifiedBadge";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import VerifiedOutlinedIcon from "@mui/icons-material/VerifiedOutlined";
import LanguageOutlinedIcon from "@mui/icons-material/LanguageOutlined";
import SchoolOutlinedIcon from "@mui/icons-material/SchoolOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import AppLayout from "../../layouts/AppLayout";
import { getVerifiedTutor, type TutorSummary } from "../../lib/educationApi";
import { getTutorPricing } from "../../utils/tutorPricing";
import { formatTutorName, getTutorCountryFlag } from "../../utils/tutorDisplay";
import "../../components/education/courses.css";
import "./TeachOnSmajPage.css";
import "./TutorProfilePage.css";

const TutorProfilePage = () => {
  const { id = "" } = useParams();
  const [tutor, setTutor] = useState<TutorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"about" | "subjects" | "qualifications" | "reviews">("about");
  useEffect(() => { void getVerifiedTutor(id).then(setTutor).catch(() => setTutor(null)).finally(() => setLoading(false)); }, [id]);
  const pricing = getTutorPricing(tutor?.ratePi ?? 0, tutor?.discountPercent ?? 0);
  const displayName = tutor ? formatTutorName(tutor.name) : "";
  const countryFlag = tutor ? getTutorCountryFlag(tutor.location) : "";
  const { originalRate, discountPercent, offerRate, hasDiscount, isFree } = pricing;
  return <AppLayout showHeader={false} showFooter={false}>
    <main className="tutor-profile-page">
      {loading ? <section className="teach-status">Loading verified tutor...</section> : !tutor ? <section className="teach-status"><h1>Tutor not found</h1><Link to="/services/education/tutors">Back to tutors</Link></section> : <>
        <nav className="tutor-profile-topbar"><Link to="/services/education/tutors">← <span>Back to tutors</span></Link><span>Verified tutor profile</span></nav>
        <section className="tutor-profile-hero">
          <div className="tutor-profile-hero-glow" />
          <div className="tutor-profile-identity">
            <div className="tutor-profile-avatar">{tutor.avatar_url ? <img src={tutor.avatar_url} alt={displayName} /> : <span>{tutor.name.slice(0,1).toUpperCase()}</span>}</div>
            <div className="tutor-profile-heading">
              <span className="tutor-profile-eyebrow">VERIFIED SMAJ TUTOR</span>
              <h1>{displayName}<SmajVerifiedBadge userId={tutor.userId} />{countryFlag && <span className="tutor-profile-country-flag" role="img" aria-label={tutor.location}>{countryFlag}</span>}</h1>
              <p>{tutor.headline}</p>
              <div className="tutor-profile-trust"><span><VerifiedOutlinedIcon /> Qualifications reviewed</span><span><SchoolOutlinedIcon /> {tutor.experience_years} years experience</span></div>
            </div>
          </div>
          <div className="tutor-profile-stats">
            <div><strong>{tutor.experience_years} yrs</strong><span>Experience</span></div>
            <div><strong>{tutor.languages.length}</strong><span>Languages</span></div>
            <div><strong>{tutor.subjects.length}</strong><span>Subjects</span></div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "10px" }} aria-label="Tutor community statistics">
            <div style={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0, padding: "9px 12px", border: "1px solid #ffffff30", borderRadius: "12px", background: "#ffffff12" }}><strong>{tutor.like_count}</strong><span style={{ color: "#d7e6f2", fontSize: ".76rem" }}>Likes</span></div>
            <div style={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0, padding: "9px 12px", border: "1px solid #ffffff30", borderRadius: "12px", background: "#ffffff12" }}><strong>{tutor.enrollment_count}</strong><span style={{ color: "#d7e6f2", fontSize: ".76rem" }}>Enrolled students</span></div>
          </div>
        </section>
        <div className="tutor-profile-content">
          <div className="tutor-profile-main">
            <nav className="tutor-profile-tabs" role="tablist" aria-label="Tutor profile sections">
              {([{ id: "about", label: "About" }, { id: "subjects", label: "Subjects" }, { id: "qualifications", label: "Qualifications" }, { id: "reviews", label: "Reviews" }] as const).map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} className={activeTab === tab.id ? "active" : ""} onClick={() => setActiveTab(tab.id)}>{tab.label}</button>
              ))}
            </nav>
            {activeTab === "about" && <section className="tutor-profile-card tutor-profile-about" role="tabpanel">
              <div className="tutor-profile-section-heading"><div><span>GET TO KNOW YOUR TUTOR</span><h2>About this tutor</h2></div><WorkspacePremiumOutlinedIcon /></div>
              <p>{tutor.biography || "This tutor is ready to help you build your skills with practical, guided lessons."}</p>
              <div className="tutor-profile-details">
                <div><LanguageOutlinedIcon /><span><small>Languages</small><strong>{tutor.languages.join(", ") || "Not specified"}</strong></span></div>
                <div><PlaceOutlinedIcon /><span><small>Location</small><strong>{tutor.location || "Online"}</strong></span></div>
              </div>
            </section>}
            {activeTab === "subjects" && <section className="tutor-profile-card" role="tabpanel">
              <div className="tutor-profile-section-heading"><div><span>LEARNING AREAS</span><h2>Subjects & expertise</h2></div></div>
              {tutor.subjects.length ? <div className="tutor-profile-tags">{tutor.subjects.map(subject => <span key={subject}>{subject}</span>)}</div> : <p className="tutor-profile-empty-copy">Subject details have not been added yet.</p>}
            </section>}
            {activeTab === "qualifications" && <section className="tutor-profile-card" role="tabpanel">
              <div className="tutor-profile-section-heading"><div><span>EDUCATION & EXPERIENCE</span><h2>Qualifications</h2></div><WorkspacePremiumOutlinedIcon /></div>
              <div className="tutor-profile-details">
                <div><SchoolOutlinedIcon /><span><small>Experience</small><strong>{tutor.experience_years} {tutor.experience_years === 1 ? "year" : "years"}</strong></span></div>
                {tutor.education && <div><SchoolOutlinedIcon /><span><small>Education</small><strong>{tutor.education}</strong></span></div>}
                {tutor.certifications && <div><WorkspacePremiumOutlinedIcon /><span><small>Certifications</small><strong>{tutor.certifications}</strong></span></div>}
              </div>
              {!tutor.education && !tutor.certifications && <p className="tutor-profile-empty-copy">This tutor's verified qualifications have been reviewed by SMAJ. Additional details have not been published.</p>}
            </section>}
            {activeTab === "reviews" && <section className="tutor-profile-card tutor-profile-reviews" role="tabpanel">
              <div className="tutor-profile-section-heading"><div><span>LEARNER FEEDBACK</span><h2>Student reviews</h2></div></div>
              {tutor.rating && tutor.review_count ? <div className="tutor-profile-rating-summary"><strong>★ {tutor.rating.toFixed(1)}/5</strong><span>Based on {tutor.review_count} reviews</span></div> : <div className="tutor-profile-empty-reviews"><span aria-hidden="true">☆</span><strong>No student reviews yet</strong><p>Verified feedback will appear here after students complete lessons with this tutor.</p></div>}
            </section>}
          </div>
          <aside className="tutor-profile-booking">
            <div className="tutor-profile-booking-top">
              <span className="tutor-profile-price-label">LESSON PRICE</span>
              {hasDiscount && <span className="tutor-profile-offer-badge">{discountPercent}% OFF</span>}
            </div>
            {isFree ? <div className="tutor-profile-price tutor-profile-free-price">FREE <small>/ lesson</small></div> : <div className="tutor-profile-price">{offerRate.toFixed(2)} <small>Pi <span>/ lesson</span></small></div>}
            {hasDiscount && originalRate > 0 ? <div className="tutor-profile-price-was"><s>{originalRate.toFixed(2)} Pi</s><span>You save {(originalRate - offerRate).toFixed(2)} Pi</span></div> : !hasDiscount && !isFree ? <div className="tutor-profile-price-regular">Standard lesson rate</div> : null}
            {hasDiscount && <div className="tutor-profile-discount-note"><span>✓</span> {discountPercent}% discount applied by this tutor</div>}
            <Link className="tutor-profile-book-button" to={`/services/education/tutors/${id}/request`}>Enroll lesson <span>→</span></Link>
            <small className="tutor-profile-secure-note">No payment is taken when you send a request.</small>
            <div className="tutor-profile-verified-note"><VerifiedOutlinedIcon /><span><strong>Verified on SMAJ</strong><small>Identity and tutor qualifications reviewed.</small></span></div>
          </aside>
        </div>
      </>}
    </main>
  </AppLayout>;
};
export default TutorProfilePage;
