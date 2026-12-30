/**
 * MediaPipe reports usage to Google about once a minute and has no switch to
 * turn that off. A page's security policy does not reach into its workers, so
 * the worker itself refuses every request that leaves this site. The reporter
 * gives up after its first refusal.
 *
 * Import this before anything else.
 */
const check = (address: string | URL) => {
  const { origin, protocol } = new URL(address, self.location.href);
  if (origin !== self.location.origin && protocol !== 'blob:' && protocol !== 'data:') {
    throw new TypeError(`Refused a request to ${origin}`);
  }
};

const realFetch = self.fetch;
self.fetch = async (input, init) => {
  check(input instanceof Request ? input.url : input);
  return realFetch.call(self, input, init);
};

const realOpen = XMLHttpRequest.prototype.open as (...all: unknown[]) => void;
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
  check(url);
  realOpen.call(this, method, url, ...rest);
};

/** Nothing here has any use for an open line. */
for (const line of ['WebSocket', 'WebTransport', 'EventSource'] as const) {
  Object.defineProperty(self, line, { value: undefined });
}
