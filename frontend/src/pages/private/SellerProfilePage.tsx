import "./SellerProfileLayout.css";
import { chatLink } from "../../lib/chatCache";
import { useAuthContext } from "../../contexts/AuthContext";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import MoreHorizOutlinedIcon from "@mui/icons-material/MoreHorizOutlined";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import TuneOutlinedIcon from "@mui/icons-material/TuneOutlined";
import ShareOutlinedIcon from "@mui/icons-material/ShareOutlined";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import SendOutlinedIcon from "@mui/icons-material/SendOutlined";
import FacebookOutlinedIcon from "@mui/icons-material/FacebookOutlined";
import CheckCircleOutlineOutlinedIcon from "@mui/icons-material/CheckCircleOutlineOutlined";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import LocationOnOutlinedIcon from "@mui/icons-material/LocationOnOutlined";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import CallOutlinedIcon from "@mui/icons-material/CallOutlined";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";
import PolicyOutlinedIcon from "@mui/icons-material/PolicyOutlined";
import ChevronRightOutlinedIcon from "@mui/icons-material/ChevronRightOutlined";
import MarketplaceProductCard from "../../components/MarketplaceProductCard";
import PrivateSkeleton from "../../components/PrivateSkeleton";
import TrustBadge from "../../components/TrustBadge";
import { axiosClient } from "../../lib/axiosClient";
import { useAddToCartToast } from "../../hooks/useAddToCartToast";
import UserAvatarFrame from "../../components/UserAvatarFrame";
import type { Product, Review, SellerSummary } from "../../types/marketplace";

type SellerProfileResponse = {
  seller: SellerSummary;
  products: Product[];
  reviews: Review[];
  pagination?: { page: number; limit: number; total: number; hasMore: boolean };
};

const categories = ["Deals", "Grocery", "Electronics", "Mobiles", "Laptops", "Fashion", "Beauty", "Home", "Vehicles", "Accessories"];

const SellerProfilePage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthContext();
  const [data, setData] = useState<SellerProfileResponse | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reportMenuOpen, setReportMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const [storeDescriptionExpanded, setStoreDescriptionExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<"products" | "reviews">("products");
  const [showBackToTop, setShowBackToTop] = useState(false);
  const { addProductToCart, cartToast } = useAddToCartToast();

  const query = useMemo(() => ({ page, limit: 20, search, category, sort }), [page, search, category, sort]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoadingMore(page > 1);
      axiosClient.get<SellerProfileResponse>(`/marketplace/sellers/${id}`, { params: query })
        .then(({ data: next }) => {
          setData((current) => page > 1 && current ? { ...next, products: [...current.products, ...next.products] } : next);
          setError("");
        })
        .catch(() => setError("Seller profile not found."))
        .finally(() => setLoadingMore(false));
    }, search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [id, page, query, search]);

  useEffect(() => {
    const updateBackToTop = () => setShowBackToTop(window.scrollY > 700);
    window.addEventListener("scroll", updateBackToTop, { passive: true });
    return () => window.removeEventListener("scroll", updateBackToTop);
  }, []);

  const resetPage = () => setPage(1);

  const getStoreShareData = () => ({
    title: data?.seller.store?.storeName || data?.seller.displayName || "SMAJ PI HUB store",
    text: data?.seller.store?.description || "Visit this store on SMAJ PI HUB.",
    url: window.location.href,
  });

  const shareStore = () => {
    setShareFeedback("");
    setShareOpen(true);
  };

  const copyStoreLink = async () => {
    const url = getStoreShareData().url;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const field = document.createElement("textarea");
        field.value = url;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        document.body.removeChild(field);
        if (!copied) throw new Error("Copy command was not accepted.");
      }
      setShareFeedback("Store link copied successfully!");
    } catch {
      setShareFeedback("Couldn't copy automatically. Please use your browser's copy option.");
    }
  };

  const shareWithDevice = async () => {
    const shareData = getStoreShareData();
    if (!navigator.share) {
      setShareFeedback("Device sharing isn't available here. Choose an app above or copy the link.");
      return;
    }
    try {
      await navigator.share(shareData);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setShareFeedback("Sharing couldn't be opened. Please choose an app or copy the link.");
      }
    }
  };

  if (!data) {
    return <main className="private-page">{error ? <div className="private-state error">{error}</div> : <PrivateSkeleton variant="seller" />}</main>;
  }

  const productTotal = data.pagination?.total ?? data.seller.totalProducts ?? data.products.length;
  const hasMoreProducts = data.pagination?.hasMore ?? false;
  const hasAnyProducts = productTotal > 0;
  const displayColumns = [2, 3, 4, 5].includes(Number(data.seller.store?.displayColumns)) ? Number(data.seller.store?.displayColumns) : 2;
  const displayMode = data.seller.store?.displayMode === "swipe" ? "swipe" : "grid";
  const productLayoutStyle: CSSProperties = displayMode === "swipe"
    ? { display: "grid", gridAutoFlow: "column", gridAutoColumns: `minmax(180px, ${100 / displayColumns}%)`, gridTemplateColumns: "none", overflowX: data.seller.store?.displayScroll === false ? "hidden" as const : "auto" as const, scrollSnapType: "x mandatory" as const }
    : { display: "grid", gridTemplateColumns: `repeat(${displayColumns}, minmax(0, 1fr))`, overflowX: "visible" as const };
  const filtersApplied = Boolean(search || category || sort !== "newest");

  return (
    <main className="private-page seller-profile-page">
      {cartToast}
      {shareOpen ? (() => {
        const shareData = getStoreShareData();
        const encodedUrl = encodeURIComponent(shareData.url);
        const shareMessage = encodeURIComponent(`${shareData.title} — ${shareData.text} ${shareData.url}`);
        return (
          <div className="seller-share-backdrop" role="presentation" onClick={() => setShareOpen(false)}>
            <section className="seller-share-sheet" role="dialog" aria-modal="true" aria-labelledby="seller-share-title" onClick={(event) => event.stopPropagation()}>
              <div className="seller-share-handle" />
              <div className="seller-share-heading">
                <div><h2 id="seller-share-title">Share this store</h2><p>Invite others to discover this store.</p></div>
                <button type="button" className="seller-share-close" aria-label="Close share panel" onClick={() => setShareOpen(false)}><CloseOutlinedIcon /></button>
              </div>
              <div className="seller-share-preview">
                <div className="seller-share-store-icon"><StorefrontOutlinedIcon /></div>
                <div className="seller-share-store-copy">
                  <strong>{data.seller.store?.storeName || data.seller.displayName}</strong>
                  <span>@{data.seller.piUsername || data.seller.username}</span>
                  <small>SMAJ PI HUB Store</small>
                </div>
              </div>
              <h3 className="seller-share-label">Share via</h3>
              <div className="seller-share-apps">
                <a className="seller-share-app whatsapp" href={`https://wa.me/?text=${shareMessage}`} target="_blank" rel="noreferrer"><WhatsAppIcon /><span>WhatsApp</span></a>
                <a className="seller-share-app telegram" href={`https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent(shareData.title)}`} target="_blank" rel="noreferrer"><SendOutlinedIcon /><span>Telegram</span></a>
                <a className="seller-share-app facebook" href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`} target="_blank" rel="noreferrer"><FacebookOutlinedIcon /><span>Facebook</span></a>
                <a className="seller-share-app email" href={`mailto:?subject=${encodeURIComponent(shareData.title)}&body=${shareMessage}`}><EmailOutlinedIcon /><span>Email</span></a>
              </div>
              <div className="seller-share-link-block">
                <h3 className="seller-share-label">Store link</h3>
                <div className="seller-share-link-row"><span>{shareData.url}</span></div>
                <button type="button" className="seller-share-copy" onClick={() => void copyStoreLink()}><ContentCopyOutlinedIcon /> Copy store link</button>
                {shareFeedback ? <p className={shareFeedback.includes("successfully") ? "seller-share-feedback success" : "seller-share-feedback"} role="status">{shareFeedback.includes("successfully") ? <CheckCircleOutlineOutlinedIcon /> : null}{shareFeedback}</p> : null}
              </div>
              <button type="button" className="seller-share-device" onClick={() => void shareWithDevice()}><ShareOutlinedIcon /> More sharing options</button>
              <p className="seller-share-footer">Share SMAJ PI HUB with your friends.</p>
            </section>
          </div>
        );
      })() : null}
      <div className="seller-profile-topbar"><button type="button" className="seller-profile-back" aria-label="Go back" onClick={() => navigate(-1)}><ArrowBackOutlinedIcon /></button><h2>{data.seller.store ? "Storefront" : "Seller Profile"}</h2><div className="seller-profile-menu-anchor"><button type="button" aria-label="More seller options" aria-haspopup="menu" aria-expanded={reportMenuOpen} onClick={() => setReportMenuOpen(open => !open)}><MoreHorizOutlinedIcon /></button>{reportMenuOpen ? <><button type="button" className="seller-profile-menu-dismiss" aria-label="Close seller options" onClick={() => setReportMenuOpen(false)} /><div className="seller-profile-dropdown" role="menu">{data.seller.uid !== user?.uid ? <Link role="menuitem" to={chatLink(data.seller)} onClick={() => setReportMenuOpen(false)}>Message seller</Link> : null}<Link role="menuitem" to="/report-abuse" onClick={() => setReportMenuOpen(false)}>Report seller</Link></div></> : null}</div></div>
      {data.seller.store?.coverImageUrl ? <div className="seller-profile-store-cover"><img src={data.seller.store.coverImageUrl} alt={data.seller.store.storeName + " store cover"} /></div> : null}
      <section className="seller-profile-hero">
        <UserAvatarFrame className="profile-avatar seller-profile-avatar" name={data.seller.displayName} image={data.seller.avatar} frame={data.seller.avatarFrame} size={92} />
        <div className="seller-profile-identity">
          <div className="seller-profile-identity-head">
            <div className="seller-profile-identity-copy">
              <h1 className="profile-name-line">
                <span className="profile-name-text" title={data.seller.displayName}>{data.seller.displayName}</span>
                <TrustBadge userId={data.seller.uid} />
              </h1>
              <p className="seller-profile-username">@{data.seller.piUsername || data.seller.username}</p>
              <p className="seller-joined seller-profile-joined-inline">Joined {data.seller.createdAt ? new Date(data.seller.createdAt).toLocaleDateString() : "recently"}</p>
            </div>
            <button type="button" className="seller-profile-store-share" onClick={() => void shareStore()} aria-label="Share seller profile">
              <ShareOutlinedIcon /><span>Share</span>
            </button>
          </div>
        </div>
        <div className="seller-profile-stats">
          <strong>{data.seller.totalProducts || 0}<span>Products</span></strong>
          <strong>{data.seller.successfulOrders || 0}<span>Successful orders</span></strong>
          <strong>{data.seller.averageRating ? data.seller.averageRating.toFixed(1) : "—"}<span>{data.seller.averageRating ? "Rating" : "No ratings yet"}</span></strong>
        </div>
      </section>
      {data.seller.store ? <section className="seller-profile-store-details">
        <div className="seller-profile-store-brand" aria-hidden="true"><StorefrontOutlinedIcon /></div>
        <div className="seller-profile-store-content">
          {data.seller.store.description ? <div className="seller-profile-description-wrap">
            <p className={`seller-profile-store-description${storeDescriptionExpanded ? " is-expanded" : ""}`}>{storeDescriptionExpanded ? data.seller.store.description.slice(0, 160) : data.seller.store.description.length > 90 ? `${data.seller.store.description.slice(0, 90).trimEnd()}…` : data.seller.store.description.slice(0, 160)}</p>
            {data.seller.store.description.length > 90 ? <button type="button" className="seller-profile-description-toggle" aria-expanded={storeDescriptionExpanded} onClick={() => setStoreDescriptionExpanded(value => !value)}>{storeDescriptionExpanded ? "Show less" : "Read more"} <span aria-hidden="true">{storeDescriptionExpanded ? "↑" : "↓"}</span></button> : null}
          </div> : null}
          {[data.seller.store.city, data.seller.store.country].filter(Boolean).join(", ") ? <div className="seller-profile-store-location"><LocationOnOutlinedIcon /><span>{[data.seller.store.city, data.seller.store.country].filter(Boolean).join(", ")}</span></div> : null}
        </div>
        {data.seller.store.contactEmail ? <a className="seller-profile-store-email" href={"mailto:" + data.seller.store.contactEmail}><EmailOutlinedIcon /><span>Email store</span></a> : null}
        <div className="seller-profile-store-actions">
          {data.seller.store.contactPhone ? <a href={"tel:" + data.seller.store.contactPhone}><CallOutlinedIcon /><span>Call store</span></a> : null}
          {data.seller.store.whatsapp ? <a href={"https://wa.me/" + data.seller.store.whatsapp.replace(/[^0-9]/g, "")} target="_blank" rel="noreferrer"><WhatsAppIcon /><span>WhatsApp</span></a> : null}
          {(data.seller.store.shippingPolicy || data.seller.store.returnPolicy) ? <details className="seller-profile-store-policies">
            <summary><PolicyOutlinedIcon /><span>Store policies</span><ChevronRightOutlinedIcon className="seller-profile-policy-chevron" /></summary>
            <div className="seller-profile-policy-content">
              {data.seller.store.shippingPolicy ? <p><strong>Shipping:</strong> {data.seller.store.shippingPolicy}</p> : null}
              {data.seller.store.returnPolicy ? <p><strong>Returns:</strong> {data.seller.store.returnPolicy}</p> : null}
            </div>
          </details> : null}
        </div>
      </section> : null}

      <div className="seller-profile-tabs" role="tablist" aria-label="Seller information"><button type="button" role="tab" aria-selected={activeTab === "products"} className={activeTab === "products" ? "active" : ""} onClick={() => setActiveTab("products")}>Products</button><button type="button" role="tab" aria-selected={activeTab === "reviews"} className={activeTab === "reviews" ? "active" : ""} onClick={() => setActiveTab("reviews")}>Buyer reviews</button></div>
      {activeTab === "products" ? <>
      <section className="section-title seller-products-title"><h2>Products listed</h2><p>Showing {data.products.length} of {productTotal}</p></section>
      {hasAnyProducts ? <><div className="seller-profile-filterbar"><label className="seller-product-search"><SearchOutlinedIcon aria-hidden="true" /><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); resetPage(); }} placeholder="Search seller products..." aria-label="Search seller products" /></label><button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}><TuneOutlinedIcon /> Filters</button></div>{filtersOpen ? <section className="seller-product-tools seller-profile-advanced" aria-label="Filter seller products">
        <select value={category} onChange={(event) => { setCategory(event.target.value); resetPage(); }} aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <select value={sort} onChange={(event) => { setSort(event.target.value); resetPage(); }} aria-label="Sort products">
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="price_low">Price: low to high</option>
          <option value="price_high">Price: high to low</option>
        </select>
      </section> : null}</> : null}

      {data.products.length ? (
        <section className="product-grid seller-product-grid" style={productLayoutStyle}>
          {data.products.map((product) => <MarketplaceProductCard key={product._id} product={product} variant="compact" onAddToCart={addProductToCart} />)}
        </section>
      ) : <div className="private-state"><h2>{hasAnyProducts && filtersApplied ? "No matching products" : "No products listed yet"}</h2><p>{hasAnyProducts && filtersApplied ? "Try another search or category." : "This seller hasn’t published any products. Check back later."}</p>{filtersApplied ? <button type="button" className="private-secondary-button" onClick={() => { setSearch(""); setCategory(""); setSort("newest"); resetPage(); }}>Clear filters</button> : null}</div>}

      {hasMoreProducts ? <div className="seller-load-more"><button type="button" className="private-secondary-button" disabled={loadingMore} onClick={() => setPage((value) => value + 1)}>{loadingMore ? "Loading..." : "Load 20 more"}</button></div> : null}

      </> : <section className="reviews-panel">
        <div className="section-title"><div><h2>Buyer reviews</h2><p>{data.reviews.length ? `${data.reviews.length} marketplace reviews` : "No reviews yet"}</p></div></div>
        {data.reviews.map((review) => (
          <article key={review._id}>
            <strong>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</strong>
            <p>{review.message || "Positive completed order."}</p>
            <small>{review.buyerName} · {new Date(review.createdAt).toLocaleDateString()}</small>
          </article>
        ))}
        {!data.reviews.length ? <div className="seller-reviews-empty"><h3>No reviews yet</h3><p>Verified buyer reviews will appear here after eligible purchases.</p></div> : null}
      </section>}
      {showBackToTop ? <button type="button" className="seller-back-to-top" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label="Back to top">↑</button> : null}
    </main>
  );
};

export default SellerProfilePage;
