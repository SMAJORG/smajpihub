import SmajVerifiedBadge from "../../components/SmajVerifiedBadge";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import SchoolOutlinedIcon from "@mui/icons-material/SchoolOutlined";
import VerifiedOutlinedIcon from "@mui/icons-material/VerifiedOutlined";
import FilterListOutlinedIcon from "@mui/icons-material/FilterListOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import FavoriteBorderOutlinedIcon from "@mui/icons-material/FavoriteBorderOutlined";
import FavoriteOutlinedIcon from "@mui/icons-material/FavoriteOutlined";
import AppLayout from "../../layouts/AppLayout";
import EducationBackBar from "../../components/education/EducationBackBar";
import "../../pages/EducationPage.css";
import "../../components/education/courses.css";
import "../../components/education/education-filter-sheet.css";
import { getVerifiedTutors, toggleTutorLike, type TutorSummary } from "../../lib/educationApi";
import { getTutorPricing } from "../../utils/tutorPricing";
import { formatTutorName, getTutorCountryFlag } from "../../utils/tutorDisplay";

const PAGE_SIZE = 12;
const TutorsPage = () => {
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("");
  const [language, setLanguage] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [verifiedTutors, setVerifiedTutors] = useState<TutorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [likeBusy, setLikeBusy] = useState<string[]>([]);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    void getVerifiedTutors().then((items) => { if (active) setVerifiedTutors(items); })
      .catch(() => { if (active) setVerifiedTutors([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const subjects = useMemo(() => [...new Set(verifiedTutors.flatMap((tutor) => tutor.subjects))].sort(), [verifiedTutors]);
  const languages = useMemo(() => [...new Set(verifiedTutors.flatMap((tutor) => tutor.languages))].sort(), [verifiedTutors]);
  const activeFilterCount = [query, subject, language].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0;
  const tutors = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return verifiedTutors.filter((tutor) => tutor.verified &&
      (!subject || tutor.subjects.includes(subject)) && (!language || tutor.languages.includes(language)) &&
      (!term || [tutor.name, tutor.headline, tutor.location, ...tutor.subjects, ...tutor.languages].some((value) => value.toLocaleLowerCase().includes(term))));
  }, [language, query, subject, verifiedTutors]);
  const pageCount = Math.max(1, Math.ceil(tutors.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleTutors = tutors.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const toggleLike = async (tutor: TutorSummary) => {
    if (likeBusy.includes(tutor.id)) return;
    setLikeBusy(items => [...items, tutor.id]);
    try {
      const stats = await toggleTutorLike(tutor.id);
      setVerifiedTutors(items => items.map(item => item.id === tutor.id ? { ...item, ...stats } : item));
    } catch {
      // Keep the existing state if the like could not be saved.
    } finally {
      setLikeBusy(items => items.filter(id => id !== tutor.id));
    }
  };
  const clearFilters = () => { setQuery(""); setSubject(""); setLanguage(""); setPage(1); };
  const changePage = (next: number) => { setPage(next); window.scrollTo({ top: 0, behavior: "smooth" }); };

  return <AppLayout showHeader={false} showFooter={false}>
    <main className="courses-page tutors-marketplace-page">
      <EducationBackBar current="Tutors" />
      <section className="courses-hero tutors-marketplace-hero">
        <span className="courses-kicker">VERIFIED SMAJ TUTORS</span>
        <h1>Find the right tutor for your goals</h1>
        <p>Meet experienced teachers, explore their profiles and choose the right lesson for you.</p>
      </section>
      <section className="tutors-search-panel tutors-marketplace-search" aria-label="Find a tutor">
        <div className="tutors-marketplace-searchbar">
          <label className="tutors-marketplace-query"><SearchOutlinedIcon aria-hidden="true" /><input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search tutors, subjects or skills" aria-label="Search tutors, subjects or skills" /></label>
          <button className="tutors-marketplace-filter-button" type="button" onClick={() => setFiltersOpen(true)}><FilterListOutlinedIcon /> Filters {activeFilterCount > 0 && <span>{activeFilterCount}</span>}</button>
        </div>
        {filtersOpen && <button className="courses-filter-backdrop" type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)} />}
        <div className={"courses-catalog-filters education-filter-sheet tutors-filter-sheet" + (filtersOpen ? " open" : "")} role="dialog" aria-modal="true" aria-label="Filter tutors">
          <div className="courses-filter-heading"><div><h2>Filter tutors</h2><p>Choose the subjects and languages you want to learn.</p></div><button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)}><CloseOutlinedIcon /></button></div>
          <label><span>Subject</span><select value={subject} onChange={(event) => { setSubject(event.target.value); setPage(1); }}><option value="">All subjects</option>{subjects.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <label><span>Language</span><select value={language} onChange={(event) => { setLanguage(event.target.value); setPage(1); }}><option value="">All languages</option>{languages.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <div className="courses-filter-actions"><button className="courses-clear-filters" type="button" onClick={clearFilters}>Reset filters</button><button className="courses-apply-filters" type="button" onClick={() => setFiltersOpen(false)}>Show {tutors.length} tutors</button></div>
        </div>
        <div className="tutors-marketplace-summary"><div><strong>{loading ? "Finding tutors…" : "Verified tutors"}</strong><span>{loading ? "Loading approved teacher profiles" : tutors.length === 0 ? "No matching teachers" : `Showing ${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(currentPage * PAGE_SIZE, tutors.length)} of ${tutors.length} tutors`}</span></div>{hasFilters && <button type="button" onClick={clearFilters}>Clear all</button>}</div>
      </section>
      {loading ? <section className="tutors-empty tutors-loading"><span /><h2>Finding verified tutors</h2><p>Please wait while we load approved profiles.</p></section> :
        visibleTutors.length > 0 ? <>
          <section className="tutors-grid tutors-marketplace-grid" aria-label="Verified tutors">
            {visibleTutors.map((tutor) => {
              const pricing = getTutorPricing(tutor.ratePi, tutor.discountPercent);
              const displayName = formatTutorName(tutor.name);
              const flag = getTutorCountryFlag(tutor.location);
              const saved = tutor.liked_by_viewer;
              return <article className="tutor-card tutors-marketplace-card" key={tutor.id}>
                <div className="tutor-card-profile">
                  <div className="tutor-card-avatar">{tutor.avatar_url ? <img src={tutor.avatar_url} alt={`${displayName} profile`} loading="lazy" /> : <span>{displayName.slice(0, 1).toUpperCase()}</span>}</div>
                  <div className="tutor-card-identity">
                    <div className="tutor-card-name"><h2 title={displayName}>{displayName}</h2><SmajVerifiedBadge userId={tutor.userId} />{flag && <span className="tutor-card-country-flag" role="img" aria-label={tutor.location}>{flag}</span>}</div>
                    <p title={tutor.headline}>{tutor.headline}</p>
                  </div>
                  <button className="tutor-card-favorite" type="button" disabled={likeBusy.includes(tutor.id)} aria-label={saved ? `Unlike ${displayName}; ${tutor.like_count} likes` : `Like ${displayName}; ${tutor.like_count} likes`} aria-pressed={saved} onClick={() => void toggleLike(tutor)} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "4px", whiteSpace: "nowrap" }}>{saved ? <FavoriteOutlinedIcon /> : <FavoriteBorderOutlinedIcon />}<small style={{ fontSize: ".72rem", fontWeight: 800 }}>{tutor.like_count}</small></button>
                </div>
                <div className="tutor-card-trust-row"><span><VerifiedOutlinedIcon /> Tutor approved</span><span><SchoolOutlinedIcon /> Professional</span></div>
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px 14px", minWidth: 0, marginTop: "8px", color: "var(--text-muted, #718096)", fontSize: ".75rem", fontWeight: 700 }}><span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}><SchoolOutlinedIcon fontSize="small" /> {tutor.enrollment_count} enrolled</span></div>
                <div className="tutor-card-tags">{tutor.subjects.slice(0, 4).map((value) => <span key={value}>{value}</span>)}</div>
                <div className="tutor-card-meta"><span><b>Languages</b>{tutor.languages.join(", ") || "Not specified"}</span><span><b>Location</b>{tutor.location || "Online"}</span><span><b>Experience</b>{tutor.experience_years} {tutor.experience_years === 1 ? "year" : "years"}</span></div>
                <footer className="tutor-card-footer">
                  <div className="tutor-card-price-block"><strong className="tutor-card-price">{pricing.isFree ? <><b className="tutor-card-free">FREE</b>{pricing.originalRate > 0 && <s>{pricing.originalRate.toFixed(2)} Pi</s>}</> : <><b>{pricing.offerRate.toFixed(2)} Pi</b>{pricing.hasDiscount && <s>{pricing.originalRate.toFixed(2)} Pi</s>}</>}</strong>{pricing.hasDiscount && <span className="tutor-card-off">{pricing.discountPercent}% OFF</span>}<small>/ lesson</small></div>
                  <Link className="course-primary-btn tutor-card-profile-link" to={`/services/education/tutors/${encodeURIComponent(tutor.id)}`} aria-label={`View ${displayName}'s profile`}>View Profile <span aria-hidden="true">→</span></Link>
                </footer>
              </article>;
            })}
          </section>
          {pageCount > 1 && <nav className="tutors-pagination" aria-label="Tutor result pages">
            <button type="button" onClick={() => changePage(Math.max(1, currentPage - 1))} disabled={currentPage === 1}>Previous</button>
            {Array.from({ length: pageCount }, (_, index) => index + 1).filter((number) => number === 1 || number === pageCount || Math.abs(number - currentPage) <= 1).map((number, index, numbers) => <span className="tutors-pagination-slot" key={number}>{index > 0 && number - numbers[index - 1] > 1 && <span className="tutors-pagination-ellipsis" aria-hidden="true">…</span>}<button type="button" className={number === currentPage ? "active" : ""} aria-current={number === currentPage ? "page" : undefined} aria-label={`Page ${number}`} onClick={() => changePage(number)}>{number}</button></span>)}
            <button type="button" onClick={() => changePage(Math.min(pageCount, currentPage + 1))} disabled={currentPage === pageCount}>Next <span aria-hidden="true">→</span></button>
          </nav>}
        </> : <section className="tutors-empty"><SchoolOutlinedIcon /><h2>{hasFilters ? "No tutors match your search" : "No verified tutors available yet"}</h2><p>We only publish teachers after identity and qualification checks. Try another subject or clear your filters.</p><div className="tutors-empty-actions"><button className="course-secondary-btn" type="button" onClick={clearFilters}>Clear filters</button><Link className="course-primary-btn" to="/services/education/teach">Become a Tutor</Link></div></section>}
    </main>
  </AppLayout>;
};
export default TutorsPage;
