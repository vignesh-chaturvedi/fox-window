/**
 * MediaPipe reports usage to Google about once a minute and has no switch to
 * turn that off. A page's security policy does not reach into its workers, so
 * the worker itself refuses every request that leaves this site. The reporter
 * gives up after its first refusal.
 *
 * Import this before anything else.
 */
const real = self.fetch.bind(self);

self.fetch = (input, init) => {
  const address = input instanceof Request ? input.url : String(input);
  const { origin, protocol } = new URL(address, self.location.href);
  if (origin === self.location.origin || protocol === 'blob:' || protocol === 'data:') return real(input, init);
  return Promise.reject(new TypeError(`Refused a request to ${origin}`));
};
