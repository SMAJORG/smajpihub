import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { isAxiosError } from "axios";
import {
  ArrowLeft, ArrowUpRight, BadgeCheck, Check, ChevronRight,
  Eye, Globe2, ImagePlus, LayoutDashboard, LoaderCircle, Package,
  PackagePlus, Pencil, Save, Settings2, ShoppingBag, Store, Upload,
  X,
} from "lucide-react";
import { axiosClient } from "../../lib/axiosClient";
import { uploadImage } from "../../lib/uploadImage";
import { showFeedback } from "../../lib/feedback";
import { City, Country } from "country-state-city";
import "./SellerStoreSettingsPage.css";

type SellerStore = {
  storeName: string; slug: string; description: string; logoUrl: string;
  coverImageUrl: string; country: string; city: string; contactEmail: string;
  contactPhone: string; whatsapp: string; shippingPolicy: string;
  returnPolicy: string; published: boolean;
  displayColumns: 2 | 3 | 4 | 5; displayMode: "grid" | "swipe"; displayScroll: boolean;
};
type SellerStats = { totalProducts: number; totalOrders: number; pendingOrders: number };
const emptyStore: SellerStore = {
  storeName: "", slug: "", description: "", logoUrl: "", coverImageUrl: "",
  country: "", city: "", contactEmail: "", contactPhone: "", whatsapp: "",
  shippingPolicy: "", returnPolicy: "", published: false,
  displayColumns: 2, displayMode: "grid", displayScroll: true,
};
const STORE_COUNTRIES = Country.getAllCountries().sort((a, b) => a.name.localeCompare(b.name));
const getStoreCountryCode = (name: string) => STORE_COUNTRIES.find(country => country.name === name || country.isoCode === name)?.isoCode ?? "";
const makeSlug = (value: string) => value.toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
const readImage = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read this image."));
  reader.onerror = () => reject(new Error("Could not read this image."));
  reader.readAsDataURL(file);
});
type Section = "overview" | "profile" | "products" | "orders" | "settings" | "domains";

export default function SellerStoreSettingsPage() {
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);
  const [store, setStore] = useState<SellerStore>(emptyStore);
  const [stats, setStats] = useState<SellerStats>({ totalProducts: 0, totalOrders: 0, pendingOrders: 0 });
  const [section, setSection] = useState<Section>("overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"logoUrl" | "coverImageUrl" | "">("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const selectedCountryCode = getStoreCountryCode(store.country);
  const availableCities = selectedCountryCode
    ? (City.getCitiesOfCountry(selectedCountryCode) || []).map(city => city.name).sort((a, b) => a.localeCompare(b))
    : [];

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      axiosClient.get<{ store?: Partial<SellerStore> }>("/marketplace/seller/store", { headers: { "X-SMAJ-Silent": "true" } }),
      axiosClient.get<{ stats?: Partial<SellerStats> }>("/marketplace/seller/dashboard", { headers: { "X-SMAJ-Silent": "true" } }),
    ]).then(([storeResult, dashboardResult]) => {
      if (!active) return;
      if (storeResult.status === "fulfilled") {
        const saved = storeResult.value.data.store || {};
        setStore({ ...emptyStore, ...saved, published: Boolean(saved.storeName && saved.published) });
      } else {
        const err = storeResult.reason;
        showFeedback(isAxiosError(err) ? err.response?.data?.message || "Could not load your store. Please try again." : "Could not load your store. Please try again.", "error");
      }
      if (dashboardResult.status === "fulfilled") {
        const value = dashboardResult.value.data.stats || {};
        setStats({ totalProducts: Number(value.totalProducts || 0), totalOrders: Number(value.totalOrders || 0), pendingOrders: Number(value.pendingOrders || 0) });
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const update = (key: keyof SellerStore, value: string | number | boolean) => {
    setStore(current => {
      const next = { ...current, [key]: value };
      if (key === "storeName" && !slugEdited) next.slug = makeSlug(String(value));
      return next;
    });
  };

  const selectImage = async (event: ChangeEvent<HTMLInputElement>, key: "logoUrl" | "coverImageUrl") => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return showFeedback("Choose a JPG, PNG or WebP image.", "error");
    if (file.size > 5 * 1024 * 1024) return showFeedback("Store images must be 5 MB or smaller.", "error");
    setUploading(key);
    try {
      const url = await uploadImage(await readImage(file), key === "logoUrl" ? "store-logo" : "store-cover");
      setStore(current => ({ ...current, [key]: url }));
      showFeedback(key === "logoUrl" ? "Store logo uploaded successfully." : "Store cover uploaded successfully.", "success");
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : "Store image upload failed.", "error");
    } finally { setUploading(""); }
  };

  const persist = async (published: boolean) => {
    if (!formRef.current?.reportValidity()) return;
    const payload = { ...store, storeName: store.storeName.trim(), slug: store.slug.trim().toLowerCase(), description: store.description.trim(), published };
    if (payload.storeName.length < 3 || payload.storeName.length > 24) return showFeedback("Store name must contain 3–24 characters, including spaces.", "error");
    if (payload.description.length > 300) return showFeedback("Store description must be 300 characters or fewer.", "error");
    if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(payload.slug)) return showFeedback("Your store URL must be 3–40 characters, using lowercase letters, numbers and hyphens.", "error");
    if (uploading) return showFeedback("Please wait for the image upload to finish.", "warning");
    setSaving(true);
    try {
      const { data } = await axiosClient.put<{ message?: string; store: SellerStore; storeUrl?: string }>("/marketplace/seller/store", payload);
      setStore({ ...emptyStore, ...data.store });
      setSlugEdited(true);
      setSection("overview");
      showFeedback(published ? "Your store is published and ready for customers." : "Your store changes have been saved.", "success");
      if (published) showFeedback("Your store address is /store/" + data.store.slug, "info");
    } catch (err) {
      showFeedback(isAxiosError(err) ? err.response?.data?.message || "Your store could not be saved. Please try again." : "Your store could not be saved. Please try again.", "error");
    } finally { setSaving(false); }
  };

  const saveDisplay = async () => {
    if (!store.storeName.trim() || !store.slug.trim()) return showFeedback("Set up your store name and URL before saving display settings.", "warning");
    setSaving(true);
    try {
      const payload = { ...store, storeName: store.storeName.trim(), slug: store.slug.trim().toLowerCase(), published: store.published };
      const { data } = await axiosClient.put<{ store: SellerStore }>("/marketplace/seller/store", payload);
      setStore({ ...emptyStore, ...data.store });
      setDisplayOpen(false);
      showFeedback("Your store product display has been saved.", "success");
    } catch (err) {
      showFeedback(isAxiosError(err) ? err.response?.data?.message || "Display settings could not be saved." : "Display settings could not be saved.", "error");
    } finally { setSaving(false); }
  };

  const openPublicStore = () => {
    if (!store.slug || !store.published) {
      showFeedback("Save and publish your store before opening its public page.", "warning");
      return;
    }
    navigate("/store/" + encodeURIComponent(store.slug));
  };

  const tabs: { id: Section; label: string; icon: typeof Store }[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "profile", label: "Store profile", icon: Store },
    { id: "products", label: "Products", icon: Package },
    { id: "orders", label: "Orders", icon: ShoppingBag },
    { id: "settings", label: "Settings", icon: Settings2 },
    { id: "domains", label: "Domains", icon: Globe2 },
  ];

  if (loading) return <main className="private-page seller-store-workspace"><div className="seller-store-loading"><LoaderCircle className="seller-store-spin" size={24} /> Loading your store…</div></main>;

  return (
    <main className="private-page seller-store-workspace">
      <header className="seller-store-topbar">
        <button type="button" className="seller-store-back" onClick={() => navigate("/seller")}><ArrowLeft size={17} /> Seller Centre</button>
        <span className="seller-store-topbar-label">MY BUSINESS</span>
      </header>

      <section className="seller-store-heading">
        <div><span className="seller-store-eyebrow">SELLER CENTRE</span><h1>My Online Store</h1><p>Build your storefront and manage your business on SMAJ Marketplace.</p></div>
        <span className={`seller-store-status ${store.published ? "is-live" : "is-draft"}`}><i />{store.published ? "Published" : "Draft"}</span>
      </section>

      <section className="seller-store-summary">
        <div className="seller-store-brand">
          <div className="seller-store-brand-logo">{store.logoUrl ? <img src={store.logoUrl} alt="" /> : <Store size={25} />}</div>
          <div className="seller-store-brand-copy"><strong>{store.storeName || "Your store name"}</strong><span>{store.slug ? "smajpihub.com/store/" + store.slug : "Set up your store address"}</span></div>
          <button type="button" className="seller-store-icon-button" aria-label="Edit store profile" onClick={() => setSection("profile")}><Pencil size={17} /></button>
        </div>
        <div className="seller-store-metrics">
          <div><Package size={18}/><strong>{stats.totalProducts}</strong><span>Products</span></div>
          <div><ShoppingBag size={18}/><strong>{stats.totalOrders}</strong><span>Orders</span></div>
          <div><BadgeCheck size={18}/><strong>{stats.pendingOrders}</strong><span>Pending</span></div>
        </div>
        <div className="seller-store-summary-actions">
          <button type="button" className="seller-store-secondary-button" onClick={() => setPreviewOpen(true)}><Eye size={17}/> Preview store</button>
          <button type="button" className="seller-store-primary-button" onClick={() => setSection("profile")}><Pencil size={16}/> Edit store</button>
        </div>
      </section>

      <nav className="seller-store-tabs" aria-label="Store management sections">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={section === id ? "active" : ""} aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}><Icon size={17}/><span>{label}</span></button>)}
      </nav>

      {section === "overview" ? <div className="seller-store-content">
        <section className="seller-store-card seller-store-overview-card">
          <div className="seller-store-card-heading"><div><h2>Store overview</h2><p>Your storefront at a glance.</p></div><span className={`seller-store-status ${store.published ? "is-live" : "is-draft"}`}><i />{store.published ? "Live" : "Not published"}</span></div>
          <div className="seller-store-preview-strip">
            <div className="seller-store-cover-strip">{store.coverImageUrl ? <img src={store.coverImageUrl} alt="Store cover" /> : <div><ImagePlus size={24}/><span>Add a cover image</span></div>}</div>
            <div className="seller-store-preview-identity"><div className="seller-store-avatar">{store.logoUrl ? <img src={store.logoUrl} alt="Store logo"/> : <Store size={24}/>}</div><div><strong>{store.storeName || "Your store name"}</strong><span>{store.city && store.country ? store.city + ", " + store.country : "Your business location"}</span></div></div>
            <p>{store.description || "Add a short description to tell customers what your store offers."}</p>
            <div className="seller-store-preview-url"><Globe2 size={15}/><span>{store.slug ? "smajpihub.com/store/" + store.slug : "Your unique store URL will appear here"}</span></div>
          </div>
          <div className="seller-store-inline-actions">
            <button type="button" className="seller-store-secondary-button" onClick={() => setPreviewOpen(true)}><Eye size={16}/> Preview privately</button>
            {store.published ? <button type="button" className="seller-store-primary-button" onClick={openPublicStore}>Open public store <ArrowUpRight size={16}/></button> : <button type="button" className="seller-store-primary-button" onClick={() => setSection("profile")}>Finish store setup <ChevronRight size={17}/></button>}
          </div>
        </section>

        <section className="seller-store-card">
          <div className="seller-store-card-heading"><div><h2>Get your store ready</h2><p>Complete these steps to welcome customers.</p></div></div>
          {[
            { title: "Store identity", detail: "Name, URL, logo and cover image", done: Boolean(store.storeName && store.slug && store.logoUrl && store.coverImageUrl), action: () => setSection("profile") },
            { title: "Business information", detail: "Contact details and store location", done: Boolean(store.contactEmail && store.city && store.country), action: () => setSection("settings") },
            { title: "Add your first product", detail: "Create a listing for your customers", done: stats.totalProducts > 0, action: () => navigate("/add-product") },
          ].map((item, index) => <button type="button" className="seller-store-check-row" key={item.title} onClick={item.action}><span className={item.done ? "seller-store-check done" : "seller-store-check"}>{item.done ? <Check size={15}/> : index + 1}</span><span className="seller-store-check-copy"><strong>{item.title}</strong><small>{item.detail}</small></span><ChevronRight size={18}/></button>)}
        </section>

        <div className="seller-store-quick-grid">
          <button type="button" onClick={() => navigate("/add-product")}><PackagePlus/><strong>Add product</strong><span>Create a new listing</span><ChevronRight/></button>
          <button type="button" onClick={() => navigate("/seller/products")}><Package/><strong>Manage products</strong><span>Update your listings</span><ChevronRight/></button>
          <button type="button" onClick={() => navigate("/orders")}><ShoppingBag/><strong>View orders</strong><span>Manage customer orders</span><ChevronRight/></button>
          <button type="button" onClick={() => setSection("settings")}><Settings2/><strong>Store settings</strong><span>Contact and policies</span><ChevronRight/></button>
        </div>

        <section className="seller-store-publish-card">
          <div><span className="seller-store-eyebrow">YOUR STOREFRONT</span><h2>{store.published ? "Your store is live" : "Ready to open your store?"}</h2><p>{store.published ? "Customers can discover your published store on SMAJ Marketplace." : "Publish when your store identity and first product are ready."}</p></div>
          <button type="button" className="seller-store-primary-button" onClick={() => store.published ? openPublicStore() : setSection("profile")}>{store.published ? "View store" : "Continue setup"} <ArrowUpRight size={16}/></button>
        </section>
      </div> : null}

      <form ref={formRef} className="seller-store-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void persist(store.published); }} noValidate={false}>
        {section === "domains" ? <section className="seller-store-card seller-store-domains-card">
          <div className="seller-store-card-heading">
            <div><h2>Custom domain</h2><p>Give your online store its own web address.</p></div>
            <span className="seller-store-coming-soon">Coming soon</span>
          </div>
          <div className="seller-store-domain-preview">
            <Globe2 size={22}/>
            <div><strong>Your own store domain</strong><span>www.yourstore.com</span></div>
          </div>
          <p className="seller-store-domains-copy">Soon, you will be able to connect a domain you already own and send customers directly to this store. Your products, Pi prices and orders will stay managed in SMAJ PI HUB.</p>
          <div className="seller-store-domain-steps">
            <div><span>1</span><div><strong>Add your domain</strong><small>Enter the web address you own.</small></div></div>
            <div><span>2</span><div><strong>Verify ownership</strong><small>Follow the DNS instructions from SMAJ.</small></div></div>
            <div><span>3</span><div><strong>Connect your store</strong><small>Customers visit your store using your domain.</small></div></div>
          </div>
          <div className="seller-store-domain-note"><Globe2 size={16}/><span>Custom domain connections are not available yet. Your existing SMAJ store address continues to work.</span></div>
        </section> : null}

        {section === "profile" ? <>
          <section className="seller-store-card">
            <div className="seller-store-card-heading"><div><h2>Store identity</h2><p>Your brand name, web address and storefront appearance.</p></div></div>
            <label className="seller-store-field">Store name<input required minLength={3} maxLength={24} value={store.storeName} onChange={event => update("storeName", event.target.value)} placeholder="e.g. John's Electronics"/><small>{store.storeName.length}/24 characters · 3–24 characters allowed</small></label>
            <label className="seller-store-field">Store URL<div className="seller-store-url-input"><span>smajpihub.com/store/</span><input required minLength={3} maxLength={40} pattern="[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])" value={store.slug} onChange={event => { setSlugEdited(true); update("slug", makeSlug(event.target.value)); }} placeholder="your-store-name"/></div><small>Your unique public store address. Use lowercase letters, numbers and hyphens.</small></label>
            <label className="seller-store-field">Store description<textarea maxLength={300} rows={4} value={store.description} onChange={event => update("description", event.target.value)} placeholder="Tell customers what your store offers…"/><small>{store.description.length}/300 characters · A short introduction to your store</small></label>
          </section>
          <section className="seller-store-card">
            <div className="seller-store-card-heading"><div><h2>Store branding</h2><p>Use clear images so customers recognize your business.</p></div></div>
            <div className="seller-store-branding-grid">
              <div className="seller-store-image-field"><strong>Store logo</strong><div className="seller-store-logo-preview">{store.logoUrl ? <img src={store.logoUrl} alt="Store logo preview"/> : <Store size={30}/>}</div><label className="seller-store-upload"><Upload size={16}/>{uploading === "logoUrl" ? "Uploading…" : store.logoUrl ? "Change logo" : "Upload logo"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(uploading)} onChange={event => void selectImage(event, "logoUrl")}/></label><small>JPG, PNG or WebP · Max 5 MB</small></div>
              <div className="seller-store-image-field seller-store-cover-field"><strong>Store cover</strong><div className="seller-store-cover-preview">{store.coverImageUrl ? <img src={store.coverImageUrl} alt="Store cover preview"/> : <div><ImagePlus size={26}/><span>Store banner</span></div>}</div><label className="seller-store-upload"><Upload size={16}/>{uploading === "coverImageUrl" ? "Uploading…" : store.coverImageUrl ? "Change cover" : "Upload cover"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(uploading)} onChange={event => void selectImage(event, "coverImageUrl")}/></label><small>Wide image recommended · Max 5 MB</small></div>
            </div>
          </section>
        </> : null}

        {section === "settings" ? <>
          <section className="seller-store-card">
            <div className="seller-store-card-heading"><div><h2>Business information</h2><p>Help customers contact and locate your business.</p></div></div>
            <div className="seller-store-fields-two">
              <label className="seller-store-field">Country<select value={store.country} onChange={event => setStore(current => ({ ...current, country: event.target.value, city: "" }))}><option value="">Select country</option>{STORE_COUNTRIES.map(country => <option key={country.isoCode} value={country.name}>{country.name}</option>)}{store.country && !STORE_COUNTRIES.some(country => country.name === store.country) ? <option value={store.country}>{store.country}</option> : null}</select></label>
              <label className="seller-store-field">City<select value={store.city} onChange={event => update("city", event.target.value)} disabled={!selectedCountryCode}><option value="">{selectedCountryCode ? "Select city" : "Select a country first"}</option>{store.city && !availableCities.includes(store.city) ? <option value={store.city}>{store.city}</option> : null}{availableCities.map(city => <option key={city} value={city}>{city}</option>)}</select></label>
              <label className="seller-store-field">Business email<input type="email" maxLength={160} value={store.contactEmail} onChange={event => update("contactEmail", event.target.value)} placeholder="store@example.com"/></label>
              <label className="seller-store-field">Contact phone<input type="tel" maxLength={40} value={store.contactPhone} onChange={event => update("contactPhone", event.target.value)} placeholder="+…"/></label>
              <label className="seller-store-field">WhatsApp number<input type="tel" maxLength={40} value={store.whatsapp} onChange={event => update("whatsapp", event.target.value)} placeholder="+…"/></label>
            </div>
          </section>
          <section className="seller-store-card">
            <div className="seller-store-card-heading"><div><h2>Store policies</h2><p>Set clear expectations before customers order.</p></div></div>
            <label className="seller-store-field">Shipping and delivery policy<textarea maxLength={1000} rows={4} value={store.shippingPolicy} onChange={event => update("shippingPolicy", event.target.value)} placeholder="Describe delivery areas, times and charges…"/></label>
            <label className="seller-store-field">Returns and refunds policy<textarea maxLength={1000} rows={4} value={store.returnPolicy} onChange={event => update("returnPolicy", event.target.value)} placeholder="Explain your returns and refund conditions…"/></label>
          </section>
          <section className="seller-store-card seller-store-visibility"><div><h2>Store visibility</h2><p>{store.published ? "Your storefront is visible to customers." : "Your storefront is hidden from the public."}</p></div><label><input type="checkbox" checked={store.published} onChange={event => update("published", event.target.checked)}/><span>{store.published ? "Published" : "Unpublished"}</span></label></section>
        </> : null}

        {section === "products" ? <section className="seller-store-card">
          <div className="seller-store-card-heading"><div><h2>Products</h2><p>Your existing product listings stay here.</p></div><span className="seller-store-count">{stats.totalProducts} total</span></div>
          <div className="seller-store-product-toolbar">
            <button type="button" className="seller-store-secondary-button" aria-expanded={displayOpen} onClick={() => setDisplayOpen(value => !value)}><Settings2 size={16}/> Display</button>
            <button type="button" className="seller-store-primary-button" onClick={() => navigate(stats.totalProducts ? "/seller/products" : "/add-product")}><PackagePlus size={16}/> {stats.totalProducts ? "Manage products" : "Add product"}</button>
          </div>
          {displayOpen ? <div className="seller-store-display-panel">
            <div><strong>Products per row</strong><div className="seller-store-display-options">{([2, 3, 4, 5] as const).map(value => <button key={value} type="button" aria-pressed={store.displayColumns === value} onClick={() => update("displayColumns", value)}>{value}</button>)}</div></div>
            <div><strong>Product layout</strong><div className="seller-store-display-options"><button type="button" aria-pressed={store.displayMode === "grid"} onClick={() => update("displayMode", "grid")}>Grid</button><button type="button" aria-pressed={store.displayMode === "swipe"} onClick={() => update("displayMode", "swipe")}>Swipe</button></div></div>
            <label className="seller-store-display-scroll"><input type="checkbox" checked={store.displayScroll} onChange={event => update("displayScroll", event.target.checked)}/> Allow horizontal scrolling</label>
            <button type="button" className="seller-store-primary-button" disabled={saving} onClick={() => void saveDisplay()}>{saving ? "Saving…" : "Save display"}</button>
          </div> : null}
          <div className="seller-store-empty"><Package size={34}/><strong>{stats.totalProducts ? "Your product inventory" : "No products listed yet"}</strong><p>{stats.totalProducts ? "Edit listings, prices in Pi, stock and photos in your existing product manager." : "Add your first product. It will be associated with your store."}</p><button type="button" className="seller-store-primary-button" onClick={() => navigate(stats.totalProducts ? "/seller/products" : "/add-product")}>{stats.totalProducts ? "Open product manager" : "Add your first product"} <ChevronRight size={16}/></button></div>
          {stats.totalProducts > 0 ? <button type="button" className="seller-store-text-link" onClick={() => navigate("/seller/products")}>View all products <ArrowUpRight size={15}/></button> : null}
        </section> : null}

        {section === "orders" ? <section className="seller-store-card">
          <div className="seller-store-card-heading"><div><h2>Customer orders</h2><p>Orders placed for products in your store.</p></div><span className="seller-store-count">{stats.totalOrders} total</span></div>
          <div className="seller-store-order-stats"><div><strong>{stats.totalOrders}</strong><span>All orders</span></div><div><strong>{stats.pendingOrders}</strong><span>Pending orders</span></div></div>
          <div className="seller-store-empty"><ShoppingBag size={34}/><strong>{stats.totalOrders ? "Manage your customer orders" : "No orders yet"}</strong><p>{stats.totalOrders ? "Review purchases, update fulfilment and keep customers informed." : "New customer purchases will appear in your Orders page."}</p><button type="button" className="seller-store-primary-button" onClick={() => navigate("/orders")}>Open orders <ChevronRight size={16}/></button></div>
        </section> : null}

        {section === "profile" || section === "settings" ? <div className="seller-store-form-actions">
          <button type="button" className="seller-store-secondary-button" onClick={() => setSection("overview")}>Cancel</button>
          <button type="button" className="seller-store-secondary-button" disabled={saving || Boolean(uploading)} onClick={() => void persist(store.published)}><Save size={16}/>{saving ? "Saving…" : "Save changes"}</button>
          <button type="button" className="seller-store-primary-button" disabled={saving || Boolean(uploading)} onClick={() => void persist(true)}>{saving ? <LoaderCircle className="seller-store-spin" size={16}/> : <Globe2 size={16}/>} {saving ? "Publishing…" : "Save & publish"}</button>
        </div> : null}
      </form>

      {previewOpen ? <div className="seller-store-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPreviewOpen(false); }}>
        <section className="seller-store-preview-modal" role="dialog" aria-modal="true" aria-labelledby="seller-store-preview-title">
          <header><div><span className="seller-store-eyebrow">PRIVATE PREVIEW</span><h2 id="seller-store-preview-title">Your storefront</h2></div><button type="button" aria-label="Close preview" onClick={() => setPreviewOpen(false)}><X/></button></header>
          <div className="seller-store-modal-body">
            <div className="seller-store-modal-cover">{store.coverImageUrl ? <img src={store.coverImageUrl} alt="Store cover"/> : <span><ImagePlus/> Store cover image</span>}</div>
            <div className="seller-store-modal-identity"><div className="seller-store-modal-logo">{store.logoUrl ? <img src={store.logoUrl} alt="Store logo"/> : <Store/>}</div><div><h3>{store.storeName || "Your store name"}</h3><span>{store.city}{store.city && store.country ? ", " : ""}{store.country}</span></div></div>
            <p className="seller-store-modal-description">{store.description || "Your store description will appear here."}</p>
            <div className="seller-store-modal-products"><Package/><strong>Your products will appear here</strong><span>Products you publish will be displayed on this storefront.</span></div>
            <span className={`seller-store-status ${store.published ? "is-live" : "is-draft"}`}><i/>{store.published ? "Published storefront" : "Private draft preview"}</span>
          </div>
          <footer><button type="button" className="seller-store-secondary-button" onClick={() => setPreviewOpen(false)}>Close preview</button>{store.published ? <button type="button" className="seller-store-primary-button" onClick={openPublicStore}>Open public store <ArrowUpRight size={16}/></button> : <button type="button" className="seller-store-primary-button" onClick={() => { setPreviewOpen(false); setSection("profile"); }}>Continue editing <Pencil size={15}/></button>}</footer>
        </section>
      </div> : null}
    </main>
  );
}
