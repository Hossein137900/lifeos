import { describe, expect, it } from "vitest";
import { isPublicIp, metadataUrl, pinnedLookup } from "../../src/modules/bookmarks/metadata";

describe("bookmark metadata destination rules", () => {
  it("rejects local, private, reserved, and mapped IP destinations", () => {
    for (const address of ["127.0.0.1", "10.0.0.4", "172.16.0.1", "192.168.1.1", "169.254.169.254",
      "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"])
      expect(isPublicIp(address), address).toBe(false);
    expect(isPublicIp("8.8.8.8")).toBe(true);
    expect(isPublicIp("2606:4700:4700::1111")).toBe(true);
  });

  it("requires a public HTTPS hostname with the standard port", () => {
    for (const raw of ["http://example.com", "https://localhost/a", "https://intranet.internal/",
      "https://169.254.169.254/latest/meta-data", "https://127.0.0.1/", "https://[::1]/",
      "https://user:pass@example.com/", "https://example.com:8443/"])
      expect(() => metadataUrl(raw), raw).toThrow();
    expect(metadataUrl("https://example.com/story#section").href).toBe("https://example.com/story");
  });

  it("pins the validated address for both Node lookup callback modes", () => {
    const lookup = pinnedLookup({ address: "8.8.8.8", family: 4 });
    let result: unknown;
    let family: number | undefined;
    lookup("example.com", { all: true }, (_error, address, selectedFamily) => {
      result = address; family = selectedFamily;
    });
    expect(result).toEqual([{ address: "8.8.8.8", family: 4 }]);
    expect(family).toBeUndefined();
    lookup("example.com", { all: false }, (_error, address, selectedFamily) => {
      result = address; family = selectedFamily;
    });
    expect(result).toBe("8.8.8.8");
    expect(family).toBe(4);
  });
});
