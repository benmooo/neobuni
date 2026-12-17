const isValidTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
};

const normalizeTimeZone = (value: string | null | undefined, fallback = "UTC") =>
  value && isValidTimeZone(value) ? value : isValidTimeZone(fallback) ? fallback : "UTC";

const formatLocalDisplay = (iso: string, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${get("year")}-${pad(get("month"))}-${pad(get("day"))} ${pad(get("hour"))}:${pad(get("minute"))} ${timeZone}`;
};

const addLocalDays = (input: { year: number; month: number; day: number }, days: number) => {
  const next = new Date(Date.UTC(input.year, input.month - 1, input.day + days));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
};

export { addLocalDays, formatLocalDisplay, normalizeTimeZone };
