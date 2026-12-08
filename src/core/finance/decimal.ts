import Decimal from "decimal.js";

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_EVEN });

export function parseDecimal(input: string): Decimal {
  const normalized = input.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0)).replace(/[٬,]/g, "").replace(/٫/g, ".");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) throw new Error("INVALID_DECIMAL");
  return new Decimal(normalized);
}

export function toRial(value: string, currency: "IRR" | "IRT"): string {
  const decimal = parseDecimal(value);
  return (currency === "IRT" ? decimal.times(10) : decimal).toFixed(0);
}

export function cashAmount(value: string, fractionDigits: number): string {
  return parseDecimal(value).toDecimalPlaces(fractionDigits, Decimal.ROUND_HALF_EVEN).toFixed(fractionDigits);
}
