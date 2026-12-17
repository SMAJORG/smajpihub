import SmajVerifiedBadge from "../../components/SmajVerifiedBadge";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import SchoolOutlinedIcon from "@mui/icons-material/SchoolOutlined";
import VerifiedOutlinedIcon from "@mui/icons-material/VerifiedOutlined";
import FilterListOutlinedIcon from "@mui/icons-material/FilterListOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import AppLayout from "../../layouts/AppLayout";
import EducationBackBar from "../../components/education/EducationBackBar";
import "../../pages/EducationPage.css";
import "../../components/education/courses.css";
import "../../components/education/education-filter-sheet.css";
import { getVerifiedTutors, type TutorSummary } from "../../lib/educationApi";
import { getTutorPricing } from "../../utils/tutorPricing";

const TutorsPage = () => {
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("");
  const [language, setLanguage] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [verifiedTutors, setVerifiedTutors] = useState<TutorSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void getVerifiedTutors().then(setVerifiedTutors).catch(() => setVerifiedTutors([])).finally(() => setLoading(false));
  }, []);

  const subjects = useMemo(() => [...new Set(verifiedTutors.flatMap(tutor => tutor.subjects))].sort(), [verifiedTutors]);
  const languages = useMemo(() => [...new Set(verifiedTutors.flatMap(tutor => tutor.languages))].sort(), [verifiedTutors]);
  const activeFilterCount = [query, subject, language].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0;
  const tutors = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return verifiedTutors.filter(tutor => {
      if (!tutor.verified) return false;
      if (subject && !tutor.subjects.includes(subject)) return false;
      if (language && !tutor.languages.includes(language)) return false;
      return !normalizedQuery || tutor.name.toLowerCase().includes(normalizedQuery) || tutor.headline.toLowerCase().includes(normalizedQuery) || tutor.subjects.some(value => value.toLowerCase().includes(normalizedQuery));
    });
  }, [language, query, subject, verifiedTutors]);

  const clearFilters = () => { setQuery(""); setSubject(""); setLanguage(""); };

  return (
    <AppLayout showHeader={false} showFooter={false}>
      <main className="courses-page">
        <EducationBackBar current="Tutors" />
        <section className="courses-hero">
          <span className="courses-kicker">VERIFIED TUTORS</span>
          <h1>Find the right tutor for your goals</h1>
          <p>Search approved tutors by subject and language. Review their profile before requesting a lesson.</p>
        </section>
        <section className="tutors-search-panel" aria-label="Find a tutor">
          <button className="courses-filter-toggle" type="button" onClick={() => setFiltersOpen(true)}><FilterListOutlinedIcon /> Filters {hasFilters && <span>{activeFilterCount}</span>}</button>
          {filtersOpen && <button className="courses-filter-backdrop" type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)} />}
          <div className={"courses-catalog-filters education-filter-sheet tutors-filter-sheet" + (filtersOpen ? " open" : "")} role="dialog" aria-modal="true" aria-label="Filter tutors">
            <div className="courses-filter-heading"><div><h2>Filter tutors</h2></div><button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)}><CloseOutlinedIcon /></button></div>
            <label className="tutors-search-input"><span>Search</span><div className="tutors-search-field"><SearchOutlinedIcon aria-hidden="true" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search tutor, subject, or skill" aria-label="Search verified tutors" /></div></label>
            <label><span>Subject</span><select value={subject} onChange={event => setSubject(event.target.value)}><option value="">All subjects</option>{subjects.map(value => <option key={value}>{value}</option>)}</select></label>
            <label><span>Language</span><select value={language} onChange={event => setLanguage(event.target.value)}><option value="">All languages</option>{languages.map(value => <option key={value}>{value}</option>)}</select></label>
            <div className="courses-filter-actions"><button className="courses-clear-filters" type="button" onClick={clearFilters}>Reset</button><button className="courses-apply-filters" type="button" onClick={() => setFiltersOpen(false)}>Show results</button></div>
          </div>
          <p className="tutors-results-count">{loading ? "Loading verified tutors…" : `${tutors.length} verified ${tutors.length === 1 ? "tutor" : "tutors"} found`}</p>
        </section>
        {loading ? <section className="tutors-empty tutors-loading"><span /><h2>Finding verified tutors</h2><p>Please wait while we load approved profiles.</p></section> : tutors.length > 0 ? (
          <section className="tutors-grid">
            {tutors.map(tutor => (
              <article className="tutor-card" key={tutor.id}>
                <div className="tutor-card-profile">
                  <div className="tutor-card-avatar">{tutor.avatar_url ? <img src={tutor.avatar_url} alt={`${tutor.name} profile`} /> : <span>{tutor.name.slice(0, 1).toUpperCase()}</span>}</div>
                  <div className="tutor-card-identity">
                    <div className="tutor-card-name"><h2>{tutor.name}<SmajVerifiedBadge userId={tutor.userId} /></h2><span className="tutor-verified-badge"><VerifiedOutlinedIcon /> Tutor approved</span></div>
                    <p>{tutor.headline}</p>
                  </div>
                </div>
                <div className="tutor-card-tags">{tutor.subjects.slice(0, 4).map(value => <span key={value}>{value}</span>)}</div>
                <div className="tutor-card-meta"><span><b>Languages</b>{tutor.languages.join(", ")}</span><span><b>Location</b>{tutor.location}</span><span><b>Experience</b>{tutor.experience_years} {tutor.experience_years === 1 ? "year" : "years"}</span></div>
                <footer className="tutor-card-footer"><strong>{(() => {
                  const pricing = getTutorPricing(tutor.ratePi, tutor.discountPercent);
                  return <span className="tutor-card-price">
                    {pricing.isFree ? <><b className="tutor-card-free">FREE</b>{pricing.originalRate > 0 && pricing.hasDiscount && <s>{pricing.originalRate.toFixed(2)} Pi</s>}{pricing.hasDiscount && <span className="tutor-card-off">{pricing.discountPercent}% OFF</span>}</> : <><b>{pricing.offerRate.toFixed(2)} Pi</b>{pricing.hasDiscount && <><s>{pricing.originalRate.toFixed(2)} Pi</s><span className="tutor-card-off">{pricing.discountPercent}% OFF</span></>}</>}
                    <small>/ lesson</small>
                  </span>;
                })()}</strong><Link className="course-primary-btn" to={`/services/education/tutors/${tutor.id}`}>View Profile</Link></footer>
              </article>
            ))}
          </section>
        ) : (
          <section className="tutors-empty"><SchoolOutlinedIcon /><h2>{hasFilters ? "No tutors match these filters" : "No verified tutors available yet"}</h2><p>We only publish tutors after identity, qualification, pricing, and service checks. No demo profiles are shown as real providers.</p><div className="tutors-empty-actions"><Link className="course-primary-btn" to="/services/education/courses?category=Exam%20Prep">Browse Exam Prep Courses</Link><Link className="course-secondary-btn" to="/services/education/teach">Become a Tutor</Link></div></section>
        )}
      </main>
    </AppLayout>
  );
};

export default TutorsPage;