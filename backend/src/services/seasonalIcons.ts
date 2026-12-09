export const icons = ["original","christmas","new_year","ramadan","eid"];
export function effectiveIcon(config: any, now = Date.now()) {
  if (!config) return "christmas";
  if (config.endAt && now >= Date.parse(config.endAt)) return "original";
  if (config.startAt && now < Date.parse(config.startAt)) return config.previous || "original";
  return icons.includes(config.icon) ? config.icon : "original";
}
