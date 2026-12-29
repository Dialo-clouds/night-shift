import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();
crons.interval('check every site', { minutes: 1 }, internal.monitor.run, {});
crons.interval('delete old checks', { hours: 1 }, internal.monitor.tidy, {});
export default crons;
