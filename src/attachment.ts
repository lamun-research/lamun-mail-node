import type { Attachment } from "./types.js";

/**
 * Options accepted by {@link toAttachment} beyond the raw bytes.
 */
export interface ToAttachmentOptions {
  contentType?: string;
  /** Content-ID, for referencing the attachment from HTML via `cid:`. */
  cid?: string;
}

/**
 * Builds an {@link Attachment} from raw bytes by base64-encoding them.
 *
 * This is a pure byte transform: it never touches the filesystem, so it
 * works the same whether the bytes came from `fs.readFile`, a database blob,
 * or an in-memory buffer you built yourself. Reading files from disk (or
 * from a browser `File`/`Blob`) is the caller's responsibility — browser
 * File API support is not a target of this SDK version.
 *
 * @param filename - File name reported to the recipient's mail client.
 * @param content - Raw file bytes (`Uint8Array` or Node `Buffer`).
 * @param options - Optional MIME type and Content-ID for inline images.
 */
export function toAttachment(
  filename: string,
  content: Uint8Array,
  options: ToAttachmentOptions = {},
): Attachment {
  const attachment: Attachment = {
    filename,
    content: Buffer.from(content).toString("base64"),
  };
  if (options.contentType !== undefined) {
    attachment.contentType = options.contentType;
  }
  if (options.cid !== undefined) {
    attachment.cid = options.cid;
  }
  return attachment;
}
