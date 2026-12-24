// Sharing a link with the phone's own share sheet, falling back to copying.

export type ShareTarget = {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/**
 * Opens the share sheet when the device has one. Closing the sheet without
 * choosing anything is "cancelled", not a failure, and copies nothing. With
 * no share sheet, or one that errors, the link is copied instead.
 */
export async function shareLink(target: ShareTarget, data: { title: string; text: string; url: string }): Promise<ShareResult> {
  if (!data.url) return "failed";
  if (typeof target.share === "function") {
    try {
      await target.share(data);
      return "shared";
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return "cancelled";
      // fall through to copying
    }
  }
  try {
    if (!target.clipboard) return "failed";
    await target.clipboard.writeText(data.url);
    return "copied";
  } catch {
    return "failed";
  }
}
