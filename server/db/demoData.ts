import * as schema from './schema.ts';

export const DEFAULT_SEED = 20261126;
export const DEFAULT_REFERENCE_DATE = '2026-11-26T18:00:00.000Z';

export interface DemoData {
  sites: (typeof schema.sites.$inferInsert)[];
  workers: (typeof schema.workers.$inferInsert)[];
  sources: (typeof schema.sources.$inferInsert)[];
  alerts: (typeof schema.alerts.$inferInsert)[];
  incidents: (typeof schema.incidents.$inferInsert)[];
  sensorReadings: (typeof schema.sensorReadings.$inferInsert)[];
  ppeChecks: (typeof schema.ppeChecks.$inferInsert)[];
}

// UUIDs use a fixed demo namespace and an explicit sequence, independent of PRNG calls.
const id = (group: number, sequence: number) =>
  `d3e00000-0000-4000-8000-${group.toString(16).padStart(4, '0')}${sequence.toString(16).padStart(8, '0')}`;

const identities = [
  ['George Papadopoulos', 'Electrician', 0],
  ['Maria Ioannou', 'Safety Inspector', 1],
  ['Dimitris Antoniou', 'Forklift Operator', 0],
  ['Eleni Kostas', 'Crane Operator', 0],
  ['Nikos Georgiou', 'Welder', 2],
  ['Sofia Papandreou', 'Site Manager', 1],
  ['Andreas Makris', 'Scaffolder', 0],
  ['Maria Konstantinou', 'Electrician', 2],
  ['Panos Dimitriou', 'Forklift Operator', 1],
  ['Anna Theodorou', 'Safety Inspector', 0],
  ['Stavros Papadakis', 'Crane Operator', 2],
  ['Katerina Nikolaou', 'Welder', 1],
  ['Yiannis Raptis', 'Scaffolder', 2],
  ['Eva Paraskeva', 'Site Manager', 2],
  ['Christos Alexiou', 'Electrician', 1],
] as const;

export function generateDemoData(seed = DEFAULT_SEED, referenceDate = DEFAULT_REFERENCE_DATE): DemoData {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error('Seed must be an integer between 0 and 4294967295.');
  }
  const reference = new Date(referenceDate);
  if (!Number.isFinite(reference.getTime()) || !referenceDate.endsWith('Z') ||
      reference.toISOString() !== referenceDate) {
    throw new Error('Reference date must be a valid UTC timestamp such as 2026-11-26T18:00:00.000Z.');
  }
  let state = seed;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const ago = (days: number, minutes = 0) => new Date(reference.getTime() - days * 86400000 - minutes * 60000);
  const dayStart = Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), reference.getUTCDate());
  const observationTime = (day: number) => new Date(dayStart - day * 86400000 - 86400000 + 10 * 3600000);
  const sites = ['A', 'B', 'C'].map((letter, i) => ({
    id: id(1, i), name: `Construction Site ${letter}`, timeZone: 'Europe/Athens',
  }));
  const workers = identities.map(([name, role, site], i) => ({
    id: `W-${101 + i}`, name, role, siteId: sites[site].id, zoneLabel: `Zone ${1 + i % 3}`,
  }));
  const sources: DemoData['sources'] = workers.map((worker, i) => ({
    id: id(2, i), siteId: worker.siteId, workerId: worker.id,
    name: `Wearable ${worker.id}`, kind: 'wearable',
    lastSeenAt: i === 13 ? ago(0, 180) : i === 14 ? ago(2) : ago(0, 2),
  }));
  sites.forEach((site, i) => sources.push({
    id: id(2, 15 + i), siteId: site.id, workerId: null,
    name: `Environmental station ${String.fromCharCode(65 + i)}`, kind: 'environment', lastSeenAt: ago(0, 1),
  }));
  sources.push({ id: id(2, 18), siteId: sites[0].id, workerId: null,
    name: 'Site A patrol robot', kind: 'robot', lastSeenAt: ago(0, 5) });

  const types = ['ppe_violation', 'fatigue', 'fall', 'proximity', 'temperature', 'gas_leak'] as const;
  const severities = ['critical', 'high', 'medium', 'low'] as const;
  const messages = {
    ppe_violation: 'Missing protective equipment reported; supervisor review requested',
    fatigue: 'Worker reported fatigue; rest break assessment requested',
    fall: 'Possible fall reported; response team assessment requested',
    proximity: 'Vehicle exclusion zone proximity reported; area inspection requested',
    temperature: 'Heat exposure concern reported; environmental review requested',
    gas_leak: 'Suspected gas release reported; area inspection requested',
  };
  const alerts: DemoData['alerts'] = Array.from({ length: 150 }, (_, i) => {
    const worker = workers[i % workers.length];
    const type = types[i % types.length];
    const siteWide = type === 'temperature' || type === 'gas_leak';
    const siteIndex = sites.findIndex((site) => site.id === worker.siteId);
    const occurredAt = ago(Math.floor(i * 90 / 150), 30 + Math.floor(random() * 120));
    return {
      id: `demo-alert-${String(i + 1).padStart(3, '0')}`, siteId: worker.siteId,
      workerId: siteWide ? null : worker.id,
      sourceId: siteWide ? sources[15 + siteIndex].id : sources[i % workers.length].id,
      type, severity: severities[Math.floor(random() * severities.length)], message: messages[type],
      occurredAt, acknowledgedAt: i < 6 ? null : new Date(occurredAt.getTime() + 15 * 60000),
    };
  });
  // A prior Site B visit predates this worker's current Site A assignment.
  alerts[149] = { ...alerts[149], workerId: workers[0].id, siteId: sites[1].id,
    sourceId: null, type: 'proximity', message: 'Exclusion zone proximity reported during a prior Site B visit' };
  const incidents: DemoData['incidents'] = Array.from({ length: 24 }, (_, i) => {
    const worker = workers[i % workers.length];
    return {
      id: id(3, i), siteId: i === 0 ? sites[1].id : worker.siteId, workerId: worker.id,
      roleAtOccurrence: worker.role, occurredOn: ago(85 - i * 3).toISOString().slice(0, 10),
      shift: (['morning', 'afternoon', 'night'] as const)[i % 3],
      type: ['slip', 'equipment_contact', 'manual_handling'][i % 3],
      severity: severities[Math.floor(random() * 4)],
      description: i === 0 ? 'Slip during a prior Site B visit' : 'Synthetic training incident recorded for supervisor review',
      weather: ['clear', 'overcast', 'rain'][i % 3], temperatureC: 12 + Math.floor(random() * 18),
      ppeOk: i % 5 !== 0,
    };
  });
  const sensorReadings: DemoData['sensorReadings'] = [];
  const ppeChecks: DemoData['ppeChecks'] = [];
  for (let day = 29; day >= 0; day--) {
    const observedAt = observationTime(day);
    workers.forEach((worker, i) => {
      // Gaps represent missed observations. Offline devices stop reporting entirely.
      if (observedAt <= sources[i].lastSeenAt! && random() > 0.12) {
        sensorReadings.push({ id: id(4, sensorReadings.length), sourceId: sources[i].id!,
          siteId: worker.siteId, workerId: worker.id, metric: 'heart_rate_bpm',
          value: 65 + Math.floor(random() * 50), observedAt });
        sensorReadings.push({ id: id(4, sensorReadings.length), sourceId: sources[i].id!,
          siteId: worker.siteId, workerId: worker.id, metric: 'battery_pct',
          value: 15 + Math.floor(random() * 86), observedAt });
      }
      // PPE checks are manual observations, independent of wearable connectivity.
      if (random() > 0.08) ppeChecks.push({
        id: id(5, ppeChecks.length), workerId: worker.id, siteId: worker.siteId, checkedAt: observedAt,
        helmet: true, vest: random() > 0.06, gloves: random() > 0.15,
        glasses: random() > 0.25 ? random() > 0.1 : null, shoes: null,
      });
    });
    sites.forEach((site, i) => {
      if (random() > 0.1) {
        sensorReadings.push({ id: id(4, sensorReadings.length), sourceId: sources[15 + i].id!,
          siteId: site.id, workerId: null, metric: 'ambient_temperature_c',
          value: 12 + Math.floor(random() * 180) / 10, observedAt });
        sensorReadings.push({ id: id(4, sensorReadings.length), sourceId: sources[15 + i].id!,
          siteId: site.id, workerId: null, metric: 'co_ppm', value: Math.floor(random() * 30) / 10, observedAt });
      }
    });
  }
  return { sites, workers, sources, alerts, incidents, sensorReadings, ppeChecks };
}
