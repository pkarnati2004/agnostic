/**
 * A moment as `YYYY-MM-DD HH:MM` in the browser's time zone, the format `agn schedule list` prints
 * in the terminal's. The browser and agnd run on the same machine, so the two zones agree.
 */
export function formatLocalTime(iso: string): string {
  const at = new Date(iso);
  const date = [at.getFullYear(), pad(at.getMonth() + 1), pad(at.getDate())].join("-");
  return `${date} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
