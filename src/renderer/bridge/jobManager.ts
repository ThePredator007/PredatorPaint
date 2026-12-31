export interface AsyncJobRecord {
  jobId: string;
  name: string;
  status: 'running' | 'completed' | 'failed' | 'canceled';
  percent: number;
  message: string;
  startedAt: string;
  completedAt?: string;
  result?: unknown;
  error?: string;
  abortController: AbortController;
}

class JobManager {
  private jobs = new Map<string, AsyncJobRecord>();

  startJob<T>(
    name: string,
    runner: (ctx: {
      signal: AbortSignal;
      reportProgress: (percent: number, message: string) => void;
    }) => Promise<T>
  ): AsyncJobRecord {
    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const abortController = new AbortController();
    const record: AsyncJobRecord = {
      jobId,
      name,
      status: 'running',
      percent: 0,
      message: 'Starting...',
      startedAt: new Date().toISOString(),
      abortController,
    };

    this.jobs.set(jobId, record);

    runner({
      signal: abortController.signal,
      reportProgress: (percent, message) => {
        if (record.status === 'running') {
          record.percent = Math.max(0, Math.min(100, Math.round(percent)));
          record.message = message;
        }
      },
    })
      .then((res) => {
        if (abortController.signal.aborted || record.status === 'canceled') {
          record.status = 'canceled';
          record.message = 'Canceled by caller';
        } else {
          record.status = 'completed';
          record.percent = 100;
          record.message = 'Completed';
          record.result = res;
        }
        record.completedAt = new Date().toISOString();
      })
      .catch((err: any) => {
        if (abortController.signal.aborted || record.status === 'canceled') {
          record.status = 'canceled';
          record.message = 'Canceled by caller';
        } else {
          record.status = 'failed';
          record.error = err?.message ?? String(err);
          record.message = `Failed: ${record.error}`;
        }
        record.completedAt = new Date().toISOString();
      });

    return record;
  }

  getJob(jobId: string) {
    const rec = this.jobs.get(jobId);
    if (!rec) return null;
    const { abortController: _ac, ...publicView } = rec;
    return publicView;
  }

  listJobs() {
    return Array.from(this.jobs.values()).map(({ abortController: _ac, ...publicView }) => publicView);
  }

  cancelJob(jobId: string): boolean {
    const rec = this.jobs.get(jobId);
    if (!rec) return false;
    if (rec.status === 'running') {
      rec.status = 'canceled';
      rec.message = 'Canceling...';
      rec.abortController.abort();
      rec.completedAt = new Date().toISOString();
    }
    return true;
  }
}

export const studioJobManager = new JobManager();
