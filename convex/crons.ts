import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
import { HEALTH_CHECK_MINUTES } from "./monitoring";

const crons = cronJobs();

/** Work that should have finished and didn't, reported to Sentry (`monitoring.ts`). */
crons.interval("health check", { minutes: HEALTH_CHECK_MINUTES }, internal.monitoring.checkHealth);

export default crons;
