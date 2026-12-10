import { getBlobStream } from "@/lib/blob";

/**
 * Public read-only access to images uploaded through the admin news editor.
 * The blob store itself is private (it also holds CVs and gated downloads), so
 * this route serves ONLY the "news/" folder and ONLY image types.
 */
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif)$/i;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const pathname = (path ?? []).join("/");
  if (
    path.length !== 2 ||
    path[0] !== "news" ||
    !/^[\w.\-]+$/.test(path[1]) ||
    path[1].includes("..") ||
    !IMAGE_EXT.test(path[1])
  ) {
    return new Response("Not found", { status: 404 });
  }

  let blob: Awaited<ReturnType<typeof getBlobStream>> = null;
  try {
    blob = await getBlobStream(pathname);
  } catch {
    blob = null;
  }
  if (!blob || !IMAGE_TYPES.includes(blob.contentType.split(";")[0].trim().toLowerCase())) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(blob.stream, {
    headers: {
      "Content-Type": blob.contentType,
      // Uploaded files get a random suffix, so a given path never changes.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
