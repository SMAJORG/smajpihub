import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import ArrowBackIosNewOutlinedIcon from "@mui/icons-material/ArrowBackIosNewOutlined";
import ChevronRightOutlinedIcon from "@mui/icons-material/ChevronRightOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import VerifiedOutlinedIcon from "@mui/icons-material/VerifiedOutlined";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import { isSmajVerificationApproved, useSmajVerifications } from "../../lib/smajVerification";
import { getCountryFlag } from "../../lib/countryFlag";
import { axiosClient } from "../../lib/axiosClient";
import type { SellerSummary } from "../../types/marketplace";
import "./AllStoresPage.css";

type StoreSort = "newest" | "top-rated" | "most-products";
type StoresResponse = {
  stores: SellerSummary[];
  pagination?: { page: number; limit: number; total: number; hasMore: boolean };
};

const PAGE_SIZE = 30;

const StoreCard = ({ seller, featured = false, verified = false }: { seller: SellerSummary; featured?: boolean; verified?: boolean }) => {
  const name = seller.store?.storeName || seller.displayName;
  const country = seller.store?.country || seller.country || "";
  const flag = getCountryFlag(country);
  const location = [seller.store?.city, country].filter(Boolean).join(", ");
  const hasRating = Number(seller.reviewCount || 0) > 0 && Number(seller.averageRating || 0) > 0;
  const [logoFailed, setLogoFailed] = useState(false);
  const logoUrl = seller.store?.logoUrl || seller.avatar;
  return (
    <Link className={`all-stores-card${featured ? " is-featured" : ""}`} to={`/store/${encodeURIComponent(seller.store?.slug || seller.uid)}`}>
      <span className="all-stores-avatar">
        {logoUrl && !logoFailed ? <img src={logoUrl} alt="" onError={() => setLogoFailed(true)} /> : <StorefrontOutlinedIcon />}
      </span>
      <span className="all-stores-card-copy">
        <strong>{name}{verified ? <VerifiedOutlinedIcon className="all-stores-verified" aria-label="Verified seller" /> : null}</strong>
        <small className="all-stores-country-line">{flag ? <span role="img" aria-label={`${country} flag`} className="all-stores-country-flag">{flag}</span> : null}<span>{location || "SMAJ Marketplace"}</span></small>
        <span className="all-stores-card-stats">
          {hasRating ? <span className="all-stores-rating"><StarRoundedIcon /> {Number(seller.averageRating).toFixed(1)} <i>({seller.reviewCount})</i></span> : <span className="all-stores-no-rating">New store</span>}
          <span>{seller.totalProducts || 0} listings</span>
        </span>
      </span>
      <ChevronRightOutlinedIcon className="all-stores-card-arrow" />
    </Link>
  );
};

export default function AllStoresPage() {
  const [stores, setStores] = useState<SellerSummary[]>([]);
  const [featuredStores, setFeaturedStores] = useState<SellerSummary[]>([]);
  const [sort, setSort] = useState<StoreSort>("newest");
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const storeVerifications = useSmajVerifications([...stores, ...featuredStores].map(seller => seller.uid));

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([
      axiosClient.get<StoresResponse>("/marketplace/stores", {
        params: { page: 1, limit: PAGE_SIZE, sort, search: activeSearch },
      }),
      sort === "newest" && !activeSearch
        ? axiosClient.get<StoresResponse>("/marketplace/stores", { params: { page: 1, limit: 3, sort: "top-rated" } }).catch(() => null)
        : Promise.resolve(null),
    ]).then(([mainResponse, featuredResponse]) => {
      if (!active) return;
      const data = mainResponse.data;
      setStores(data.stores || []);
      setFeaturedStores(featuredResponse?.data.stores || []);
      setPage(1);
      setTotal(data.pagination?.total ?? data.stores?.length ?? 0);
      setHasMore(Boolean(data.pagination?.hasMore));
    }).catch(() => {
      if (!active) return;
      setStores([]);
      setFeaturedStores([]);
      setTotal(0);
      setHasMore(false);
      setError("Stores could not be loaded. Please try again.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [sort, activeSearch, reloadKey]);

  const featuredIds = useMemo(() => new Set(featuredStores.map(store => store.uid)), [featuredStores]);
  const remainingStores = sort === "newest" && !activeSearch
    ? stores.filter(store => !featuredIds.has(store.uid))
    : stores;

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setActiveSearch(searchInput.trim());
  };

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const { data } = await axiosClient.get<StoresResponse>("/marketplace/stores", {
        params: { page: nextPage, limit: PAGE_SIZE, sort, search: activeSearch },
      });
      setStores(current => [...current, ...(data.stores || [])]);
      setPage(nextPage);
      setHasMore(Boolean(data.pagination?.hasMore));
    } catch {
      setError("More stores could not be loaded. Please try again.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <main className="private-page all-stores-page">
      <header className="all-stores-topbar">
        <Link to="/store" className="all-stores-back"><ArrowBackIosNewOutlinedIcon /> <span>Back</span></Link>
        <div className="all-stores-total"><strong>{total.toLocaleString()}</strong><span>stores</span></div>
      </header>

      <form className="all-stores-search" onSubmit={submitSearch} role="search">
        <SearchOutlinedIcon />
        <input value={searchInput} onChange={event => setSearchInput(event.target.value)} placeholder="Search stores, city or country" aria-label="Search stores, city or country" />
        {searchInput ? <button type="button" className="all-stores-clear" onClick={() => { setSearchInput(""); setActiveSearch(""); }} aria-label="Clear search">×</button> : null}
        <button type="submit" className="all-stores-search-submit"><SearchOutlinedIcon /> <span>Search</span></button>
      </form>

      <nav className="all-stores-filters" aria-label="Store filters">
        {([
          ["newest", "All stores"],
          ["top-rated", "Top rated"],
          ["most-products", "Most listings"],
        ] as [StoreSort, string][]).map(([value, label]) => (
          <button type="button" key={value} className={sort === value ? "active" : ""} aria-pressed={sort === value} onClick={() => setSort(value)}>{label}</button>
        ))}
      </nav>

      {loading ? (
        <div className="all-stores-loading" aria-label="Loading stores"><i /><i /><i /><i /></div>
      ) : error && !stores.length ? (
        <div className="all-stores-empty"><StorefrontOutlinedIcon /><strong>We couldn't load the stores</strong><p>{error}</p><button type="button" onClick={() => setReloadKey(value => value + 1)}>Try again</button></div>
      ) : !stores.length ? (
        <div className="all-stores-empty"><StorefrontOutlinedIcon /><strong>{activeSearch ? "No stores found" : "No stores yet"}</strong><p>{activeSearch ? "Try another store name, city or country." : "Published stores will appear here as sellers open their storefronts."}</p></div>
      ) : (
        <>
          {error ? <p className="all-stores-inline-error" role="status">{error}</p> : null}
          {featuredStores.length ? (
            <section className="all-stores-section">
              <div className="all-stores-section-head"><h2>Top rated stores</h2></div>
              <div className="all-stores-featured-rail">{featuredStores.map(seller => <StoreCard key={seller.uid} seller={seller} featured verified={isSmajVerificationApproved(storeVerifications[seller.uid])} />)}</div>
            </section>
          ) : null}

          {(remainingStores.length > 0 || !featuredStores.length) ? (
            <section className="all-stores-section">
              <div className="all-stores-section-head"><h2>{sort === "top-rated" ? "Highest rated" : sort === "most-products" ? "Most listings" : activeSearch ? "Search results" : featuredStores.length ? "More stores" : "All stores"}</h2></div>
              {remainingStores.length ? <div className="all-stores-grid">{remainingStores.map(seller => <StoreCard key={seller.uid} seller={seller} verified={isSmajVerificationApproved(storeVerifications[seller.uid])} />)}</div> : <div className="all-stores-empty compact"><strong>No stores match this filter yet</strong><p>Try All stores to explore every published storefront.</p></div>}
            </section>
          ) : null}
          {hasMore ? <button type="button" className="all-stores-load-more" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load more stores"} <ChevronRightOutlinedIcon /></button> : null}
        </>
      )}
    </main>
  );
}
