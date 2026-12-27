import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JobScheduleStore } from './infrastructure/stores/JobScheduleStore';
import { JobStore } from './infrastructure/stores/JobStore';
import { JobQueue } from './JobQueue';
import { JobRegistry } from './JobRegistry';
import { JobScheduler } from './JobScheduler';
import { JobWorker } from './JobWorker';
import { JOBS_CONFIG, readJobsConfig } from './jobsConfig';

@Global()
@Module({
  providers: [
    { provide: JOBS_CONFIG, inject: [ConfigService], useFactory: readJobsConfig },
    JobStore,
    JobScheduleStore,
    JobRegistry,
    JobQueue,
    JobScheduler,
    JobWorker,
  ],
  exports: [JobQueue, JobRegistry, JobScheduler],
})
export class JobsModule {}
