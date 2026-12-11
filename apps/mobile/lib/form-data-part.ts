/**
 * A `file` part for a multipart request on mobile (SPEC-113 § Client uploads
 * and the production gate).
 *
 * **Why this exists.** The app's global `fetch` is not React Native's: `expo`
 * installs its own implementation (`expo/src/winter/runtime.native.ts`), which
 * builds the multipart body itself (`winter/fetch/convertFormData.ts`). It
 * accepts a string, a `Blob`, or an object with `bytes()` — and it **throws**
 * `Unsupported FormDataPart implementation` for React Native's proprietary
 * `{ uri, name, type }` file descriptor. That error is not a network failure: the
 * request never leaves the device. It is what a shelf upload reported as
 * "Couldn't sync this item" on 2026-12-10, and it broke every mobile upload
 * (image-shelf chunks and recordings) because the multipart switch had only ever
 * been exercised from the browser.
 *
 * The object returned here is the shape Expo's fetch handles: `bytes()` gives it
 * the part's content, and the explicit `name`/`type` become the part's
 * `filename` and `content-type` headers — which the recording route reads (it
 * takes the mime from the part, not from a form field).
 *
 * Web needs none of this: its `fetch` takes a real `Blob`.
 */
export function filePart(input: {
  /** Part filename (`content-disposition: filename=…`). */
  name: string;
  /** Part content type (`content-type:` header). */
  type: string;
  /** The part's bytes. Called when the body is built, so it may read a file. */
  bytes: () => Uint8Array | Promise<Uint8Array>;
}): Blob {
  // The DOM `Blob` type is what `FormData.append` accepts; Expo's fetch
  // duck-types the rest (it checks for `bytes`, not for a `Blob` instance).
  return input as unknown as Blob;
}
