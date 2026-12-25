import { ease, type Ease } from './math';

export class Cancelled extends Error {}

interface Job {
  elapsed: number;
  duration: number;
  step?: (k: number) => void;
  until?: () => boolean;
  resolve: () => void;
  reject: (reason: Cancelled) => void;
}

/** Game time. Everything scripted runs on it, so pausing or leaving a ride stops all of it together. */
export class Clock {
  time = 0;
  private jobs = new Set<Job>();

  tick(dt: number) {
    this.time += dt;
    for (const job of [...this.jobs]) {
      job.elapsed += dt;
      job.step?.(job.duration > 0 ? Math.min(1, job.elapsed / job.duration) : 1);
      if (job.until ? job.until() : job.elapsed >= job.duration) {
        this.jobs.delete(job);
        job.resolve();
      }
    }
  }

  wait(seconds: number) {
    return this.add({ duration: seconds });
  }

  tween(seconds: number, step: (k: number) => void, curve: Ease = ease.inOut) {
    return this.add({ duration: seconds, step: (k) => step(curve(k)) });
  }

  until(condition: () => boolean) {
    return this.add({ duration: Infinity, until: condition });
  }

  cancelAll() {
    const jobs = [...this.jobs];
    this.jobs.clear();
    for (const job of jobs) job.reject(new Cancelled());
  }

  private add(job: Pick<Job, 'duration' | 'step' | 'until'>) {
    return new Promise<void>((resolve, reject) => this.jobs.add({ ...job, elapsed: 0, resolve, reject }));
  }
}
