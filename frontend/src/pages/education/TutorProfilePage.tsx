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
        </section>
        <div className="tutor-profile-content">
          <div className="tutor-profile-main">
            <section className="tutor-profile-card tutor-profile-about">
              <div className="tutor-profile-section-heading"><div><span>GET TO KNOW YOUR TUTOR</span><h2>About this tutor</h2></div><WorkspacePremiumOutlinedIcon /></div>
              <p>{tutor.biography || "This tutor is ready to help you build your skills with practical, guided lessons."}</p>
            </section>
            <section className="tutor-profile-card">
              <div className="tutor-profile-section-heading"><div><span>LEARNING AREAS</span><h2>Subjects & expertise</h2></div></div>
              <div className="tutor-profile-tags">{tutor.subjects.map(subject => <span key={subject}>{subject}</span>)}</div>
            </section>
            <section className="tutor-profile-card">
              <div className="tutor-profile-section-heading"><div><span>LESSON INFORMATION</span><h2>Teaching details</h2></div></div>
              <div className="tutor-profile-details">
                <div><LanguageOutlinedIcon /><span><small>Languages</small><strong>{tutor.languages.join(", ") || "Not specified"}</strong></span></div>
                <div><PlaceOutlinedIcon /><span><small>Location</small><strong>{tutor.location || "Online"}</strong></span></div>
                {tutor.education && <div><SchoolOutlinedIcon /><span><small>Education</small><strong>{tutor.education}</strong></span></div>}
                {tutor.certifications && <div><WorkspacePremiumOutlinedIcon /><span><small>Certifications</small><strong>{tutor.certifications}</strong></span></div>}
              </div>
            </section>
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
