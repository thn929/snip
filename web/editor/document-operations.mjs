// Serializes whole document lifecycles (including their platform effects).
// The idle path starts synchronously: native/browser pickers may require the
// original click's user activation. Rejections never prevent the next operation.
export function createDocumentOperations(onBusy) {
  const pending = [];
  let active = false;
  function start() {
    const job = pending.shift();
    if (!job) {
      active = false;
      onBusy(false);
      return;
    }
    let result;
    try { result = job.operation(); }
    catch (error) { result = Promise.reject(error); }
    Promise.resolve(result).then(
      (value) => { job.resolve(value); start(); },
      (error) => { job.reject(error); start(); },
    );
  }
  return {
    run(operation) {
      return new Promise((resolve, reject) => {
        pending.push({ operation, resolve, reject });
        if (!active) {
          active = true;
          onBusy(true);
          start();
        }
      });
    },
  };
}
