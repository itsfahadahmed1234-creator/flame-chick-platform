/* Flame Chick POS single-flight order synchronization.
 * A payment may be added while an unpaid order sync is already in flight.
 * Concurrent callers must await a follow-up pass before finalization checks
 * Production confirmation.
 */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosSyncCoordinator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  function createSyncCoordinator(runPass) {
    if (typeof runPass !== 'function') throw new TypeError('A POS sync pass callback is required.');
    let running = false;
    let rerunRequested = false;
    let activePromise = null;

    function request() {
      if (running) {
        rerunRequested = true;
        return activePromise;
      }
      running = true;
      activePromise = (async function drain() {
        let result;
        let lastError = null;
        try {
          do {
            rerunRequested = false;
            try {
              result = await runPass();
              lastError = null;
            } catch (error) {
              lastError = error;
              if (!rerunRequested) throw error;
            }
          } while (rerunRequested);
          if (lastError) throw lastError;
          return result;
        } finally {
          running = false;
          rerunRequested = false;
          activePromise = null;
        }
      })();
      return activePromise;
    }

    return Object.freeze({ request, isRunning: () => running });
  }

  return Object.freeze({ createSyncCoordinator });
});
