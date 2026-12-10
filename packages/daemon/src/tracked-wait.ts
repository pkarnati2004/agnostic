/** How long shutdown, or a stop, waits on the runner of a run it stopped to record the exit. */
export const TRACKED_WAIT_MS = 10_000;

/**
 * True once `work` settles, false when `ms` pass first; it never rejects. A runner whose child
 * never lets go of stdout must not hold a stop's close work, or shutdown, open.
 */
export async function boundedWait(work: Promise<unknown>, ms = TRACKED_WAIT_MS): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const settled = work.then(
    () => true,
    () => true,
  );
  const done = await Promise.race([settled, limit]);
  clearTimeout(timer);
  return done;
}
