import { describe, expect, it } from "vitest";
import { normalizeSearch } from "../../src/core/search/normalize";
import { cashAmount, parseDecimal, toRial } from "../../src/core/finance/decimal";
import { themes, validateThemeTokens } from "../../src/design/themes";

describe("foundation contracts", () => {
  it("normalizes Persian and Arabic characters without changing the saved title", () => {
    expect(normalizeSearch(" كاري ۱۲٣ ")).toBe("کاری 123");
  });
  it("keeps money in decimal arithmetic and converts toman explicitly", () => {
    expect(parseDecimal("۱۲۳٫۵")).toBeDefined();
    expect(toRial("۱۲۳", "IRT")).toBe("1230");
    expect(cashAmount("1.005", 2)).toBe("1.00");
  });
  it("rejects unreadable theme changes", () => {
    for (const theme of Object.values(themes)) expect(validateThemeTokens(theme.tokens)).toEqual(theme.tokens);
    expect(() => validateThemeTokens({ ...themes.obsidian.tokens, text: themes.obsidian.tokens.background })).toThrow();
  });
});
