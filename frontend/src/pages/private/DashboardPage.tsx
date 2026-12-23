import HeroBannerAction from "../../components/HeroBannerAction";
import "./DashboardPageResponsive.css";
import PiDashboardAd from "../../components/PiDashboardAd";
import ManagedHomeFeed, { DashboardEventsSection } from "../../components/ManagedHomeFeed";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Hls from "hls.js";
import ArrowForwardOutlinedIcon from "@mui/icons-material/ArrowForwardOutlined";
import PublicOutlinedIcon from "@mui/icons-material/PublicOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import HubOutlinedIcon from "@mui/icons-material/HubOutlined";
import RocketLaunchOutlinedIcon from "@mui/icons-material/RocketLaunchOutlined";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import AppsOutlinedIcon from "@mui/icons-material/AppsOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import ChatOutlinedIcon from "@mui/icons-material/ChatOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import ChevronRightOutlinedIcon from "@mui/icons-material/ChevronRightOutlined";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import ServiceArt from "../../components/ServiceArt";
import { serviceLaunchNavigationState } from "../../lib/serviceLaunch";
import PrivateSkeleton from "../../components/PrivateSkeleton";
import PullToRefresh from "../../components/PullToRefresh";
import TrustBadge from "../../components/TrustBadge";
import LanguageSoonButton from "../../components/LanguageSoonButton";
import { useAuthContext } from "../../contexts/AuthContext";
import { getHeroBannerState, getHeroBannerLabel, getHeroBannerTarget, getHeroBannerButtonText } from "../../lib/heroBanners";
import { getServiceLaunchLabel, serviceCatalog, type ServiceDefinition } from "../../content/serviceCatalog";
import { axiosClient } from "../../lib/axiosClient";
import { countryDisplayName, countryFlag, formatPiAmount } from "../../lib/formatters";
import { getStreamCatalog, type StreamCatalogTitle } from "../../lib/streamCatalog";
import { getTitleAvailability } from "../../lib/streamAdmin";
import { getStreamPlayback, type StreamPlaybackVideo } from "../../lib/streamPlayback";
import type { Product, VerificationLevel, VerificationStatus } from "../../types/marketplace";
import useSportsCatalog from "../../hooks/useSportsCatalog";
import type { SportsCatalog } from "../../types/sports";

type DiscoveryTab = "for-you" | "trending" | "lifestyle" | "categories";

const why = [[PublicOutlinedIcon, "Access anywhere", "Access multiple digital services from anywhere you are."], [LockOutlinedIcon, "Simple access", "One account for your everyday needs."], [HubOutlinedIcon, "Connect everyone", "People, businesses, and opportunities connected together."], [RocketLaunchOutlinedIcon, "Built for the future", "A growing ecosystem designed for everyday life."]] as const;
const discoveryTabs = [["For you", "for-you"], ["Trending", "trending"], ["Lifestyle", "lifestyle"], ["Categories", "categories"]] as const;
const categoryGroups = [
  { title: "Shopping & Entertainment", description: "Shop, watch, play, and discover experiences.", slugs: ["store", "stream", "sports", "events"] },
  { title: "Daily Life", description: "Handle food, care, travel, and your home.", slugs: ["food", "health", "transport", "housing"] },
  { title: "Work & Learning", description: "Find opportunities, build skills, and grow.", slugs: ["jobs", "education", "agro"] },
  { title: "Community & Utilities", description: "Support communities and power everyday life.", slugs: ["charity", "energy"] },
  { title: "Finance & Rewards", description: "Exchange value and access ecosystem rewards.", slugs: ["swap", "token"] },
] as const;
const serviceBadgeClass = (service: ServiceDefinition) =>
  getServiceLaunchLabel(service.slug).toLowerCase().includes("soon")
    ? "service-launch-badge soon"
    : "service-launch-badge";

const popularSearches = ["Electronics", "Phones", "Food", "Cars", "Jobs", "Housing", "Health", "Education", "Transport"];
const trustedFallbackSellers = [
  { id: "beta-seller-1", name: "SMAJ Verified Market", location: "Global", rating: "4.8", listings: 12 },
  { id: "beta-seller-2", name: "Pi Community Deals", location: "UAE", rating: "4.7", listings: 8 },
  { id: "beta-seller-3", name: "Trusted Local Seller", location: "Africa", rating: "4.6", listings: 6 },
];
const betaActivity = [
  "New product listed in SMAJ Store",
  "New trusted seller joined the beta",
  "SMAJ Health service preview added",
  "Pi users are exploring services globally",
];
const trustIndicators = ["Pi verified users", "Reviewed listings", "Buyer/seller chat", "Safer marketplace support"];
const fallbackHeroImages = [
  "/assets/smaj-mobile-hero-v2.png",
  "/assets/smaj-mobile-hero-business.jpg",
  "/assets/smaj-mobile-hero-work.jpg",
];

const featureCards = [
  { title: "Take care of your health", text: "Find doctors, pharmacies and health services", slug: "health", image: "https://images.unsplash.com/photo-1538108149393-fbbd81895907?auto=format&fit=crop&w=900&q=85" },
  { title: "Find your next home", text: "Discover houses, apartments and properties", slug: "housing", image: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=900&q=85" },
  { title: "Build your skills", text: "Courses, training and certifications", slug: "education", image: "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=900&q=85" },
  { title: "Discover new products", text: "Shop from sellers and stores", slug: "store", image: "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=900&q=85" },
];


const servicePath = (service: ServiceDefinition) => {
  if (service.slug === "store") return "/store";
  if (service.slug === "stream") return "/app/services/stream";
  if (service.slug === "sports") return "/services/sports";
  return `/app/services/${service.slug}`;
};
type RecentItem = { label: string; to: string; meta?: string };
type SellerCard = { id: string; name: string; location: string; rating: string; listings: number; avatar?: string; verificationLevel?: VerificationLevel; verificationStatus?: VerificationStatus };
type DashboardStreamRow = { title: string; description: string; seeAll: string; items: StreamCatalogTitle[] };
let dashboardProductsCache: Product[] | null = null;
let dashboardStreamRowsCache: DashboardStreamRow[] | null = null;
let dashboardStartupComplete = false;

const readRecentItems = (key: string) => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => item?.label && item?.to).slice(0, 6) as RecentItem[] : [];
  } catch {
    return [];
  }
};

const sortNewestProducts = (products: Product[]) => [...products].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
const recommendedServicesForCountry = (country?: string) => {
  const normalized = countryDisplayName(country || "").toLowerCase();
  const localSlugs = normalized.includes("united arab emirates") || normalized.includes("uae") ? ["store", "stream", "sports", "transport", "food", "jobs", "housing", "health"] : ["store", "stream", "sports", "jobs", "education", "health", "transport", "housing"];
  return localSlugs.map((slug) => serviceCatalog.find((service) => service.slug === slug)).filter(Boolean) as ServiceDefinition[];
};

const SectionState = ({ loading, error, empty, children, skeleton = "grid" }: { loading?: boolean; error?: string; empty?: string; children: ReactNode; skeleton?: "grid" | "list" | "stats" }) => {
  if (loading) return <PrivateSkeleton variant={skeleton} count={skeleton === "list" ? 3 : 4} />;
  if (error) return <div className="private-state compact error"><h3>Could not load this section</h3><p>{error}</p></div>;
  if (empty) return <div className="private-state compact"><h3>{empty}</h3><p>As beta activity grows, this area will update automatically.</p></div>;
  return <>{children}</>;
};

const TeamMark = ({ name, logoUrl, color }: { name: string; logoUrl?: string; color: string }) => logoUrl
  ? <img className="dashboard-sports-team-logo" src={logoUrl} alt="" />
  : <span className="dashboard-sports-team-logo fallback" style={{ background: color }}>{name.slice(0, 2).toUpperCase()}</span>;

const DashboardSportsSection = ({ catalog, loading, compact }: { catalog: SportsCatalog; loading: boolean; compact: boolean }) => {
  const match = catalog.matches.find((item) => item.status === "live") || catalog.matches.find((item) => item.status === "finished") || catalog.matches[0];
  const standing = [...catalog.standings].sort((a, b) => b.points - a.points)[0];
  const story = catalog.stories[0];
  const target = "/services/sports";
  return <section className={`${compact ? "mobile-feed-section" : "desktop-feed-section"} dashboard-sports`}>
    <div className={compact ? "mobile-section-heading" : "desktop-feed-section-head"}><div><h2>Live sports</h2>{!compact ? <p>Scores, leading teams, and tournament stories from SMAJ Sports.</p> : null}</div><Link to={target}>See all</Link></div>
    {loading ? <PrivateSkeleton variant="grid" count={3} /> : <div className="dashboard-sports-grid">
      {match ? <Link className="dashboard-sports-card score-card" to={target}>
        <div className="dashboard-sports-card-head"><span>Latest score</span><b className={match.status === "live" ? "is-live" : ""}>{match.status === "live" ? "Live" : match.status === "finished" ? "Full time" : match.dateLabel}</b></div>
        <small>{match.competition}</small>
        <div className="dashboard-score-row"><div><TeamMark {...match.home} /><strong>{match.home.shortName}</strong></div><em>{match.homeScore ?? "–"} <span>:</span> {match.awayScore ?? "–"}</em><div><TeamMark {...match.away} /><strong>{match.away.shortName}</strong></div></div>
        <p>{match.minute || match.dateLabel} · {match.venue}</p>
      </Link> : null}
      {standing ? <Link className="dashboard-sports-card team-card" to={target}>
        <div className="dashboard-sports-card-head"><span>Top team</span><b>#1</b></div>
        <div className="dashboard-top-team"><TeamMark {...standing.team} /><div><strong>{standing.team.name}</strong><small>{standing.team.city} · {catalog.competitions[0]?.name || "League"}</small></div></div>
        <div className="dashboard-team-stats"><span><b>{standing.points}</b>Points</span><span><b>{standing.won}</b>Wins</span><span><b>{standing.played}</b>Played</span></div>
        <div className="dashboard-team-form">{standing.team.form.slice(-5).map((result, index) => <i className={`form-${result.toLowerCase()}`} key={`${result}-${index}`}>{result}</i>)}</div>
      </Link> : null}
      {story ? <Link className="dashboard-sports-card highlight-card" to={target}>
        <div className="dashboard-highlight-image"><img src="https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=900&q=80" alt="" /><span><PlayArrowRoundedIcon /></span><b>{story.category}</b></div>
        <div className="dashboard-highlight-copy"><span>Tournament highlight</span><strong>{story.title}</strong><small>{story.time} · Open in SMAJ Sports</small></div>
      </Link> : null}
    </div>}
    <small className="dashboard-sports-updated">{catalog.meta?.source === "thesportsdb" ? "Live provider data" : "Preview data · live provider unavailable"}</small>
  </section>;
};

const recentItemIcon = (to: string) => {
  if (to.startsWith("/app/services")) return <AppsOutlinedIcon />;
  if (to.startsWith("/search")) return <SearchOutlinedIcon />;
  if (to.startsWith("/messages")) return <ChatOutlinedIcon />;
  if (to.startsWith("/settings")) return <SettingsOutlinedIcon />;
  if (to.startsWith("/wallet") || to.startsWith("/app/wallet")) return <AccountBalanceWalletOutlinedIcon />;
  return <HistoryOutlinedIcon />;
};

const ContinueSection = ({ items, compact = false }: { items: RecentItem[]; compact?: boolean }) => {
  const [showAll, setShowAll] = useState(false);
  const usefulItems = items.filter((item) => item.to !== "/dashboard" && item.label.toLowerCase() !== "smaj pi hub");
  const visibleItems = compact && !showAll ? usefulItems.slice(0, 3) : usefulItems;
  return <section className={compact ? "mobile-feed-section beta-home-section mobile-continue-section" : "desktop-feed-section beta-home-section"}>
    <div className="desktop-feed-section-head mobile-section-heading"><div><h2>{compact ? "Pick up where you left off" : "Continue Where You Left Off"}</h2><p>{compact ? "Jump back into your recent activity." : "Recent services, products, and pages."}</p></div>{compact && usefulItems.length > 3 ? <button className="mobile-section-link" type="button" onClick={() => setShowAll((current) => !current)}>{showAll ? "Show less" : "See all"}</button> : null}</div>
    <SectionState empty={!usefulItems.length ? "No history yet" : ""} skeleton="list">
      {compact ? <div className="mobile-recent-strip">{visibleItems.map((item) => <Link className="mobile-recent-card" to={item.to} key={`${item.to}-${item.label}`}><span className="mobile-recent-icon">{recentItemIcon(item.to)}</span><ChevronRightOutlinedIcon className="mobile-recent-arrow" /><strong>{item.label}</strong><small>{item.meta && item.meta !== "Recent page" ? item.meta : "Recently viewed"}</small></Link>)}</div> : <div className="beta-recent-list">{visibleItems.map((item) => <Link to={item.to} key={`${item.to}-${item.label}`}><strong>{item.label}</strong><span>{item.meta || "Open again"}</span></Link>)}</div>}
    </SectionState>
  </section>;
};

const PopularSearchSection = ({ compact = false }: { compact?: boolean }) => (
  <section className={compact ? "mobile-feed-section beta-home-section smaj-refined-home-section" : "desktop-feed-section beta-home-section smaj-refined-home-section"}>
    <div className="desktop-feed-section-head mobile-section-heading"><div><h2>Popular Searches</h2><p>Fast paths into marketplace and services.</p></div></div>
    <SectionState empty={!popularSearches.length ? "No popular searches yet" : ""}>
      <div className="beta-search-chips">{popularSearches.map((term) => <Link to={`/store?search=${encodeURIComponent(term)}`} key={term}>{term}</Link>)}</div>
    </SectionState>
  </section>
);

const FeaturedStoresSection = ({ compact = false }: { compact?: boolean }) => {
  const [stores, setStores] = useState<import("../../types/marketplace").SellerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    axiosClient.get<{ stores: import("../../types/marketplace").SellerSummary[] }>("/marketplace/stores")
      .then(({ data }) => { if (active) setStores((data.stores || []).filter((seller) => seller.store?.slug && seller.store.published !== false)); })
      .catch(() => { if (active) setStores([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  return <section className={compact ? "mobile-feed-section beta-home-section smaj-refined-home-section" : "desktop-feed-section beta-home-section smaj-refined-home-section"}>
    <div className="desktop-feed-section-head mobile-section-heading"><div><h2>Featured Stores</h2><p>Explore published seller stores.</p></div><Link to="/stores">See all</Link></div>
    {loading ? <PrivateSkeleton variant="grid" count={2} /> : stores.length ? <div className="beta-seller-grid">{stores.slice(0, 6).map((seller) => <Link className="beta-seller-card mobile-seller-card" to={`/store/${encodeURIComponent(seller.store!.slug)}`} key={seller.uid}>
      <div className="mobile-seller-identity"><span className="mobile-seller-avatar">{seller.store?.logoUrl || seller.avatar ? <img src={seller.store?.logoUrl || seller.avatar} alt="" /> : (seller.store?.storeName || seller.displayName).slice(0, 1).toUpperCase()}</span><div><strong>{seller.store?.storeName || seller.displayName}</strong><span>{[seller.store?.city, seller.store?.country || seller.country].filter(Boolean).join(", ") || "SMAJ seller"}</span></div></div>
      <div className="mobile-seller-meta"><small>{seller.totalProducts || 0} products</small><ChevronRightOutlinedIcon /></div>
    </Link>)}</div> : <p className="beta-section-empty">Published stores will appear here.</p>}
  </section>;
};

const RecentlyAddedSection = ({ products, loading, error, compact = false }: { products: Product[]; loading: boolean; error: string; compact?: boolean }) => (
  <section className={compact ? "mobile-feed-section beta-home-section smaj-refined-home-section" : "desktop-feed-section beta-home-section smaj-refined-home-section"}>
    <div className="desktop-feed-section-head mobile-section-heading"><div><h2>Recently Added</h2><p>Fresh products and services from sellers.</p></div><Link to="/store">See all</Link></div>
    <SectionState loading={loading} error={error} empty={!products.length ? "New listings coming soon. Explore SMAJ Store for available products." : ""}>
      <div className="beta-product-strip">{products.slice(0, 6).map((product) => {
        const country = countryDisplayName(product.country || product.location?.split(" - ")[0]);
        const flag = countryFlag(country);
        const city = product.city || product.stateRegion?.replace(" Emirate", "") || product.location?.split(" - ")[1]?.replace(" Emirate", "") || "";
        const specs = product.specifications || {};
        const originalPrice = Number(specs["Original Price (PI)"] || 0);
        const discountPercent = Number(specs["Discount Percent"] || 0);
        const hasDiscount = Number.isFinite(originalPrice) && originalPrice > product.pricePi && discountPercent > 0;
        const inStock = product.productStatus !== "out_of_stock" && (product.quantity === undefined || product.quantity > 0);
        return <Link to={`/product/${product._id}`} className={`beta-product-card${compact ? " mobile-recent-product-card" : ""}`} key={product._id}>
          {product.image ? <img src={product.image} alt="" /> : <span className="beta-product-placeholder" /> }
          <strong>{product.title}</strong>
          {compact ? <span className="mobile-product-category">{product.category}</span> : <small>{product.category} - {product.location || "Global"}</small>}
          <span className="beta-product-price-row">
            <b>{formatPiAmount(product.pricePi)}</b>
            {hasDiscount ? <><s>{formatPiAmount(originalPrice)}</s><em>{discountPercent}% OFF</em></> : <small className={inStock ? "is-in-stock" : "is-out-of-stock"}>{inStock ? "● In Stock" : "● Out of Stock"}</small>}
          </span>
          {hasDiscount ? <small className={inStock ? "beta-product-stock is-in-stock" : "beta-product-stock is-out-of-stock"}>{inStock ? "● In Stock" : "● Out of Stock"}</small> : null}
          {compact ? <small className="beta-product-location">{flag ? <span role="img" aria-label={country}>{flag}</span> : "📍"} {city || country || "Global"}</small> : null}
        </Link>;
      })}</div>
    </SectionState>
  </section>
);

const FeaturedSellersSection = ({ sellers, loading, error, compact = false }: { sellers: SellerCard[]; loading: boolean; error: string; compact?: boolean }) => (
  <section className={(compact ? "mobile-feed-section beta-home-section smaj-refined-home-section" : "desktop-feed-section beta-home-section smaj-refined-home-section") + " featured-sellers-section"}>
    <div className="desktop-feed-section-head mobile-section-heading"><div><h2>Featured Sellers</h2><p>Explore sellers with active listings.</p></div></div>
    <SectionState loading={loading} error={error} empty={!sellers.length ? "Featured sellers will appear as active shops become available." : ""}>
      <div className="beta-seller-grid">{sellers.map((seller) => compact ? <Link className="beta-seller-card mobile-seller-card" to={`/seller/${seller.id}`} key={seller.id}><div className="mobile-seller-identity"><span className="mobile-seller-avatar">{seller.avatar ? <img src={seller.avatar} alt="" /> : seller.name.slice(0, 1).toUpperCase()}</span><div><strong>{seller.name}<TrustBadge userId={seller.id} /></strong><span>{seller.location.toLowerCase().includes("united arab emirates") ? `${seller.location.split(" - ")[1]?.replace(" Emirate", "") || "UAE"}, UAE` : seller.location.split(" - ").slice(0, 2).join(", ")}</span></div></div><div className="mobile-seller-meta"><span><StarRoundedIcon /> {seller.rating}</span><small>{seller.listings} listings</small><ChevronRightOutlinedIcon /></div></Link> : <article className="beta-seller-card" key={seller.id}><div><strong>{seller.name}<TrustBadge userId={seller.id} /></strong><span>{seller.location}</span></div><small>{seller.rating} star - {seller.listings} listings</small></article>)}</div>
    </SectionState>
  </section>
);

const ActivityFeedSection = ({ products, loading, error, compact = false }: { products: Product[]; loading: boolean; error: string; compact?: boolean }) => {
  const [showAll, setShowAll] = useState(false);
  const relativeTime = (date?: string) => {
    if (!date) return "Recently";
    const minutes = Math.max(1, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hr ago`;
    return `${Math.floor(hours / 24)} day${hours >= 48 ? "s" : ""} ago`;
  };
  const productActivity = products.slice(0, 6).map((product) => ({ title: product.title, meta: `New ${product.category || "marketplace"} listing · ${relativeTime(product.createdAt)}`, to: `/product/${product._id}`, image: product.image }));
  const activity = productActivity.length ? productActivity : betaActivity.slice(0, 3).map((title) => ({ title, meta: "Beta update", to: "", image: "" }));
  const visibleActivity = compact && !showAll ? activity.slice(0, 3) : activity;
  return <section className={compact ? "mobile-feed-section beta-home-section mobile-activity-section" : "desktop-feed-section beta-home-section"}>
    <div className="desktop-feed-section-head mobile-section-heading"><div><h2>Live Activity</h2><p>{compact ? "Latest updates across SMAJ PI HUB." : "What is moving across SMAJ PI HUB."}</p></div>{compact && activity.length > 3 ? <button className="mobile-section-link" type="button" onClick={() => setShowAll((current) => !current)}>{showAll ? "Show less" : "See all"}</button> : null}</div>
    <SectionState loading={loading} error={error} empty={!activity.length ? "No live activity yet" : ""} skeleton="list">
      {compact ? <div className="mobile-activity-list">{visibleActivity.map((item) => { const content = <><span className="mobile-activity-media">{item.image ? <img src={item.image} alt="" /> : <Inventory2OutlinedIcon />}</span><span className="mobile-activity-copy"><strong>{item.title}</strong><small>{item.meta}</small></span>{item.to ? <ChevronRightOutlinedIcon className="mobile-activity-arrow" /> : null}</>; return item.to ? <Link to={item.to} className="mobile-activity-row" key={`${item.to}-${item.title}`}>{content}</Link> : <article className="mobile-activity-row" key={item.title}>{content}</article>; })}</div> : <div className="beta-activity-list">{activity.slice(0, 5).map((item) => <article key={item.title}><span />{item.title}</article>)}</div>}
    </SectionState>
  </section>;
};

const TrustSection = ({ compact = false }: { compact?: boolean }) => (
  <section className={compact ? "mobile-feed-section beta-home-section smaj-refined-home-section" : "desktop-feed-section beta-home-section smaj-refined-home-section"}>
    <div className="desktop-feed-section-head mobile-section-heading"><div><h2>Trust Indicators</h2><p>Signals that help keep beta safer.</p></div></div>
    <SectionState empty={!trustIndicators.length ? "No trust indicators yet" : ""} skeleton="stats">
      <div className="beta-trust-grid">{trustIndicators.map((item) => <article key={item}><ShieldOutlinedIcon /><strong>{item}</strong></article>)}</div>
    </SectionState>
  </section>
);

const DiscoveryTabButtons = ({ activeTab, onTabChange, className }: { activeTab: DiscoveryTab; onTabChange: (tab: DiscoveryTab) => void; className: string }) => (
  <nav className={className} aria-label="Discover SMAJ PI HUB">
    {discoveryTabs.map(([label, tab]) => (
      <button type="button" key={tab} className={activeTab === tab ? "active" : ""} onClick={() => onTabChange(tab)}>
        {label}
      </button>
    ))}
  </nav>
);

const CompactCategoryGrid = ({ mode }: { mode: "mobile" | "desktop" }) => (
  <div className={`discovery-compact-directory ${mode}`}>
    <div className="discovery-compact-title"><h2>All categories</h2><span>{categoryGroups.reduce((count, group) => count + group.slugs.length, 0)} services</span></div>
    {[
      { title: "Shopping & Everyday", slugs: ["store", "housing", "food", "transport"] },
      { title: "Entertainment & Social", slugs: ["stream", "sports", "events", "charity"] },
      { title: "Work, Learning & Care", slugs: ["jobs", "education", "health", "agro"] },
      { title: "More services", slugs: ["energy", "swap", "token"] },
    ].map(group => <section className="discovery-compact-group" key={group.title}>
      <h3>{group.title}</h3>
      <div className="discovery-compact-icons">
        {group.slugs.map(slug => {
          const service = serviceCatalog.find(item => item.slug === slug);
          if (!service) return null;
          return <Link key={slug} to={servicePath(service)} state={serviceLaunchNavigationState(slug)} className="discovery-compact-item">
            <span className="discovery-compact-art"><ServiceArt index={service.atlasIndex} /></span>
            <span>{service.name.replace("SMAJ ", "")}</span>
          </Link>;
        })}
      </div>
    </section>)}
  </div>
);

const CompactLifestyle = ({ mode }: { mode: "mobile" | "desktop" }) => (
  <div className={`discovery-compact-layout ${mode}`}>
    <header className="discovery-compact-title"><div><h2>Lifestyle</h2><p>Explore services for everyday living</p></div></header>
    <div className="discovery-lifestyle-cards">
      {[
        { title: "Find a home", subtitle: "Housing & rentals", slug: "housing", image: featureCards.find(card => card.slug === "housing")?.image },
        { title: "Food & dining", subtitle: "Meals & delivery", slug: "food", image: "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=600&q=80" },
        { title: "Health & care", subtitle: "Find health services", slug: "health", image: featureCards.find(card => card.slug === "health")?.image },
        { title: "Get around", subtitle: "Transport services", slug: "transport", image: "https://images.unsplash.com/photo-1449965408869-eaa3f722e40d?auto=format&fit=crop&w=600&q=80" },
      ].map(card => {
        const service = serviceCatalog.find(item => item.slug === card.slug);
        return <Link to={service ? servicePath(service) : "/app/services"} state={serviceLaunchNavigationState(card.slug)} className="discovery-lifestyle-card" key={card.slug}>
          <img src={card.image} alt="" loading="lazy" />
          <div><strong>{card.title}</strong><small>{card.subtitle}</small></div>
        </Link>;
      })}
    </div>
    <Link className="discovery-lifestyle-learning" to="/app/services/education" state={serviceLaunchNavigationState("education")}>
      <span className="discovery-learning-icon"><ServiceArt index={serviceCatalog.find(service => service.slug === "education")?.atlasIndex ?? 0} /></span>
      <span><strong>Learn something new</strong><small>Courses, skills & education</small></span><ChevronRightOutlinedIcon />
    </Link>
  </div>
);

const CompactTrending = ({ mode, streamRows, streamLoading, sportsCatalog, sportsLoading }: { mode: "mobile" | "desktop"; streamRows: DashboardStreamRow[]; streamLoading: boolean; sportsCatalog: SportsCatalog; sportsLoading: boolean }) => (
  <div className={`discovery-compact-layout ${mode}`}>
    <header className="discovery-compact-title"><div><h2>Trending now</h2><p>Explore what's popular</p></div></header>
    <DashboardStreamSections rows={streamRows.filter(row => row.title === "Trending now")} loading={streamLoading} compact={mode === "mobile"} />
    <DashboardSportsSection catalog={sportsCatalog} loading={sportsLoading} compact={mode === "mobile"} />
    <DashboardEventsSection compact={mode !== "mobile"} />
  </div>
);

const TrendingMobileContent = ({ streamRows, streamLoading, sportsCatalog, sportsLoading }: { products: Product[]; productsLoading: boolean; productsError: string; sellers: SellerCard[]; recentItems: RecentItem[]; recommendedServices: ServiceDefinition[]; streamRows: DashboardStreamRow[]; streamLoading: boolean; sportsCatalog: SportsCatalog; sportsLoading: boolean }) =>
  <CompactTrending mode="mobile" streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} />;

const LifestyleMobileContent = (_props: { products: Product[]; productsLoading: boolean; productsError: string; sellers: SellerCard[]; recentItems: RecentItem[]; recommendedServices: ServiceDefinition[]; streamRows: DashboardStreamRow[]; streamLoading: boolean; sportsCatalog: SportsCatalog; sportsLoading: boolean }) => <CompactLifestyle mode="mobile" />;

const CategoriesMobileContent = (_props: { products: Product[]; productsLoading: boolean; productsError: string; sellers: SellerCard[]; recentItems: RecentItem[]; recommendedServices: ServiceDefinition[]; streamRows: DashboardStreamRow[]; streamLoading: boolean; sportsCatalog: SportsCatalog; sportsLoading: boolean }) => <CompactCategoryGrid mode="mobile" />;

const DesktopDiscoveryContent = ({ activeTab, streamRows, streamLoading, sportsCatalog, sportsLoading }: { activeTab: Exclude<DiscoveryTab, "for-you">; products: Product[]; productsLoading: boolean; productsError: string; streamRows: DashboardStreamRow[]; streamLoading: boolean; sportsCatalog: SportsCatalog; sportsLoading: boolean }) => {
  if (activeTab === "trending") return <CompactTrending mode="desktop" streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} />;
  if (activeTab === "lifestyle") return <CompactLifestyle mode="desktop" />;
  return <CompactCategoryGrid mode="desktop" />;
};

const DashboardStreamCard = ({ item, compact }: { item: StreamCatalogTitle; compact: boolean }) => {
  const cardRef = useRef<HTMLAnchorElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<StreamPlaybackVideo | null>(null);
  const attemptedRef = useRef(false);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const observer = new IntersectionObserver(
      entries => setVisible(Boolean(entries[0]?.isIntersecting && entries[0].intersectionRatio >= 0.65)),
      { threshold: [0, 0.65, 1] }
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || attemptedRef.current) return;
    attemptedRef.current = true;
    let active = true;
    void getTitleAvailability(item.mediaType === "tv" ? "tv" : "movie", item.id)
      .then(availability => availability.available && availability.playbackId ? getStreamPlayback(availability.playbackId) : null)
      .then(playback => {
        if (active && playback?.playbackUrl && ["mp4", "hls"].includes(playback.sourceType)) setPreview(playback);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [item.id, item.mediaType, visible]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !preview?.playbackUrl) return;
    let hls: Hls | null = null;
    if (preview.sourceType === "mp4") video.src = preview.playbackUrl;
    else if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(preview.playbackUrl);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) video.src = preview.playbackUrl;
    return () => hls?.destroy();
  }, [preview]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (visible) void video.play().catch(() => undefined);
    else video.pause();
  }, [preview, visible]);

  return <Link ref={cardRef} to={`/app/services/stream/${item.mediaType === "tv" ? "series" : "title"}/${item.id}`} className={compact ? "mobile-media-card" : "desktop-media-card"}>
    {preview ? <video ref={videoRef} muted playsInline loop preload="metadata" poster={item.backdropUrl || item.posterUrl || "/logo.png"} aria-label={`${item.title} autoplay preview`} /> : <img loading="lazy" src={item.backdropUrl || item.posterUrl || "/logo.png"} alt={`${item.title} artwork`} onError={(event) => { event.currentTarget.src = "/logo.png"; }} />}
    <div><b>{item.mediaType === "tv" ? "SERIES" : "MOVIE"}</b><span>{item.title}</span><small>{item.rating ? `★ ${item.rating.toFixed(1)}` : "New"}{item.releaseDate ? ` · ${item.releaseDate.slice(0, 4)}` : ""}</small></div>
  </Link>;
};

const DashboardStreamSections = ({ rows, loading, compact }: { rows: DashboardStreamRow[]; loading: boolean; compact: boolean }) => {
  if (loading) return <section className={compact ? "mobile-feed-section" : "desktop-feed-section"}><div className={compact ? "mobile-section-heading" : "desktop-feed-section-head"}><div><h2>Watch anytime</h2><p>Loading movies and series...</p></div></div><PrivateSkeleton variant="grid" count={4} /></section>;
  if (!rows.length) return <section className={compact ? "mobile-feed-section" : "desktop-feed-section"}><div className={compact ? "mobile-section-heading" : "desktop-feed-section-head"}><div><h2>Watch anytime</h2><p>The live entertainment catalogue is temporarily unavailable.</p></div><Link to="/app/services/stream">Open Stream</Link></div></section>;
  return <>{rows.map((row) => <section className={compact ? "mobile-feed-section" : "desktop-feed-section"} key={row.title}>
    <div className={compact ? "mobile-section-heading" : "desktop-feed-section-head"}><div><h2>{row.title}</h2>{compact ? null : <p>{row.description}</p>}</div><Link to={row.seeAll}>See all</Link></div>
    <div className={compact ? "mobile-media-strip" : "desktop-media-grid"}>{row.items.map((item) => <DashboardStreamCard item={item} compact={compact} key={`${row.title}-${item.mediaType}-${item.id}`} />)}</div>
  </section>)}</>;
};
const MobileHome = ({ activeTab, onTabChange, products, productsLoading, productsError, sellers, recentItems, recommendedServices, streamRows, streamLoading, sportsCatalog, sportsLoading }: { activeTab: DiscoveryTab; onTabChange: (tab: DiscoveryTab) => void; products: Product[]; productsLoading: boolean; productsError: string; sellers: SellerCard[]; recentItems: RecentItem[]; recommendedServices: ServiceDefinition[]; streamRows: DashboardStreamRow[]; streamLoading: boolean; sportsCatalog: SportsCatalog; sportsLoading: boolean }) => {
  const [tabsPinned, setTabsPinned] = useState(false);
  const [heroSlide, setHeroSlide] = useState(0);
  const [heroImages, setHeroImages] = useState(fallbackHeroImages);
  const [managedHeroBanners, setManagedHeroBanners] = useState<import("../../lib/heroBanners").HeroBanner[] | null>(null);
  const currentHero = managedHeroBanners?.[heroSlide];
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroReducedMotion, setHeroReducedMotion] = useState(false);
  const tabsAnchorRef = useRef<HTMLDivElement>(null);
  const heroTouchStartRef = useRef<number | null>(null);
  useEffect(() => {
    const updatePinnedState = () => {
      const anchor = tabsAnchorRef.current;
      if (anchor) setTabsPinned(anchor.getBoundingClientRect().top <= 0);
    };
    updatePinnedState();
    window.addEventListener("scroll", updatePinnedState, { passive: true });
    window.addEventListener("resize", updatePinnedState);
    return () => {
      window.removeEventListener("scroll", updatePinnedState);
      window.removeEventListener("resize", updatePinnedState);
    };
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionPreference = () => setHeroReducedMotion(mediaQuery.matches);
    updateMotionPreference();
    mediaQuery.addEventListener("change", updateMotionPreference);
    return () => mediaQuery.removeEventListener("change", updateMotionPreference);
  }, []);

  useEffect(() => {
    if (heroPaused || heroReducedMotion || heroImages.length < 2) return;
    const timer = window.setInterval(() => setHeroSlide((current) => (current + 1) % heroImages.length), 5500);
    return () => window.clearInterval(timer);
  }, [heroImages.length, heroPaused, heroReducedMotion]);

  useEffect(() => {
    void getHeroBannerState("dashboard").then(({ banners, managed }) => {
      if (managed) { setManagedHeroBanners(banners); setHeroImages(banners.map((banner) => banner.image)); setHeroSlide(0); }
    }).catch(() => undefined);
  }, []);

  const handleHeroTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1 || (event.target instanceof Element && Boolean(event.target.closest("a, button")))) return;
    heroTouchStartRef.current = event.touches[0].clientX;
    setHeroPaused(true);
  };

  const handleHeroTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const startX = heroTouchStartRef.current;
    heroTouchStartRef.current = null;
    setHeroPaused(false);
    if (startX === null || event.changedTouches.length !== 1) return;
    const distance = event.changedTouches[0].clientX - startX;
    if (Math.abs(distance) < 45) return;
    setHeroSlide((current) => (current + (distance < 0 ? 1 : heroImages.length - 1)) % heroImages.length);
  };

  const handleTabChange = (tab: DiscoveryTab) => {
    setTabsPinned(false);
    onTabChange(tab);
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  };

  return <div className="mobile-super-home">
    {activeTab === "for-you" && heroImages.length > 0 ? <section className="mobile-home-hero" onTouchStart={handleHeroTouchStart} onTouchEnd={handleHeroTouchEnd}>
      <div className="mobile-home-hero-track" style={{ transform: `translateX(-${heroSlide * 100}%)`, transition: heroReducedMotion ? "none" : undefined }}>
        {heroImages.map((image, index) => <HeroBannerAction to={getHeroBannerTarget(managedHeroBanners?.[index])} key={managedHeroBanners?.[index]?._id || image} style={{ flex: "0 0 100%", minWidth: 0, display: "block" }} ariaLabel={`Open ${managedHeroBanners?.[index]?.title || "SMAJ PI HUB banner"}`}><div className="mobile-home-hero-slide" aria-hidden="true" style={{ backgroundImage: `url("${image}")` }} /></HeroBannerAction>)}
      </div>
      <div className={`mobile-home-hero-copy ${currentHero ? "managed-banner-copy" : ""}`} style={currentHero ? { color: currentHero.textColor } : undefined}>{(!currentHero || getHeroBannerLabel(currentHero)) ? <span>{currentHero ? getHeroBannerLabel(currentHero) : "WELCOME TO"}</span> : null}<h1 style={currentHero ? { color: currentHero.textColor } : undefined}>{managedHeroBanners ? currentHero?.title : "SMAJ PI HUB"}</h1><p style={currentHero ? { color: currentHero.textColor } : undefined}>{managedHeroBanners ? currentHero?.subtitle : "Everything you need. One place."}</p><div className="mobile-hero-icons">{serviceCatalog.slice(0, 3).map((service) => <ServiceArt key={service.slug} index={service.atlasIndex} />)}<b>+12</b></div>{getHeroBannerButtonText(currentHero) ? <HeroBannerAction to={getHeroBannerTarget(currentHero)}>{getHeroBannerButtonText(currentHero)} <ArrowForwardOutlinedIcon /></HeroBannerAction> : null}</div>
      <div className="mobile-home-hero-dots" aria-label="Hero slides">{heroImages.map((_, index) => <button type="button" className={index === heroSlide ? "active" : ""} aria-label={`Show hero image ${index + 1}`} aria-current={index === heroSlide ? "true" : undefined} onClick={() => setHeroSlide(index)} key={index} />)}</div>
    </section> : null}
    <div ref={tabsAnchorRef} className={`mobile-home-tabs-anchor ${tabsPinned ? "is-pinned" : ""}`}><DiscoveryTabButtons className="mobile-home-tabs" activeTab={activeTab} onTabChange={handleTabChange} /></div>
      {activeTab === "for-you" ? <ManagedHomeFeed entries={[
 {id:"stores",content:<FeaturedStoresSection compact={true}/>},
 {id:"recent",content:<RecentlyAddedSection compact={true} products={products} loading={productsLoading} error={productsError}/>},
 {id:"sellers",content:<FeaturedSellersSection compact={true} sellers={sellers} loading={productsLoading} error={productsError}/>},
 {id:"activity",content:<ActivityFeedSection compact={true} products={products} loading={productsLoading} error={productsError}/>},
 {id:"trust",content:<TrustSection compact={true}/>},
 {id:"suggested"},{id:"discover"},
 ...["trending","series","releases"].map((id,index)=>({id,content:<DashboardStreamSections rows={streamRows.filter(row=>row.title===["Trending now","Popular series","New releases"][index])} loading={streamLoading} compact={true}/>})),
 {id:"sports",content:<DashboardSportsSection catalog={sportsCatalog} loading={sportsLoading} compact={true}/>},{id:"events"}
]}/> : activeTab === "trending" ? <TrendingMobileContent products={products} productsLoading={productsLoading} productsError={productsError} sellers={sellers} recentItems={recentItems} recommendedServices={recommendedServices} streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} /> : activeTab === "lifestyle" ? <LifestyleMobileContent products={products} productsLoading={productsLoading} productsError={productsError} sellers={sellers} recentItems={recentItems} recommendedServices={recommendedServices} streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} /> : <CategoriesMobileContent products={products} productsLoading={productsLoading} productsError={productsError} sellers={sellers} recentItems={recentItems} recommendedServices={recommendedServices} streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} />}
    <footer className="mobile-private-footer"><small>Part of the SMAJ Ecosystem</small><small>© 2026 SMAJ PI HUB. All rights reserved.</small></footer>
  </div>;
};

const DesktopFeedHome = ({ activeTab, onTabChange, products, productsLoading, productsError, sellers, recentItems, streamRows, streamLoading, sportsCatalog, sportsLoading }: { activeTab: DiscoveryTab; onTabChange: (tab: DiscoveryTab) => void; products: Product[]; productsLoading: boolean; productsError: string; sellers: SellerCard[]; recentItems: RecentItem[]; streamRows: DashboardStreamRow[]; streamLoading: boolean; sportsCatalog: SportsCatalog; sportsLoading: boolean }) => <div className="desktop-private-home desktop-feed-home">
  <section className="desktop-feed-hero"><div><p className="private-kicker">SMAJ PI HUB</p><h1>Everything you need.<br />One place.</h1><p>Discover services, products, media, support, and everyday tools from one connected dashboard.</p><div className="desktop-feed-hero-actions"><Link className="private-primary-button" to="/app/services">Explore Services <ArrowForwardOutlinedIcon /></Link><Link className="private-secondary-button" to="/store">Open SMAJ Store</Link></div></div><div className="desktop-feed-hero-icons">{serviceCatalog.slice(0, 6).map((service) => <Link key={service.slug} to={servicePath(service)} state={serviceLaunchNavigationState(service.slug)} title={service.name}><ServiceArt index={service.atlasIndex} /><em className={serviceBadgeClass(service)}>{getServiceLaunchLabel(service.slug)}</em></Link>)}</div></section>
  <DiscoveryTabButtons className="desktop-feed-tabs" activeTab={activeTab} onTabChange={onTabChange} />
  {activeTab === "for-you" ? <><div className="desktop-feed-priority-grid"><ContinueSection items={recentItems}/><PopularSearchSection/></div><ManagedHomeFeed compact={false} entries={[
 {id:"stores",content:<FeaturedStoresSection compact={false}/>},
 {id:"recent",content:<RecentlyAddedSection compact={false} products={products} loading={productsLoading} error={productsError}/>},
 {id:"sellers",content:<FeaturedSellersSection compact={false} sellers={sellers} loading={productsLoading} error={productsError}/>},
 {id:"activity",content:<ActivityFeedSection compact={false} products={products} loading={productsLoading} error={productsError}/>},
 {id:"trust",content:<TrustSection compact={false}/>},
 {id:"suggested"},{id:"discover"},
 ...["trending","series","releases"].map((id,index)=>({id,content:<DashboardStreamSections rows={streamRows.filter(row=>row.title===["Trending now","Popular series","New releases"][index])} loading={streamLoading} compact={false}/>})),
 {id:"sports",content:<DashboardSportsSection catalog={sportsCatalog} loading={sportsLoading} compact={false}/>},{id:"events"}
]}/><aside className="desktop-feed-side"><section><strong>Why SMAJ PI HUB?</strong>{why.map(([Icon,title,text])=><article key={title}><Icon/><b>{title}</b><p>{text}</p></article>)}</section></aside></> : <div className="desktop-discovery-content"><DesktopDiscoveryContent activeTab={activeTab} products={products} productsLoading={productsLoading} productsError={productsError} streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} /></div>}
  <section className="desktop-feed-experience"><div><p className="private-kicker">ONE SIMPLE EXPERIENCE</p><h2>Experience SMAJ PI HUB</h2><p>Everything connected in one simple experience.</p></div><div>{[["Discover", "Explore services in one place"], ["Connect", "Use services and manage activities"], ["Manage", "Your profile, wallet, and settings"]].map(([title, text], index) => <article key={title}><ServiceArt index={[0, 8, 14][index]} /><h3>{title}</h3><p>{text}</p></article>)}</div></section>
  <footer className="private-home-footer"><span>Part of the SMAJ Ecosystem</span><span>(c) 2026 SMAJ PI HUB. All rights reserved.</span></footer>
</div>;

const DashboardPage = () => {
  const { user } = useAuthContext();
  const [params, setParams] = useSearchParams();
  const initialTab = discoveryTabs.some(([, tab]) => tab === params.get("tab")) ? params.get("tab") as DiscoveryTab : "for-you";
  const [activeTab, setActiveTabState] = useState<DiscoveryTab>(initialTab);
  const [products, setProducts] = useState<Product[]>(() => dashboardProductsCache || []);
  const [productsLoading, setProductsLoading] = useState(dashboardProductsCache === null);
  const [productsError, setProductsError] = useState("");
  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const [streamRows, setStreamRows] = useState<DashboardStreamRow[]>(() => dashboardStreamRowsCache || []);
  const [streamLoading, setStreamLoading] = useState(dashboardStreamRowsCache === null);
  const { catalog: sportsCatalog, loading: sportsLoading } = useSportsCatalog();
  const setActiveTab = useCallback((tab: DiscoveryTab) => {
    setActiveTabState(tab);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (tab === "for-you") next.delete("tab");
      else next.set("tab", tab);
      return next;
    }, { replace: true });
  }, [setParams]);
  const loadProducts = useCallback(async (showSkeleton = false) => {
    if (showSkeleton && dashboardProductsCache === null) setProductsLoading(true);
    try {
      const { data } = await axiosClient.get<{ products: Product[] }>("/marketplace/products");
      const nextProducts = sortNewestProducts(data.products || []);
      dashboardProductsCache = nextProducts;
      setProducts(nextProducts);
      setProductsError("");
    } catch {
      if (dashboardProductsCache === null) {
        setProducts([]);
        setProductsError("Live marketplace data is not available right now.");
      }
    } finally {
      setProductsLoading(false);
    }
  }, []);

  const [resumePrompt, setResumePrompt] = useState<RecentItem | null>(null);
  const [resumePromptOpen, setResumePromptOpen] = useState(false);

  useEffect(() => {
    const history = [
      ...readRecentItems("smaj_recent_products"),
      ...readRecentItems("smaj_recent_services"),
      ...readRecentItems("smaj_recent_pages"),
    ].filter((item, index, items) => items.findIndex((candidate) => candidate.to === item.to) === index)
      .filter((item) => item.to !== "/dashboard" && item.label.toLowerCase() !== "smaj pi hub");
    setRecentItems(history.slice(0, 6));

    const latest = history[0];
    const userKey = user?.uid || "guest";
    const promptKey = `smaj_resume_prompt_dismissed_${userKey}`;
    if (latest && window.sessionStorage.getItem(promptKey) !== "1") {
      setResumePrompt(latest);
      setResumePromptOpen(true);
    }
  }, [user?.uid]);

  const dismissResumePrompt = () => {
    const userKey = user?.uid || "guest";
    window.sessionStorage.setItem(`smaj_resume_prompt_dismissed_${userKey}`, "1");
    setResumePromptOpen(false);
  };

  useEffect(() => {
    const nextTab = discoveryTabs.some(([, tab]) => tab === params.get("tab")) ? params.get("tab") as DiscoveryTab : "for-you";
    setActiveTabState(nextTab);
  }, [params]);

  useEffect(() => {
    void loadProducts(true);
  }, [loadProducts]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getStreamCatalog("trending"),
      getStreamCatalog("series"),
      getStreamCatalog("movies", 1, "primary_release_date.desc"),
    ]).then(([trending, series, releases]) => {
      if (!active) return;
      const usable = (items: StreamCatalogTitle[]) => items.filter((item) => item.posterUrl || item.backdropUrl).slice(0, 8);
      const nextRows = [
        { title: "Trending now", description: "Movies and series people are watching now.", seeAll: "/app/services/stream", items: usable(trending.results) },
        { title: "Popular series", description: "Popular shows ready to discover.", seeAll: "/app/services/stream/series", items: usable(series.results) },
        { title: "New releases", description: "Recently released entertainment.", seeAll: "/app/services/stream/movies", items: usable(releases.results) },
      ].filter((row) => row.items.length);
      dashboardStreamRowsCache = nextRows;
      setStreamRows(nextRows);
    }).catch(() => {
      if (active && dashboardStreamRowsCache === null) setStreamRows([]);
    }).finally(() => active && setStreamLoading(false));
    return () => { active = false; };
  }, []);

  const sellers = useMemo(() => {
    const map = new Map<string, SellerCard>();
    products.forEach((product) => {
      if (!product.sellerId) return;
      const existing = map.get(product.sellerId);
      if (existing) {
        existing.listings += 1;
        return;
      }
      map.set(product.sellerId, {
        id: product.sellerId,
        name: product.sellerName || product.piUsername || "Pi seller",
        location: product.location || product.country || "Global",
        rating: (product.rating || 4.6).toFixed(1),
        listings: 1,
        avatar: product.sellerAvatar,
        verificationLevel: product.verificationLevel,
        verificationStatus: product.verificationStatus,
      });
    });
    const realSellers = Array.from(map.values()).sort((a, b) => b.listings - a.listings).slice(0, 4);
    return realSellers.length ? realSellers : trustedFallbackSellers;
  }, [products]);

  const recommendedServices = useMemo(() => recommendedServicesForCountry(user?.country), [user?.country]);
  const dashboardLoading = productsLoading || streamLoading || sportsLoading;

  useEffect(() => {
    if (!dashboardLoading) dashboardStartupComplete = true;
  }, [dashboardLoading]);

  if (!dashboardStartupComplete && dashboardLoading) return <main className="dashboard-circle-loading" role="status" aria-live="polite" aria-label="Opening dashboard"><span /></main>;

  return <>{resumePromptOpen && resumePrompt ? <div className="resume-activity-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) dismissResumePrompt(); }}>
    <section className="resume-activity-dialog" role="dialog" aria-modal="true" aria-labelledby="resume-activity-title">
      <button className="resume-activity-close" type="button" aria-label="Close" onClick={dismissResumePrompt}>×</button>
      <span className="resume-activity-mark"><HistoryOutlinedIcon /></span>
      <p className="resume-activity-eyebrow">SMAJ PI HUB</p>
      <h2 id="resume-activity-title">Welcome back!</h2>
      <p className="resume-activity-intro">Would you like to continue where you left off?</p>
      <div className="resume-activity-card">
        <span className="resume-activity-card-icon">{recentItemIcon(resumePrompt.to)}</span>
        <div><strong>{resumePrompt.label}</strong><small>{resumePrompt.meta || "Your recent activity"}</small></div>
      </div>
      <Link className="resume-activity-continue" to={resumePrompt.to} onClick={dismissResumePrompt}>Continue where I left off <ArrowForwardOutlinedIcon /></Link>
      <button className="resume-activity-later" type="button" onClick={dismissResumePrompt}>Not now</button>
    </section>
  </div> : null}<main className="dashboard-desktop-coming-soon"><div className="dashboard-coming-soon-card"><span className="dashboard-coming-soon-mark">S</span><p className="dashboard-coming-soon-eyebrow">SMAJ PI HUB</p><h1>Private Dashboard</h1><span className="dashboard-coming-soon-pill">Coming soon</span><p>We are preparing the desktop experience. For now, open your private dashboard on a tablet or mobile device, including iPhone.</p></div></main><main className="private-home"><LanguageSoonButton dashboardPrompt /><PullToRefresh onRefresh={() => loadProducts(false)} /><DesktopFeedHome activeTab={activeTab} onTabChange={setActiveTab} products={products} productsLoading={productsLoading} productsError={productsError} sellers={sellers} recentItems={recentItems} streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} /><MobileHome activeTab={activeTab} onTabChange={setActiveTab} products={products} productsLoading={productsLoading} productsError={productsError} sellers={sellers} recentItems={recentItems} recommendedServices={recommendedServices} streamRows={streamRows} streamLoading={streamLoading} sportsCatalog={sportsCatalog} sportsLoading={sportsLoading} /><PiDashboardAd /></main></>;
};

export default DashboardPage;
