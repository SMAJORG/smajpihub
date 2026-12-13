import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { isAxiosError } from "axios";
import { axiosClient } from "../../lib/axiosClient";
import { uploadImage } from "../../lib/uploadImage";
import "./SellerStoreSettingsPage.css";

type SellerStore = {
  storeName: string;
  slug: string;
  description: string;
  logoUrl: string;
  coverImageUrl: string;
  country: string;
  city: string;
  contactEmail: string;
  contactPhone: string;
  whatsapp: string;
  shippingPolicy: string;
  returnPolicy: string;
  published: boolean;
};

const emptyStore: SellerStore = {
  storeName: "", slug: "", description: "", logoUrl: "", coverImageUrl: "",
  country: "", city: "", contactEmail: "", contactPhone: "", whatsapp: "",
  shippingPolicy: "", returnPolicy: "", published: true,
};

const makeSlug = (value: string) => value.toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");

const readImage = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read this image."));
  reader.onerror = () => reject(new Error("Could not read this image."));
  reader.readAsDataURL(file);
});

export default function SellerStoreSettingsPage() {
  const [store, setStore] = useState<SellerStore>(emptyStore);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"logoUrl" | "coverImageUrl" | "">("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    axiosClient.get<{ store: Partial<SellerStore> }>("/marketplace/seller/store")
      .then(({ data }) => {
        if (active) setStore({ ...emptyStore, ...(data.store || {}) });
      })
      .catch((err: unknown) => {
        if (active) setError(isAxiosError(err) ? err.response?.data?.message || "Could not load your store settings." : "Could not load your store settings.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const publicUrl = useMemo(() => store.slug ? window.location.origin + "/store/" + store.slug : "", [store.slug]);

  const update = (key: keyof SellerStore, value: string | boolean) => {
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
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError("Choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Store images must be 5 MB or smaller.");
      return;
    }
    setUploading(key);
    setError("");
    try {
      const dataUrl = await readImage(file);
      const url = await uploadImage(dataUrl, key === "logoUrl" ? "store-logo" : "store-cover");
      setStore(current => ({ ...current, [key]: url }));
      setMessage(key === "logoUrl" ? "Store logo uploaded." : "Store cover uploaded.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Store image upload failed.");
    } finally {
      setUploading("");
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (store.storeName.trim().length < 2) return setError("Enter a store name with at least 2 characters.");
    if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(store.slug)) return setError("Your store URL must be 3–40 characters, using lowercase letters, numbers and hyphens.");
    setSaving(true);
    try {
      const { data } = await axiosClient.put<{ message: string; store: SellerStore }>("/marketplace/seller/store", store);
      setStore({ ...emptyStore, ...data.store });
      setSlugEdited(true);
      setMessage(data.message || "Your online store is ready.");
    } catch (err) {
      setError(isAxiosError(err) ? err.response?.data?.message || "Your store could not be saved. Please try again." : "Your store could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <main className="private-page seller-store-settings"><div className="seller-store-loading">Loading your store settings…</div></main>;

  return (
    <main className="private-page seller-store-settings">
      <header className="seller-store-settings-header">
        <div><Link to="/seller" className="seller-store-back">← Seller Dashboard</Link><h1>My Online Store</h1><p>Build your storefront and manage how customers see your business on SMAJ Marketplace.</p></div>
        {store.slug && store.storeName ? <a className="seller-store-preview" href={"/store/" + store.slug} target="_blank" rel="noreferrer">Preview Store ↗</a> : null}
      </header>
      {error ? <div className="seller-store-alert error" role="alert">{error}</div> : null}
      {message ? <div className="seller-store-alert success" role="status">{message}</div> : null}
      <form className="seller-store-form" onSubmit={save}>
        <section className="seller-store-card">
          <div className="seller-store-section-title"><div><h2>Store identity</h2><p>Your brand name, logo and storefront appearance.</p></div></div>
          <label className="seller-store-field">Store name<input required minLength={2} maxLength={80} value={store.storeName} onChange={event => update("storeName", event.target.value)} placeholder="e.g. John's Electronics" /></label>
          <label className="seller-store-field">Store URL<input required minLength={3} maxLength={40} value={store.slug} onChange={event => { setSlugEdited(true); update("slug", makeSlug(event.target.value)); }} placeholder="your-store-name" /><small>Public address: {window.location.origin}/store/{store.slug || "your-store"}</small></label>
          <label className="seller-store-field">Store description<textarea maxLength={1000} rows={4} value={store.description} onChange={event => update("description", event.target.value)} placeholder="Tell customers what your store offers…" /><small>{store.description.length}/1000 characters</small></label>
          <div className="seller-store-image-grid">
            <div className="seller-store-image-field"><span>Store logo</span><div className="seller-store-logo-preview">{store.logoUrl ? <img src={store.logoUrl} alt="Store logo preview" /> : <span>Logo</span>}</div><label className="seller-store-upload">{uploading === "logoUrl" ? "Uploading…" : "Upload logo"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(uploading)} onChange={event => void selectImage(event, "logoUrl")} /></label></div>
            <div className="seller-store-image-field seller-store-cover-field"><span>Store cover</span><div className="seller-store-cover-preview">{store.coverImageUrl ? <img src={store.coverImageUrl} alt="Store cover preview" /> : <span>Cover image preview</span>}</div><label className="seller-store-upload">{uploading === "coverImageUrl" ? "Uploading…" : "Upload cover"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(uploading)} onChange={event => void selectImage(event, "coverImageUrl")} /></label></div>
          </div>
        </section>
        <section className="seller-store-card">
          <div className="seller-store-section-title"><div><h2>Store contact and location</h2><p>Information customers can use to reach your business.</p></div></div>
          <div className="seller-store-fields-two">
            <label className="seller-store-field">Country<input maxLength={80} value={store.country} onChange={event => update("country", event.target.value)} placeholder="Country" /></label>
            <label className="seller-store-field">City<input maxLength={80} value={store.city} onChange={event => update("city", event.target.value)} placeholder="City" /></label>
            <label className="seller-store-field">Business email<input type="email" maxLength={160} value={store.contactEmail} onChange={event => update("contactEmail", event.target.value)} placeholder="store@example.com" /></label>
            <label className="seller-store-field">Contact phone<input type="tel" maxLength={40} value={store.contactPhone} onChange={event => update("contactPhone", event.target.value)} placeholder="+…" /></label>
            <label className="seller-store-field">WhatsApp number<input type="tel" maxLength={40} value={store.whatsapp} onChange={event => update("whatsapp", event.target.value)} placeholder="+…" /></label>
          </div>
        </section>
        <section className="seller-store-card">
          <div className="seller-store-section-title"><div><h2>Store policies</h2><p>Set clear expectations before customers place an order.</p></div></div>
          <label className="seller-store-field">Shipping and delivery policy<textarea maxLength={1000} rows={3} value={store.shippingPolicy} onChange={event => update("shippingPolicy", event.target.value)} placeholder="Describe delivery areas, times and charges…" /></label>
          <label className="seller-store-field">Returns and refunds policy<textarea maxLength={1000} rows={3} value={store.returnPolicy} onChange={event => update("returnPolicy", event.target.value)} placeholder="Explain your returns and refund conditions…" /></label>
        </section>
        <section className="seller-store-card seller-store-publish">
          <div><h2>Store visibility</h2><p>{store.published ? "Your storefront can be visited by customers." : "Your storefront is hidden from the public."}</p></div>
          <label className="seller-store-switch"><input type="checkbox" checked={store.published} onChange={event => update("published", event.target.checked)} /><span>{store.published ? "Published" : "Unpublished"}</span></label>
        </section>
        <div className="seller-store-submit-row"><button type="submit" disabled={saving || Boolean(uploading)}>{saving ? "Saving store…" : "Save and publish store"}</button></div>
      </form>
    </main>
  );
}
