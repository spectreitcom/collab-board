/**
 * Cookies rotated by `fetchSession` during the current SSR request. Later server-side API calls in the same request
 * must use them: the incoming `Cookie` header still carries the expired access token and the rotated refresh token.
 * Keyed by the request object, so entries disappear with the request.
 */
export const refreshedRequestCookies = new WeakMap<Request, string>();
