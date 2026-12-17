export type TutorPricing = {
  originalRate: number;
  discountPercent: number;
  offerRate: number;
  hasDiscount: boolean;
  isFree: boolean;
};

export const getTutorPricing = (ratePi: number, discountPercent: number): TutorPricing => {
  const originalRate = Number.isFinite(ratePi) ? Math.max(0, ratePi) : 0;
  const normalizedDiscount = Number.isFinite(discountPercent)
    ? Math.min(100, Math.max(0, discountPercent))
    : 0;
  const offerRate = Math.max(0, originalRate * (1 - normalizedDiscount / 100));

  return {
    originalRate,
    discountPercent: normalizedDiscount,
    offerRate,
    hasDiscount: normalizedDiscount > 0,
    isFree: originalRate === 0 || offerRate === 0,
  };
};
