import type { Json } from "./daemon-transport.js";
import type {
  AddScheduleRequest,
  RunScheduleResponse,
  ScheduleResponse,
  SchedulesResponse,
} from "./schedule-api.js";

export type ScheduleCalls = {
  listSchedules(): Promise<SchedulesResponse>;
  addSchedule(body: AddScheduleRequest): Promise<ScheduleResponse>;
  /** `id` may be a prefix of one, as a task id may. */
  getSchedule(id: string): Promise<ScheduleResponse>;
  /** Pause and resume answer the row unchanged when it already is that way. */
  pauseSchedule(id: string): Promise<ScheduleResponse>;
  resumeSchedule(id: string): Promise<ScheduleResponse>;
  removeSchedule(id: string): Promise<ScheduleResponse>;
  /** Starts one run of the schedule's bot now, whether or not the schedule is paused. */
  runSchedule(id: string): Promise<RunScheduleResponse>;
};

export function scheduleCalls(json: Json): ScheduleCalls {
  const path = (id: string): string => `/schedules/${encodeURIComponent(id)}`;
  return {
    listSchedules: () => json<SchedulesResponse>("GET", "/schedules"),
    addSchedule: (body) => json<ScheduleResponse>("POST", "/schedules", body),
    getSchedule: (id) => json<ScheduleResponse>("GET", path(id)),
    pauseSchedule: (id) => json<ScheduleResponse>("POST", `${path(id)}/pause`),
    resumeSchedule: (id) => json<ScheduleResponse>("POST", `${path(id)}/resume`),
    removeSchedule: (id) => json<ScheduleResponse>("DELETE", path(id)),
    runSchedule: (id) => json<RunScheduleResponse>("POST", `${path(id)}/run`),
  };
}
