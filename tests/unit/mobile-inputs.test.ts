import { afterEach, describe, expect, it, vi } from "vitest";
import { newOperationId } from "../../src/core/ids/operation-id";
import { sanitizeNumericInput } from "../../src/components/ui/NumericInputGuard";

afterEach(() => vi.unstubAllGlobals());

describe("mobile numeric fields", () => {
  it("keeps only digits in whole-number fields, including Persian and Arabic digits", () => {
    expect(sanitizeNumericInput("abc۱۲3٤۵e-6", "numeric")).toBe("123456");
  });

  it("normalizes decimal separators and removes letters without losing a valid sign", () => {
    expect(sanitizeNumericInput("-۱۲٫۵abc.۶", "decimal")).toBe("-12.56");
    expect(sanitizeNumericInput("+1,234.50e3", "decimal")).toBe("+1,234.503");
  });
});

describe("operation IDs on an HTTP local network", () => {
  it("creates a version 4 UUID from getRandomValues when randomUUID is unavailable", () => {
    let next = 0;
    vi.stubGlobal("crypto", { getRandomValues: (bytes: Uint8Array) => {
      bytes.forEach((_, index) => { bytes[index] = next++; });
      return bytes;
    } });
    const id = newOperationId();
    expect(id).toBe("00010203-0405-4607-8809-0a0b0c0d0e0f");
    expect(id).toMatch(/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/);
  });
});
