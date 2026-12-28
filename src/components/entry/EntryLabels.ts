import type { Entry } from "@/types/entry";

export function entryContentTypeLabel(entry: Entry): string {
  const parts: string[] = [];
  if (entry.text?.trim()) parts.push("Text");
  if (entry.images?.length)
    parts.push(entry.images.length === 1 ? "1 Photo" : `${entry.images.length} Photos`);
  if (entry.audios?.length)
    parts.push(entry.audios.length === 1 ? "1 Voice note" : `${entry.audios.length} Voice notes`);
  if (entry.attachments?.length)
    parts.push(entry.attachments.length === 1 ? "1 File" : `${entry.attachments.length} Files`);
  return parts.length ? parts.join(" · ") : "Note";
}
