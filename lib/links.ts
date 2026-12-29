/** A web address typed or pasted by the user, or null when the text is a part number. */
export function linkIn(text: string): string | null {
  const trimmed = text.trim();
  if (!/^https?:\/\//i.test(trimmed) && !/^www\.\S+\/\S+/i.test(trimmed)) return null;
  try {
    return new URL(/^http/i.test(trimmed) ? trimmed : `https://${trimmed}`).href;
  } catch {
    return null;
  }
}
