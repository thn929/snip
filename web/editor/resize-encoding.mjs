// One active job and one latest pending job keep slider input from building a queue.
export function createResizeEncoder(makeWorker, fallback) {
  let worker, active, pending, source, serial = 0, unavailable = false;
  function useFallback() {
    if (unavailable) return;
    unavailable = true;
    worker.terminate();
    const jobs = [active, pending].filter(Boolean);
    active = pending = null;
    for (const job of jobs)
      Promise.resolve().then(() => fallback(job.frame, job.width, job.height))
        .then(job.resolve, job.reject);
  }
  function start(job) {
    active = job;
    const message = { id: ++serial, width: job.width, height: job.height };
    if (source !== job.frame) { message.frame = job.frame; source = job.frame; }
    try { worker.postMessage(message); }
    catch { useFallback(); }
  }
  function next() {
    if (!pending) return;
    const job = pending; pending = null; start(job);
  }
  return (frame, width, height) => {
    if (unavailable) return fallback(frame, width, height);
    if (!worker) {
      try {
        worker = makeWorker();
        worker.onmessage = ({ data }) => {
          if (!active || data.id !== serial) return;
          if (data.unavailable) { worker.onerror(); return; }
          const job = active; active = null;
          if (data.error) job.reject(new Error(data.error)); else job.resolve(data);
          next();
        };
        worker.onerror = useFallback;
      } catch { unavailable = true; return fallback(frame, width, height); }
    }
    return new Promise((resolve, reject) => {
      const job = { frame, width, height, resolve, reject };
      if (!active) start(job);
      else {
        pending?.reject(new Error('Resize preview superseded.'));
        pending = job;
      }
    });
  };
}
