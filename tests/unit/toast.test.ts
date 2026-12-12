import { afterEach, describe, expect, it, vi } from "vitest";
import { mutationFeedback, toastEventName, toastFetch, type ToastDetail } from "../../src/components/ui/toast";

afterEach(() => vi.unstubAllGlobals());

describe("action feedback", () => {
  it("names create and delete actions in both languages and ignores previews", () => {
    expect(mutationFeedback(new URL("http://localhost/api/tasks"), "POST")?.success)
      .toEqual({ fa: "کار ثبت شد.", en: "Task saved." });
    expect(mutationFeedback(new URL("http://localhost/api/calendar/events/one"), "DELETE")?.success.en)
      .toBe("Event deleted.");
    expect(mutationFeedback(new URL("http://localhost/api/modes/one"), "PATCH", '{"action":"delete"}')?.success.fa)
      .toBe("حالت حذف شد.");
    expect(mutationFeedback(new URL("http://localhost/api/automations/preview"), "POST")).toBeNull();
    expect(mutationFeedback(new URL("http://localhost/api/account/backup?action=preview"), "POST")).toBeNull();
  });

  it("emits the correct severity for saved, conflicting and failed requests", async () => {
    const target = Object.assign(new EventTarget(), { location: { href: "http://localhost/en/tasks" } });
    const events: ToastDetail[] = [];
    target.addEventListener(toastEventName, (event) => events.push((event as CustomEvent<ToastDetail>).detail));
    vi.stubGlobal("window", target);
    vi.stubGlobal("document", { documentElement: { lang: "en" } });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    for (let index = 0; index < 3; index++) {
      await toastFetch("/api/tasks", { method: "POST", body: "{}" });
    }
    await toastFetch("/api/files", { method: "POST", body: "file", toastSuccess: false });

    expect(events.map(({ kind, message }) => [kind, message])).toEqual([
      ["success", "Task saved."],
      ["warning", "Could not save task. This item changed. Refresh the page."],
      ["error", "Could not save task."],
    ]);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/files", { method: "POST", body: "file" });
  });
});
