/**
 * The site's share image (src/app/opengraph-image.tsx), for every page that
 * sets its own `openGraph` or `twitter` metadata.
 *
 * Next replaces the root layout's whole `openGraph` (and `twitter`) object when
 * a page sets one, and the file-based image only fills the root segment's
 * object. A page-level object without `images` therefore drops the picture and
 * its link previews post with none. Pass `images: [SHARE_IMAGE]` in both.
 * Pages with no `openGraph` of their own inherit the root's and need nothing.
 *
 * The URL is relative to `metadataBase` (https://www.bs-basketball.com).
 */
export const SHARE_IMAGE = {
  url: '/opengraph-image',
  width: 1200,
  height: 630,
  alt: 'BS Hoops: build your dynasty, run the franchise.',
};
