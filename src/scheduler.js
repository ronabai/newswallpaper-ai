// Automatic checks at 07:00, 12:00, 18:00 Europe/Istanbul (configurable via SCHEDULE_CRON).
import { Cron } from 'croner';
import { config } from './config.js';
import { runCheck, isRunning } from './pipeline.js';
import { log } from './logger.js';

let job = null;

export function startScheduler() {
  if (!config.schedulerEnabled) { log.info('scheduler', 'Zamanlayıcı devre dışı (SCHEDULER_ENABLED=false)'); return null; }
  job = new Cron(config.scheduleCron, { timezone: config.timezone, protect: true, catch: (e) => log.error('scheduler', 'Zamanlanmış görev hatası', e) }, async () => {
    if (isRunning()) { log.warn('scheduler', 'Önceki kontrol hâlâ çalışıyor, bu tetikleme atlandı'); return; }
    await runCheck({ trigger: 'schedule' });
  });
  log.info('scheduler', `Zamanlayıcı aktif: "${config.scheduleCron}" (${config.timezone}), sonraki: ${nextRun()}`);
  return job;
}

export function nextRun() { return job?.nextRun()?.toISOString() ?? null; }
export function stopScheduler() { job?.stop(); job = null; }
