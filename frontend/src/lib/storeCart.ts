import type { Product } from "../types/marketplace";

export type CartItem = {
  productId: string;
  title: string;
  image: string;
  sellerId: string;
  sellerName: string;
  piUsername?: string;
  category: string;
  location: string;
  pricePi: number;
  priceUsdt?: number;
  quantity: number;
};

const CART_KEY = "smaj_store_cart";
const BUY_NOW_KEY = "smaj_store_buy_now";
export const CART_UPDATED_EVENT = "smaj-store-cart-updated";

const parse = <T,>(value: string | null, fallback: T): T => {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const toItem = (product: Product): CartItem => ({
  productId: product._id,
  title: product.title,
  image: product.image,
  sellerId: product.sellerId,
  sellerName: product.sellerName,
  piUsername: product.piUsername,
  category: product.category,
  location: product.location,
  pricePi: product.pricePi,
  priceUsdt: product.priceUsdt,
  quantity: 1,
});

const notifyCartUpdated = () => window.dispatchEvent(new Event(CART_UPDATED_EVENT));

export const getCartItems = () => parse<CartItem[]>(window.localStorage.getItem(CART_KEY), []);
export const getCartQuantity = () => getCartItems().reduce((sum, item) => sum + item.quantity, 0);
export const saveCartItems = (items: CartItem[]) => {
  window.localStorage.setItem(CART_KEY, JSON.stringify(items));
  notifyCartUpdated();
};
export const clearCartItems = () => {
  window.localStorage.removeItem(CART_KEY);
  notifyCartUpdated();
};

export const addToCart = (product: Product) => {
  const items = getCartItems();
  const index = items.findIndex((item) => item.productId === product._id);
  if (index >= 0) items[index] = { ...items[index], quantity: items[index].quantity + 1 };
  else items.push(toItem(product));
  saveCartItems(items);
  return items;
};

export const updateCartQuantity = (productId: string, quantity: number) => {
  const items = getCartItems().flatMap((item) => item.productId === productId ? (quantity > 0 ? [{ ...item, quantity }] : []) : [item]);
  saveCartItems(items);
  return items;
};

export const removeFromCart = (productId: string) => {
  const items = getCartItems().filter((item) => item.productId !== productId);
  saveCartItems(items);
  return items;
};

export const setBuyNowItem = (product: Product) => window.localStorage.setItem(BUY_NOW_KEY, JSON.stringify(toItem(product)));
export const getBuyNowItem = () => parse<CartItem | null>(window.localStorage.getItem(BUY_NOW_KEY), null);
export const clearBuyNowItem = () => window.localStorage.removeItem(BUY_NOW_KEY);
