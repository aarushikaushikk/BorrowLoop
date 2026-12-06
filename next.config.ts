import type { NextConfig } from "next";

// Item photos (US-2) are shown with next/image straight from Cloudinary.
// Approved by Aarushi on 2026-12-06 (docs/design/US2DESIGN.md §5.3).
// Security: Next's image optimizer will fetch only from our own Cloudinary
// account's upload path. Photo URLs come from ItemPhoto.url, which is written
// by our upload code, never typed by users, so this doesn't open server-side
// fetching of arbitrary URLs (SSRF). Port and query string are pinned to ""
// because leaving them out would allow any value. If the cloud name isn't set,
// no remote pattern is added and the build still succeeds; remote photos then
// fail to load instead of widening the pattern. Redirects aren't followed
// (maximumRedirects: 0): Next doesn't re-check a redirect's target against
// remotePatterns, so following one could reach a host we never allowed.
const cloudinaryCloudName = process.env.CLOUDINARY_CLOUD_NAME;

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    maximumRedirects: 0,
    remotePatterns: cloudinaryCloudName
      ? [
          {
            protocol: "https",
            hostname: "res.cloudinary.com",
            port: "",
            pathname: `/${cloudinaryCloudName}/image/upload/**`,
            search: "",
          },
        ]
      : [],
  },
  experimental: {
    serverActions: {
      // Photo uploads (US-2) accept files under 5 MB. The limit counts the raw
      // multipart body, so 6 MB leaves headroom for boundaries and other fields:
      // files between 5 and 6 MB reach our own validation, which rejects them
      // with a clear message instead of a framework error.
      // Security: this raises the parse limit for every Server Action from the
      // 1 MB default. Next parses the body before the action runs, so even an
      // unauthenticated request can make the server read up to 6 MB; each
      // action still authenticates before acting on what it received.
      bodySizeLimit: "6mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
